import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite/vector';
import Fastify from 'fastify';
import { initApi, type ApiDeps } from '@/api.ts';
import { daosOver, type TransactionRunner } from '@/dao/transaction-runner.ts';
import { createCorgiService } from '@/services/corgi.service.ts';
import { createDocumentService } from '@/services/document.service.ts';
import { createJobService } from '@/services/job.service.ts';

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
  documents: { submit: unused },
  jobs: { get: unused, list: unused, claim: unused, recordResult: unused },
  corgis: { list: unused, upsertProfile: unused }
};

export function createPgliteTransactionRunner(client: PGlite): TransactionRunner {
  return { run: (fn) => client.transaction((tx) => fn(daosOver(tx))) };
}

export function createTestServices(client: PGlite) {
  const daos = daosOver(client);
  const transactions = createPgliteTransactionRunner(client);
  const corgis = createCorgiService({ corgis: daos.corgis });
  return {
    documents: createDocumentService({ transactions }),
    jobs: createJobService({
      transactions,
      jobs: daos.jobs,
      documents: daos.documents,
      corgis,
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
  const services = createTestServices(client);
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
  const outcome = await services.documents.submit({
    filename: 'a.txt',
    declaredMimeType: 'text/plain',
    content: Buffer.from(options.text ?? 'Biscuit is a Pembroke corgi.'),
    notes: options.notes ?? null
  });
  if (outcome.kind !== 'submitted') throw new Error(`Seeding failed: ${outcome.kind}`);
  return outcome.ids;
}
