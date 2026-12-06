// Task 7.1 verification (design D13). Run from the repo root:
//   node openspec/changes/multi-document-jobs/checks/shared-agent-state.mjs
import { pathToFileURL } from 'node:url';

const m = await import(pathToFileURL(`${process.cwd()}/packages/shared/src/index.ts`).href);
const problems = [];
const expect = (ok, message) => ok || problems.push(message);
const shape = m.corgiAgentStateSchema.shape;
expect('indexingResults' in shape, 'state has indexingResults');
expect(!('indexingResult' in shape), 'state no longer has indexingResult');
expect(m.CORGI_JOB_ID_KEY === 'jobId', 'CORGI_JOB_ID_KEY stays jobId');
const result = {
  jobId: 'j',
  indexingJobId: 'i',
  status: 'succeeded',
  outcome: 'accepted',
  corgiId: 'c'
};
expect(m.indexingResultSchema.safeParse(result).success, 'result with job and indexing-job ids');
expect(
  !m.indexingResultSchema.safeParse({ ...result, indexingJobId: undefined }).success,
  'result requires indexingJobId'
);
expect(
  !m.indexingResultSchema.safeParse({ ...result, jobId: undefined }).success,
  'result requires jobId'
);
expect(
  m.corgiAgentStateSchema.safeParse({ indexingResults: [result, result] }).success &&
    m.corgiAgentStateSchema.safeParse({ indexingResults: [] }).success &&
    m.corgiAgentStateSchema.safeParse({}).success,
  'indexingResults is an optional list'
);
if (problems.length) {
  console.error('FAIL:', problems);
  process.exit(1);
}
console.log('ok: shared agent state');
