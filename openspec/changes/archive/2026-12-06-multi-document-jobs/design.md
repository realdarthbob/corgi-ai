# Design

## Context

See `proposal.md` for why. The current state that shapes the approach (read from the code at
`54db6bc`, not assumed):

- `apps/api/src/routes/documents.ts` registers `@fastify/multipart` with
  `limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 5 }`, reads one `file` part and an
  optional `notes` field, and calls `createDocumentService(...).submit`, which resolves the type
  with `utils/mime.ts`, checks `MAX_FILE_BYTES` (owned by `services/document.service.ts`) and
  inserts the document and its indexing job in one `TransactionRunner.run`. A file over the limit
  is a 413 today only because `toBuffer()` throws `RequestFileTooLargeError` and
  `useSafeErrorHandler` passes 4xx messages through.
- `apps/api/src/routes/jobs.ts` is the **indexing pipeline**: `GET /` (`status` default
  `pending`, `limit` ≤ 100, returns a bare array, `pending` means "claimable"), `GET /:id`,
  `POST /:id/claim`, `POST /:id/result`, backed by `dao/job.dao.ts` (`createJobDao`) and
  `services/job.service.ts` (`createJobService`). The agent's `createHttpCorgiStore` calls all
  four, including `GET /:id` (`getJob`, used by the indexing node for "already processed").
- The API's DAOs, services and runner are `createX()` factories and `services/` is flat — known
  drift in `corgi-architecture`.
- `packages/shared/src/corgi.ts` holds the pipeline schemas used by api and agent
  (`jobStatusSchema`, `jobOutcomeSchema`, `indexingJobSchema`, `jobListResponseSchema`,
  `claimedJobSchema`, `jobResultSchema`), console read schemas used only by `apps/web`
  (`jobListQuerySchema`, `jobPageResponseSchema`, `jobDocumentSchema`, `jobDetailSchema`) and
  `documentSubmissionResponseSchema`, used only by `apps/api`. `packages/shared/src/agent.ts`
  imports `jobOutcomeSchema` for `indexingResultSchema` (`{ jobId, status, outcome?, corgiId?,
reason? }`) and puts one `indexingResult` in `corgiAgentStateSchema`.
- The agent's indexing subgraph (`subgraphs/indexing/`) finds one id in the latest human message
  (`CORGI_JOB_ID_KEY` in `additional_kwargs`, or `job id: <uuid>` in the text), runs
  `processJob` on it, and `settle` / `afterRefusedClaim` turn a refused claim into "in progress",
  "unknown", the recorded outcome, or one more claim for a recorded failure. The poller lists
  claimable jobs and calls `processJob` per id, skipping ones younger than the grace period.
- `apps/web/src/modules/jobs` reads through `JobsApi` (`list`, `get`), implemented by
  `MockJobsApi(seed, latencyMs)`; `corgi-detail-page.test.tsx` also builds a `JobDetail`.
  `components/ui/` has no `textarea`.
- There is no deployed database and no compatibility to keep (user decision).
- Baseline at planning time: `npm run check` exit 0 (api 104 tests, agent 71, web 91).

## Goals / Non-Goals

**Goals:**

- One submission path that stores a whole job or nothing.
- The per-document pipeline (claim, lease, retry, result) unchanged in behaviour; it moves URL and
  takes `IndexingJob` names.
- A conversation that names a job processes every document of it.
- One source for the submission limits and type rules, imported by web and api.
- Every task leaves `npm run check` green despite a rename that crosses all workspaces.

**Non-Goals:**

- No stored job status, no trigger or background job that rolls status up.
- No parallel processing of a job's documents inside a run.
- No conversion of existing API factories to classes (files are moved as they are, D7).

## Architecture

### Containers (C4 level 2)

```mermaid
C4Container
  title Container diagram - Corgi AI after multi-document-jobs

  Person(operator, "Operator", "Creates jobs, follows ingestion, asks the agent to store a job")

  System_Boundary(corgi, "Corgi AI") {
    Container(web, "Web console", "React 19, Vite", "Jobs list, job detail, New job sheet (mock data)")
    Container(api, "API", "Fastify 5", "Jobs (batches), indexing jobs, corgis")
    Container(agent, "Agent", "LangGraph", "Intent router, job-level indexing branch, poller")
    ContainerDb(apiDb, "corgi_api", "PostgreSQL + pgvector", "jobs, documents, indexing_jobs, corgis, chunks")
  }

  Container_Ext(shared, "@corgi-ai/shared", "Zod", "Contract, submission limits, MimeTypes, agent state")

  Rel(operator, web, "Uses", "HTTPS")
  Rel(web, shared, "Validates files and parses mock data with")
  Rel(api, shared, "Validates submissions with")
  Rel(agent, api, "Reads a named job", "HTTP GET /api/v1/jobs/:id")
  Rel(agent, api, "Lists, claims, records results", "HTTP /api/v1/indexing-jobs/*")
  Rel(api, apiDb, "Reads and writes", "SQL")

  UpdateLayoutConfig($c4ShapeInRow="3", $c4BoundaryInRow="1")
```

The web console still makes no request to the API (D10). Clients that create jobs (curl, a
future web client) call `POST /api/v1/jobs`, then name the job in a conversation.

### Components of `apps/api` touched by this change (C4 level 3)

```mermaid
C4Component
  title Component diagram - apps/api jobs and indexing jobs

  ContainerDb(db, "corgi_api", "PostgreSQL")
  Container_Ext(shared, "@corgi-ai/shared", "Zod", "Limits, MimeTypes, job schemas")

  Container_Boundary(api, "apps/api") {
    Component(jobsRoute, "routes/jobs.ts", "Fastify plugin", "POST / multipart, GET /, GET /:id")
    Component(ixRoute, "routes/indexing-jobs.ts", "Fastify plugin", "GET /, GET /:id, POST /:id/claim, POST /:id/result")
    Component(jobSvc, "services/job/", "DefaultJobService", "Validates a submission, creates a job, lists and reads jobs")
    Component(ixSvc, "services/indexing-job/", "createIndexingJobService", "Claim (merges notes), result, list claimable")
    Component(jobDao, "dao/job.dao.ts", "PgJobDao", "jobs table; derived status query; notes for a claim")
    Component(docDao, "dao/document.dao.ts", "createDocumentDao", "documents")
    Component(ixDao, "dao/indexing-job.dao.ts", "createIndexingJobDao", "indexing_jobs")
    Component(tx, "dao/transaction-runner.ts", "TransactionRunner", "BEGIN/COMMIT over daosOver(client)")
  }

  Rel(jobsRoute, jobSvc, "submit / list / get")
  Rel(ixRoute, ixSvc, "list / get / claim / recordResult")
  Rel(jobSvc, tx, "run(insert job, documents, indexing jobs)")
  Rel(jobSvc, jobDao, "list / get")
  Rel(ixSvc, jobDao, "notesForIndexingJob")
  Rel(ixSvc, ixDao, "claim, finish")
  Rel(tx, jobDao, "builds")
  Rel(tx, docDao, "builds")
  Rel(tx, ixDao, "builds")
  Rel(jobDao, db, "SQL")
  Rel(docDao, db, "SQL")
  Rel(ixDao, db, "SQL")
  Rel(jobSvc, shared, "MimeTypes, limits, metadata schema")
```

### Job submission (dynamic)

```mermaid
C4Dynamic
  title Dynamic diagram - POST /api/v1/jobs

  Person(client, "Client")
  Component(route, "routes/jobs.ts", "Fastify")
  Component(svc, "DefaultJobService", "Service")
  Component(tx, "TransactionRunner", "DAO tier")
  ContainerDb(db, "corgi_api", "PostgreSQL")

  Rel(client, route, "1. multipart: metadata + file parts")
  Rel(route, svc, "2. submit({ metadata, files[] }) after draining every part")
  Rel(svc, svc, "3. validate every file and text; any problem -> outcome, nothing stored")
  Rel(svc, tx, "4. run(): insert job, then per file a document and an indexing job at its position")
  Rel(tx, db, "5. one transaction")
  Rel(route, client, "6. 201 { jobId, documentIds } or 4xx naming the bad files")
```

### Conversation stores a job (dynamic)

```mermaid
C4Dynamic
  title Dynamic diagram - indexing branch for a named job

  Person(user, "User")
  Component(branch, "subgraphs/indexing", "LangGraph subgraph", "resolveJob -> processSubmittedJob node")
  Component(store, "CorgiStore", "HTTP client", "getJob, claimIndexingJob, recordIndexingJobResult")
  Container(api, "API", "Fastify")

  Rel(user, branch, "1. message carrying jobId")
  Rel(branch, store, "2. getJob(jobId)")
  Rel(store, api, "3. GET /api/v1/jobs/:id", "jobDetailSchema")
  Rel(branch, store, "4. per document in position order: processIndexingJob(indexingJobId) + settle")
  Rel(store, api, "5. POST /api/v1/indexing-jobs/:id/claim, /result")
  Rel(branch, user, "6. one line per document; indexingResults replaced")
```

## Decisions

### D1. Vocabulary and the full rename

"Job" means the batch everywhere; the per-document unit is the "indexing job" everywhere. The
batch takes the bare names, and every name that meant the per-document unit gains `IndexingJob`:

| Layer  | Batch (job)                                                                                                                                                                                                                                      | Per document (indexing job)                                                                                                                                                                                                                                                                                                          |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| shared | `jobStatusSchema` (`processing`, `succeeded`, `partially_completed`, `failed`), `jobSchema`, `jobListQuerySchema`, `jobPageResponseSchema`, `jobDocumentSchema`, `jobDetailSchema`, `jobSubmissionMetadataSchema`, `jobSubmissionResponseSchema` | `indexingJobStatusSchema`, `indexingJobOutcomeSchema`, `indexingJobSchema`, `indexingJobListResponseSchema`, `claimedIndexingJobSchema`, `indexingJobResultSchema` (types `IndexingJobStatus`, `IndexingJobOutcome`, `IndexingJob`, `IndexingJobListResponse`, `ClaimedIndexingJob`, `IndexingJobResult`)                            |
| api    | `jobs` table, `db/schemas/jobs.ts`, `dao/job.dao.ts` (`JobDao`, `PgJobDao`), `services/job/job.service.ts` (`JobService`, `DefaultJobService`), `routes/jobs.ts` (`jobRoutes`), `ApiDeps.jobs`                                                   | `indexing_jobs` table, `dao/indexing-job.dao.ts` (`IndexingJobDao`, `createIndexingJobDao`, `IndexingJobTerminalState`), `services/indexing-job/indexing-job.service.ts` (`IndexingJobService`, `createIndexingJobService`), `routes/indexing-jobs.ts` (`indexingJobRoutes`), `ApiDeps.indexingJobs`, `TransactionDaos.indexingJobs` |
| agent  | `CorgiStore.getJob` (new), subgraph state `jobId`, `CORGI_JOB_ID_KEY` (value `'jobId'`, now the batch)                                                                                                                                           | `CorgiStore.listPendingIndexingJobs`, `getIndexingJob`, `claimIndexingJob`, `recordIndexingJobResult`; `processIndexingJob`, `ProcessedIndexingJob`, `resultOfFinishedIndexingJob`; poller option `process(indexingJobId)`                                                                                                           |
| web    | `JobsApi`, `MockJobsApi`, `JobsPage`, ... typed with the bare `Job*` contract                                                                                                                                                                    | document rows typed with `IndexingJobStatus` / `IndexingJobOutcome`                                                                                                                                                                                                                                                                  |

`ClaimedIndexingJob.jobId` keeps its field name and meaning (the indexing job's id) because the
claim body is what the pipeline already parses; the type's name now says which job it is. The
`indexing_jobs` table name is unchanged.

**Sequencing.** Bare batch names are occupied by single-document schemas until the web stops
using them, and the API's batch work needs the batch names. The order that stays green is:
(1) shared adds the `indexingJob*` names beside the old ones; (2) the API, then (3) the agent,
switch to them, and the API moves the pipeline to `/api/v1/indexing-jobs`; (4) one web task
removes the old pipeline and console names from shared, adds the batch schemas under the bare
names and reshapes the web read side in the same diff; (5) web job creation; (6) the API batch:
schema, DAO, service, routes, notes merge, and removal of the old submission path; (7) the agent's
job-level branch and the new state; (8) documentation. Every step was checked against the
consumers listed in Context: after (2)–(3) nothing outside `apps/web` reads the old names, so (4)
can remove them.

### D2. Shared contract (`packages/shared`)

`packages/shared/src/files.ts` (new):

- `MAX_FILES_PER_JOB = 5`, `MAX_FILE_BYTES = 10 * 1024 * 1024`, `MAX_JOB_NAME_LENGTH = 200`,
  `MAX_NOTE_LENGTH = 10_000` (job notes and each hint), `SUPPORTED_MIME_TYPES` (the seven types
  in today's `utils/mime.ts`).
- `class MimeTypes` with `static resolve(filename, declared): string` and
  `static isSupported(mimeType): boolean` — today's `resolveMimeType` / `isSupportedMimeType`
  moved verbatim, including its extension table and its critical comment about
  `application/octet-stream` (also true of browsers, which give `.md` an empty `File.type`).

Batch schemas in `packages/shared/src/corgi.ts` (task 4.1):

```ts
jobStatusSchema = z.enum(['processing', 'succeeded', 'partially_completed', 'failed']);
// optionalText(max): trimmed string up to max; '' or missing becomes null
jobSubmissionMetadataSchema = z.object({
  name: optionalText(MAX_JOB_NAME_LENGTH), notes: optionalText(MAX_NOTE_LENGTH),
  hints: z.array(optionalText(MAX_NOTE_LENGTH)).max(MAX_FILES_PER_JOB).default([])
});
jobSubmissionResponseSchema = z.object({ jobId, documentIds: z.array(id).min(1).max(MAX_FILES_PER_JOB) });
jobSchema = z.object({ id, name: nullable, notes: nullable, status: jobStatusSchema,
  documentCount: int >= 1, succeededCount: int >= 0, createdAt, updatedAt });
jobListQuerySchema = pageQuerySchema.extend({ status: jobStatusSchema.optional() });
jobPageResponseSchema = pageMetaSchema.extend({ items: z.array(jobSchema) });
jobDocumentSchema = z.object({
  documentId, indexingJobId, filename, mimeType, byteSize, hint: nullable,
  title, documentKind, documentDate, submittedAt,
  status: indexingJobStatusSchema, outcome: indexingJobOutcomeSchema.nullable(), reason, corgiId, attempts
});
jobDetailSchema = jobSchema.extend({ maxAttempts: positive int,
  documents: z.array(jobDocumentSchema).min(1).max(MAX_FILES_PER_JOB) });
```

Agent state in `packages/shared/src/agent.ts` (task 6.1, D13):

```ts
indexingResultSchema = z.object({
  jobId,
  indexingJobId,
  status: z.enum(['succeeded', 'failed']),
  outcome: indexingJobOutcomeSchema.optional(),
  corgiId: optional,
  reason: optional
});
corgiAgentStateSchema = z.object({
  intent: corgiIntentSchema.optional(),
  indexingResults: z.array(indexingResultSchema).optional()
});
```

The exact Zod spelling is the implementer's; the field names and constraints are the contract the
specs, tests and `checks/*.mjs` rely on (a scratch implementation of exactly this passes every
shared check). A hint is `hint` on the wire and stored in the existing `documents.notes` column,
which keeps its name; the DAO maps it.

The shared package's role grows from "Zod schemas and types" to "the contract plus the submission
rules both sides enforce", a documented architecture change (task 7.2).

### D3. Database: `V001_initial_schema.sql` edited in place

There is no database to keep, so the schema is written as if jobs had always existed:

```sql
CREATE TABLE jobs (id uuid PK DEFAULT gen_random_uuid(), name text, notes text,
                   created_at timestamptz DEFAULT now() NOT NULL,
                   updated_at timestamptz DEFAULT now() NOT NULL);
-- in CREATE TABLE indexing_jobs, after id:
  job_id uuid NOT NULL,
  position smallint NOT NULL,
ALTER TABLE indexing_jobs ADD CONSTRAINT indexing_jobs_job_id_jobs_id_fk FOREIGN KEY (job_id) REFERENCES jobs(id) ...;
CREATE UNIQUE INDEX indexing_jobs_job_position_key ON indexing_jobs (job_id, position);
CREATE INDEX jobs_created_at_id_idx ON jobs (created_at DESC, id DESC);
```

- This breaks the "a committed migration is immutable" rule in `corgi-architecture` and the
  `api-database` spec's scenario "Migrating an up-to-date database", deliberately and once, by the
  user's decision; nothing has been applied anywhere that must be preserved. Documentation does
  not change the rule.
- `position` keeps submission order: documents inserted in one transaction share `now()`, so
  `submitted_at` cannot order them. `position` is a non-reserved keyword and works unquoted.
- `jobs.updated_at` is written once (jobs are not editable). The `updatedAt` clients see is
  `greatest(jobs.updated_at, max(indexing_jobs.updated_at))`.
- **Prototyped**: the edited V001 was applied to PGlite (0.4.x, vector extension) by
  `checks/schema-jobs.mjs`, which checks the columns, `NOT NULL`, the foreign key, the position
  uniqueness and the D4 status query.

### D4. Derived status lives in the `JobDao` query (documented exception)

Filtering and paging by a derived value needs the value in SQL, or `total` and page contents are
wrong. `PgJobDao.list({ status, page, pageSize, maxAttempts })` uses one CTE, shared by its count
query and its page query, and `get(id, maxAttempts)` uses the same CTE for the header:

```sql
WITH counted AS (
  SELECT j.id, j.name, j.notes, j.created_at,
         greatest(j.updated_at, max(ij.updated_at)) AS updated_at,
         count(*)::int AS document_count,
         count(*) FILTER (WHERE ij.status = 'succeeded')::int AS succeeded_count,
         count(*) FILTER (WHERE ij.status = 'failed' AND ij.attempts >= $1)::int AS exhausted_count
  FROM jobs j JOIN indexing_jobs ij ON ij.job_id = j.id GROUP BY j.id
), derived AS (
  SELECT *, CASE
    WHEN succeeded_count + exhausted_count < document_count THEN 'processing'
    WHEN exhausted_count = 0 THEN 'succeeded'
    WHEN succeeded_count = 0 THEN 'failed'
    ELSE 'partially_completed' END AS status
  FROM counted)
```

The page is `... WHERE ($2::text IS NULL OR status = $2) ORDER BY created_at DESC, id DESC
LIMIT $3 OFFSET $4`; the total is a separate `count(*)` over the same filter (a window
`count(*) OVER ()` returns nothing for a page past the end). Prototyped on PGlite: a job with one
succeeded and one failed-at-1-of-3 document is `processing`; at 3 of 3 it is
`partially_completed`; all-exhausted is `failed`; all-succeeded is `succeeded`.

`maxAttempts` comes from `JOB_MAX_ATTEMPTS` through the service, as the claim's cap does. A
`processing` document whose lease expired at the cap counts as unfinished until the next poll
marks it failed (existing `failExhaustedLeases` behaviour).

This is a rule in a DAO, which `corgi-architecture` forbids except for the atomic-SQL cases. It
is recorded there as a second exception ("a value a list filters and pages by") in task 7.2.
Alternatives: compute in the service from all jobs' counts and page in memory (unbounded reads);
store and maintain a status column (contradicts "derived on read").

The web mock derives the same status in TypeScript; both sides are tested on the same four cases.

### D5. Wire format of `POST /api/v1/jobs`

`multipart/form-data` with:

- at most one text field `metadata`: JSON matching `jobSubmissionMetadataSchema`
  (`{ "name"?, "notes"?, "hints"?: (string | null)[] }`); absent means all empty;
- one to five file parts named `file`, in order. `hints[i]` belongs to the i-th `file` part.

Pairing by position inside one JSON field was chosen over per-file text fields (`hint[0]`, ...)
or relying on the order of interleaved fields and files: browsers and curl preserve part order,
but pairing a field with the file next to it is incidental, while an array index is explicit and
validated in one place by one shared schema. The route drains every part before deciding
anything, so `metadata` may come before or after the files. Unknown text fields are ignored, as
today; file parts under any other name are drained and ignored.

Route plugin registration:
`multipart` with `{ throwFileSizeLimit: false, limits: { fileSize: MAX_FILE_BYTES + 1, files: MAX_FILES_PER_JOB, fields: 5 } }`.

- `fileSize: MAX_FILE_BYTES + 1` with `throwFileSizeLimit: false` makes an oversized file arrive
  as a buffer of `MAX_FILE_BYTES + 1` bytes instead of aborting the request, so the service's
  `byteLength > MAX_FILE_BYTES` rule judges it and the response can name **every** bad file. This
  is a library quirk and gets one critical comment in the route.
- A sixth file makes `request.parts()` throw `FilesLimitError`; the route catches it
  (`err instanceof app.multipartErrors.FilesLimitError`) and answers 400 "A job takes at most 5
  files". Anything else rethrows to `useSafeErrorHandler`.

| Case                                                                                                                     | Status | Error text names                                         |
| ------------------------------------------------------------------------------------------------------------------------ | ------ | -------------------------------------------------------- |
| Not multipart; no `file` part; `metadata` not JSON or fails the schema (overlong text, > 5 hints); more hints than files | 400    | the problem                                              |
| More than five files                                                                                                     | 400    | the limit                                                |
| Any file of an unsupported type                                                                                          | 415    | every bad file and its problem, plus the supported types |
| Otherwise any file over 10 MB                                                                                            | 413    | every bad file                                           |
| Stored                                                                                                                   | 201    | body `JobSubmissionResponse`                             |

415 takes precedence over 413 when both occur; the text always lists every bad file, e.g.
`Rejected files: scan.docx (unsupported type), big.pdf (larger than 10 MB). Supported types: ...`.

### D6. Batch service and transaction

`DefaultJobService` (`services/job/job.service.ts`, class, constructor
`(transactions: TransactionRunner, jobs: JobDao, maxAttempts: number)`):

- `submit({ metadata, files: { filename, declaredMimeType, content }[] })` returns
  `{ kind: 'submitted'; response } | { kind: 'invalid_files'; files: { filename; problem: 'unsupported_type' | 'too_large' }[]; supported } | { kind: 'invalid_request'; reason }`.
  It checks count (1..5), `hints.length <= files.length`, then every file with
  `MimeTypes.resolve` / `isSupported` and `MAX_FILE_BYTES`, collecting all problems before
  returning. Only when everything passes does it call `transactions.run` to insert the job, then
  per file the document (`notes` = hint) and its indexing job with `job_id` and `position`. The
  route parses `metadata` with the shared schema, so the service receives trimmed values.
- `list(query)` and `get(id)` delegate to the DAO with `maxAttempts`; `get` returns `null` for an
  unknown or malformed id.
- `TransactionDaos` gains `jobs` (the key freed by the rename to `indexingJobs`);
  `IndexingJobDao.insert(documentId)` becomes `insert({ documentId, jobId, position })`.

### D7. Pipeline files move with the rename, behaviour unchanged

In task 2.1 `git mv` moves `dao/job.dao.ts` → `dao/indexing-job.dao.ts`,
`services/job.service.ts` → `services/indexing-job/indexing-job.service.ts` and
`routes/jobs.ts` → `routes/indexing-jobs.ts` (each with its test), registered at
`/api/v1/indexing-jobs`. Handlers are unchanged, including `GET /` returning a bare array with
`pending` meaning claimable. The service moves into a folder because `corgi-architecture` asks for
that whenever a flat service file is touched; it stays a `createX()` factory, because converting
it to a class rewrites every line for no behaviour change and the conversion is its own task by
that skill's rule (known drift, still listed). The new batch DAO and service are classes.

### D8. Claim merges job notes with the hint

`createIndexingJobService` gains a `jobs: Pick<JobDao, 'notesForIndexingJob'>` dependency.
`claim` builds `ClaimedIndexingJob.notes` as the non-empty values of `[jobNotes, hint]` joined by
a blank line, or `null`. The agent already prefixes notes with "Notes from the user:" and embeds
them, so the shared context reaches every document with no parsing change.

### D9. Web console

- `JobsApi` becomes `list(query: JobListQuery, signal): Promise<JobPageResponse>`,
  `get(id, signal): Promise<JobDetail | null>`,
  `create(job: NewJob, signal?): Promise<JobSubmissionResponse>`, with `NewJob =
{ name: string; notes: string; files: { file: File; hint: string }[] }` in
  `modules/jobs/types.ts` (UI-only raw text; the shared metadata schema trims and nulls it).
- `MockJobsApi` keeps a private mutable copy of its seed. `create` validates with the shared
  metadata schema, `MimeTypes` and limits (rejecting like the API would), then inserts a
  `JobDetail` with fresh ids (`crypto.randomUUID()`), `createdAt = updatedAt = now`, every
  document `pending` with 0 attempts, `maxAttempts` 3, status derived (`processing`), and returns
  `{ jobId, documentIds }`. Its list filter derives status with the four rules of D4; every
  response is parsed through the shared schema.
- `jobs-seed.ts` is rewritten as batches covering all four derived statuses, including a
  multi-document `partially_completed` job and an unnamed job.
- Pages: `JobsTable` rows = name or "Untitled" (link), `JobStatusBadge` (label "partially
  completed"), "x/N", created. `JobStatusFilterControl` has five options; URL values are the enum
  values (`?status=partially_completed`). `JobDetailPage`: header card (name, notes, status,
  count, created, updated) and a new `JobDocumentsTable` (filename, indexing status badge,
  outcome, corgi link, "a / max" with `JobRetryHint`, hint, reason). `JobDocumentCard` is deleted;
  MIME type, size, title, kind and date are not shown (not in the requested columns).
- New `components/new-job-sheet.tsx` on `JobsPage`: `Sheet` with `Input` (name), `Textarea`
  (notes), a labelled `<input type="file" multiple>`, one row per file (name, inline problem,
  hint `Input`, remove `Button`). Adding past five keeps the first files up to the limit and shows
  the limit message; submit is disabled with no file or any invalid file. On success it closes
  and navigates to `/jobs/<jobId>`; on rejection it shows "Could not create the job." and keeps
  the state.
- `textarea` is added with `npx shadcn@4.24.1 add textarea`, vendored and not hand-edited.

### D10. The console stays on the mock

A real `HttpJobsApi` would add an HTTP client, multipart error mapping and a dependency on the
agent poller running for anything to progress — none of which the request needs to prove the
batch model. `JobsApi` now matches the API's shapes one-to-one, so the swap is a later change that
touches only `main.tsx` and a new class.

### D11. Submission response and how a conversation names the work

`POST /api/v1/jobs` answers `{ jobId, documentIds }`, the document ids in submission order. A
conversation names the **job** (`CORGI_JOB_ID_KEY = 'jobId'` in the message's
`additional_kwargs`, or `job id: <uuid>` in the text); the agent reads the job to find its
documents' indexing-job ids (D13). Clients therefore never handle indexing-job ids, and the
response needs none. The UUID-only text pattern and its critical comment stay as they are.

### D12. Ownership of `packages/shared` edits

`corgi-architecture` assigns no owner to `packages/shared`. Each shared edit goes to the
implementer whose workspace forces it in that task: `corgi-api-impl` for the limits, the additive
indexing-job names and the removal of `documentSubmissionResponseSchema`; `corgi-web-impl` for the
swap to the batch names (task 4.1, because only the web reads the names it removes);
`corgi-agent-impl` for the agent state (task 6.1).

### D13. The agent processes a whole job

Subgraph `subgraphs/indexing/` keeps its shape — `resolveJob` → conditional → `process` or
`noDocument` — with the `process` node now built by `processSubmittedJob` and its state:

```ts
IndexingState = new StateSchema({
  messages: MessagesValue,
  indexingResults: z.array(indexingResultSchema).optional(),
  jobId: z.string().optional()
});
```

`processSubmittedJob(model, deps)` node:

1. `deps.store.getJob(jobId)` → `GET /api/v1/jobs/:id` parsed with `jobDetailSchema`.
   `not_found` → reply `UNKNOWN_JOB`, `indexingResults: []`. Any other failure → reply "I could not
   read that submission right now, so nothing was stored. Please try again later.",
   `indexingResults: []`.
2. For each document in `position` order, sequentially (`for ... of` with `await`): today's
   `processIndexingJob` + `settle` / `afterRefusedClaim` for its `indexingJobId`, unchanged per
   document — a refused claim on a finished document reports the recorded outcome, a recorded
   failure is claimed once more, a document the poller holds is "still being processed", an
   unavailable store is a failed line. A thrown error is not caught per document: `processIndexingJob`
   already turns every failure into a result, and the existing graph tests cover that.
3. Each document yields one line, `<filename>: <reply>` from today's `replyFor` wording, and,
   when there is a result, one `IndexingResult` with `jobId` and `indexingJobId` attached.
4. Return `{ messages: [new AIMessage(lines.join('\n'))], indexingResults }`.

`noDocument` returns `indexingResults: []` (today it sets `indexingResult: undefined`).

**State semantics, verified.** In `@langchain/langgraph` 1.7.4, `StateSchema.getChannels()`
(`dist/state/schema.js`) maps a plain Standard-Schema field to a `LastValue` channel and only a
`ReducedValue` / `DeltaValue` to a reducer; the LangGraph docs (graph-api, "Custom reducers":
"Here `foo` overwrites") say the same. So `indexingResults` defined as a plain Zod array in
`corgiAgentStateSchema` is **replaced** by each write, which is what "cleared/replaced each turn"
needs, and a `ReducedValue` with concat would be wrong: per the docs' "Resetting a reducer field",
returning `[]` to a merging reducer does not clear it. Only the indexing branch writes the field,
once per run, so `LastValue`'s one-write-per-superstep rule is not at risk. The subgraph declares
the same key, so its write reaches the parent the same way `indexingResult` does today. As today,
a run routed to search or fallback leaves the previous run's outcomes in the checkpointed state;
clients read them together with the reply that produced them.

Constants: `INDEXING_REPLY.NO_DOCUMENT` and `UNKNOWN_JOB` are reworded for jobs; a
`JOB_UNREADABLE` reply is added. The poller only changes names and URLs. The run's length grows
with the number of documents (up to five sequential parses); see Risks.

## Third-party API findings (verified)

`@fastify/multipart` **10.1.9** on `@fastify/busboy` **3.2.6** (installed). Checked against the
context7 docs for v10 and the installed source (`node_modules/@fastify/multipart/index.js`,
`@fastify/busboy/lib/types/multipart.js`), then exercised in a scratch Fastify app with
`app.inject`:

- `limits.files` caps file parts. The part after the cap is not delivered; `request.parts()`
  throws `FilesLimitError` (`code: 'FST_FILES_LIMIT'`, `statusCode: 413`, message "reach files
  limit") after the parts under the cap were yielded. Reachable as
  `app.multipartErrors.FilesLimitError` (typed in `types/index.d.ts`).
- `limits.fileSize`: busboy truncates when the running size is greater than the limit, sets
  `part.file.truncated = true` and emits `limit`. With the default `throwFileSizeLimit: true`,
  `toBuffer()` throws `RequestFileTooLargeError` (413) and iteration ends — today's 413 comes from
  this. With `throwFileSizeLimit: false`, `toBuffer()` returns the first `fileSize` bytes and
  iteration continues. Observed with `fileSize: 11`: 10- and 11-byte files arrive whole, a
  50-byte file arrives as 11 bytes with `truncated: true`.
- Text fields: busboy's default `fieldSize` is 1 MiB and an overlong value is silently truncated
  (`part.valueTruncated: true`). The largest valid `metadata` (about 241 KB in UTF-8) is well
  under it; a truncated value fails `JSON.parse` and is a 400.
- Part order is preserved: `metadata` sent after the files is still yielded, after them.
  Fastify's route `bodyLimit` does not apply to multipart bodies (documented).

`@langchain/langgraph` **1.7.4** (installed): see D13 for the `LastValue` / `ReducedValue`
finding (installed source plus the docs-langchain pages "Custom reducers" and "Resetting a
reducer field").

## Risks / Trade-offs

- [The status rule exists twice: SQL in `PgJobDao`, TypeScript in `MockJobsApi`] → both are
  tested against the same four cases; the mock goes away with the HTTP client.
- [Editing a committed migration] → allowed once by the user because no database exists; the task
  6.1 verification checks V001 is the only migration, and docs keep the immutability rule.
- [The rename touches every workspace] → sequenced in D1 so each task is green alone; each
  rename task's verification greps for the old names that never return.
- [Between tasks 2.1 and 3.1 the running API and agent disagree on URLs] → `npm run check` stays
  green (no cross-process test); the tasks run back to back and nothing is deployed.
- [A chat run that stores a 5-document job makes up to five sequential parse/classify/extract
  calls and holds the run for minutes] → accepted for sequential, predictable claims; parallel
  processing is out of scope. The poller may pick up later documents meanwhile only after the
  grace period, and a claim refused for that reason is reported "still being processed".
- [Memory: up to 5 × 10 MB buffered per request before validation] → same order as today's
  single file times concurrency; recorded rather than streamed.
- [`documents.notes` means "hint" while the wire says `hint`] → mapped in one DAO (user decision
  to keep the column).
- [A `partially_completed` job never becomes `succeeded`: there is no manual retry] → out of
  scope by request; the per-document "Retries exhausted" hint makes it visible.

## Migration Plan

No data is migrated. After task 5.1, recreate the local dev database from the edited schema:
drop and recreate `corgi_api`, then
`psql "$DATABASE_URL" -f apps/api/migrations/V001_initial_schema.sql`. The agent's database is
untouched. Rollback is reverting the change.
