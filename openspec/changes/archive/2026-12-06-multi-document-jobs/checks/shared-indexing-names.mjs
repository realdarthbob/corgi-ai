// Task 1.2 verification (design D1). Run from the repo root:
//   node openspec/changes/multi-document-jobs/checks/shared-indexing-names.mjs
import { pathToFileURL } from 'node:url';

const m = await import(pathToFileURL(`${process.cwd()}/packages/shared/src/index.ts`).href);
const names = [
  'indexingJobStatusSchema',
  'indexingJobOutcomeSchema',
  'indexingJobSchema',
  'indexingJobListResponseSchema',
  'claimedIndexingJobSchema',
  'indexingJobResultSchema'
];
const missing = names.filter((n) => !m[n]);
if (missing.length) {
  console.error('FAIL: missing exports', missing);
  process.exit(1);
}
const problems = [];
const expect = (ok, message) => ok || problems.push(message);
expect(
  m.indexingJobStatusSchema.options.join() === 'pending,processing,succeeded,failed',
  'indexingJobStatusSchema values'
);
expect(m.indexingJobOutcomeSchema.options.join() === 'accepted,rejected', 'outcome values');
const indexingJob = {
  id: 'i',
  documentId: 'd',
  status: 'pending',
  outcome: null,
  reason: null,
  corgiId: null,
  attempts: 0,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z'
};
expect(m.indexingJobSchema.safeParse(indexingJob).success, 'indexingJobSchema accepts a job');
expect(
  !m.indexingJobSchema.safeParse({ ...indexingJob, status: 'partially_completed' }).success,
  'indexing job status is the pipeline enum'
);
expect(m.indexingJobListResponseSchema.safeParse([indexingJob]).success, 'list response');
expect(
  m.claimedIndexingJobSchema.safeParse({
    jobId: 'i',
    documentId: 'd',
    filename: 'a.txt',
    mimeType: 'text/plain',
    notes: null,
    contentBase64: '',
    attempts: 1
  }).success,
  'claimed indexing job keeps its shape'
);
expect(
  m.indexingJobResultSchema.safeParse({ kind: 'rejected', reason: 'no' }).success &&
    !m.indexingJobResultSchema.safeParse({ kind: 'accepted' }).success,
  'result distinguishes its outcomes'
);
if (problems.length) {
  console.error('FAIL:', problems);
  process.exit(1);
}
console.log('ok: indexing-job names');
