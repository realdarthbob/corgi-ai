# Tasks

Owners: `corgi-api-impl` (apps/api), `corgi-agent-impl` (apps/agent), **documentation** and
**planning** where marked. Every verification command runs with no credentials, no database and no
network. Groups are ordered so `npm run check` is green after each one, and so the chat trigger
works before the poller exists — group 7 is droppable without reshaping anything.

## 1. Shared contract

- [x] 1.1 **(corgi-agent-impl)** Add `packages/shared/src/corgi.ts` with Zod schemas and types for
      the corgi list item, the document submission response (`documentId` + `jobId`), the job state
      (`pending|processing|succeeded|failed`) and outcome (`accepted|rejected`), and the claimed-job
      payload. Keep the package free of `@langchain/*`. Verify:
      `npm run typecheck -w @corgi-ai/shared && npm run lint -w @corgi-ai/shared`
- [x] 1.2 **(corgi-agent-impl)** Add the terminal-result schema as a Zod **discriminated union** —
      accepted (corgi profile + chunks + vectors), rejected (reason), failed (reason) — so an accepted
      result without chunks is unrepresentable. Add the classifier output schema with `breed` as a
      two-value enum (`pembroke | cardigan`), optional. Verify: `npm test -w @corgi-ai/agent`
- [x] 1.3 **(corgi-agent-impl)** Add the `indexingResult` schema (job id, success/failure, accepted
      or rejected outcome, corgi id, reason) to `corgiAgentStateSchema` in
      `packages/shared/src/agent.ts`. Verify: `npm test -w @corgi-ai/agent` — `src/graph.test.ts`'s
      contract test must still pass, since `CorgiState` picks the new field up through the shared shape
- [x] 1.4 **(corgi-agent-impl)** Unit-test the schemas: a valid accepted result, an accepted result
      missing its chunks, a wrong-length embedding vector, a rejected result missing its reason, and a
      classifier output with a breed outside the two allowed values. Verify:
      `npm test -w @corgi-ai/agent`

## 2. API database schema and migration

- [x] 2.1 **(corgi-api-impl)** Spike first, before writing any route: confirm how `drizzle-orm`
      0.45 declares a `vector(1536)` column (native helper vs `customType`) **and** whether PGlite can
      load the `vector` extension. Record both findings in `design.md` under Decisions. Verify: a
      throwaway test that creates the table and inserts one vector under PGlite —
      `npm test -w @corgi-ai/api`. If PGlite cannot do vectors, apply the fallback named in
      `design.md` (Risks) and note it before continuing
- [x] 2.2 **(corgi-api-impl)** Define `corgis`, `documents`, `indexing_jobs` and `document_chunks`
      in `apps/api/src/db/schema.ts` per the design's data model: the unique constraint on
      `normalized_name`, `breed` as a constrained nullable column limited to the two corgi breeds
      (pgEnum or check constraint — pick one and say why in a comment), the job's status/outcome/reason/
      attempts/lease columns, the `vector(1536)` embedding column, the HNSW index on it and the btree on
      `corgi_id`. Verify: `npm run typecheck -w @corgi-ai/api`
- [x] 2.3 **(corgi-api-impl)** Generate and commit the migration with
      `npm run db:generate -w @corgi-ai/api`, confirming it sits after `0000_enable_pgvector.sql` so
      the extension exists before the vector column, and that it carries the breed constraint. Verify:
      `npm test -w @corgi-ai/api` — extend the PGlite-backed migration test so applying every migration
      to an empty database succeeds and all four tables exist
- [x] 2.4 **(corgi-api-impl)** Add tests asserting the embedding column's dimension is 1536 and
      that inserting a breed outside the two allowed values is refused by the database. Verify:
      `npm test -w @corgi-ai/api`
- [x] 2.5 **(documentation)** Update `AGENTS.md` (the `apps/api/src/db/` map entry no longer says
      "no domain tables yet") and the `corgi-api-route` skill with the pgvector column pattern and the
      PGlite vector-testing approach settled in 2.1. Verify: `npm run format:check` and
      `! grep -rn "no domain tables" AGENTS.md apps/api/src/db/schema.ts`

## 3. Document submission

- [x] 3.1 **(corgi-api-impl)** Add `@fastify/multipart` to `apps/api`. Verify:
      `npm run typecheck -w @corgi-ai/api && npm run lint -w @corgi-ai/api`
- [x] 3.2 **(corgi-api-impl)** Add a text-extraction module behind a narrow interface
      (`extractText(buffer, mimeType)`) handling plain text and Markdown, rejecting unsupported types
      and empty results. Verify: `npm test -w @corgi-ai/api` with unit tests for text, Markdown,
      unsupported type and no-extractable-text
- [x] 3.3 **(corgi-api-impl)** Add PDF support behind that same interface using a parser dependency.
      Keep it isolated so the group can ship without it. Verify: `npm test -w @corgi-ai/api` with a
      small committed PDF fixture
- [x] 3.4 **(corgi-api-impl)** Add `apps/api/src/routes/documents.ts` with
      `POST /api/v1/documents` — multipart file + optional notes, storing the document and recording a
      `pending` job **in one transaction** and returning both identifiers. Register it in `src/api.ts`.
      Follow the injected-deps plugin shape of `src/routes/health.ts`. Verify:
      `npm test -w @corgi-ai/api` with `app.inject` tests for a successful submission returning both
      ids, an unsupported type storing neither row, and a document with no extractable text storing
      neither row
- [x] 3.5 **(documentation)** Add the endpoint to the README API table and describe the
      submit-then-process flow. Verify: `npm run format:check`

## 4. Job lifecycle endpoints

- [x] 4.1 **(corgi-api-impl)** Add `apps/api/src/routes/jobs.ts` with `GET /api/v1/jobs/:id`
      returning state and, when finished, outcome, corgi id and reason; and
      `GET /api/v1/jobs?status=pending` listing claimable work with a bounded limit. Verify:
      `npm test -w @corgi-ai/api` with tests for an unfinished job, a finished accepted job, a finished
      rejected job, a failed job and an unknown id returning 404
- [x] 4.2 **(corgi-api-impl)** Add `POST /api/v1/jobs/:id/claim`: conditional transition
      `pending → processing` incrementing `attempts` and setting `lease_expires_at`, returning the job
      **with the document's text**, or `409` when it is not claimable. Verify:
      `npm test -w @corgi-ai/api` — **including two concurrent claims where exactly one wins**, plus
      claiming a processing job, a finished job and an unknown job
- [x] 4.3 **(corgi-api-impl)** Make a job whose lease has expired claimable again, leaving
      `attempts` as evidence. Verify: `npm test -w @corgi-ai/api` with a test that claims, expires the
      lease, re-claims successfully, and asserts `attempts` incremented twice
- [x] 4.4 **(corgi-api-impl)** Add `POST /api/v1/jobs/:id/result` taking the shared discriminated
      union and writing the terminal state **in one transaction**: on accepted, resolve-or-create the
      corgi by `normalized_name`, insert the chunks, link the document, and set the job
      `succeeded`/`accepted`; on rejected, set `succeeded`/`rejected` with the reason and write no corgi
      or chunks; on failed, set `failed` with the reason and leave the job retryable. Verify:
      `npm test -w @corgi-ai/api` with PGlite-backed tests for all three outcomes
- [x] 4.5 **(corgi-api-impl)** Make the result write idempotent per job and fully transactional — a
      repeat call returns the stored result and writes nothing; a failure part-way through leaves no
      corgi, no chunks and the job claimable again. Verify: `npm test -w @corgi-ai/api` with a
      double-submit test asserting one corgi and one set of chunks, and a forced mid-transaction failure
      asserting nothing was written
- [x] 4.6 **(corgi-api-impl)** Add dedup coverage for the resolve-or-create path: a second document
      for a known corgi updates it, a name differing only by case or surrounding spaces resolves to the
      same corgi, and a document supplying a previously missing detail fills it without overwriting
      known details. Verify: `npm test -w @corgi-ai/api`
- [x] 4.7 **(corgi-api-impl)** Add `GET /api/v1/corgis` returning the list per the shared schema.
      Verify: `npm test -w @corgi-ai/api` with tests for a populated list, an empty list returning 200,
      and a rejected document leaving nothing in the list
- [x] 4.8 **(documentation)** Add the job and corgi endpoints to the README API table and record the
      claim-once, lease and one-transaction-terminal-write patterns in the `corgi-api-route` skill.
      Verify: `npm run format:check`

## 5. Agent configuration and injected boundaries

- [x] 5.1 **(corgi-agent-impl)** Add `API_URL` (defaulted), the embedding provider key (required)
      and the job-polling settings (interval, enabled flag — **disabled by default in tests**) to
      `apps/agent/src/env.schema.ts`, mirrored in `apps/agent/.env.example`. Resolve the existing drift
      where `.env.example` lists `DATABASE_URL` but the schema does not declare it — either declare it
      or remove it, but do not leave a variable the app ignores. Verify:
      `npm test -w @corgi-ai/agent` — extend `src/env.schema.test.ts` for the new defaults, a missing
      embedding key naming that variable, and a non-positive interval being refused
- [x] 5.2 **(corgi-agent-impl)** Add `apps/agent/src/indexing/store.ts` defining the narrow
      `CorgiStore` interface (`listPendingJobs`, `claimJob`, `recordResult`) and a `fetch`-based
      implementation against `API_URL` that maps a non-2xx or unreachable API to a typed failure rather
      than throwing raw — `409` on claim is a normal "someone else has it", not an error. Verify:
      `npm test -w @corgi-ai/agent` with tests driving it through an injected `fetch` fake for success,
      409, 404, 500 and a connection failure
- [x] 5.3 **(corgi-agent-impl)** Add the `Embedder` interface and its provider-backed
      implementation, constructed only in the module that reads `env` — never in a graph factory.
      Verify: `npm test -w @corgi-ai/agent` plus the existing child-process test proving graph
      construction needs no credentials
- [x] 5.4 **(documentation)** Update the agent env table in `README.md` and `AGENTS.md`, and the
      Environment section of the `corgi-agent-graph` skill (including the now-resolved `DATABASE_URL`
      note). Verify: `npm run format:check`

## 6. The pipeline and the chat trigger

- [x] 6.1 **(corgi-agent-impl)** Extend `apps/agent/src/subgraphs/indexing/state.ts` with the
      subgraph-private `jobId`, keeping it out of `packages/shared` since subgraph state is not part
      of the contract. The pipeline's working data (document text, classification, profile, chunks)
      stays inside `processJob`, not in state channels, because the poller runs it with no graph
      (design decision 11a). Verify: `npm test -w @corgi-ai/agent`
- [x] 6.2 **(corgi-agent-impl)** Implement `processJob(deps, jobId)` as a plain function of its
      injected dependencies — claim, classify, extract, chunk, embed, record result — so the graph node
      and the poller share one code path. Validate both model outputs with Zod. Verify:
      `npm test -w @corgi-ai/agent` with tests using `FakeListChatModel` and fake store/embedder for:
      a Pembroke accepted, a corgi with no breed stated accepted with breed empty, a corgi crossbreed
      accepted as its corgi breed, another breed rejected, a non-dog rejected, and a claim refused with
      409 ending in no work done
- [x] 6.3 **(corgi-agent-impl)** Replace the placeholder nodes in `nodes.ts` and rewire `index.ts`
      so the chat branch resolves the job from the conversation and drives `processJob`, with **every**
      path — accepted, rejected, no document, already-finished job, store unavailable — ending in an
      assistant reply, with `indexingResult` populated on every path that has a job (accepted,
      rejected, already-finished, store unavailable) and cleared on the no-document path, since the
      shared outcome requires a job id. Verify: `npm test -w @corgi-ai/agent` with graph-level tests
      for all five paths asserting both the reply and the result
- [x] 6.4 **(corgi-agent-impl)** Make failures non-fatal: an unreachable API, a failing embedder or
      a failing store records the job `failed` with a reason, completes the run, never claims success,
      and never leaks keys, connection strings or traces into the reply. Verify:
      `npm test -w @corgi-ai/agent` with tests asserting the run resolves, the reply does not claim
      success, the job was recorded failed, and the reply contains no injected fake secret
- [x] 6.5 **(corgi-agent-impl)** Decide and record what the retired `src/tools/index.ts` indexing
      tool becomes — wired in or deleted. A tool neither bound to a model nor reached from a node does
      nothing and must not be left as a decoy beside the real pipeline. Verify:
      `npm run lint -w @corgi-ai/agent`
- [x] 6.6 **(documentation)** Update `AGENTS.md` (project overview and the `apps/agent` map — the
      indexing branch is no longer a stub and the agent now calls the API over HTTP), the README
      architecture diagram and roadmap, and the `corgi-agent-graph` skill with the injected-store
      pattern and the rule that a deterministic pipeline uses an injected client rather than a
      model-facing tool. Verify: `npm run format:check` and
      `! grep -rn "indexing and search branches are stubs" README.md AGENTS.md`

## 7. The direct-upload trigger (droppable)

Everything above delivers a working chat path. This group adds the second trigger and can be
deferred without reshaping any of it.

- [x] 7.1 **(corgi-agent-impl)** Verify first that a background loop can run inside the Agent Server
      process: `@langchain/langgraph-api` is pinned at `1.7.2` and `startServer()` owns the lifecycle.
      Record the finding in `design.md`. If it cannot, make the poller a separate entrypoint
      (`npm run worker`) instead — the pipeline does not change either way. Verify:
      `npm run typecheck -w @corgi-ai/agent` and a test that starts and stops the loop without leaving
      a handle open
- [x] 7.2 **(corgi-agent-impl)** Implement the poller: on each tick list pending jobs, claim one,
      call `processJob`, and continue — honouring the enabled flag and the interval, treating a 409 as
      normal, surviving an unreachable API without exiting, and shutting down gracefully. Verify:
      `npm test -w @corgi-ai/agent` with fake-timer tests for a job processed, nothing pending, a claim
      refused, an unreachable API followed by recovery, and clean shutdown mid-tick
- [x] 7.3 **(corgi-agent-impl)** Wire the poller into `src/server.ts`, disabled by default under
      test so the suite starts no background work. Verify: `npm test -w @corgi-ai/agent` and confirm
      the suite exits without hanging — `npm test -w @corgi-ai/agent` must not need a forced exit
- [x] 7.4 **(documentation)** Document the poller and its configuration in `README.md` and
      `AGENTS.md` (the agent now runs a background worker alongside serving runs), and record the
      pattern in the `corgi-agent-graph` skill. Verify: `npm run format:check`

## 8. Integration verification

- [x] 8.1 **(corgi-agent-impl)** Full gate across every workspace: `npm run check` from the repo
      root — typecheck, lint, format and the whole suite, with no credentials, database or network
- [x] 8.2 **(planning)** Confirm each delta in `specs/` is satisfied by a landed test, naming the
      test for each requirement, and that the removed `agent-server` stub requirement has no code left
      asserting the old "not available yet" reply. Verify:
      `openspec validate add-indexing-pipeline --strict`
- [ ] 8.3 **(planning)** Manual end-to-end, run once by a human with a local Postgres and real keys
      — outside the automated gate by design. Chat path: `npm run db:migrate -w @corgi-ai/api`,
      `npm run dev`, submit a corgi document, run the indexing request through LangGraph Studio at
      `http://localhost:2024`, then `curl http://localhost:3000/api/v1/corgis` and confirm the corgi and
      its chunk count. Direct path: submit a document with no conversation and poll
      `GET /api/v1/jobs/:id` until it finishes. Then repeat with a plainly non-corgi document and with
      a non-corgi _breed_, confirming each is rejected with a readable reason and leaves no corgi

## 9. Claude parsing, recursive token chunking and Voyage embeddings

Replaces API-side text extraction with Claude parsing in the agent, the character splitter with a
recursive token splitter, and OpenAI embeddings with Voyage (design decisions 8, 16, 17, 18).
Supersedes the extraction parts of 3.2, 3.3 and 3.4, the text payload of 4.2, and the embedder of
5.3. There is no stored data yet, so the migration needs no backfill.

- [x] 9.1 **(corgi-agent-impl)** Spike first, before changing any code: confirm that
      `@langchain/anthropic`'s `ChatAnthropic` passes a base64 PDF `document` block and an `image`
      block through to Claude together with structured output, and settle the Voyage model
      (`voyage-4` or `voyage-3.5`), its output dimension and its document input type from Voyage's
      documentation. Record both in `design.md` (decisions 8 and 16). If `ChatAnthropic` cannot pass
      the blocks, note the fallback in decision 16 before continuing. Verify: a throwaway test
      that builds the message with a `FakeListChatModel` and asserts the content blocks are intact —
      `npm test -w @corgi-ai/agent`
- [x] 9.2 **(corgi-agent-impl)** In `packages/shared`, add `parsedDocumentSchema` (`markdown`
      non-empty, `title`, `documentKind` as the six-value enum, `documentDate`); change the claimed-
      job payload to carry the original file (base64) and MIME type instead of `rawText`; add the
      parsed document to the accepted result; set the embedding length to the dimension settled in
      9.1. Verify: `npm test -w @corgi-ai/agent` with contract tests for a parsed document missing
      its Markdown, a kind outside the enum, an accepted result without its parsed document, and an
      embedding of the old length refused
- [x] 9.3 **(corgi-api-impl)** Migration: add `documents.content` (`bytea`), `parsed_markdown`,
      `title`, `document_kind` (pgEnum) and `document_date`; drop `raw_text`; change
      `document_chunks.embedding` to the 9.1 dimension. Generate with
      `npm run db:generate -w @corgi-ai/api`. Verify: `npm test -w @corgi-ai/api` — the migration test applies every
      migration to an empty PGlite database, and the dimension test asserts the new size
- [x] 9.4 **(corgi-api-impl)** Submission checks only type (PDF, PNG, JPEG, GIF, WebP, plain text,
      Markdown) and size, and stores the original file; delete the `unpdf` extractor, its module,
      fixtures and dependency. The claim returns the file and MIME type; the accepted result stores
      the parsed document. Verify: `npm test -w @corgi-ai/api` with `app.inject` tests for each
      supported type stored, a `.docx` refused with 415 naming the types, an oversized file refused
      with 413, a claim carrying the file, and an accepted result storing the parsed Markdown and
      metadata — plus `! grep -rn unpdf apps/api package-lock.json`
- [x] 9.5 **(corgi-agent-impl)** Add the parse step as the first stage of `processJob`: send the file
      to Claude as a `document` or `image` block with a prompt in `src/prompts/`, validate the
      structured output with `parsedDocumentSchema`, and pass the Markdown to the unchanged classify
      and extract steps. No readable content ends the job rejected with that reason; a parse error
      or an over-long document records it failed. Verify: `npm test -w @corgi-ai/agent` with
      `FakeListChatModel` tests for a PDF accepted, an image accepted, a document with no readable
      content rejected (not failed), a parse output failing validation recorded failed, and the
      classifier receiving the Markdown rather than the file
- [x] 9.6 **(corgi-agent-impl)** Replace `src/indexing/chunk.ts` with the recursive token splitter
      (`@langchain/textsplitters`, Markdown-aware, about 512 tokens with about 64 overlap, as
      constants), prefixing each chunk's embedded text with its heading path. Verify:
      `npm test -w @corgi-ai/agent` with tests that the same Markdown yields the same chunks, every
      chunk is within the budget, headings split before paragraphs, and a chunk carries its section
      headings
- [x] 9.7 **(corgi-agent-impl)** Replace the OpenAI embedder with a `fetch`-based Voyage
      `Embedder` (document input type, 9.1 model and dimension), mapping non-2xx and connection
      errors to typed failures; replace `OPENAI_API_KEY` with `VOYAGE_API_KEY` in
      `src/env.schema.ts` and `.env.example`; remove `@langchain/openai`. Verify:
      `npm test -w @corgi-ai/agent` with an injected-`fetch` test for success, a 401, a 500 and a
      connection failure, the env test naming `VOYAGE_API_KEY` when missing, and
      `! grep -rn "openai" apps/agent/src apps/agent/package.json`
- [x] 9.8 **(documentation)** Update `README.md` (status, architecture, env table, supported types,
      submit-then-process text), `AGENTS.md` (map: no extractor, parse step, Voyage, chunking; env
      table) and the `corgi-api-route` / `corgi-agent-graph` skills. Verify: `npm run format:check`
      and `! grep -rn -i "unpdf\|OPENAI_API_KEY\|text-embedding-3" README.md AGENTS.md .agents/skills/corgi-*`
      (vendored LangChain skills are pinned in `skills-lock.json` and excluded)
- [x] 9.9 **(corgi-agent-impl)** Full gate: `npm run check` from the repo root

## 10. API layering (refactor of groups 3–4 and 9)

Runs after group 9, so it restructures the final code rather than moving the extractor group 9
deletes. Restructures the already-built API into routes → services → DAOs with utils (design decision 15).
No endpoint, status code, shape or spec scenario changes; the existing route and PGlite tests are
the regression suite and must pass unchanged in what they assert. Re-runs the group 8 gate.

- [x] 10.1 **(corgi-api-impl)** Move the stateless helpers into `apps/api/src/utils/`:
      `resolveMimeType` and the supported-type check, corgi name normalisation, and the safe error
      helpers (`sendError`, `useSafeErrorHandler`). Verify:
      `npm run typecheck -w @corgi-ai/api && npm test -w @corgi-ai/api`
- [x] 10.2 **(corgi-api-impl)** Split `src/db/{documents,jobs,corgis}.ts` into DAOs under
      `src/dao/` that only run queries against an `AppDatabase` or transaction handle and return
      domain objects. The conditional claim `UPDATE` and the corgi `coalesce` upsert stay as single
      DAO operations, with a comment naming the service that owns the rule. Verify:
      `npm test -w @corgi-ai/api` — DAO-level PGlite tests cover the atomic SQL (concurrent claims,
      lease expiry, claimable filter, upsert), and the route-level PGlite tests, including
      concurrent-claim and mid-transaction-failure, stay as integration tests and keep passing
- [x] 10.3 **(corgi-api-impl)** Add `src/services/{document,job,corgi}.service.ts` holding the
      business rules — submission (resolve MIME, check type and size, store the document with its
      original file + pending job in one transaction), claimability and lease, result idempotency and terminal-state mapping, corgi
      identity and merge — and opening every transaction, passing `tx` to the DAOs. Services take
      DAOs and utils as injected narrow interfaces and import no Fastify types. Verify:
      `npm test -w @corgi-ai/api` with service unit tests against fake DAOs (no PGlite) for: an
      unsupported type and an oversized file stored by neither DAO, a repeat result writing
      nothing, a result for a non-processing job refused, and each result kind's terminal state
- [x] 10.4 **(corgi-api-impl)** Thin the routes: each handler validates input, calls one service
      method and maps its typed outcome to the existing status codes and bodies. `ApiDeps` and
      `src/index.ts` wire DAOs → services → routes; `src/testing.ts` gains fake services. Verify:
      `npm test -w @corgi-ai/api` — every existing `app.inject` test passes with unchanged
      assertions
- [x] 10.5 **(corgi-api-impl)** Enforce the boundaries with `no-restricted-imports` in
      `apps/api/eslint.config.ts`: routes may not import `@/dao/*`, `@/db/*` or `drizzle-orm`;
      services and DAOs may not import `fastify` / `@fastify/*`; utils import no other layer. Verify:
      `npm run lint -w @corgi-ai/api`, plus a throwaway route importing a DAO that makes lint fail
      (then removed)
- [x] 10.6 **(documentation)** Update the `apps/api` map in `AGENTS.md` and the `corgi-api-route`
      skill (layout, "routes call services, services own transactions, DAOs only query", the
      atomic-SQL exception, and how to test each layer). Verify: `npm run format:check` and
      `! grep -rn "src/db/jobs.ts\|src/db/documents.ts\|src/db/corgis.ts" AGENTS.md .agents/skills/corgi-api-route`
- [x] 10.7 **(corgi-api-impl)** Re-run the full gate: `npm run check` from the repo root

## 11. Review follow-ups

Fixes from the two `corgi-reviewer` passes. The retry cap and the reported-outcome fix come first:
after group 9 every retry of a failing job costs a full Claude parse.

- [x] 11.1 **(corgi-api-impl)** Bound retries: add `JOB_MAX_ATTEMPTS` (positive integer, default 3) to `src/env.schema.ts` and `.env.example`; a `failed` job is claimable only while
      `attempts < JOB_MAX_ATTEMPTS`, and the claimable list orders `pending` before `failed` before
      expired-lease jobs. Verify: `npm test -w @corgi-ai/api` with DAO and route tests for a job at
      the cap refused and absent from the list, a job below the cap still retried, `pending` listed
      before `failed` when both exist, and the env test refusing a non-positive value
- [x] 11.2 **(corgi-agent-impl)** Report the stored outcome: when `recordResult` returns a job whose
      stored outcome differs from the computed one (already recorded by another processor), build
      the `IndexingResult` and the reply from the stored job. Verify: `npm test -w @corgi-ai/agent`
      with a test where the store returns a `succeeded`/`rejected` job for a computed acceptance and
      the result and reply report the rejection
- [x] 11.3 **(corgi-agent-impl)** Name the parse limit: move the parse call's output budget into
      `constants.ts` as `PARSE_MAX_OUTPUT_TOKENS` (16000) with a comment saying it bounds document
      length; refuse a text or Markdown file whose token count cannot fit before calling the model;
      detect a parse that stopped at the output budget from the model's stop reason; both record the
      job failed with the reason "The document is too long to index.". Also give a chunk-less result
      and an unexpected error in result building their own reasons instead of the embed and store
      reasons. Verify: `npm test -w @corgi-ai/agent` with tests for an over-long text file refused
      without a model call, a parse stopped at the budget, heading-only Markdown, and each reason
- [x] 11.4 **(corgi-agent-impl)** Bound both HTTP clients: add an `AbortSignal.timeout` to every
      `CorgiStore` request (a constant beside the embedder's), mapping a timeout to `unavailable`; and
      make the Voyage embedder require response indices to be exactly `0..n-1`. Verify:
      `npm test -w @corgi-ai/agent` with an injected `fetch` that never resolves (the request is
      aborted and the job recorded failed) and a duplicate-index response refused
- [x] 11.5 **(corgi-agent-impl)** Stop the poller racing the chat path: add `INDEXING_POLL_GRACE_MS`
      (default 60000) to `src/env.schema.ts` and `.env.example`; the poller skips jobs younger than it
      (by `createdAt`). Verify: `npm test -w @corgi-ai/agent` with fake-timer tests for a young job
      skipped, the same job processed after the grace period, and the env defaults
- [x] 11.6 **(corgi-agent-impl)** Define the job-id handoff: export the message field name
      (`CORGI_JOB_ID_KEY`) from `packages/shared`; the chat node reads only the **latest** human
      message, from that `additional_kwargs` key or an explicit `job id: <uuid>` in its text (UUID
      only). Verify: `npm test -w @corgi-ai/agent` with tests for the key, the text form, a job id
      only in an earlier message being ignored, "Great job: thanks" yielding none, and a multi-turn
      `MemorySaver` test where turn 2 without a job id clears turn 1's `indexingResult`
- [x] 11.7 **(corgi-agent-impl)** Keep document content out of the chat stream: tag the parse,
      classify and extract model calls so LangGraph's `messages` stream mode skips them (verify the
      current tag against the docs-langchain MCP before relying on it). Verify:
      `npm test -w @corgi-ai/agent` with a graph test streaming in `messages` mode that receives the
      final reply and none of the structured outputs
- [x] 11.8 **(corgi-api-impl)** Close the layering gaps: extend the `no-restricted-imports`
      patterns in `apps/api/eslint.config.ts` to relative paths (`**/dao/*`, `**/db/*`,
      `**/services/*` as applicable); and make the service tests pass a sentinel `tx` and assert
      every DAO call inside a transaction received it; add a PGlite test that a submission whose job
      insert fails leaves no document. Verify: `npm run lint -w @corgi-ai/api` with throwaway
      relative-import violations failing (then removed), and `npm test -w @corgi-ai/api`
- [x] 11.9 **(corgi-agent-impl)** Add the missing chunking assertion: a section with long paragraphs
      splits at paragraph boundaries before sentence boundaries. Verify: `npm test -w @corgi-ai/agent`
- [x] 11.10 **(documentation)** Fix stale docs: the `corgi-conventions` skill (deleted
      `tools/index.ts` references, the `import * as z` claim, the `initApi(app, { database })`
      example); the `corgi-agent-graph` skill (parse is a third model call; the output budget; the
      store timeout, grace period and job-id key); `README.md` (the parse length limit instead of
      "600 pages", `JOB_MAX_ATTEMPTS` and `INDEXING_POLL_GRACE_MS` in the env table, retries are
      bounded); `AGENTS.md` (env table). Verify: `npm run format:check` and
      `! grep -rn "tools/index.ts\|initApi(app, { database })" .agents/skills/corgi-*`
- [x] 11.11 **(corgi-agent-impl)** Full gate: `npm run check` from the repo root

## 12. Final review follow-ups

From the final `corgi-reviewer` pass. The stream leak comes first.

- [x] 12.1 **(corgi-agent-impl)** Tag the router's structured call with `NOSTREAM_TAG` in
      `src/graph.ts`, add `intent` to the streaming test's negative check, and assert the final reply
      through the `values` stream instead of setting `LANGCHAIN_CALLBACKS_BACKGROUND`. Verify:
      `npm test -w @corgi-ai/agent` with the streaming test passing under default env and receiving
      no router, parse, classify or extract output in `messages` mode
- [x] 12.2 **(corgi-api-impl)** Cap the expired-lease path: a `processing` job past its lease with
      `attempts >= JOB_MAX_ATTEMPTS` is not claimable or listed, and is moved to `failed` with the
      reason "Processing never finished." when encountered. Verify: `npm test -w @corgi-ai/api` with
      DAO and route tests for an expired-lease job below the cap reclaimed and one at the cap refused,
      unlisted and left failed with that reason
- [x] 12.3 **(corgi-agent-impl)** Report the stored outcome from the best-effort failure write: when
      the follow-up `recordResult(failed)` returns a terminal stored job, build the result and reply
      from it. Verify: `npm test -w @corgi-ai/agent` with a store whose accepted write times out after
      committing and whose failure write returns the stored acceptance; the run reports accepted
- [x] 12.4 **(corgi-agent-impl)** Make failure replies honest: when the reason will not change on
      retry (too long, no content, attempts exhausted) the reply states the reason and does not say
      "try again later"; transient failures keep the try-again wording. Verify:
      `npm test -w @corgi-ai/agent` with graph tests for a too-long document, an already-failed job at
      its cap, and a transient store failure
- [x] 12.5 **(corgi-agent-impl)** Cover "Store does not answer" end to end: a `processJob` test with a
      `recordResult` that never resolves, asserting the run completes, reports not stored, and claims
      no success. Verify: `npm test -w @corgi-ai/agent`
- [x] 12.6 **(corgi-agent-impl)** Cover the two uncovered scenarios: a test that
      `packages/shared/package.json` declares no `@langchain/*` dependency, and a test that a graph
      run completes while `processJob` for a polled job is still in flight. Verify:
      `npm test -w @corgi-ai/agent`
- [x] 12.7 **(documentation)** Fix the `corgi-agent-graph` skill: the
      `createIndexingGraph(model, deps)` and `createCorgiGraph(model, indexing)` examples, `FakeStructuredModel` in the canonical
      test, `graceMs` in the poller example, the `finish_reason` path, and the router now tagged; add
      `CORGI_JOB_ID_KEY` and the new constants to the AGENTS.md map. Verify: `npm run format:check`
- [x] 12.8 **(corgi-agent-impl)** Full gate: `npm run check` from the repo root

"Frontend types the corgi list and job polling" stays type-level until `apps/web` consumes it; it is
accepted as covered by `tsc` for task 8.2.

## Workflow follow-up

- Ask `corgi-reviewer` to review the work before reporting the change complete, and report its
  findings rather than only that it ran.
- Archive the change once the review requirements are satisfied, checking that `AGENTS.md` and the
  skills under `.agents/skills/` describe the architecture this change leaves behind.
