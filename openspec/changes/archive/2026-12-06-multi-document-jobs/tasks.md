# Tasks

Every verification runs from the repository root with no credentials, database server or
network. Only task 4.2's `npx shadcn@4.24.1 add textarea` needs the network; its verification
does not.

Baseline: commit `54db6bc` with a clean working tree; `npm run check` exited 0 (api 71 tests,
agent 104, web 91). The scripts under `openspec/changes/multi-document-jobs/checks/` are part of
this change. Each was dry-run before handover: against the current tree they fail only because
the code they check does not exist yet, and against scratch implementations of design D2 and D3
(the shared contract at each stage, and the edited V001) they pass. Greps for removed names list
only names that no later task brings back, so every verification still passes after the tasks
that follow it.

Each task leaves `npm run check` green. Run it after every task in addition to the listed
verification. The order follows design D1 › Sequencing; D1–D13 are in `design.md`. Shared edits
go to the implementer named in D12.

## 1. Shared contract additions

- [x] 1.1 **[corgi-api-impl]** Add `packages/shared/src/files.ts` with `MAX_FILES_PER_JOB`,
      `MAX_FILE_BYTES`, `MAX_JOB_NAME_LENGTH`, `MAX_NOTE_LENGTH`, `SUPPORTED_MIME_TYPES` and
      `class MimeTypes` (`static resolve(filename, declared)`, `static isSupported(mimeType)`),
      moving the logic and the one critical comment of `apps/api/src/utils/mime.ts` verbatim (D2).
      Export them from `packages/shared/src/index.ts`. `apps/api` is not touched. No test file.
      Verify:

  ```bash
  npm run typecheck -w @corgi-ai/shared && npm run lint -w @corgi-ai/shared \
    && npx prettier --check packages/shared \
    && node openspec/changes/multi-document-jobs/checks/shared-limits.mjs \
    && npm run typecheck -w @corgi-ai/api && npm run typecheck -w @corgi-ai/agent \
    && npm run typecheck -w @corgi-ai/web
  ```

- [x] 1.2 **[corgi-api-impl]** Add the per-document names beside the old ones (D1):
      `indexingJobStatusSchema`, `indexingJobOutcomeSchema`, `indexingJobListResponseSchema`,
      `claimedIndexingJobSchema`, `indexingJobResultSchema` and the types `IndexingJobStatus`,
      `IndexingJobOutcome`, `IndexingJobListResponse`, `ClaimedIndexingJob`, `IndexingJobResult`,
      each with exactly the shape of its old counterpart; `indexingJobSchema` uses the new status
      and outcome schemas, and `agent.ts` imports `indexingJobOutcomeSchema`. Every old name
      stays exported unchanged until task 4.1. Verify:

  ```bash
  npm run typecheck -w @corgi-ai/shared && npm run lint -w @corgi-ai/shared \
    && npx prettier --check packages/shared \
    && node openspec/changes/multi-document-jobs/checks/shared-indexing-names.mjs \
    && npm run typecheck -w @corgi-ai/api && npm run typecheck -w @corgi-ai/agent \
    && npm run typecheck -w @corgi-ai/web
  ```

## 2. API: the per-document pipeline becomes "indexing job"

- [x] 2.1 **[corgi-api-impl]** Rename and move without behaviour change (D1, D7). `git mv`
      `src/dao/job.dao.ts` → `src/dao/indexing-job.dao.ts`, `src/services/job.service.ts` →
      `src/services/indexing-job/indexing-job.service.ts`, `src/routes/jobs.ts` →
      `src/routes/indexing-jobs.ts`, each with its `.test.ts`. Rename `JobDao` →
      `IndexingJobDao`, `createJobDao` → `createIndexingJobDao`, `JobTerminalState` →
      `IndexingJobTerminalState`, `JobFilter` → `IndexingJobFilter`, `JobService` →
      `IndexingJobService`, `createJobService` → `createIndexingJobService`, `JobServiceDeps`
      → `IndexingJobServiceDeps`, `jobRoutes` → `indexingJobRoutes`, `TransactionDaos.jobs` →
      `indexingJobs`, `ApiDeps.jobs` → `indexingJobs`; switch every import to the
      `indexingJob*` shared names; register the plugin at `/api/v1/indexing-jobs` and change only
      the URLs in its tests. Update `src/api.ts`, `src/index.ts`, `src/testing.ts`,
      `src/dao/transaction-runner.ts`, `src/db/schemas/indexing_jobs.ts` and the document
      service and its test. The service stays a factory (D7). Verify:

  ```bash
  test -f apps/api/src/dao/indexing-job.dao.ts && test -f apps/api/src/dao/indexing-job.dao.test.ts \
    && test -f apps/api/src/services/indexing-job/indexing-job.service.ts \
    && test -f apps/api/src/services/indexing-job/indexing-job.service.test.ts \
    && test -f apps/api/src/routes/indexing-jobs.ts && test -f apps/api/src/routes/indexing-jobs.test.ts \
    && test ! -e apps/api/src/services/job.service.ts && test ! -e apps/api/src/services/job.service.test.ts \
    && grep -q "prefix: '/api/v1/indexing-jobs'" apps/api/src/api.ts \
    && ! grep -rnE "api/v1/jobs/[^ ]*/(claim|result)" apps/api/src \
    && ! grep -rnwE "jobResultSchema|JobResult|claimedJobSchema|ClaimedJob|jobListResponseSchema|JobListResponse|jobOutcomeSchema|JobOutcome|createJobDao|createJobService|JobTerminalState|JobFilter" apps/api/src \
    && ! grep -nw "jobStatusSchema" apps/api/src/db/schemas/indexing_jobs.ts \
    && npm run typecheck -w @corgi-ai/api && npm run lint -w @corgi-ai/api \
    && npm test -w @corgi-ai/api && npx prettier --check apps/api
  ```

## 3. Agent: the per-document pipeline becomes "indexing job"

- [x] 3.1 **[corgi-agent-impl]** Rename without behaviour change (D1): switch to the
      `indexingJob*` shared names (`ClaimedIndexingJob`, `IndexingJobResult`,
      `indexingJobResultSchema`, `claimedIndexingJobSchema`, `indexingJobListResponseSchema`);
      `CorgiStore` methods `listPendingJobs` → `listPendingIndexingJobs`, `getJob` →
      `getIndexingJob`, `claimJob` → `claimIndexingJob`, `recordResult` →
      `recordIndexingJobResult`, with paths `/indexing-jobs?status=pending`,
      `/indexing-jobs/:id`, `/indexing-jobs/:id/claim`, `/indexing-jobs/:id/result`;
      `processJob` → `processIndexingJob`, `ProcessedJob` → `ProcessedIndexingJob`,
      `resultOfFinishedJob` → `resultOfFinishedIndexingJob`. Files:
      `src/indexing/store.ts`, `process-job.ts`, `poller.ts`, `testing.ts`, `src/server.ts`,
      `src/subgraphs/indexing/nodes.ts` and their tests. The subgraph still processes one
      indexing job (task 6.1 changes that). Verify:

  ```bash
  test "$(grep -c '/indexing-jobs' apps/agent/src/indexing/store.ts)" -ge 4 \
    && ! grep -nE "/jobs\?status|/jobs/[^'\`]*/(claim|result)" apps/agent/src/indexing/store.ts \
    && grep -q "api/v1/indexing-jobs/j1/claim" apps/agent/src/indexing/store.test.ts \
    && ! grep -rnwE "ClaimedJob|JobResult|jobResultSchema|claimedJobSchema|jobListResponseSchema|JobListResponse|listPendingJobs|claimJob|processJob|ProcessedJob|resultOfFinishedJob" apps/agent/src \
    && npm run typecheck -w @corgi-ai/agent && npm run lint -w @corgi-ai/agent \
    && npm test -w @corgi-ai/agent && npx prettier --check apps/agent
  ```

## 4. Web console (and the shared swap to batch names)

- [x] 4.1 **[corgi-web-impl]** One diff, because only the web reads the names it removes (D1,
      D12). In `packages/shared/src/corgi.ts` and `index.ts`: remove `jobOutcomeSchema`,
      `jobResultSchema`, `claimedJobSchema`, `jobListResponseSchema` (and `JobOutcome`,
      `JobResult`, `ClaimedJob`, `JobListResponse`) and the single-document `jobStatusSchema`,
      `jobListQuerySchema`, `jobPageResponseSchema`, `jobDocumentSchema`, `jobDetailSchema`; add
      the batch schemas under the bare names exactly as D2 (`jobStatusSchema`, `jobSchema`,
      `jobListQuerySchema`, `jobPageResponseSchema`, `jobDocumentSchema`, `jobDetailSchema`,
      `jobSubmissionMetadataSchema`, `jobSubmissionResponseSchema` and types).
      `documentSubmissionResponseSchema` stays until 5.6. Then reshape the web read side (D9,
      `specs/web-console` "Jobs list", "Jobs status filter", "Job detail", "Job attempts and
      retry hint"): `JobsApi.list/get`; `MockJobsApi` filters by the D4 status rules;
      `jobs-seed.ts` as batches covering all four statuses (one multi-document
      `partially_completed`, one unnamed); `test-fixtures.ts`; `types.ts`
      (`JobStatusFilter = JobStatus | 'all'`); `job-status-filter.tsx` (five options);
      `job-status-badge.tsx` (job and indexing-job statuses); `jobs-table.tsx`;
      `job-detail-page.tsx` with a new `components/job-documents-table.tsx`; delete
      `components/job-document-card.tsx`. Update `jobs-page.test.tsx`,
      `job-detail-page.test.tsx` and the job fixture in
      `modules/corgis/pages/corgi-detail-page.test.tsx`, covering every modified scenario plus a
      mock case for `partially_completed` and for failed-with-attempts-left as `processing`.
      Verify:

  ```bash
  node openspec/changes/multi-document-jobs/checks/shared-job-contract.mjs \
    && node openspec/changes/multi-document-jobs/checks/shared-indexing-names.mjs \
    && npm run typecheck -w @corgi-ai/shared && npm run lint -w @corgi-ai/shared \
    && npx prettier --check packages/shared \
    && npm run typecheck -w @corgi-ai/api && npm run typecheck -w @corgi-ai/agent \
    && test ! -e apps/web/src/modules/jobs/components/job-document-card.tsx \
    && test -f apps/web/src/modules/jobs/components/job-documents-table.tsx \
    && ! grep -rnwE --exclude-dir=node_modules --include='*.ts' --include='*.tsx' "jobOutcomeSchema|JobOutcome|jobResultSchema|JobResult|claimedJobSchema|ClaimedJob|jobListResponseSchema|JobListResponse" apps packages \
    && grep -q "partially_completed" apps/web/src/modules/jobs/components/job-status-filter.tsx \
    && grep -q "Untitled" apps/web/src/modules/jobs/components/jobs-table.tsx \
    && npm run typecheck -w @corgi-ai/web && npm run lint -w @corgi-ai/web \
    && npm test -w @corgi-ai/web && npm run build -w @corgi-ai/web \
    && npx prettier --check apps/web
  ```

- [x] 4.2 **[corgi-web-impl]** Job creation (D9, `specs/web-console` "Job creation", "Mock data
      source"). From `apps/web` run `npx shadcn@4.24.1 add textarea` (vendored, not edited;
      report any type fix). Add `NewJob` to `modules/jobs/types.ts`, `create(job, signal?)` to
      `JobsApi`, and to `MockJobsApi` a private mutable store whose `create` validates with
      `jobSubmissionMetadataSchema`, `MimeTypes` and the shared limits, stores a `processing` job
      with every document `pending` and 0 attempts, and returns `{ jobId, documentIds }` parsed
      through `jobSubmissionResponseSchema`. Add `modules/jobs/components/new-job-sheet.tsx` and a
      "New job" button on `JobsPage`. Tests (Testing Library, `fireEvent.change` on the labelled
      file input, no network): the form opens empty with submit disabled; two files with a hint on
      the second; removing a file keeps the other's hint; an unsupported and an oversized file
      are flagged on their rows and disable submit; a sixth file is refused with the limit
      message; a valid submit closes the sheet and shows the new job's detail with pending
      documents, and the list then shows it first as "0/N" processing; a rejecting fake keeps the
      entered values and shows a message without the rejection's text. Verify:

  ```bash
  test -f apps/web/src/components/ui/textarea.tsx \
    && test -f apps/web/src/modules/jobs/components/new-job-sheet.tsx \
    && grep -q "create(" apps/web/src/modules/jobs/api/jobs-api.ts \
    && grep -rq "MimeTypes" apps/web/src/modules/jobs \
    && grep -rq "MAX_FILES_PER_JOB" apps/web/src/modules/jobs \
    && grep -rq "documentIds" apps/web/src/modules/jobs/api \
    && ! grep -rnE "fetch\(" apps/web/src/modules/jobs \
    && npm run typecheck -w @corgi-ai/web && npm run lint -w @corgi-ai/web \
    && npm test -w @corgi-ai/web && npm run build -w @corgi-ai/web \
    && npx prettier --check apps/web
  ```

## 5. API: jobs

- [x] 5.1 **[corgi-api-impl]** Database first (D3). Edit `apps/api/migrations/V001_initial_schema.sql`
      in place: `jobs` table, `indexing_jobs.job_id uuid NOT NULL` and `position smallint NOT NULL`, the foreign key, the `(job_id, position)` unique index and the
      `jobs (created_at DESC, id DESC)` index. Add `src/db/schemas/jobs.ts` and the two columns to
      `src/db/schemas/indexing_jobs.ts`. Add `src/dao/job.dao.ts` with the `JobDao` interface and
      `class PgJobDao implements JobDao` holding `insert({ name, notes }): Promise<string>`
      only. Change `IndexingJobDao.insert(documentId)` to `insert({ documentId, jobId, position })`,
      add `jobs` to `TransactionDaos` / `daosOver`, and make the existing
      `services/document.service.ts` create a nameless job and its one indexing job at position 0
      in its existing transaction, so `POST /api/v1/documents` keeps working until 5.6. Update
      `document.service.test.ts` fakes. Recreate a local database from V001 only if you have one;
      verification does not need it. Verify:

  ```bash
  test "$(find apps/api/migrations -type f -name '*.sql' -exec basename {} \; | sort | tr '\n' ' ')" = "V001_initial_schema.sql " \
    && node openspec/changes/multi-document-jobs/checks/schema-jobs.mjs \
    && test -f apps/api/src/db/schemas/jobs.ts \
    && grep -q "job_id" apps/api/src/db/schemas/indexing_jobs.ts \
    && grep -q "class PgJobDao implements JobDao" apps/api/src/dao/job.dao.ts \
    && npm run typecheck -w @corgi-ai/api && npm run lint -w @corgi-ai/api \
    && npm test -w @corgi-ai/api && npx prettier --check apps/api
  ```

- [x] 5.2 **[corgi-api-impl]** Add the read side to `PgJobDao` (D4):
      `list({ status, page, pageSize, maxAttempts })` → `{ items: Job[]; total }` (shared CTE,
      separate count query, newest first, ties by id descending), `get(id, maxAttempts)` →
      `JobDetail | null` (documents in `position` order, `hint` from `documents.notes`, indexing
      state from `indexing_jobs`), and `notesForIndexingJob(indexingJobId)` →
      `{ jobNotes, hint } | null`. Every row is parsed through a hand-written row schema; `date`
      columns selected `::text`. Add `src/dao/job.dao.test.ts` over `createTestDatabase(t)`
      covering each derived status (failed-with-attempts-left → `processing`; rejected counted as
      succeeded), the filter and its `total`, the order with a `created_at` tie set explicitly, a
      page past the end still returning `total`, unknown id → `null`, documents in submission
      order with hints, and `notesForIndexingJob`. Verify:

  ```bash
  test -f apps/api/src/dao/job.dao.test.ts \
    && grep -q "partially_completed" apps/api/src/dao/job.dao.test.ts \
    && grep -q "notesForIndexingJob" apps/api/src/dao/job.dao.ts \
    && npm run typecheck -w @corgi-ai/api && npm run lint -w @corgi-ai/api \
    && npm test -w @corgi-ai/api && npx prettier --check apps/api
  ```

- [x] 5.3 **[corgi-api-impl]** Add `src/services/job/job.service.ts` with the `JobService`
      interface and `class DefaultJobService implements JobService` (D6): `submit`, `list`,
      `get`, its outcome union, validation with `MimeTypes` and the shared limits, all problems
      collected before returning, one `TransactionRunner.run` for the job, documents and indexing
      jobs, returning `{ jobId, documentIds }`. Not wired yet. Add `job.service.test.ts` against
      `fake<T>()` DAOs and a fake runner: one and five files stored at positions 0..n-1 with hints
      paired by index and `documentIds` in order; zero files, six files and more hints than files
      → `invalid_request`; an unsupported and an oversized file together → `invalid_files` naming
      both with the runner never called; Markdown declared `application/octet-stream` accepted;
      unknown id → `null`. Verify:

  ```bash
  test -f apps/api/src/services/job/job.service.ts \
    && test -f apps/api/src/services/job/job.service.test.ts \
    && grep -q "class DefaultJobService implements JobService" apps/api/src/services/job/job.service.ts \
    && ! grep -rnE "from '(fastify|@fastify/[^']*|@/db/[^']*)'" apps/api/src/services/job \
    && npm run typecheck -w @corgi-ai/api && npm run lint -w @corgi-ai/api \
    && npm test -w @corgi-ai/api && npx prettier --check apps/api
  ```

- [x] 5.4 **[corgi-api-impl]** Add `src/routes/jobs.ts` (`jobRoutes`: `POST /` multipart per D5
      with the critical comment on the `fileSize` quirk, `GET /` with `jobListQuerySchema`,
      `GET /:id`), register it at `/api/v1/jobs` in `src/api.ts` (`ApiDeps.jobs: JobService`),
      wire `new PgJobDao(...)` and `new DefaultJobService(...)` with `env.JOB_MAX_ATTEMPTS` in
      `src/index.ts`, and add them to `createTestServices` and `inertDeps` in `src/testing.ts`.
      Add `src/routes/jobs.test.ts` (`buildTestApp`, `multipartBody`, responses parsed through
      the shared schemas) covering every scenario of "Document submission", "Submission is
      validated as a whole" and "Clients can follow a job's progress": 201 with document ids in
      order; `metadata` after the files; 415 naming the file and the supported types; 413 naming
      the file; 415 + 413 together → 415 naming both; six files → 400; no file, bad JSON,
      overlong name/notes/hint, more hints than files → 400; after every rejection
      `GET /api/v1/jobs` still lists nothing; list with filter, order and `total`; detail with
      hints; 404 for an unknown or malformed id; a service failure is a generic 500 that leaks no
      connection string. Verify:

  ```bash
  test -f apps/api/src/routes/jobs.ts && test -f apps/api/src/routes/jobs.test.ts \
    && grep -q "prefix: '/api/v1/jobs'" apps/api/src/api.ts \
    && grep -q "prefix: '/api/v1/indexing-jobs'" apps/api/src/api.ts \
    && grep -q "FilesLimitError" apps/api/src/routes/jobs.ts \
    && grep -q "throwFileSizeLimit: false" apps/api/src/routes/jobs.ts \
    && grep -q "new DefaultJobService" apps/api/src/index.ts \
    && npm run typecheck -w @corgi-ai/api && npm run lint -w @corgi-ai/api \
    && npm test -w @corgi-ai/api && npx prettier --check apps/api
  ```

- [x] 5.5 **[corgi-api-impl]** Claim merges the job's notes with the document's hint (D8): give
      `createIndexingJobService` a `jobs: Pick<JobDao, 'notesForIndexingJob'>` dependency (wired
      in `src/index.ts` and `src/testing.ts`) and build `ClaimedIndexingJob.notes` from the
      non-empty values of `[jobNotes, hint]` joined by a blank line, else `null`. Add cases to
      `indexing-job.service.test.ts` (notes only, hint only, both, neither) and one to
      `src/routes/indexing-jobs.test.ts` (a job submitted through `POST /api/v1/jobs` with notes
      and a hint is claimed with both). Verify:

  ```bash
  grep -q "notesForIndexingJob" apps/api/src/services/indexing-job/indexing-job.service.ts \
    && grep -q "notesForIndexingJob" apps/api/src/services/indexing-job/indexing-job.service.test.ts \
    && npm run typecheck -w @corgi-ai/api && npm run lint -w @corgi-ai/api \
    && npm test -w @corgi-ai/api && npx prettier --check apps/api
  ```

- [x] 5.6 **[corgi-api-impl]** Remove the old submission path: delete `src/routes/documents.ts`,
      `src/routes/documents.test.ts`, `src/services/document.service.ts`,
      `src/services/document.service.test.ts` and `src/utils/mime.ts`; drop `documents` from
      `ApiDeps`, `src/index.ts`, `createTestServices` and `inertDeps`; remove
      `documentSubmissionResponseSchema` and `DocumentSubmissionResponse` from
      `packages/shared`. Rewrite `seedSubmission` in `src/testing.ts` to submit through
      `services.jobs.submit` with the given text and the note as the first hint, returning
      `{ jobId, documentId, indexingJobId }`, and update its callers in
      `routes/indexing-jobs.test.ts` to use `indexingJobId` where they used the old `jobId`.
      Verify:

  ```bash
  test ! -e apps/api/src/routes/documents.ts && test ! -e apps/api/src/routes/documents.test.ts \
    && test ! -e apps/api/src/services/document.service.ts \
    && test ! -e apps/api/src/services/document.service.test.ts \
    && test ! -e apps/api/src/utils/mime.ts \
    && ! grep -rnE "api/v1/documents|DocumentService|createDocumentService|utils/mime|MAX_FILE_BYTES =" apps/api/src \
    && ! grep -rnwE --exclude-dir=node_modules --include='*.ts' --include='*.tsx' "documentSubmissionResponseSchema|DocumentSubmissionResponse" apps packages \
    && node openspec/changes/multi-document-jobs/checks/shared-removed.mjs \
    && npm run typecheck && npm run lint -w @corgi-ai/shared && npx prettier --check packages/shared \
    && npm run lint -w @corgi-ai/api && npm test -w @corgi-ai/api && npx prettier --check apps/api
  ```

## 6. Agent: a conversation stores a whole job

- [x] 6.1 **[corgi-agent-impl]** Implement D13 and the agent-server deltas. In
      `packages/shared/src/agent.ts`: `indexingResultSchema` gains `indexingJobId` (the id it
      used to call `jobId`) and `jobId` (the batch); `corgiAgentStateSchema.indexingResult`
      becomes `indexingResults: z.array(indexingResultSchema).optional()` (a plain field, not a
      `ReducedValue`); the comment on `CORGI_JOB_ID_KEY` says it carries the job id. In
      `apps/agent`: `CorgiStore.getJob(jobId)` (`GET /api/v1/jobs/:id`, `jobDetailSchema`) in
      `src/indexing/store.ts` and the fake in `src/indexing/testing.ts`; the subgraph state in
      `src/subgraphs/indexing/state.ts`; in `nodes.ts` a `processSubmittedJob` node that reads
      the job and runs `processIndexingJob` + `settle` for each document in position order,
      sequentially, one reply line per document (`<filename>: ...`), `indexingResults` with
      `jobId` and `indexingJobId`; `noDocument` writes `indexingResults: []`; `INDEXING_REPLY`
      in `src/constants.ts` reworded for jobs plus `JOB_UNREADABLE`. The poller is not changed.
      Tests: `src/indexing/store.test.ts` (`getJob` URL, parse, 404 → `not_found`); in
      `src/subgraphs/indexing/indexing.test.ts` every scenario of the modified agent-server
      requirements — a three-document job all stored with lines in order, one rejected, one
      failing while the others are stored, one held by the poller reported in progress, one
      already finished reported from its outcome, a recorded failure claimed once more, unknown
      job, no job id, job read failure (`indexingResults: []`, nothing stored), documents
      processed one at a time (a fake store that records claim order and overlap), and a second
      run replacing the first run's `indexingResults`; `src/graph.test.ts` field set updated.
      Verify:

  ```bash
  node openspec/changes/multi-document-jobs/checks/shared-agent-state.mjs \
    && grep -q "jobDetailSchema" apps/agent/src/indexing/store.ts \
    && grep -q "getJob" apps/agent/src/indexing/store.test.ts \
    && grep -q "processSubmittedJob" apps/agent/src/subgraphs/indexing/nodes.ts \
    && ! grep -rnw "indexingResult" apps/agent/src packages/shared/src \
    && git diff --quiet 54db6bc -- apps/agent/src/indexing/chunk.ts apps/agent/src/indexing/embedder.ts apps/agent/src/prompts \
    && npm run typecheck -w @corgi-ai/shared && npm run lint -w @corgi-ai/shared \
    && npx prettier --check packages/shared \
    && npm run typecheck -w @corgi-ai/web \
    && npm run typecheck -w @corgi-ai/agent && npm run lint -w @corgi-ai/agent \
    && npm test -w @corgi-ai/agent && npx prettier --check apps/agent
  ```

## 7. Documentation

- [x] 7.1 **[documentation]** `AGENTS.md` and `README.md`. AGENTS.md › Project › Status: the
      API's built list becomes "jobs (batches of up to five documents), documents, indexing jobs,
      corgis, pgvector chunks"; the agent's says its indexing branch stores a whole job named in
      the conversation; the console's becomes "the Jobs list, detail and New job form for
      multi-document jobs and the Corgis list and detail (all console data is mocked until the
      endpoints exist)". README.md: the Status line mirrors it (the phrase "multi-document jobs"
      in both); the API table replaces the `POST /api/v1/documents` row and the four
      `/api/v1/jobs...` pipeline rows with `POST /api/v1/jobs`, `GET /api/v1/jobs`,
      `GET /api/v1/jobs/:id` and the four `/api/v1/indexing-jobs...` rows; the paragraph after it
      describes the multipart format (`metadata` JSON + up to five `file` parts), the
      `{ jobId, documentIds }` response, whole-submission rejection (415 over 413, both naming
      files; 400 otherwise) and derived statuses (`processing`, `succeeded`,
      `partially_completed`, `failed`); the architecture paragraph says a chat run reads the
      **job** named in the latest message and processes its documents' indexing jobs in order,
      replying per document, while the poller processes indexing jobs; the roadmap line
      "Document upload endpoint and indexing job lifecycle" becomes "Multi-document job
      submission and indexing job lifecycle". Wherever README tells the reader to apply
      migrations, it names only `V001_initial_schema.sql`. Verify:

  ```bash
  grep -q "multi-document jobs" AGENTS.md && grep -q "multi-document jobs" README.md \
    && grep -qF '`/api/v1/indexing-jobs/:id/claim`' README.md \
    && grep -qF 'partially_completed' README.md && grep -qF 'documentIds' README.md \
    && ! grep -n -i -F -e "api/v1/documents" -e "/api/v1/jobs/:id/claim" -e "/api/v1/jobs/:id/result" -e "/api/v1/jobs?status=pending" -e "{ documentId, jobId }" -e "V002" AGENTS.md README.md \
    && npx prettier --check AGENTS.md README.md
  ```

- [x] 7.2 **[documentation]** Skills under `.agents/skills/` (edit there; `.claude/skills` and
      `.cursor/skills` are symlinks).
      `corgi-architecture` — system diagram `HTTP /api/v1/jobs/*` → `HTTP GET /api/v1/jobs/:id`
      and `HTTP /api/v1/indexing-jobs/*`; `packages/shared` described as "Zod contract plus the
      submission limits and `MimeTypes` both apps enforce"; Agent section: `processIndexingJob`
      is the one pipeline, reached from the chat branch once per document of a named job and from
      the poller per indexing job; Repo layout `utils/` → `names.ts, errors.ts` and
      `indexing/` lists `processIndexingJob`; a second DAO exception beside the atomic-SQL one:
      "a value a list filters and pages by (the derived job status) is computed in the DAO's SQL;
      the service supplies its inputs (`maxAttempts`)"; Known drift still lists the factory-style
      DAOs and services and notes `services/indexing-job/` is a moved factory.
      `corgi-api-route` — the step 1–4 example moves from `documents` / `DocumentService` /
      `/api/v1/documents` to the real `corgis` resource (`CorgiService`, `/api/v1/corgis`) with the
      same structure; the utils list drops `mime.ts`; the services tree shows `job/job.service.ts`
      and `indexing-job/indexing-job.service.ts`; the `PgJobDao` example selects from `jobs`;
      "Multipart uploads" says limits come from `@corgi-ai/shared` and records the
      `throwFileSizeLimit: false` plus `fileSize: MAX_FILE_BYTES + 1` pattern and
      `FilesLimitError` (D5); the claim and terminal-write rules name `IndexingJobService`; the
      same DAO exception as above; `seedSubmission` "arranges a stored job with one document and
      its indexing job".
      `corgi-conventions` — `ApiDeps` lists `JobService`, `IndexingJobService` and
      `CorgiService`.
      `corgi-agent-graph` — `CorgiStore` methods (`getJob`, `listPendingIndexingJobs`,
      `getIndexingJob`, `claimIndexingJob`, `recordIndexingJobResult`) over `/api/v1/jobs/:id` and
      `/api/v1/indexing-jobs`; `processIndexingJob` as the single pipeline; the indexing branch
      processes a named job's documents one at a time; `indexingResults` is a plain list field
      (last value wins), not a `ReducedValue`, so each run replaces it.
      `corgi-testing` — the example test name uses `/api/v1/indexing-jobs/:id/claim`; the agent
      row says `processIndexingJob`.
      Verify (the sweep covers the whole instruction surface, including what 7.1 wrote):

  ```bash
  ! grep -rn -i -F -e "api/v1/documents" -e "/api/v1/jobs/*" -e "/api/v1/jobs/:id/claim" -e "/api/v1/jobs/:id/result" -e "/api/v1/jobs?status=pending" -e "over the API's \`/api/v1/jobs\`" -e "DocumentService" -e "document.service" -e "documents.ts" -e "mime.ts" -e "documentSubmissionResponse" -e "owned by the document service" -e "JobDocumentCard" -e "job-document-card" -e "files: 1" -e "createDocumentService" -e "{ documentId, jobId }" -e "V002" -e "\`JobService.recordResult\`" AGENTS.md README.md .agents/skills/corgi-architecture .agents/skills/corgi-conventions .agents/skills/corgi-api-route .agents/skills/corgi-agent-graph .agents/skills/corgi-testing .agents/skills/corgi-self-correction .claude/agents openspec/config.yaml \
    && ! grep -rnwE "jobResultSchema|JobResult|claimedJobSchema|ClaimedJob|jobListResponseSchema|JobListResponse|jobOutcomeSchema|JobOutcome|createJobDao|createJobService|listPendingJobs|claimJob|processJob|ProcessedJob|indexingResult" AGENTS.md README.md .agents/skills/corgi-architecture .agents/skills/corgi-conventions .agents/skills/corgi-api-route .agents/skills/corgi-agent-graph .agents/skills/corgi-testing .agents/skills/corgi-self-correction .claude/agents openspec/config.yaml \
    && grep -qF "/api/v1/indexing-jobs" .agents/skills/corgi-architecture/SKILL.md \
    && grep -qF "/api/v1/indexing-jobs" .agents/skills/corgi-agent-graph/SKILL.md \
    && grep -qF "indexingResults" .agents/skills/corgi-agent-graph/SKILL.md \
    && grep -qi "derived" .agents/skills/corgi-architecture/SKILL.md \
    && grep -qF "throwFileSizeLimit" .agents/skills/corgi-api-route/SKILL.md \
    && grep -qF "MimeTypes" .agents/skills/corgi-architecture/SKILL.md \
    && grep -qF "IndexingJobService" .agents/skills/corgi-conventions/SKILL.md
  ```

## 8. Integration check

- [x] 8.1 **[planning]** Run the full gate and every check of this change after all tasks are
      ticked. Verify:

  ```bash
  npm run check \
    && node openspec/changes/multi-document-jobs/checks/shared-limits.mjs \
    && node openspec/changes/multi-document-jobs/checks/shared-indexing-names.mjs \
    && node openspec/changes/multi-document-jobs/checks/shared-job-contract.mjs \
    && node openspec/changes/multi-document-jobs/checks/shared-removed.mjs \
    && node openspec/changes/multi-document-jobs/checks/shared-agent-state.mjs \
    && node openspec/changes/multi-document-jobs/checks/schema-jobs.mjs \
    && openspec validate multi-document-jobs --strict
  ```

## Workflow follow-up

- Recreate the dev `corgi_api` database from the edited `V001_initial_schema.sql` (design ›
  Migration Plan).
- Archive the change after review; archiving merges the deltas into `openspec/specs/`.
