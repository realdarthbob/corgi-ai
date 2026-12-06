import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { createPgTransactionRunner, type ClientPool } from '@/dao/transaction-runner.ts';
import { createTestDatabase } from '@/testing.ts';

function poolOver(client: PGlite) {
  let released = 0;
  const pool: ClientPool = {
    connect: () =>
      Promise.resolve({
        query: (text, params) => client.query(text, params),
        release: () => {
          released += 1;
        }
      })
  };
  return { pool, released: () => released };
}

const document = {
  filename: 'a.txt',
  mimeType: 'text/plain',
  byteSize: 1,
  content: Buffer.from('x'),
  notes: null
};

const countDocuments = async (client: PGlite) =>
  (await client.query<{ n: number }>('SELECT count(*)::int AS n FROM documents')).rows[0]?.n;

test('a throw inside run rolls every write back and releases the client', async (t) => {
  const { client } = await createTestDatabase(t);
  const { pool, released } = poolOver(client);
  const runner = createPgTransactionRunner(pool);

  await assert.rejects(
    runner.run(async ({ documents, indexingJobs, jobs }) => {
      const jobId = await jobs.insert({ name: null, notes: null });
      await indexingJobs.insert({
        documentId: await documents.insert(document),
        jobId,
        position: 0
      });
      throw new Error('boom');
    }),
    /boom/
  );

  assert.equal(await countDocuments(client), 0);
  assert.equal(released(), 1);
});

test('a failing ROLLBACK does not mask the original error and the client is released', async () => {
  let released = 0;
  const pool: ClientPool = {
    connect: () =>
      Promise.resolve({
        query: (text) =>
          text === 'ROLLBACK'
            ? Promise.reject(new Error('connection lost'))
            : Promise.resolve({ rows: [] }),
        release: () => {
          released += 1;
        }
      })
  };
  const runner = createPgTransactionRunner(pool);

  await assert.rejects(
    runner.run(() => Promise.reject(new Error('boom'))),
    /boom/
  );

  assert.equal(released, 1);
});

test('run commits every write when the callback returns', async (t) => {
  const { client } = await createTestDatabase(t);
  const { pool, released } = poolOver(client);
  const runner = createPgTransactionRunner(pool);

  const documentId = await runner.run(async ({ documents, indexingJobs, jobs }) => {
    const jobId = await jobs.insert({ name: null, notes: null });
    const id = await documents.insert(document);
    await indexingJobs.insert({ documentId: id, jobId, position: 0 });
    return id;
  });

  assert.equal(await countDocuments(client), 1);
  const jobs = await client.query<{ document_id: string }>('SELECT document_id FROM indexing_jobs');
  assert.deepEqual(jobs.rows, [{ document_id: documentId }]);
  assert.equal(released(), 1);
});
