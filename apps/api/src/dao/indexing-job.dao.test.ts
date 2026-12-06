import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDocumentDao } from '@/dao/document.dao.ts';
import { createIndexingJobDao } from '@/dao/indexing-job.dao.ts';
import { PgJobDao } from '@/dao/job.dao.ts';
import { createTestDatabase } from '@/testing.ts';

async function setup(t: Parameters<typeof createTestDatabase>[0]) {
  const { client } = await createTestDatabase(t);
  const jobs = createIndexingJobDao(client);
  const batchId = await new PgJobDao(client).insert({ name: null, notes: null });
  const documentId = await createDocumentDao(client).insert({
    filename: 'a.txt',
    mimeType: 'text/plain',
    byteSize: 1,
    content: Buffer.from('x'),
    notes: null
  });
  const jobId = await jobs.insert({ documentId, jobId: batchId, position: 0 });
  return { client, jobs, jobId, batchId };
}

test('of several concurrent claims exactly one wins and the attempt is counted once', async (t) => {
  const { jobs, jobId } = await setup(t);

  const results = await Promise.all(
    Array.from({ length: 5 }, () => jobs.claim(jobId, { leaseSeconds: 60, maxAttempts: 3 }))
  );

  const winners = results.filter((r) => r !== null);
  assert.equal(winners.length, 1);
  const [winner] = winners;
  assert.ok(winner);
  assert.deepEqual([winner.status, winner.attempts], ['processing', 1]);
});

test('a processing job is claimable only once its lease has expired', async (t) => {
  const { client, jobs, jobId } = await setup(t);
  await jobs.claim(jobId, { leaseSeconds: 60, maxAttempts: 3 });
  assert.equal(await jobs.claim(jobId, { leaseSeconds: 60, maxAttempts: 3 }), null);

  await client.query(
    "UPDATE indexing_jobs SET lease_expires_at = now() - interval '1 minute' WHERE id = $1",
    [jobId]
  );

  assert.equal((await jobs.claim(jobId, { leaseSeconds: 60, maxAttempts: 3 }))?.attempts, 2);
});

test('the claimable filter lists pending work and excludes succeeded jobs', async (t) => {
  const { jobs, jobId } = await setup(t);
  assert.equal(
    (await jobs.list({ filter: { kind: 'claimable', maxAttempts: 3 }, limit: 10 })).length,
    1
  );

  await jobs.claim(jobId, { leaseSeconds: 60, maxAttempts: 3 });
  await jobs.finish(jobId, { status: 'succeeded', outcome: 'rejected', reason: 'no' });

  assert.deepEqual(
    await jobs.list({ filter: { kind: 'claimable', maxAttempts: 3 }, limit: 10 }),
    []
  );
});

async function failOnce(jobs: Awaited<ReturnType<typeof setup>>['jobs'], id: string) {
  await jobs.claim(id, { leaseSeconds: 60, maxAttempts: 3 });
  await jobs.finish(id, { status: 'failed', outcome: null, reason: 'down' });
}

test('a failed job is claimable below the cap and refused, and unlisted, at it', async (t) => {
  const { jobs, jobId } = await setup(t);
  const claim = () => jobs.claim(jobId, { leaseSeconds: 60, maxAttempts: 2 });
  const list = () => jobs.list({ filter: { kind: 'claimable', maxAttempts: 2 }, limit: 10 });

  await claim();
  await jobs.finish(jobId, { status: 'failed', outcome: null, reason: 'down' });
  assert.equal((await list()).length, 1);
  assert.equal((await claim())?.attempts, 2);

  await jobs.finish(jobId, { status: 'failed', outcome: null, reason: 'down again' });
  assert.deepEqual(await list(), []);
  assert.equal(await claim(), null);
  const stored = await jobs.get(jobId);
  assert.deepEqual([stored?.status, stored?.attempts, stored?.reason], ['failed', 2, 'down again']);
});

test('the claimable list orders pending, then failed, then expired-lease jobs', async (t) => {
  const { client, jobs, jobId: failedId, batchId } = await setup(t);
  const documents = createDocumentDao(client);
  let position = 0;
  const newJob = async () =>
    jobs.insert({
      documentId: await documents.insert({
        filename: 'b.txt',
        mimeType: 'text/plain',
        byteSize: 1,
        content: Buffer.from('x'),
        notes: null
      }),
      jobId: batchId,
      position: (position += 1)
    });
  const expiredId = await newJob();
  const pendingId = await newJob();
  await failOnce(jobs, failedId);
  await jobs.claim(expiredId, { leaseSeconds: 60, maxAttempts: 3 });
  await client.query(
    "UPDATE indexing_jobs SET lease_expires_at = now() - interval '1 minute' WHERE id = $1",
    [expiredId]
  );
  const base = new Date('2025-01-01T00:00:00Z').getTime();
  for (const [i, id] of [failedId, expiredId, pendingId].entries()) {
    await client.query('UPDATE indexing_jobs SET created_at = $1 WHERE id = $2', [
      new Date(base + i * 1000),
      id
    ]);
  }

  const listed = await jobs.list({ filter: { kind: 'claimable', maxAttempts: 3 }, limit: 10 });

  assert.deepEqual(
    listed.map((j) => j.id),
    [pendingId, failedId, expiredId]
  );
});

test('an expired lease below the cap is reclaimed; at the cap it is refused, unlisted and failed', async (t) => {
  const { client, jobs, jobId } = await setup(t);
  const claim = () => jobs.claim(jobId, { leaseSeconds: 60, maxAttempts: 2 });
  const list = () => jobs.list({ filter: { kind: 'claimable', maxAttempts: 2 }, limit: 10 });
  const expire = () =>
    client.query(
      "UPDATE indexing_jobs SET lease_expires_at = now() - interval '1 minute' WHERE id = $1",
      [jobId]
    );
  const exhausted = { maxAttempts: 2, reason: 'Processing never finished.' };

  await claim();
  await expire();
  await jobs.failExhaustedLeases(exhausted);
  assert.equal((await jobs.get(jobId))?.status, 'processing');
  assert.equal((await claim())?.attempts, 2);

  await expire();
  assert.deepEqual(await list(), []);
  assert.equal(await claim(), null);
  assert.equal((await jobs.get(jobId))?.status, 'processing');

  await jobs.failExhaustedLeases(exhausted);
  const stored = await jobs.get(jobId);
  assert.deepEqual(
    [stored?.status, stored?.attempts, stored?.reason],
    ['failed', 2, 'Processing never finished.']
  );
});

test('failing exhausted leases leaves live leases and other jobs alone', async (t) => {
  const { jobs, jobId } = await setup(t);
  await jobs.claim(jobId, { leaseSeconds: 60, maxAttempts: 1 });

  await jobs.failExhaustedLeases({ maxAttempts: 1, reason: 'x' });

  assert.equal((await jobs.get(jobId))?.status, 'processing');
});
