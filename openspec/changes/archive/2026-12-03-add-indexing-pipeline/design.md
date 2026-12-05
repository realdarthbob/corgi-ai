# Design

## Context

See `proposal.md` — Why. The constraints that shape this design are the repo's standing
invariants, not preferences:

- All `@langchain/*` code and dependencies live in `apps/agent`. `apps/api` and `packages/shared`
  stay free of them, and the production API image is verified to contain none.
- **Apps never import each other.** The web app talks HTTP to the API and the Agent Server protocol
  to the agent.
- **The API must start and serve while the agent is down**, and vice versa — an existing
  `agent-server` requirement. This is what rules out the API calling the agent.
- One database per app: the API owns `corgi_api` (pgvector enabled there by its own migration), the
  agent owns `corgi_agent` (threads and checkpoints).
- Every custom field of the top-level graph state is declared in `packages/shared`, enforced by a
  test in `apps/agent/src/graph.test.ts` because `tsc` cannot catch it.
- The test suite runs with **no credentials, no database and no network**. CI depends on it.

The indexing subgraph already exists in the right shape — `parser` → `embedder` → `acknowledge` in
`apps/agent/src/subgraphs/indexing/` — with every node returning `{}`.

Those constraints collide here: the LLM judgement must happen in the agent, the vectors must live
in the API's database, neither app may import the other, and neither may require the other to be
up. Resolving that collision is decisions 1 and 2; everything else follows.

## Goals / Non-Goals

**Goals**

- Two entry points, **one pipeline**. A document submitted through the chat and one uploaded
  directly must reach the same outcome by the same code path.
- One write produces both views — the corgi row and the embedded chunks — so they cannot diverge.
- Keep the services one-directionally dependent, so neither needs the other to start.
- Keep the whole suite credential-free, offline and serverless by injecting every external boundary
  (chat model, embedder, API client) as a narrow interface.
- Fix the embedding dimension deliberately and in one place, because pgvector columns are typed by
  dimension and changing it later costs a migration plus a full re-embed.

**Non-Goals** (design-level; see the proposal's Out of Scope for the feature boundary)

- No shared transaction across the agent and the API. Consistency comes from making the terminal
  write atomic and idempotent, not from distributed transactions.
- No general-purpose queue or scheduler. The jobs table _is_ the queue, at this volume.
- No abstraction over embedding providers beyond the one interface needed for testing.
- No authentication between the agent and the API. Nothing in this repo is authenticated yet.

## Decisions

### 1. The API owns the data; the agent calls it over HTTP

The agent does the LLM work (classify, extract, chunk, embed) and records the result against the
job. The API writes the corgi, the chunks and the job's finished state in one transaction.

**Alternatives considered.** _Agent owns everything in `corgi_agent`_: simplest for the agent, but
the frontend's list view would then have to come from the agent, or the API would read the agent's
database — breaking database ownership either way. _API runs the whole pipeline_, calling Anthropic
through the raw SDK (legal, since that is not LangChain): duplicates the AI layer and makes the
agent's indexing branch a proxy. _Agent opens its own pool onto `corgi_api`_: least code, but two
apps writing one database against the stated rule.

**Costs accepted.** A new agent → API traffic direction (the README architecture diagram needs
updating), an `API_URL` variable in the agent, and embedding vectors crossing the wire — roughly
10–30 KB of JSON per embedding vector, fine at this document volume and the main thing to revisit if
ingestion ever becomes bulk.

### 2. Submission and processing are separated by a job, and the agent pulls

Both entry points do the same thing: store the document and record a `PENDING` job. What differs is
only **what triggers processing**.

```
                 POST /api/v1/documents  (multipart + notes)
                 -> document + PENDING job, returns both ids
                        |
        +---------------+----------------+
        |                                |
   direct upload                    chat submission
   (no conversation)                (user is watching)
        |                                |
   nobody claims it                 the run claims its own job
        |                                |
   agent poller claims it           same processJob(jobId)
        |                                |
        +---------------+----------------+
                        |
            ONE pipeline in the agent:
            claim -> classify -> extract -> chunk -> embed
                        |
            POST /api/v1/jobs/:id/result   (one tx)
                        |
            SUCCEEDED + ACCEPTED | SUCCEEDED + REJECTED | FAILED
```

**Why pull, not push.** Having the API start an agent run on submission would make the two services
mutually dependent and break the existing requirement that the API serves with the agent down; it
would also need retry, backoff and dead-lettering in the API for an agent that is not up. With the
agent claiming `PENDING` jobs, the dependency stays one-directional, a down agent just means jobs
wait, and retry is free because the job never left the queue.

**Costs accepted.** Polling latency for the direct path (bounded by the interval), and the claim
must be atomic — see decision 4. _Corrected after review:_ the chat path is **not** automatically
unaffected — with polling on, the poller would usually claim a chat-submitted job before the user
asks for it. The poller therefore skips jobs younger than a grace period
(`INDEXING_POLL_GRACE_MS`), leaving them to the conversation that submitted them; a job nobody asks
for is picked up once the grace period passes.

_Alternative kept in reserve:_ push with the poller as a safety net. If latency on the direct path
ever matters, adding a push is additive and the poller stays as the recovery path.

### 3. No MCP server — an injected HTTP client typed by shared schemas

MCP earns its keep when **unknown or multiple LLM clients** need the tools, or when tools must be
discovered at runtime. Here the only consumer is the agent, which this repo owns. An injected
client whose request and response shapes are Zod schemas in `packages/shared` gives the same
capability and is type-checked against the API at build time.

An MCP layer would cost a transport to operate and secure, a second schema definition in MCP JSON
Schema that can drift from the Zod one, and an MCP client dependency in the agent — indirection
whose only consumer is code we own. The `.mcp.json` servers already in this repo are the
_consuming_ direction (reading LangChain's docs), which is not an argument for publishing one.

**Revisit when** a second consumer appears — Claude Desktop, a CLI, or an external agent needing to
index corgis. The endpoints are deliberately tool-sized (one operation each, no chat-specific
assumptions), so publishing them over MCP later is additive and changes nothing in the pipeline.

**A note on shape, to avoid a known trap.** The client is an **injected interface used by graph
nodes**, not a model-facing `tool()`. The pipeline is deterministic — the model is used _inside_
`classify` and `extractProfile`, it does not choose tool calls. `apps/agent/src/tools/index.ts`
already holds an indexing tool bound to nothing, which does nothing; this change must not add a
second decoy. Wrapping the same client in a `tool()` is what to do later _if_ the model should
decide to index something on its own initiative.

### 4. The jobs table is the queue; claiming is atomic

`POST /api/v1/jobs/:id/claim` transitions `PENDING → PROCESSING` conditionally — in SQL terms,
`UPDATE ... SET status='processing', attempts=attempts+1, lease_expires_at=now()+interval
WHERE id=$1 AND status='pending' RETURNING *`. No rows returned means somebody else has it, and the
endpoint answers `409`. That makes "claimed exactly once" a property of the database rather than of
careful sequencing, which matters because the poller and a chat run can race for the same job.

The claim response **includes the original file** (decision 16), so claiming costs one round trip instead of
two.

**Lease, not lock.** A crashed agent would hold a transactional lock forever, so `PROCESSING`
carries `lease_expires_at`; a job past its lease is claimable again. `attempts` is incremented on
claim so a document that crashes the pipeline repeatedly is visible rather than looping silently.

**Retries are bounded.** _Added after review:_ a `failed` job is claimable only while
`attempts < JOB_MAX_ATTEMPTS` (API env, default 3). Without the cap a document that fails the same
way every time — too long to parse, a type mismatch, a provider 4xx — is re-parsed by Claude on
every poll forever, which is the most expensive call in the pipeline. The claimable list orders
`pending` jobs before `failed` ones, so retries never starve new work. A job at the cap stays
`failed` with its attempts and reason readable; re-indexing it is out of scope. _Extended after the final review:_ the cap
also covers a `processing` job whose lease expired — a document that crashes the agent would
otherwise be re-claimed every lease period forever. An expired-lease job at the cap is moved to
`failed` with a reason saying processing never finished, instead of being claimed.

`GET /api/v1/jobs?status=pending` is the poller's list. At this volume a plain indexed query is
enough; `FOR UPDATE SKIP LOCKED` is the move if several agent instances ever poll at once.

### 5. Status and outcome are separate fields

`status` answers _did the pipeline run_ (`PENDING`, `PROCESSING`, `SUCCEEDED`, `FAILED`); `outcome`
answers _what it decided_ (`ACCEPTED`, `REJECTED`, null while unfinished). A document that is not
about a corgi is a **successful job with a rejected outcome** — not a failure.

This is what lets retry be automatic and safe: retry everything `FAILED`, never anything
`SUCCEEDED`. A flat enum folding `REJECTED` into the status would force every retry path to
special-case it, and folding rejection into `FAILED` would make "retry all failures" re-run
documents that were correctly refused.

### 6. One terminal endpoint, not three

`POST /api/v1/jobs/:id/result` takes a discriminated union — accepted (profile + chunks + vectors),
rejected (reason), or failed (reason) — rather than separate ingest, reject and fail endpoints.
One endpoint means one transaction, one idempotency key (the job id), and one shared Zod union that
makes an accepted result without its chunks unrepresentable.

Recording a result for a job that has already finished returns the stored result and writes
nothing, so a retry after a lost response is safe. **The processor reports what the API returned**,
not what it computed: if another processor recorded first (for example after a lease expired
mid-run), the stored outcome is the truth, and the reply and `indexingResult` are built from it.

Both HTTP clients in the agent — the store and the embedder — abort a request after a bounded time
(`AbortSignal.timeout`), so an API or provider that accepts a connection and never answers cannot
hold a lease or stall the poller. When the best-effort failure write that follows a lost response comes
back with a stored terminal job, that stored job — not the failure — is what the run reports.

**Streaming.** The parse, classify, extract **and router** model calls are tagged
`langsmith:nostream`, so LangGraph's `messages` stream carries none of their structured output. The
final reply is a node-built `AIMessage`; under default callback settings it reaches the client
through the `values` stream rather than as `messages` tokens, so tests assert it through `values`
and do not depend on `LANGCHAIN_CALLBACKS_BACKGROUND`.

### 7. Data model

```
corgis            id, name, normalized_name (unique), breed (pembroke | cardigan, nullable),
                  age/birth_date, description, created_at, updated_at    <- THE LIST VIEW
                     | 1..n
documents         id, corgi_id (null until accepted), filename, mime_type, byte_size,
                  content (bytea, the original file), parsed_markdown, title,
                  document_kind, document_date (all four null until accepted),
                  notes, submitted_at
                     | 1..1 (per attempt to index it)
indexing_jobs     id, document_id, status, outcome, reason, corgi_id,
                  attempts, claimed_at, lease_expires_at, created_at, updated_at
                     |
document_chunks   id, document_id, corgi_id, chunk_index, content,
                  embedding vector(N), N = the Voyage model's size      <- THE AI SEARCH
                  + HNSW index on embedding, btree on corgi_id
```

**Why `documents` and `indexing_jobs` are separate tables.** A document is content with chunks
hanging off it; a job is one attempt at processing it. Collapsing them would mean a future
re-index needs a second row duplicating the content, and it would mix a lifecycle that churns with
content that does not.

`normalized_name` carries the dedup rule as a unique constraint, so identity is enforced by the
database rather than by a race-prone read-then-write. `corgi_id` is denormalized onto the chunk so
retrieval can filter by corgi and attribute an answer without a join.

### 8. Embeddings: Voyage AI, called over HTTP

**Claude has no embeddings endpoint** — verified against the Claude API reference: the surface is
Messages, Batches, Files, Token Counting and Models, with nothing for embeddings. RAG here therefore
requires a second provider, which is a real operational consequence of the feature, not an
implementation detail.

_Revised: an earlier version chose OpenAI `text-embedding-3-small` at `vector(1536)`._ **Voyage AI**
is chosen instead: it is Anthropic's recommended embeddings partner and strong on retrieval. The
model (`voyage-4` per the current LangChain docs, or `voyage-3.5`) and its output dimension (1024
by default for `voyage-3.5`) are **settled by a spike task before the migration is written**, and
the vector column is sized to match.

**No SDK.** LangChain JS ships `VoyageEmbeddings` only inside `@langchain/mongodb`, which would pull
a MongoDB package into the agent for one call. The `Embedder` interface is a single
`embed(texts): number[][]`, so its implementation is a `fetch` call to Voyage's embeddings endpoint
with `VOYAGE_API_KEY`, mapping errors to the same typed failures as the rest of the pipeline.
Documents are embedded with Voyage's document input type, leaving query embedding to retrieval.

The embedder aborts a request after 60 s, and batches stay under 256K tokens counted with
`cl100k_base` against Voyage's 320K limit — a margin for the different tokenizer.

_Alternatives kept:_ OpenAI `text-embedding-3-small` (1536) and a local model via Ollama or
transformers.js (no key, lower retrieval quality) both fit behind the same interface.

The dimension is written into the migration and asserted in a test, so a provider swap fails loudly
rather than silently storing incomparable vectors.

**Spike result (9.1).** Settled from Voyage's documentation: model **`voyage-4`**, output dimension
**1024** (the default; 256, 512, 1024 and 2048 are allowed), so the column is `vector(1024)` and
`EMBEDDING_DIMENSIONS` is 1024. Context is 32K tokens per input; a request takes at most 1000 inputs
and 320K tokens. `POST https://api.voyageai.com/v1/embeddings` with `Authorization: Bearer
$VOYAGE_API_KEY` and body `{ input: string[], model, input_type, output_dimension?, truncation? }`;
the response is `{ data: [{ embedding, index }], model, usage: { total_tokens } }`. Indexed chunks use
`input_type: "document"`. Batch inputs to stay inside the 1000-input and 320K-token limits.

### 9. Write the vectors with Drizzle, not a LangChain vector store

The API does the writing and must stay free of `@langchain/*`, so chunks are inserted as ordinary
rows with a pgvector column. The agent only produces the float arrays.

**Verified:** `PGVectorStore` _does_ exist for JavaScript in `@langchain/community` (constructed via
`PGVectorStore.initialize(embeddings, config)` over a `pg` PoolConfig, with configurable column
names and cosine / innerProduct / euclidean distance strategies). It was **not** chosen: it would
have to live in the agent, which would mean the agent connecting straight to `corgi_api` and
undoing decision 1, and it owns its own table layout rather than one joined to `corgis`. Also
verified: LangChain's pgvector _guides_ are Python-only (`langchain_postgres`), so there is no
first-party JS pgvector package to reach for — the community store is the only option, and we are
declining it deliberately.

### 10. Classification and extraction are two model calls, and breed is a closed enum

`classify` returns `{ isDog, isCorgi, confidence, breed?: 'pembroke' | 'cardigan', reason }` and
gates the pipeline; `extractProfile` then pulls the structured profile. Separating them keeps the
gate cheap and its output small enough to validate strictly, and means a rejection costs one call
rather than two. Both use `withStructuredOutput` with a Zod schema and are re-validated with Zod on
the way out, per the repo's convention.

The gate is **sharp on breed and forgiving on silence**: exactly two breeds qualify — Pembroke and
Cardigan Welsh Corgi — and any other dog is rejected, but a document that calls its subject a corgi
without naming the variant is accepted with the breed left empty. A feeding plan for "Biscuit" may
never name a breed, and refusing it would make the product hostile. A crossbreed is accepted and
recorded as whichever corgi breed its parentage names, with no third enum value.

Because the breed domain is closed, it is an enum in the classifier schema _and_ a constrained
column in the database, so an unrecognized breed cannot reach storage even if a prompt change lets
one through the model. (An earlier draft of this change instead auto-accepted an unstated breed only
when the dog was already in the registry; that rule was replaced by the one above.)

### 11. Injected boundaries keep the tests offline

The subgraph factory stays env-free, per `corgi-agent-graph`. Two narrow interfaces are injected
alongside the chat model:

- `CorgiStore` — `listPendingJobs`, `claimJob`, `recordResult`, implemented over `fetch` against
  `API_URL`, mapping a non-2xx or unreachable API to a typed failure rather than throwing raw.
- `Embedder` — `embed(texts): number[][]`.

`processJob(deps, jobId)` is a plain function of those dependencies, called by both the graph node
and the poller — which is what keeps two triggers from becoming two pipelines. Tests pass fakes for
all three. On the API side, routes keep the existing injected-deps shape from `src/routes/health.ts`
but are injected **services**, not database stores (decision 15); services are unit-tested against
fake DAOs, and only DAO behaviour is tested against PGlite.

The poller is **not** a graph. It is a loop with a configurable interval that can be disabled by
configuration, so the test suite and a second instance can run without a background worker.

### 11a. Pipeline working data stays inside `processJob`

The indexing subgraph's private state holds only `jobId` (plus the shared `indexingResult`). The
document's text, classification, profile and chunks live inside `processJob` instead of state
channels, because the poller runs the same function with no graph to hold them; channels only the
graph could fill would be unused decoys.

### 12. Spike result: native Drizzle `vector`, and PGlite loads pgvector (settles decision 9's open risks)

Verified in task 2.1 against `drizzle-orm` 0.45.4 and `@electric-sql/pglite` 0.4.x:

- **Drizzle declares the column natively.** `vector('embedding', { dimensions: 1536 })` from
  `drizzle-orm/pg-core` is typed `number[]`, emits `vector(1536)` in the migration, and no
  `customType` is needed (the dimension itself was later changed to the Voyage model's size,
  decision 8). The HNSW index is `index(...).using('hnsw', t.embedding.op('vector_cosine_ops'))`
  and generates `USING hnsw ("embedding" vector_cosine_ops)`.
- **PGlite supports vectors.** `new PGlite({ extensions: { vector } })` with
  `vector` from `@electric-sql/pglite/vector` applies `0000_enable_pgvector.sql`, accepts a
  `vector(1536)` column, creates the HNSW index and round-trips a 1536-float insert through
  Drizzle. A wrong-dimension insert is rejected. The Risks fallback (keeping vectors out of the
  PGlite assertions) is therefore **not** needed.
- **Breed is a `pgEnum`** (`corgi_breed`), as are job status and outcome, so the database refuses
  any other value and the TypeScript union comes from the same declaration.

### 13. Spike result: a background loop runs inside the Agent Server process (settles the first Risk)

Verified in task 7.1 against `@langchain/langgraph-api` 1.7.2. `startServer()` does not block for
the life of the server: its promise resolves, once the HTTP server is listening, with
`{ host, cleanup }`. Anything started after the `await` shares the event loop with the server's
workers, and `cleanup()` flushes storage and closes the server, which is the hook for a graceful
shutdown. `src/server.ts` therefore starts the poller after `startServer` and, on `SIGINT` /
`SIGTERM`, stops it (waiting for the job in flight) before calling `cleanup()`. The library
installs no signal handlers of its own here, so the entrypoint owns them.

Confirmed by running the real `src/server.ts` with fake keys and an unreachable API: `GET /ok`
answered 200 while the poller logged one skipped poll per interval, and `SIGTERM` stopped the poller
and printed the server's flush message before exit. The separate `npm run worker` entrypoint is
therefore **not needed**. The poll timer is `unref`'d and `stop()` clears it, so a loop that is
started and stopped leaves no handle open (covered by a fake-timer test).

### 14. The retired indexing tool is deleted, not wired in

`apps/agent/src/tools/index.ts` held a model-facing `indexing` tool bound to nothing. It is
**deleted**. The pipeline is deterministic (decision 3): the router already decided the intent, the
job id comes from the conversation, and the model is only used inside classification and
extraction, so there is no tool call for a model to choose. Wiring the tool in would have put a
second, model-driven path beside `processJob`, which is the decoy this change set out to avoid.
Wrapping the injected `CorgiStore` in a `tool()` remains the move if the model should one day index
on its own initiative.

### 15. The API is layered: routes → services → DAOs, with utils beside them

`apps/api` is organised as a three-tier application. Each layer depends only on the one below it,
and every dependency is injected as a narrow interface so each layer is testable on its own.

```
src/routes/     API layer      HTTP only: parse and Zod-validate input, call ONE service method,
                               map its typed outcome to a status code and body. No Drizzle, no SQL.
src/services/   service layer  business rules and transaction boundaries. No Fastify types.
src/dao/        data access    Drizzle queries against a db-or-transaction handle; returns plain
                               domain objects. No HTTP, no business decisions.
src/utils/      utilities      stateless helpers any layer may use: MIME resolution and the
                               supported-type check, name normalisation, safe error replies.
src/db/         infrastructure client, schema, migrations — unchanged.
```

**What lives where, concretely.**

- _Documents_: the route reads the multipart parts and validates the note; `DocumentService.submit`
  resolves the MIME type, checks it against the supported set and the size limit, and in one
  transaction asks `DocumentDao` and `JobDao` to insert the document (with its original file) and
  its pending job. A refused type is a typed service outcome (`unsupported_type`) that the route
  maps to 415; a refused size is mapped to 413.
- _Jobs_: `JobService` owns the rules — what is claimable, the lease length, that a result for a
  `succeeded` job returns the stored job and writes nothing, that a result for a job not
  `processing` is refused, and which terminal state each result kind produces. `JobDao` holds the
  queries.
- _Corgis_: `CorgiService` owns identity (normalising the name via utils) and the merge rule (known
  details win, missing ones are filled); `CorgiDao` holds the upsert and the list query.

**Atomicity stays in SQL, inside the DAO.** Two rules cannot be split into "service decides, DAO
executes" without reintroducing races, so their SQL stays in the DAO and the service calls them as
single operations: the conditional claim (`UPDATE ... WHERE id = $1 AND <claimable> RETURNING`),
and the corgi upsert's `coalesce` merge (`ON CONFLICT (normalized_name) DO UPDATE`). The service
still states the rule — it passes the claimable predicate's inputs (lease seconds, now) and names
the merge policy — and the DAO comment points back to the service that owns it.

**Transactions are opened by services.** A service calls `db.transaction(tx => ...)` and passes
`tx` to every DAO call inside it, so the one-transaction terminal write (decision 6) is visible in
the service that owns it rather than buried in a query file. DAO functions accept either the root
handle or a transaction handle through the existing `AppDatabase` type.

**Enforced, not just documented.** `apps/api/eslint.config.ts` gets `no-restricted-imports`
boundaries: `src/routes/**` may not import `@/dao/*`, `@/db/*` or `drizzle-orm`; `src/services/**`
and `src/dao/**` may not import `fastify` or `@fastify/*`; `src/utils/**` may import none of the
other layers. A boundary violation fails `npm run lint`, and therefore CI.

**Why.** Today the business rules for claiming, idempotency, identity and merge sit inside
`src/db/jobs.ts` next to the queries, and the submission flow sits inside the route handler, so
neither can be tested without PGlite or `app.inject`. Separating them makes the rules unit-testable
against fake DAOs and keeps routes trivially thin as more resources (search, retrieval) arrive.

**Not changed.** Endpoints, status codes, request and response shapes, the data model and every
spec scenario are unchanged; this is a structural refactor of groups 3–4 and the existing tests are
its regression suite.

### 16. Claude parses every document, in the agent; the API only stores the file

_Revised: an earlier version of this decision extracted text in the API with `unpdf` and refused
textless files at upload. That was replaced so that scanned PDFs and photos of paper records can be
indexed, and so that every format reaches the pipeline in one shape (decision 17)._

The API checks only the declared type and the size of an upload, stores the **original file** in
`documents.content`, and records the pending job. It parses nothing. The claim response carries the
file (base64) and its MIME type. The agent's first step sends it to Claude — a `document` block for
PDF and plain text, an `image` block for PNG / JPEG / GIF / WebP — and asks for the unified
structure as structured output, validated with Zod.

**Supported at submission:** PDF, PNG, JPEG, GIF, WebP, plain text and Markdown, up to 10 MB.
Anything else, `.docx` included, is refused with 415 naming the supported types: Claude does not
read office formats natively, and converting them is out of scope.

**What moves from submission to processing.** A file with nothing readable in it (a blank PDF, an
illegible photo) can no longer be refused while the upload is open. It is stored, and processing
ends it as a **succeeded job with a rejected outcome** whose reason says no readable content was
found — not a failure, so it is never retried (decision 5).

**Costs accepted.**

- One more Claude call per document, and the parse output is the whole document as Markdown, so a
  long file costs output tokens proportional to its length.
- **Limits.** A request may be at most 32 MB and a PDF at most 600 pages on the configured model; the
  10 MB upload cap keeps the request inside the first. _Corrected after review:_ the binding limit is
  the parse call's **output** budget, `PARSE_MAX_OUTPUT_TOKENS` in `constants.ts` (16000 — about
  12K words of Markdown), not a page cap. A text or Markdown file is measured in tokens before the
  call and refused when it cannot fit; a parse that stops because it reached the output budget is
  detected from the model's stop reason. Both fail with the reason "The document is too long to
  index." rather than being silently truncated or reported as unreadable. The README states this
  limit instead of advertising 600 pages.
- Original bytes now live in `corgi_api` (bounded by the upload cap), and they cross the wire once,
  inside the claim response.
- Parsing is no longer deterministic. Chunking still is (decision 18), so the same parsed Markdown
  always yields the same chunks.

**Why not keep a parser and use Claude only as a fallback.** Considered and declined: it keeps two
extraction paths whose output differs in shape, which is exactly what decision 17 removes.

**Spike result (9.1).** Verified against `@langchain/anthropic` 1.6.5 by capturing the real
request body from a `ChatAnthropic` whose `fetch` was replaced (no network): both a PDF and an image
block reach the Anthropic request intact, in the same user message as a text block, with
`withStructuredOutput` in both `method: 'jsonSchema'` (`output_config.format`) and `'functionCalling'`
(forced `tool_choice`). Two input shapes convert identically:

- LangChain standard blocks: `{ type: 'file', mimeType: 'application/pdf', data: <base64> }` becomes
  `{ type: 'document', source: { type: 'base64', media_type, data } }`, and
  `{ type: 'image', mimeType: 'image/png', data: <base64> }` becomes
  `{ type: 'image', source: { type: 'base64', media_type, data } }`. **Use these**, so the parse
  node is not tied to Anthropic's wire format.
- Anthropic-native `document` / `image` blocks with `source` pass through unchanged.

Caveat: `data` must be raw base64, not a `data:` URL. Anthropic accepts base64 `document` sources only
for PDF; plain text and Markdown must not be sent as a base64 `file` block, so decode them and send
them as a `text` block (or an Anthropic `text` document source). That last point comes from
Anthropic's document API, not from this spike's capture.

### 17. One unified structure for every parsed document

Every format is parsed into the same `parsedDocumentSchema`, exported from `packages/shared` so the
agent produces it and the API stores it against one definition:

```
parsedDocument   markdown        the whole document as Markdown — headings, lists and tables kept
                 title           short title, or null
                 documentKind    vet_record | vaccination | pedigree | feeding_plan |
                                 training_note | other
                 documentDate    ISO date the document is about, or null
```

Markdown is the body because headings, lists and tables survive in it, models read and write it
reliably, and it is what the splitter divides on. The metadata fields are typed columns-to-be for
filtering, not text to embed. The classifier and the profile extractor (decision 10) read the
Markdown, not the file, so they are unchanged by this decision. An accepted result carries the
parsed document and the API stores the Markdown in `documents.parsed_markdown` with the metadata.

The user's free-text note is prepended to the Markdown for classification, extraction and chunking,
but is **not** stored in `parsed_markdown` (it already lives in `documents.notes`). Consequence
accepted: a chunk can contain note text that is not in `parsed_markdown`, so retrieval may cite a
user's note as document content.

### 18. Chunking is a recursive token split, not AI-based

The Markdown is divided by a deterministic recursive splitter: on headings first, then paragraphs,
then sentences, then words, until each chunk fits a token budget — **about 512 tokens with about
64 tokens of overlap**, measured in tokens rather than characters. No model decides where a chunk
ends. Each chunk is prefixed with its heading path (for example `Biscuit › Vaccinations › Rabies`)
before embedding, which keeps a short chunk attributable to its section.

`@langchain/textsplitters`' Markdown-aware recursive splitter with a token length function is the
implementation, in `apps/agent`. The budget and overlap are constants, and a test pins that the same
Markdown always yields the same chunks.

## Risks / Trade-offs

- **Running a background loop inside the Agent Server process — verified (decision 13).**
  `@langchain/langgraph-api` is pinned exactly at `1.7.2` and `startServer()` owns the process
  lifecycle. Prove early that a loop can be started alongside it and shut down gracefully; if not,
  the poller becomes a separate entrypoint (`npm run worker`), which changes deployment but nothing
  in the pipeline.
- **PGlite may not support pgvector out of the box** → the likeliest place this change stalls, and
  **unverified**. Prove it in the first task. Fallback: keep the vector column out of the
  PGlite-backed assertions and test the transaction on the non-vector columns, accepting that the
  vector column is only exercised manually.
- **Drizzle 0.45's pgvector column support is unverified** → may need `customType`. Settle it in the
  same first task; it changes only `schema.ts`.
- **`FakeEmbeddings` in `@langchain/core/utils/testing` is assumed, not verified.**
  `FakeListChatModel` and `FakeVectorStore` are confirmed to exist there. If the embeddings fake is
  absent, a hand-written `Embedder` stub is trivial — the interface exists precisely for this.
- **Double processing if the claim is not truly atomic** → the single most important correctness
  test in the change: two concurrent claims, exactly one winner. Test it directly against PGlite.
- **Lease tuning is a guess** → too short re-processes a slow document, too long strands a crashed
  one. Make it configurable and start generous.
- **Polling latency on the direct path** → bounded by the interval, and invisible on the chat path.
  Push is the escape hatch if it matters.
- **The embedding dimension is load-bearing** → baked into the migration. Changing providers later
  needs a migration _and_ a re-embed of every chunk. Mitigated by asserting the dimension in a test.
- **A second AI provider key is now required to index** → the agent fails fast at startup naming the
  missing variable, as it already does for `ANTHROPIC_API_KEY`.
- **Claude parsing is the new cost and the new failure point** → one more model call per upload,
  output proportional to document length, and a non-deterministic transcription. Bounded by the
  10 MB cap and a page cap; a parse that fails or overflows records the job failed with a reason.
- **`@langchain/anthropic` passing PDF and image blocks through to Claude** — verified by the 9.1
  spike (decision 16).
- **Original files in Postgres** → bounded by the 10 MB upload cap; object storage is the move if
  volume grows.
- **The job and result endpoints are unauthenticated** → anything that can reach the API can create
  jobs and write corgis. Consistent with the current state of the repo and called out as out of
  scope, but a real exposure once this is deployed anywhere public.
- **The classifier can be wrong in both directions** → a wrongly rejected document is recoverable
  only by submitting another, since re-indexing is out of scope. The reason is stored so these are
  at least diagnosable.
- **No Docker Compose yet** → the manual end-to-end check needs a locally installed Postgres with
  both databases. Does not affect the automated suite.

## Migration Plan

One forward migration adding the four tables, generated by `drizzle-kit` and committed beside
`drizzle/0000_enable_pgvector.sql`, which already guarantees the `vector` extension is present.
There is no existing data, so there is nothing to backfill and no compatibility window. Rollback is
dropping the four tables; the only consumers are the endpoints added in this change.

Because the poller is the last thing built and can be disabled by configuration, the chat path can
ship and be used before the direct-upload path is finished.

## Open Questions

Safely deferrable — none of these change the specs, the approach or the task breakdown:

- Chunk size and overlap. Start with a conservative character-based split and tune once there are
  real documents and real retrieval to measure against.
- HNSW index parameters (`m`, `ef_construction`). The defaults are fine at this volume.
- The polling interval and lease duration's eventual production values.
- Whether to move original files from Postgres to object storage once volume grows (decision 16).
- Whether profile extraction should also capture microchip number, which would give identity a far
  stronger key than a name.
