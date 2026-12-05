import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { IndexingJob, JobResult } from '@corgi-ai/shared';
import type { CorgiDao } from '@/dao/corgi.dao.ts';
import type { DocumentDao } from '@/dao/document.dao.ts';
import type { JobDao, JobTerminalState } from '@/dao/job.dao.ts';
import type { TransactionRunner } from '@/dao/transaction-runner.ts';
import { fake } from '@/fake.ts';
import { createJobService } from '@/services/job.service.ts';

const job = (overrides: Partial<IndexingJob> = {}): IndexingJob => ({
  id: 'job-1',
  documentId: 'doc-1',
  status: 'processing',
  outcome: null,
  reason: null,
  corgiId: null,
  attempts: 1,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
  ...overrides
});

const txCorgis = fake<CorgiDao>({});

function setup(locked: IndexingJob | null) {
  const writes: string[] = [];
  const finished: JobTerminalState[] = [];
  const jobs = fake<JobDao>({
    lockForResult: () => Promise.resolve(locked),
    finish: (_id, terminal) => {
      finished.push(terminal);
      return Promise.resolve(job({ status: terminal.status, outcome: terminal.outcome }));
    }
  });
  const documents = fake<DocumentDao>({
    insertChunks: () => {
      writes.push('chunks');
      return Promise.resolve();
    },
    recordParsed: () => {
      writes.push('parsed');
      return Promise.resolve();
    }
  });
  const corgis = {
    upsertProfile: () => {
      writes.push('corgi');
      return Promise.resolve({ id: 'corgi-1' });
    }
  };
  const transactions: TransactionRunner = {
    run: (fn) => fn({ jobs, documents, corgis: txCorgis })
  };
  const service = createJobService({
    transactions,
    jobs: fake<JobDao>({}),
    documents: fake<DocumentDao>({}),
    corgis,
    leaseSeconds: 900,
    maxAttempts: 3
  });
  return { service, writes, finished };
}

const accepted: JobResult = {
  kind: 'accepted',
  corgi: { name: 'Biscuit', breed: null, birthDate: null, description: '' },
  parsed: { markdown: '# x', title: null, documentKind: 'other', documentDate: null },
  chunks: [{ chunkIndex: 0, content: 'c', embedding: [0.1] }]
};

test('a repeat result for a succeeded job returns it and writes nothing', async () => {
  const stored = job({ status: 'succeeded', outcome: 'accepted' });
  const { service, writes, finished } = setup(stored);

  const outcome = await service.recordResult('job-1', accepted);

  assert.deepEqual(outcome, { kind: 'already_recorded', job: stored });
  assert.deepEqual(writes, []);
  assert.deepEqual(finished, []);
});

for (const status of ['pending', 'failed'] as const) {
  test(`a result for a ${status} job is refused and writes nothing`, async () => {
    const { service, writes, finished } = setup(job({ status }));

    assert.deepEqual(await service.recordResult('job-1', accepted), { kind: 'not_processing' });
    assert.deepEqual(writes, []);
    assert.deepEqual(finished, []);
  });
}

test('a result for an unknown job is not_found', async () => {
  const { service } = setup(null);
  assert.deepEqual(await service.recordResult('job-1', accepted), { kind: 'not_found' });
});

test('an accepted result writes corgi, chunks and parsed document, then marks succeeded/accepted', async () => {
  const { service, writes, finished } = setup(job());

  const outcome = await service.recordResult('job-1', accepted);

  assert.equal(outcome.kind, 'recorded');
  assert.deepEqual(writes, ['corgi', 'chunks', 'parsed']);
  assert.deepEqual(finished, [
    { status: 'succeeded', outcome: 'accepted', reason: null, corgiId: 'corgi-1' }
  ]);
});

test('a rejected result is succeeded/rejected with its reason and writes no knowledge', async () => {
  const { service, writes, finished } = setup(job());

  await service.recordResult('job-1', { kind: 'rejected', reason: 'Not a corgi' });

  assert.deepEqual(writes, []);
  assert.deepEqual(finished, [{ status: 'succeeded', outcome: 'rejected', reason: 'Not a corgi' }]);
});

test('a failed result is failed with no outcome and writes no knowledge', async () => {
  const { service, writes, finished } = setup(job());

  await service.recordResult('job-1', { kind: 'failed', reason: 'Voyage down' });

  assert.deepEqual(writes, []);
  assert.deepEqual(finished, [{ status: 'failed', outcome: null, reason: 'Voyage down' }]);
});

test('the corgi is upserted through the transaction-bound corgi DAO', async () => {
  const seen: CorgiDao[] = [];
  const jobs = fake<JobDao>({
    lockForResult: () => Promise.resolve(job()),
    finish: () => Promise.resolve(job({ status: 'succeeded', outcome: 'accepted' }))
  });
  const documents = fake<DocumentDao>({
    insertChunks: () => Promise.resolve(),
    recordParsed: () => Promise.resolve()
  });
  const corgis = {
    upsertProfile: (dao: CorgiDao) => {
      seen.push(dao);
      return Promise.resolve({ id: 'corgi-1' });
    }
  };
  const service = createJobService({
    transactions: { run: (fn) => fn({ jobs, documents, corgis: txCorgis }) },
    jobs: fake<JobDao>({}),
    documents: fake<DocumentDao>({}),
    corgis,
    leaseSeconds: 900,
    maxAttempts: 3
  });

  await service.recordResult('job-1', accepted);

  assert.deepEqual(seen, [txCorgis]);
  assert.equal(seen[0], txCorgis);
});
