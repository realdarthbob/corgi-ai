import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_FILE_BYTES, MAX_FILES_PER_JOB } from '@corgi-ai/shared';
import type { CorgiDao } from '@/dao/corgi.dao.ts';
import type { DocumentDao } from '@/dao/document.dao.ts';
import type { IndexingJobDao } from '@/dao/indexing-job.dao.ts';
import type { JobDao } from '@/dao/job.dao.ts';
import type { TransactionRunner } from '@/dao/transaction-runner.ts';
import { fake } from '@/fake.ts';
import { DefaultJobService, type JobSubmission } from '@/services/job/job.service.ts';

function setup() {
  const calls: string[] = [];
  let documentCount = 0;
  const jobs = fake<JobDao>({
    insert: ({ name, notes }) => {
      calls.push(`job:${String(name)}:${String(notes)}`);
      return Promise.resolve('job-1');
    },
    get: () => Promise.resolve(null)
  });
  const documents = fake<DocumentDao>({
    insert: (doc) => {
      documentCount += 1;
      calls.push(`document:${doc.filename}:${doc.mimeType}:${String(doc.notes)}`);
      return Promise.resolve(`doc-${String(documentCount)}`);
    }
  });
  const indexingJobs = fake<IndexingJobDao>({
    insert: ({ documentId, jobId, position }) => {
      calls.push(`indexing:${documentId}:${jobId}:${String(position)}`);
      return Promise.resolve(`ij-${String(position)}`);
    }
  });
  let transactions = 0;
  const runner: TransactionRunner = {
    run: (fn) => {
      transactions += 1;
      return fn({ jobs, documents, indexingJobs, corgis: fake<CorgiDao>({}) });
    }
  };
  return {
    service: new DefaultJobService(runner, jobs, 3),
    calls,
    transactions: () => transactions
  };
}

const file = (name: string, overrides: Partial<JobSubmission['files'][number]> = {}) => ({
  filename: name,
  declaredMimeType: 'text/plain',
  content: Buffer.from('hello'),
  ...overrides
});

const submission = (
  files: JobSubmission['files'],
  metadata: Partial<JobSubmission['metadata']> = {}
): JobSubmission => ({ metadata: { name: null, notes: null, hints: [], ...metadata }, files });

test('one file stores the job, its document and its indexing job at position 0 in one transaction', async () => {
  const { service, calls, transactions } = setup();

  const outcome = await service.submit(
    submission([file('a.txt')], { name: 'Batch', notes: 'shared' })
  );

  assert.deepEqual(outcome, {
    kind: 'submitted',
    response: { jobId: 'job-1', documentIds: ['doc-1'] }
  });
  assert.deepEqual(calls, [
    'job:Batch:shared',
    'document:a.txt:text/plain:null',
    'indexing:doc-1:job-1:0'
  ]);
  assert.equal(transactions(), 1);
});

test('five files are stored at positions 0..4 with hints paired by index', async () => {
  const { service, calls } = setup();
  const files = ['a', 'b', 'c', 'd', 'e'].map((n) => file(`${n}.txt`));

  const outcome = await service.submit(submission(files, { hints: ['first', null, 'third'] }));

  assert.deepEqual(outcome, {
    kind: 'submitted',
    response: { jobId: 'job-1', documentIds: ['doc-1', 'doc-2', 'doc-3', 'doc-4', 'doc-5'] }
  });
  assert.deepEqual(
    calls.filter((c) => c.startsWith('document:')),
    [
      'document:a.txt:text/plain:first',
      'document:b.txt:text/plain:null',
      'document:c.txt:text/plain:third',
      'document:d.txt:text/plain:null',
      'document:e.txt:text/plain:null'
    ]
  );
  assert.deepEqual(
    calls.filter((c) => c.startsWith('indexing:')).map((c) => c.at(-1)),
    ['0', '1', '2', '3', '4']
  );
});

test('zero files, too many files and more hints than files are invalid requests that store nothing', async () => {
  const { service, calls, transactions } = setup();
  const files = (n: number) => Array.from({ length: n }, (_, i) => file(`f${String(i)}.txt`));

  const outcomes = [
    await service.submit(submission([])),
    await service.submit(submission(files(MAX_FILES_PER_JOB + 1))),
    await service.submit(submission(files(1), { hints: ['one', 'two'] }))
  ];

  assert.deepEqual(
    outcomes.map((o) => o.kind),
    ['invalid_request', 'invalid_request', 'invalid_request']
  );
  assert.deepEqual(calls, []);
  assert.equal(transactions(), 0);
});

test('an unsupported and an oversized file are both reported and nothing is stored', async () => {
  const { service, calls, transactions } = setup();

  const outcome = await service.submit(
    submission([
      file('ok.txt'),
      file('scan.docx', { declaredMimeType: 'application/msword' }),
      file('big.txt', { content: Buffer.alloc(MAX_FILE_BYTES + 1) })
    ])
  );

  assert.equal(outcome.kind, 'invalid_files');
  assert.deepEqual(outcome.files, [
    { filename: 'scan.docx', problem: 'unsupported_type' },
    { filename: 'big.txt', problem: 'too_large' }
  ]);
  assert.deepEqual(calls, []);
  assert.equal(transactions(), 0);
});

test('Markdown declared as application/octet-stream is accepted and stored as text/markdown', async () => {
  const { service, calls } = setup();

  const outcome = await service.submit(
    submission([file('plan.md', { declaredMimeType: 'application/octet-stream' })])
  );

  assert.equal(outcome.kind, 'submitted');
  assert.ok(calls.includes('document:plan.md:text/markdown:null'));
});

test('get returns null for an unknown id', async () => {
  const { service } = setup();

  assert.equal(await service.get('00000000-0000-4000-8000-000000000000'), null);
});
