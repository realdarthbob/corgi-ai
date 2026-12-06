// Task 6.6 verification. Run from the repo root:
//   node openspec/changes/multi-document-jobs/checks/shared-removed.mjs
import { pathToFileURL } from 'node:url';

const m = await import(pathToFileURL(`${process.cwd()}/packages/shared/src/index.ts`).href);
const still = [
  'documentSubmissionResponseSchema',
  'jobOutcomeSchema',
  'jobResultSchema',
  'claimedJobSchema',
  'jobListResponseSchema'
].filter((n) => n in m);
if (still.length) {
  console.error('FAIL: still exported', still);
  process.exit(1);
}
console.log('ok: superseded shared schemas removed');
