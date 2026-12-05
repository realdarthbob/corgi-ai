# Proposal

## Why

Corgi AI's whole premise is that a user submits documents about their corgis and the agent answers
from them, but nothing in that chain exists yet: there is no upload endpoint, no corgi entity, no
embeddings, and the indexing branch of the agent graph is three no-op nodes that honestly tell the
user storing documents is unavailable. The database has pgvector enabled and zero tables.

This change builds the write half of that premise end to end, so that one submitted document
produces **both** a corgi row the frontend can list **and** embedded chunks the agent can later
search, and so that a document that is not about a corgi is rejected with a reason instead of
silently stored.

Documents arrive two ways — through the chat, and uploaded directly without it — and understanding
a vet record whose shape and region vary needs the LLM in both cases. Rather than two pipelines,
submission and processing are separated by an **indexing job**: both entry points record a job, and
one pipeline in the agent processes it.

## What Changes

- **New: document submission.** `POST /api/v1/documents` accepts a file (multipart) plus optional
  free-text notes, checks only its type and size, and stores the original file together with a
  PENDING indexing job, returning both identifiers. This is the single entry point for both paths.
  The API does not parse the file; Claude does, in the agent.
- **New: indexing jobs.** A job carries its own lifecycle — `PENDING → PROCESSING → SUCCEEDED |
FAILED` — and a successful job separately reports an `ACCEPTED` or `REJECTED` outcome, so a
  document that simply is not about a corgi is not recorded as a failure. A failed job is retried
  up to a configured maximum number of attempts (`JOB_MAX_ATTEMPTS`), never forever.
  - `GET /api/v1/jobs/:id` — a client that uploaded directly polls this for progress and outcome.
  - `GET /api/v1/jobs?status=pending` — the agent lists claimable work.
  - `POST /api/v1/jobs/:id/claim` — claims a job exactly once and returns it with the original
    file, so a claim costs one round trip.
  - `POST /api/v1/jobs/:id/result` — the single terminal write, carrying the accepted, rejected or
    failed outcome and, when accepted, the parsed document, the corgi profile and its chunks and
    vectors.
- **New: corgi list.** `GET /api/v1/corgis` returns the stored corgis for the frontend's list view.
  No AI involved.
- **New: four tables in `corgi_api`** — `corgis`, `documents`, `indexing_jobs` and
  `document_chunks` (the last with an `embedding` vector column sized to the Voyage model and an
  HNSW index) — plus their committed migrations.
- **The agent's indexing branch becomes real**, and the same pipeline gets a second trigger. One
  `processJob` path has **Claude parse the file** — PDF (including scanned), image, plain text or
  Markdown — into one shared structure (Markdown plus typed metadata), classifies whether the
  document is genuinely about a corgi, extracts a structured profile, splits the Markdown with a
  **deterministic recursive token splitter** (no AI decides chunk boundaries), embeds the chunks
  with **Voyage AI**, and records the terminal result. A
  conversation triggers it for the job it was told about; a background poller triggers it for jobs
  nobody claimed.
- **A corgi is a Pembroke or Cardigan Welsh Corgi and nothing else.** Any other breed is rejected.
  A document that says "corgi" without naming the variant is accepted with the breed left empty,
  and a crossbreed is accepted as whichever corgi breed its parentage names.
- **BREAKING (spec-level):** the `agent-server` requirement that the indexing branch must say
  storing documents is not yet available is replaced. Code depending on that stub answer changes.
- **New shared contract field** `indexingResult`, so a client can read the job, whether processing
  succeeded, the accepted or rejected outcome, the resulting corgi id and the reason from thread
  state rather than parsing prose.
- **New dependencies and configuration:** an embedding provider (Voyage AI, called over HTTP), a
  multipart plugin, and a recursive text splitter; `API_URL`, the embedding provider key
  (`VOYAGE_API_KEY`) and the job-polling settings in the agent's environment. No PDF parser: every
  format is parsed by Claude.
- **New traffic direction:** the agent calls the API over HTTP. Previously only the web app did.
  The API never calls the agent, so it still starts and serves with the agent down.

## Capabilities

### New Capabilities

- `document-ingestion`: a submitted document is recorded with an indexing job, then parsed, judged
  to be about a corgi or not, and on acceptance chunked, embedded and stored durably; on rejection
  it finishes with a readable reason and creates no corgi. Owns the job lifecycle, the claim-once
  and recovery guarantees, the accept/reject rules, the embedding and chunking guarantees, and the
  honest reporting of the outcome.
- `corgi-registry`: the corgi as a durable entity — how a document resolves to one corgi rather
  than a duplicate, what a corgi record holds, and how clients list them.

### Modified Capabilities

- `agent-server`: replaces **Indexing branch acknowledges the request**, which currently requires
  the branch to say storing documents is unavailable. Extends **Environment configuration** with
  the API base URL, the embedding provider key and the job-polling settings. Adds requirements for
  processing jobs nobody is handling and for surviving an unreachable API.
- `agent-contract`: adds the published indexing-outcome contract and the corgi, job and result
  schemas. The existing **Shared custom state schema** requirement is unchanged — it already
  mandates that every custom field of the top-level state be declared in `packages/shared`, and
  `indexingResult` simply satisfies it.

`api-database` is deliberately **not** modified: its existing requirements already cover versioned
migrations, the pgvector extension and testing without a server, and the new tables are those
capabilities' storage rather than a change to how the API's database behaves.

## Impact

**Code**

- `apps/api`: `src/db/schema.ts` and a new migration under `drizzle/`; new route plugins
  `src/routes/documents.ts`, `src/routes/jobs.ts` and `src/routes/corgis.ts` registered in
  `src/api.ts`; a text-extraction module behind a narrow interface. The API is layered as routes →
  services → DAOs with shared utils (`src/routes`, `src/services`, `src/dao`, `src/utils`), with
  the layer boundaries enforced by lint (design decision 15).
- `apps/agent`: `src/subgraphs/indexing/{state,nodes,index}.ts` filled in; a `processJob` pipeline
  with two triggers; a background job poller started by `src/server.ts`; new injected `CorgiStore`
  and `Embedder` interfaces; `src/env.schema.ts` and `.env.example`.
- `packages/shared`: new corgi, job, result and classifier schemas and the `indexingResult` state
  field. Stays free of `@langchain/*`.
- Documentation: `AGENTS.md`, `README.md` and the `corgi-api-route` / `corgi-agent-graph` skills.

**Dependencies** — `@fastify/multipart` in `apps/api` (no PDF parser); `@langchain/textsplitters`
in `apps/agent`, and the Voyage embeddings API reached with `fetch` behind the `Embedder` interface,
so no Voyage SDK and no `@langchain/mongodb`. No `@langchain/*` enters `apps/api` or
`packages/shared`.

**Operational** — a second AI provider key (Voyage) is now required to index. Every upload costs
one more Claude call, for parsing. The agent runs a background worker in addition to serving runs.
The embedding dimension is baked into the migration: changing providers later means a migration
**and** re-embedding everything.

## Out of Scope

Named explicitly so implementers do not widen this change:

- **Vector search and retrieval.** The search branch keeps its current honest stub and the search
  requirement in `agent-server` is unchanged. No query embedding, no similarity endpoint.
- **An MCP server.** The agent reaches the API through an injected HTTP client typed by the shared
  schemas, not through MCP. See `design.md` for the decision and what would justify revisiting it.
- **Any web UI.** No upload form, no job progress view, no list view, no chat interface.
  `apps/web` is untouched.
- **Re-indexing.** A document whose job has finished is not reprocessed, and a rejected document
  cannot be appealed except by submitting a different one. Only a _failed_ job is retried.
- **Bulk or multi-file submission**, and any queue infrastructure beyond the jobs table.
- **Agent thread persistence in Postgres** and the **Docker Compose dev stack** — both already
  specified elsewhere and still unbuilt. This change does not wire them.
- **Editing or deleting** a corgi or a document after ingestion.
- **Authentication, authorization and multi-user ownership.** No per-user scoping of corgis, and
  the job and ingest endpoints are unauthenticated like the rest of the API.
- **Citations back to source passages**, which belong with retrieval.
- **Object storage.** The original file is kept in Postgres (`documents.content`, capped at the
  10 MB upload limit) because Claude parses it after submission; no S3-style blob store.
- **`.docx` and other office formats.** Claude does not read them natively; they are refused at
  submission with the supported types named.
