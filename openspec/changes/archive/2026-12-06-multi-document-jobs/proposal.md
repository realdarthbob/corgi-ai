# Proposal: multi-document-jobs

## Why

A user who has a vet report, a vaccination card and a pedigree for the same corgi has to submit
them one request at a time today, each with its own note, and the console shows three unrelated
"jobs". The thing a user creates and follows is a batch of documents with shared context, while
the thing the agent processes is one document. The system conflates the two, so neither the API,
the console nor a conversation can work with "this upload, 2 of 3 done".

## What Changes

- A **job** becomes a user-created batch: an optional name, optional notes shared by every
  document, and 1 to 5 documents, each with an optional free-text hint. Creating a job is the
  only way to submit documents; one file is a job with one document.
- **BREAKING** `POST /api/v1/documents` is removed. `POST /api/v1/jobs` (multipart: one JSON
  `metadata` part plus ordered `file` parts) creates a job and returns `{ jobId, documentIds }`,
  the document ids in submission order.
- A submission with any invalid file (unsupported type, over 10 MB), more than 5 files, no file,
  or an overlong name, notes or hint is rejected whole with a client error that names the bad
  files; nothing is stored.
- The per-document processing unit is the **indexing job** (claim once, lease recovery, bounded
  retries, outcome, corgi link — behaviour unchanged). **BREAKING** its routes move from
  `/api/v1/jobs/*` to `/api/v1/indexing-jobs/*`. The claim's `notes` becomes the job notes merged
  with the document hint.
- A job's status is **derived on read** from its documents' indexing jobs: `processing`,
  `succeeded`, `partially_completed` or `failed`. `GET /api/v1/jobs` lists jobs newest first,
  paged and filterable by that status; `GET /api/v1/jobs/:id` returns the job with its documents,
  their hints and per-document processing state.
- **The agent processes a whole job from a conversation.** The chat message names the job
  (`CORGI_JOB_ID_KEY`, or `job id: <uuid>` in the text); the indexing branch reads the job and
  processes each document's indexing job in order, one at a time, and replies with one line per
  document. The shared graph state's `indexingResult` becomes `indexingResults`, one entry per
  document. The background poller is unchanged apart from names and URLs.
- **BREAKING (internal) full rename.** The batch takes the bare names in `packages/shared`
  (`jobStatusSchema`, `jobSchema`, `jobDetailSchema`, ...); the per-document unit takes
  `IndexingJob`-prefixed names (`indexingJobStatusSchema`, `claimedIndexingJobSchema`,
  `indexingJobResultSchema`, ...) in shared, API and agent.
- **BREAKING (database)** `apps/api/migrations/V001_initial_schema.sql` is edited in place to add
  the `jobs` table and `indexing_jobs.job_id` and `position`. There is no existing database to
  migrate; dev databases are recreated from V001.
- The submission limits (5 files, 10 MB, supported MIME types and extensions, text lengths) and
  MIME resolution move from `apps/api` into `packages/shared`, so the console and the API enforce
  the same values.
- The web console's Jobs pages show batches: list rows with name, derived status and an "x/N"
  count; a five-option filter; a detail page with the job's notes and a table of documents
  (status, outcome, corgi, attempts and retry hint per document, hint, reason). A **New job**
  sheet on the Jobs page creates a job. The console stays on its in-browser mock, which now
  keeps created jobs.
- `AGENTS.md`, `README.md` and the `corgi-architecture`, `corgi-api-route`, `corgi-conventions`,
  `corgi-agent-graph` and `corgi-testing` skills are updated to the new routes, names, layout and
  agent behaviour.

## Capabilities

### New Capabilities

None. Job submission and job progress belong to the existing `document-ingestion` capability.

### Modified Capabilities

- `document-ingestion`: submission becomes job submission (batch of 1–5 documents with shared
  notes and per-document hints, validated as a whole, answered with the job id and document
  ids); a job's status is derived from its documents; clients follow a job's progress; a
  conversation names a job and all its documents are processed.
- `web-console`: jobs list, filter, detail, and attempts/retry hint now describe batches and
  their document rows; new job creation; the mock data source accepts created jobs.
- `agent-contract`: the shared package publishes the job submission and job read contracts and
  the submission limits; the indexing outcome becomes a per-document list carrying indexing-job
  ids; the conversation names its job by the job id.
- `agent-server`: the indexing branch processes a submitted job, document by document, and
  reports each; a job that cannot be read does not fail the run.

## Out of scope

- Retrieval, search and question answering; the chat UI.
- A real HTTP client in the web console. The console keeps `MockJobsApi`; no request reaches the
  API or the agent from the browser in this change.
- Editing, renaming or deleting a job or one of its documents; adding documents to an existing
  job.
- Manual retry, cancelling a job or a document, and any change to the retry and lease rules.
- Processing a job's documents in parallel from a conversation, streaming per-document progress
  while the run is going, or changing the poller's per-document behaviour.
- Upload progress bars, resumable or chunked uploads, more than 5 files per job, larger files or
  new file types.
- Migrating existing data: there is no deployed database; nothing is back-filled and V001 is
  rewritten.
- Renaming the `documents.notes` column; the wire name is `hint` and the DAO maps it.
- Converting the existing factory-style DAOs and services to classes. Files that this change
  moves are moved as they are (design D7).
- The agent's Postgres thread persistence and the dev Docker Compose stack.

## Impact

- `packages/shared`: new submission limits and `MimeTypes`; the batch contract under bare `job*`
  names; the per-document contract under `indexingJob*` names; `documentSubmissionResponseSchema`
  removed; agent state `indexingResults: IndexingResult[]` with `jobId` and `indexingJobId`.
- `apps/api`: `V001_initial_schema.sql` edited; `dao/job.dao.ts` and `services/job.service.ts`
  (indexing) become `dao/indexing-job.dao.ts` and `services/indexing-job/`; new batch
  `dao/job.dao.ts` (`PgJobDao`), `services/job/` (`DefaultJobService`) and `routes/jobs.ts`;
  `routes/jobs.ts` (indexing) becomes `routes/indexing-jobs.ts`; `routes/documents.ts`,
  `services/document.service.ts` and `utils/mime.ts` deleted; claim merges notes.
- `apps/agent`: indexing-job names in the store client, pipeline and poller; store URLs; a new
  store call `getJob` (`GET /api/v1/jobs/:id`); the indexing subgraph processes a whole job;
  `indexingResults` state; graph and subgraph tests.
- `apps/web`: `modules/jobs` reshaped; `create()` on `JobsApi`; a New job sheet; a vendored shadcn
  `textarea`.
- Database: recreate the dev `corgi_api` database from the edited V001.
