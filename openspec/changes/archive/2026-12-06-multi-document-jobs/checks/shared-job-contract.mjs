// Task 4.1 verification (design D1, D2). Run from the repo root:
//   node openspec/changes/multi-document-jobs/checks/shared-job-contract.mjs
import { pathToFileURL } from 'node:url';

const m = await import(pathToFileURL(`${process.cwd()}/packages/shared/src/index.ts`).href);
const names = [
  'jobStatusSchema',
  'jobSchema',
  'jobListQuerySchema',
  'jobPageResponseSchema',
  'jobDocumentSchema',
  'jobDetailSchema',
  'jobSubmissionMetadataSchema',
  'jobSubmissionResponseSchema'
];
const missing = names.filter((n) => !m[n]);
if (missing.length) {
  console.error('FAIL: missing exports', missing);
  process.exit(1);
}
const problems = [];
const expect = (ok, message) => ok || problems.push(message);

const gone = ['jobOutcomeSchema', 'jobResultSchema', 'claimedJobSchema', 'jobListResponseSchema'];
expect(
  gone.every((n) => !(n in m)),
  `old pipeline names removed: ${gone.filter((n) => n in m)}`
);

expect(
  m.jobStatusSchema.options.join() === 'processing,succeeded,partially_completed,failed',
  'jobStatusSchema is the derived job status'
);

const meta = m.jobSubmissionMetadataSchema;
const trimmed = meta.parse({ name: '  ', notes: ' shared ', hints: ['', ' h ', null] });
expect(trimmed.name == null, 'blank name is not set');
expect(trimmed.notes === 'shared', 'notes trimmed');
expect(
  JSON.stringify(trimmed.hints) === JSON.stringify([null, 'h', null]),
  'hints trimmed, blank is null'
);
expect(JSON.stringify(meta.parse({}).hints ?? []) === '[]', 'empty metadata is valid');
expect(!meta.safeParse({ name: 'x'.repeat(201) }).success, 'name over 200 refused');
expect(!meta.safeParse({ notes: 'x'.repeat(10_001) }).success, 'notes over 10000 refused');
expect(!meta.safeParse({ hints: ['x'.repeat(10_001)] }).success, 'hint over 10000 refused');
expect(!meta.safeParse({ hints: ['a', 'b', 'c', 'd', 'e', 'f'] }).success, 'six hints refused');

const res = m.jobSubmissionResponseSchema;
expect(res.safeParse({ jobId: 'j', documentIds: ['d'] }).success, 'response with one document');
expect(!res.safeParse({ jobId: 'j', documentIds: [] }).success, 'response needs a document');
expect(
  !res.safeParse({ jobId: 'j', documentIds: Array(6).fill('d') }).success,
  'response max five'
);

const q = m.jobListQuerySchema;
expect(q.parse({}).page === 1, 'page defaults to 1');
expect(q.safeParse({ status: 'partially_completed' }).success, 'partially_completed filter');
expect(!q.safeParse({ status: 'pending' }).success, 'pending is not a job status');

const job = {
  id: 'j',
  name: null,
  notes: null,
  status: 'processing',
  documentCount: 2,
  succeededCount: 0,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z'
};
expect(m.jobSchema.safeParse(job).success, 'jobSchema accepts a job');
const doc = {
  documentId: 'd',
  indexingJobId: 'i',
  filename: 'a.pdf',
  mimeType: 'application/pdf',
  byteSize: 1,
  hint: null,
  title: null,
  documentKind: null,
  documentDate: null,
  submittedAt: '2026-12-01T00:00:00.000Z',
  status: 'pending',
  outcome: null,
  reason: null,
  corgiId: null,
  attempts: 0
};
expect(m.jobDocumentSchema.safeParse(doc).success, 'jobDocumentSchema accepts a document');
expect(
  !m.jobDocumentSchema.safeParse({ ...doc, status: 'partially_completed' }).success,
  'document status is the indexing-job status'
);
expect(
  m.jobDetailSchema.safeParse({ ...job, maxAttempts: 3, documents: [doc, doc] }).success,
  'jobDetailSchema accepts a detail'
);
expect(
  !m.jobDetailSchema.safeParse({ ...job, maxAttempts: 3, documents: [] }).success,
  'detail needs a document'
);
expect(
  m.jobPageResponseSchema.safeParse({ items: [job], total: 1, page: 1, pageSize: 20 }).success,
  'page response'
);
if (problems.length) {
  console.error('FAIL:', problems);
  process.exit(1);
}
console.log('ok: shared job contract');
