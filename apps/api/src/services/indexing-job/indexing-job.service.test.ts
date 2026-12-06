import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { IndexingJob, IndexingJobResult } from '@corgi-ai/shared';
import type { CorgiDao } from '@/dao/corgi.dao.ts';
import type { DocumentDao } from '@/dao/document.dao.ts';
import type { IndexingJobDao, IndexingJobTerminalState } from '@/dao/indexing-job.dao.ts';
import type { JobDao } from '@/dao/job.dao.ts';
import type { TransactionRunner } from '@/dao/transaction-runner.ts';
import { fake } from '@/fake.ts';
import type { ImageStore } from '@/storage/image-store.ts';
import { createIndexingJobService } from '@/services/indexing-job/indexing-job.service.ts';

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

function setup(
  locked: IndexingJob | null,
  extras: { images?: ImageStore; corgiDao?: CorgiDao; events?: string[] } = {}
) {
  const writes: string[] = [];
  const finished: IndexingJobTerminalState[] = [];
  const jobs = fake<IndexingJobDao>({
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
    run: async (fn) => {
      const result = await fn({
        indexingJobs: jobs,
        documents,
        corgis: extras.corgiDao ?? txCorgis,
        jobs: fake<JobDao>({})
      });
      extras.events?.push('commit');
      return result;
    }
  };
  const service = createIndexingJobService({
    transactions,
    indexingJobs: fake<IndexingJobDao>({}),
    documents: fake<DocumentDao>({}),
    jobs: fake<JobDao>({}),
    corgis,
    images: extras.images ?? fake<ImageStore>({}),
    leaseSeconds: 900,
    maxAttempts: 3
  });
  return { service, writes, finished };
}

const accepted: IndexingJobResult = {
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
  const jobs = fake<IndexingJobDao>({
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
  const service = createIndexingJobService({
    transactions: {
      run: (fn) => fn({ indexingJobs: jobs, documents, corgis: txCorgis, jobs: fake<JobDao>({}) })
    },
    indexingJobs: fake<IndexingJobDao>({}),
    documents: fake<DocumentDao>({}),
    jobs: fake<JobDao>({}),
    corgis,
    images: fake<ImageStore>({}),
    leaseSeconds: 900,
    maxAttempts: 3
  });

  await service.recordResult('job-1', accepted);

  assert.deepEqual(seen, [txCorgis]);
  assert.equal(seen[0], txCorgis);
});

const withPhoto: IndexingJobResult = {
  ...accepted,
  photo: { mimeType: 'image/jpeg', contentBase64: 'AAAA' }
};

function photoFakes(events: string[], previous: string | null) {
  const images = fake<ImageStore>({
    save: (corgiId, documentId) => {
      events.push(`save ${corgiId}/${documentId}`);
      return Promise.resolve(`${corgiId}/${documentId}.jpg`);
    },
    remove: (path) => {
      events.push(`remove ${path}`);
      return Promise.resolve();
    }
  });
  const corgiDao = fake<CorgiDao>({
    replaceImagePath: (corgiId, path) => {
      events.push(`replace ${corgiId} ${path}`);
      return Promise.resolve(previous);
    }
  });
  return { images, corgiDao, events };
}

test('recordResult saves the photo and points the corgi at it', async () => {
  const events: string[] = [];
  const { service } = setup(job(), photoFakes(events, null));

  await service.recordResult('job-1', withPhoto);

  assert.deepEqual(events, ['save corgi-1/doc-1', 'replace corgi-1 corgi-1/doc-1.jpg', 'commit']);
});

test('recordResult removes the previous photo only after commit', async () => {
  const events: string[] = [];
  const { service } = setup(job(), photoFakes(events, 'corgi-1/old-doc.jpg'));

  await service.recordResult('job-1', withPhoto);

  assert.deepEqual(events.slice(-2), ['commit', 'remove corgi-1/old-doc.jpg']);
});

test('recordResult keeps the photo when the result has none', async () => {
  const events: string[] = [];
  const { service } = setup(job(), photoFakes(events, 'corgi-1/old-doc.jpg'));

  await service.recordResult('job-1', accepted);

  assert.deepEqual(events, ['commit']);
});

test('recordResult writes no photo for an already recorded job', async () => {
  const events: string[] = [];
  const { service } = setup(
    job({ status: 'succeeded', outcome: 'accepted' }),
    photoFakes(events, null)
  );

  await service.recordResult('job-1', withPhoto);

  assert.deepEqual(events, ['commit']);
});

test('recordResult rolls back when the photo cannot be saved', async () => {
  const events: string[] = [];
  const fakes = photoFakes(events, 'corgi-1/old-doc.jpg');
  const images = fake<ImageStore>({
    save: () => Promise.reject(new Error('disk full')),
    remove: () => Promise.resolve()
  });
  const { service, finished } = setup(job(), { ...fakes, images });

  await assert.rejects(service.recordResult('job-1', withPhoto), /disk full/);

  assert.deepEqual(events, []);
  assert.deepEqual(finished, []);
});

function claimService(notes: { jobNotes: string | null; hint: string | null }) {
  return createIndexingJobService({
    transactions: { run: () => Promise.reject(new Error('unused')) },
    indexingJobs: fake<IndexingJobDao>({ claim: () => Promise.resolve(job()) }),
    documents: fake<DocumentDao>({
      get: () =>
        Promise.resolve({
          id: 'doc-1',
          filename: 'a.txt',
          mimeType: 'text/plain',
          notes: notes.hint,
          content: Buffer.from('x')
        })
    }),
    jobs: fake<JobDao>({ notesForIndexingJob: () => Promise.resolve(notes) }),
    corgis: { upsertProfile: () => Promise.reject(new Error('unused')) },
    images: fake<ImageStore>({}),
    leaseSeconds: 900,
    maxAttempts: 3
  });
}

const claimedNotes = async (notes: { jobNotes: string | null; hint: string | null }) => {
  const outcome = await claimService(notes).claim('job-1');
  assert.equal(outcome.kind, 'claimed');
  return outcome.job.notes;
};

test('a claim carries the job notes alone when the document has no hint', async () => {
  assert.equal(await claimedNotes({ jobNotes: 'for all', hint: null }), 'for all');
});

test('a claim carries the hint alone when the job has no notes', async () => {
  assert.equal(await claimedNotes({ jobNotes: null, hint: 'for this one' }), 'for this one');
});

test('a claim joins the job notes and the hint with a blank line', async () => {
  assert.equal(
    await claimedNotes({ jobNotes: 'for all', hint: 'for this one' }),
    'for all\n\nfor this one'
  );
});

test('a claim has null notes when there are neither job notes nor a hint', async () => {
  assert.equal(await claimedNotes({ jobNotes: null, hint: null }), null);
});
