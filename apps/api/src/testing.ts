import { readdirSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite/vector';
import Fastify from 'fastify';
import { initApi, type ApiDeps } from '@/api.ts';
import { daosOver, type TransactionRunner } from '@/dao/transaction-runner.ts';
import { DefaultCorgiService } from '@/services/corgi/corgi.service.ts';
import { createIndexingJobService } from '@/services/indexing-job/indexing-job.service.ts';
import { DefaultJobService } from '@/services/job/job.service.ts';
import { LocalImageStore, type ImageStore } from '@/storage/image-store.ts';

const MIGRATIONS_DIR = fileURLToPath(new URL('../migrations/', import.meta.url));

const reachable = { ping: () => Promise.resolve() };

export async function createTestDatabase(t: { after: (fn: () => Promise<void>) => void }) {
  const client = new PGlite({ extensions: { vector } });
  t.after(() => client.close());
  for (const file of readdirSync(MIGRATIONS_DIR)
    .filter((f) => /^V\d+_.*\.sql$/.test(f))
    .sort()) {
    await client.exec(readFileSync(`${MIGRATIONS_DIR}${file}`, 'utf8'));
  }
  return { client };
}

const unused = () => Promise.reject(new Error('service not available in this test'));
export const inertDeps: Omit<ApiDeps, 'database'> = {
  jobs: { submit: unused, list: unused, get: unused },
  indexingJobs: { get: unused, list: unused, claim: unused, recordResult: unused },
  corgis: { list: unused, get: unused, image: unused, upsertProfile: unused }
};

export function createPgliteTransactionRunner(client: PGlite): TransactionRunner {
  return { run: (fn) => client.transaction((tx) => fn(daosOver(tx))) };
}

export function createTestServices(client: PGlite, images: ImageStore) {
  const daos = daosOver(client);
  const transactions = createPgliteTransactionRunner(client);
  const corgis = new DefaultCorgiService(daos.corgis, images, daos.documents);
  return {
    jobs: new DefaultJobService(transactions, daos.jobs, 3),
    indexingJobs: createIndexingJobService({
      transactions,
      indexingJobs: daos.indexingJobs,
      documents: daos.documents,
      jobs: daos.jobs,
      corgis,
      images,
      leaseSeconds: 900,
      maxAttempts: 3
    }),
    corgis
  };
}

export async function buildTestApp(
  t: { after: (fn: () => Promise<void>) => void },
  overrides: Partial<ApiDeps> = {}
) {
  const { client } = await createTestDatabase(t);
  const app = Fastify();
  const imageDir = await mkdtemp(`${tmpdir()}/corgi-images-`);
  t.after(() => rm(imageDir, { recursive: true, force: true }));
  const services = createTestServices(client, new LocalImageStore(imageDir));
  await initApi(app, {
    database: reachable,
    ...services,
    ...overrides
  });
  t.after(() => app.close());
  return { app, client, services };
}

export function multipartBody(
  parts: { name: string; value: string | Buffer; filename?: string; type?: string }[]
) {
  const boundary = '----corgi-test-boundary';
  const chunks: Buffer[] = [];
  for (const part of parts) {
    let head = `--${boundary}\r\nContent-Disposition: form-data; name="${part.name}"`;
    if (part.filename !== undefined) head += `; filename="${part.filename}"`;
    head += '\r\n';
    if (part.type) head += `Content-Type: ${part.type}\r\n`;
    chunks.push(Buffer.from(`${head}\r\n`), Buffer.from(part.value), Buffer.from('\r\n'));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return {
    payload: Buffer.concat(chunks),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` }
  };
}

export const vectorOf = (n: number, value = 0.5) => Array.from({ length: n }, () => value);

export async function seedSubmission(
  services: ReturnType<typeof createTestServices>,
  options: { text?: string; notes?: string | null } = {}
) {
  const outcome = await services.jobs.submit({
    metadata: { name: null, notes: null, hints: [options.notes ?? null] },
    files: [
      {
        filename: 'a.txt',
        declaredMimeType: 'text/plain',
        content: Buffer.from(options.text ?? 'Biscuit is a Pembroke corgi.')
      }
    ]
  });
  if (outcome.kind !== 'submitted') throw new Error(`Seeding failed: ${outcome.kind}`);
  const { jobId, documentIds } = outcome.response;
  const detail = await services.jobs.get(jobId);
  const documentId = documentIds[0];
  const indexingJobId = detail?.documents[0]?.indexingJobId;
  if (documentId === undefined || indexingJobId === undefined) {
    throw new Error('Seeding returned no document');
  }
  return { jobId, documentId, indexingJobId };
}
