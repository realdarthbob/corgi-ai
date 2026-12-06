import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { IndexingJobStatus } from '@corgi-ai/shared';
import { createDocumentDao } from '@/dao/document.dao.ts';
import { createIndexingJobDao } from '@/dao/indexing-job.dao.ts';
import { PgJobDao } from '@/dao/job.dao.ts';
import { createTestDatabase } from '@/testing.ts';

const MAX_ATTEMPTS = 3;

interface SeedDocument {
  status: IndexingJobStatus;
  attempts?: number;
  outcome?: 'accepted' | 'rejected';
  hint?: string | null;
  filename?: string;
}

async function setup(t: Parameters<typeof createTestDatabase>[0]) {
  const { client } = await createTestDatabase(t);
  const jobs = new PgJobDao(client);
  const documents = createDocumentDao(client);
  const indexingJobs = createIndexingJobDao(client);

  async function seed(options: {
    name?: string | null;
    notes?: string | null;
    createdAt: string;
    documents: SeedDocument[];
  }) {
    const jobId = await jobs.insert({ name: options.name ?? null, notes: options.notes ?? null });
    await client.query('UPDATE jobs SET created_at = $1, updated_at = $1 WHERE id = $2', [
      options.createdAt,
      jobId
    ]);
    const indexingJobIds: string[] = [];
    for (const [position, doc] of options.documents.entries()) {
      const documentId = await documents.insert({
        filename: doc.filename ?? `file-${String(position)}.txt`,
        mimeType: 'text/plain',
        byteSize: 1,
        content: Buffer.from('x'),
        notes: doc.hint ?? null
      });
      const indexingJobId = await indexingJobs.insert({ documentId, jobId, position });
      await client.query(
        'UPDATE indexing_jobs SET status = $1, attempts = $2, outcome = $3 WHERE id = $4',
        [doc.status, doc.attempts ?? 0, doc.outcome ?? null, indexingJobId]
      );
      indexingJobIds.push(indexingJobId);
    }
    return { jobId, indexingJobIds };
  }

  return { client, jobs, seed };
}

async function statusOf(
  ctx: Awaited<ReturnType<typeof setup>>,
  documents: SeedDocument[],
  createdAt = '2025-01-01T00:00:00Z'
) {
  const { jobId } = await ctx.seed({ createdAt, documents });
  return (await ctx.jobs.get(jobId, MAX_ATTEMPTS))?.status;
}

test('a job with unfinished documents is processing, including a failure with attempts left', async (t) => {
  const ctx = await setup(t);

  assert.equal(await statusOf(ctx, [{ status: 'pending' }]), 'processing');
  assert.equal(
    await statusOf(ctx, [
      { status: 'succeeded', attempts: 1, outcome: 'accepted' },
      { status: 'failed', attempts: 1 }
    ]),
    'processing'
  );
});

test('a job is succeeded when every document succeeded, a rejected one counting as succeeded', async (t) => {
  const ctx = await setup(t);

  const { jobId } = await ctx.seed({
    createdAt: '2025-01-01T00:00:00Z',
    documents: [
      { status: 'succeeded', attempts: 1, outcome: 'accepted' },
      { status: 'succeeded', attempts: 1, outcome: 'rejected' }
    ]
  });

  const job = await ctx.jobs.get(jobId, MAX_ATTEMPTS);
  assert.deepEqual([job?.status, job?.succeededCount, job?.documentCount], ['succeeded', 2, 2]);
});

test('a job with exhausted failures is partially_completed beside a success, else failed', async (t) => {
  const ctx = await setup(t);

  assert.equal(
    await statusOf(ctx, [
      { status: 'succeeded', attempts: 1, outcome: 'accepted' },
      { status: 'failed', attempts: MAX_ATTEMPTS }
    ]),
    'partially_completed'
  );
  assert.equal(
    await statusOf(ctx, [
      { status: 'failed', attempts: MAX_ATTEMPTS },
      { status: 'failed', attempts: MAX_ATTEMPTS }
    ]),
    'failed'
  );
});

test('list filters by derived status and total counts every match across pages', async (t) => {
  const ctx = await setup(t);
  await ctx.seed({ createdAt: '2025-01-01T00:00:00Z', documents: [{ status: 'pending' }] });
  await ctx.seed({
    createdAt: '2025-01-02T00:00:00Z',
    documents: [{ status: 'succeeded', attempts: 1, outcome: 'accepted' }]
  });
  await ctx.seed({ createdAt: '2025-01-03T00:00:00Z', documents: [{ status: 'pending' }] });

  const processing = await ctx.jobs.list({
    status: 'processing',
    page: 1,
    pageSize: 1,
    maxAttempts: MAX_ATTEMPTS
  });
  const all = await ctx.jobs.list({ page: 1, pageSize: 20, maxAttempts: MAX_ATTEMPTS });

  assert.deepEqual([processing.items.length, processing.total], [1, 2]);
  assert.equal(processing.items[0]?.status, 'processing');
  assert.equal(all.total, 3);
});

test('list is newest first, a created_at tie falling back to id descending', async (t) => {
  const ctx = await setup(t);
  const tied = '2025-02-01T00:00:00Z';
  const a = await ctx.seed({ createdAt: tied, documents: [{ status: 'pending' }] });
  const b = await ctx.seed({ createdAt: tied, documents: [{ status: 'pending' }] });
  const older = await ctx.seed({
    createdAt: '2025-01-01T00:00:00Z',
    documents: [{ status: 'pending' }]
  });

  const { items } = await ctx.jobs.list({ page: 1, pageSize: 20, maxAttempts: MAX_ATTEMPTS });

  const tiedIds = [a.jobId, b.jobId].sort().reverse();
  assert.deepEqual(
    items.map((item) => item.id),
    [...tiedIds, older.jobId]
  );
});

test('a page past the end is empty and still reports the total', async (t) => {
  const ctx = await setup(t);
  await ctx.seed({ createdAt: '2025-01-01T00:00:00Z', documents: [{ status: 'pending' }] });

  const result = await ctx.jobs.list({ page: 5, pageSize: 20, maxAttempts: MAX_ATTEMPTS });

  assert.deepEqual([result.items, result.total], [[], 1]);
});

test('get returns documents in submission order with their hints and indexing state', async (t) => {
  const ctx = await setup(t);
  const { jobId, indexingJobIds } = await ctx.seed({
    name: 'Batch',
    notes: 'shared',
    createdAt: '2025-01-01T00:00:00Z',
    documents: [
      { status: 'pending', filename: 'zeta.txt', hint: 'first hint' },
      { status: 'succeeded', attempts: 1, outcome: 'accepted', filename: 'alpha.txt' }
    ]
  });

  const job = await ctx.jobs.get(jobId, MAX_ATTEMPTS);

  assert.deepEqual([job?.name, job?.notes, job?.maxAttempts], ['Batch', 'shared', MAX_ATTEMPTS]);
  assert.deepEqual(
    job?.documents.map((d) => [d.filename, d.hint, d.status, d.indexingJobId]),
    [
      ['zeta.txt', 'first hint', 'pending', indexingJobIds[0]],
      ['alpha.txt', null, 'succeeded', indexingJobIds[1]]
    ]
  );
});

test('get returns null for an unknown id', async (t) => {
  const { jobs } = await setup(t);

  assert.equal(await jobs.get('00000000-0000-4000-8000-000000000000', MAX_ATTEMPTS), null);
});

test('notesForIndexingJob returns the job notes and the document hint, or null when unknown', async (t) => {
  const ctx = await setup(t);
  const { indexingJobIds } = await ctx.seed({
    notes: 'for all',
    createdAt: '2025-01-01T00:00:00Z',
    documents: [{ status: 'pending', hint: 'for this one' }, { status: 'pending' }]
  });

  assert.deepEqual(await ctx.jobs.notesForIndexingJob(indexingJobIds[0] ?? ''), {
    jobNotes: 'for all',
    hint: 'for this one'
  });
  assert.deepEqual(await ctx.jobs.notesForIndexingJob(indexingJobIds[1] ?? ''), {
    jobNotes: 'for all',
    hint: null
  });
  assert.equal(await ctx.jobs.notesForIndexingJob('00000000-0000-4000-8000-000000000000'), null);
});

test('list filters every derived status, counting only matching jobs', async (t) => {
  const ctx = await setup(t);
  const done = { status: 'succeeded', attempts: 1, outcome: 'accepted' } as const;
  const dead = { status: 'failed', attempts: MAX_ATTEMPTS } as const;
  const seeded = {
    processing: await ctx.seed({
      createdAt: '2025-01-01T00:00:00Z',
      documents: [{ status: 'failed', attempts: 1 }]
    }),
    succeeded: await ctx.seed({ createdAt: '2025-01-02T00:00:00Z', documents: [done] }),
    partially_completed: await ctx.seed({
      createdAt: '2025-01-03T00:00:00Z',
      documents: [done, dead]
    }),
    failed: await ctx.seed({ createdAt: '2025-01-04T00:00:00Z', documents: [dead] })
  };

  for (const [status, { jobId }] of Object.entries(seeded)) {
    const result = await ctx.jobs.list({
      status: status as keyof typeof seeded,
      page: 1,
      pageSize: 20,
      maxAttempts: MAX_ATTEMPTS
    });
    assert.deepEqual([result.items.map((item) => item.id), result.total], [[jobId], 1], status);
  }
});

test('a job status follows its documents on the next read with no update to the job row', async (t) => {
  const ctx = await setup(t);
  const { jobId, indexingJobIds } = await ctx.seed({
    createdAt: '2025-01-01T00:00:00Z',
    documents: [
      { status: 'succeeded', attempts: 1, outcome: 'accepted' },
      { status: 'processing', attempts: 1 }
    ]
  });
  const before = await ctx.jobs.get(jobId, MAX_ATTEMPTS);

  await ctx.client.query(
    "UPDATE indexing_jobs SET status = 'failed', attempts = $1 WHERE id = $2",
    [MAX_ATTEMPTS, indexingJobIds[1]]
  );
  const after = await ctx.jobs.get(jobId, MAX_ATTEMPTS);

  assert.deepEqual([before?.status, after?.status], ['processing', 'partially_completed']);
});
