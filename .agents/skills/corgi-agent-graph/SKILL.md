---
name: corgi-agent-graph
description: Use when writing or changing LangGraph code in the corgi-ai agent app (apps/agent) - graphs, subgraphs, nodes, routers, state schemas, tools or the agent's Claude model wiring. Covers the env-free factory pattern, the shared state contract and testing graphs with fake chat models.
---

# Working on the Corgi agent graph

`apps/agent` is a standalone process on :2024 serving graphs over the LangGraph Agent Server
protocol. It owns **all** `@langchain/*` dependencies in this repo; `apps/api` and
`packages/shared` must stay free of them.

Read `corgi-architecture` for where agent code goes and `corgi-conventions` for imports, env and
dependency rules, and follow its surgical-changes
and comment rules here unchanged: touch only the nodes, state, prompts and tests the task names,
and write **only critical comments** — in nodes, state, prompts and tests alike. For questions about the
LangChain stack itself — which abstraction to reach for, current library APIs — use
`langchain-build-agent` and the `docs-langchain` / `reference-langchain` MCP servers; the
stack moves fast, so verify recalled APIs against them rather than trusting memory. This skill
is specifically how graphs are structured *here*.

## Graph factories take a model and read no environment

Every graph and subgraph is built by a factory whose inputs are injected: a `BaseChatModel`, the
`IndexingDeps` (`{ store, embedder }`), and for the root graph an optional
`BaseCheckpointSaver`. A subgraph takes the model and the deps; it inherits the parent's
checkpointer.

```ts
export const createCorgiGraph = (
  model: BaseChatModel,
  indexing: IndexingDeps,
  checkpointer?: BaseCheckpointSaver
) =>
  new StateGraph(CorgiState)
    .addNode('router', router(model))
    .addEdge(START, 'router')
    .compile({ name: 'Corgi AI', description: '...', ...(checkpointer && { checkpointer }) });
```

The checkpointer is a parameter so tests can exercise multi-turn behavior on one thread with a
`MemorySaver`, while the server's instance chooses the real store. The spread form is needed
because `exactOptionalPropertyTypes` rejects passing `checkpointer: undefined`.

The factory must not touch `env`, construct a `ChatAnthropic`, or open a connection. Those
belong in the module that the server registers, so that a test can call the factory with a
fake model and need no API key.

Here the root factory lives in `src/graph.ts`, which imports nothing from `@/env.ts`. The model,
store and embedder are built from `env` in `src/runtime.ts`, shared by the registered instance in
`src/agent.ts` (which adds the checkpointer and calls `createCorgiGraph`) and by the poller in
`src/server.ts`. Those and `env.ts` are the only modules that read `env`. Tests
import `src/graph.ts` and never `src/agent.ts`; `src/graph.test.ts` proves the import needs no
key by loading it in a child process with `ANTHROPIC_API_KEY` unset.

Nodes follow the same rule — a node that needs a model is a function of the model:

```ts
export const parser = (model: BaseChatModel): GraphNode<typeof IndexingState> => {
  return async (state) => { /* ... */ };
};
```

Prefix a parameter you don't use yet with `_`, or lint fails.

## State comes from the shared contract

The `agent-contract` capability requires that **every custom field of the top-level graph's
state be defined in `packages/shared`** so the web app can type `useStream` without importing the
agent. The messages channel stays out of shared, because its types are LangChain's. The top-level
state is exactly `messages` plus the shared shape:

```ts
export const CorgiState = new StateSchema({
  messages: MessagesValue,
  ...corgiAgentStateSchema.shape
});
```

A test in `src/graph.test.ts` compares `CorgiState`'s fields to that set and fails naming any
extra key, because `tsc` cannot catch a field that was added to the graph but not to shared.

**Subgraph state is not part of the contract.** A compiled subgraph added with `addNode`
exchanges only the keys it shares with the parent; its other keys are private and invisible to
the parent and to clients. Share `messages` so the subgraph can read the conversation and append
its reply, and keep its working state on the subgraph's own `StateSchema`. Here `messages` is
shared with the parent and `documentPath` is private to the subgraph:

```ts
const IndexingState = new StateSchema({
  messages: MessagesValue,
  documentPath: z.string().default('')
});
```

Never add a subgraph's state to the parent as a field of its own: with no shared key it reaches
nothing, and it breaks the contract.

Adding a field to the graph's state means adding it to `corgiAgentStateSchema` in
`packages/shared/src/agent.ts` first. The web app types the stream as
`{ messages: Message[] } & CorgiAgentState` — never `typeof graph`.

The graph is registered under `CORGI_ASSISTANT_ID` from `@corgi-ai/shared`, never a string
literal.

## Layout

```
src/graph.ts                     root state, router, branches and factory (env-free)
src/agent.ts                     the registered instance: runtime deps plus a checkpointer
src/runtime.ts                   model, CorgiStore and Embedder built from env
src/constants.ts                 routing keys and other constants
src/prompts/<area>.ts            model prompts, one file per area (router.ts, indexing.ts)
src/indexing/                    processIndexingJob, CorgiStore (HTTP), Voyage Embedder, chunking, tokens, poller
src/subgraphs/<name>/state.ts    the subgraph's Zod shape and StateSchema
src/subgraphs/<name>/nodes.ts    its nodes, one exported function each
src/subgraphs/<name>/index.ts    its factory
src/persistence/                 thread and checkpoint storage
```

- Named exports throughout.
- Prompts live in `src/prompts/`, never inline in nodes or in `constants.ts`.
- Routing keys live in `constants.ts`, declared `as const` so the values stay
  literal types rather than widening to `string` and silently failing to match the state's
  enum.
- A subgraph is added as a node: `.addNode('indexing', createIndexingGraph(model, deps))`.
- A conditional edge gets a typed `ConditionalEdgeRouter` and must list its targets:
  `.addConditionalEdges('router', routingDecision, ['indexing', 'search', 'fallback'])`. Type its
  `Nodes` with `Exclude<NodeNames, 'router'>` — `Omit` does not subtract from a string union.
- The router records the intent in state and **appends no message**; the routing decision is
  internal. On an answer that fails its Zod check it returns `{ intent: undefined }` explicitly,
  because `intent` is checkpointed and an omitted key would let the previous turn's intent pick
  the branch.
- **Every branch ends the run with an assistant reply to the user**, including `fallback`, which
  says the request was not understood. Never route a branch to `END` without appending one.

## Structured output and tools

Classify with a Zod schema built from the shared enum, so the router cannot return an intent
the state will not accept. Tag the call with `NOSTREAM_TAG` so the routing JSON never reaches
the client's `messages` stream:

```ts
const routerSchema = z.object({ intent: corgiIntentSchema });
const classifier = model
  .withStructuredOutput(routerSchema, { method: 'jsonSchema' })
  .withConfig({ tags: [NOSTREAM_TAG] });
```

Validate all LLM structured output with Zod, re-parsing the model's answer with `safeParse` and
treating a failure as a failed step rather than trusting the schema handed to the model.

**A deterministic pipeline uses an injected client, not a model-facing tool.** The indexing
branch knows what to do; the model only works inside `parse`, `classify` and `extract`. So the agent calls
the API through the injected `CorgiStore`, and no `tool()` is bound to a model. A tool is only
real once it is bound to a model or reached from a node — the old indexing tool was neither and
was deleted. Reach for a `tool()` only if the model should decide to act on its own
initiative, and wrap the same client when it does.

## The injected store and one pipeline for two triggers

`src/indexing/store.ts` defines the narrow `CorgiStore` and `createHttpCorgiStore(baseUrl, fetch?)`
over the API's endpoints. Every method returns `{ ok: true, value } | { ok: false, failure }` with `failure` one
of `conflict` (409, a normal "someone else has it"), `not_found` (404) or `unavailable` (any other
status, a connection error or a body that fails the shared Zod schema) — it never throws. Both
directions use the schemas from `@corgi-ai/shared`.

`processIndexingJob(model, { store, embedder }, indexingJobId)` in `src/indexing/process-job.ts` is
the single pipeline for one document: claim, parse, classify, extract, chunk, embed, record. The
chat branch and the poller both call it, so there is one code path. Failure reasons recorded on a
job and shown to a user are fixed strings; never put an `err.message` in one, since it can carry keys or connection strings.

**Parse step.** The claim carries the original file (`contentBase64`, `mimeType`) and Claude reads
it first, with `PARSE_PROMPT` from `src/prompts/indexing.ts`. A PDF goes as a LangChain standard
`{ type: 'file', mimeType, data }` block and an image as `{ type: 'image', mimeType, data }`
(`data` is raw base64, never a `data:` URL; `ChatAnthropic` converts both to its own sources).
Anthropic takes base64 documents only for PDF, so `text/plain` and `text/markdown` are decoded and
sent as a `text` block; any other type fails the job. The model answers a `parseOutputSchema`
(`readable` plus the `parsedDocumentSchema` fields), re-validated with `parsedDocumentSchema`.
`readable: false` or blank Markdown ends the job **rejected** (a succeeded job, never retried) with
a fixed "no readable content" reason; an invalid answer records it **failed**. Classify and extract
then read the parsed Markdown, not the file, and the accepted result carries `parsed`.

The parse answer also locates the dog's photo: a 1-based page and a box as fractions of that page,
or null. The model decides what the photo is; code only crops it, after extraction succeeds and
through a stateless helper (`pdfjs-dist` renders the PDF page, `@napi-rs/canvas` decodes images
and encodes the JPEG). An unusable location or a crop failure means no photo, never a failed job.
Give `loadImage` only a `Buffer`: a string is treated as a path or URL and may be fetched.

Parse is a **third model call** per document (parse, classify, extract), and the model answers it with
the whole document as Markdown, so its output budget is the longest indexable document:
`PARSE_MAX_OUTPUT_TOKENS` (16000) in `constants.ts`, which `runtime.ts` passes as the model's
`maxTokens`. A text or Markdown file whose token count exceeds it is refused before any model call,
and a parse that stopped at the budget is detected from the stop reason on the raw message
(`withStructuredOutput(..., { includeRaw: true })`; Anthropic puts `stop_reason: 'max_tokens'` in
`response_metadata`, or in `additional_kwargs` when the response was streamed, and a provider that
reports `finish_reason: 'length'` in `response_metadata` is read the same way). Both fail the job with
"The document is too long to index." Other fixed reasons are distinct per cause: no chunks (heading-only
Markdown), embed, malformed result and unexpected error each have their own, so a stored reason says
which step failed.

**The store's reply is the truth.** `processIndexingJob` reports the outcome `recordIndexingJobResult` returned, not the one
it computed: another processor may have recorded first, and a stored rejection must never be reported as
an acceptance. Every `CorgiStore` request aborts after `STORE_TIMEOUT_MS` (a timeout is `unavailable`),
beside the embedder's `VOYAGE_TIMEOUT_MS`; the Voyage embedder also refuses a response whose indices are
not exactly `0..n-1`.

**Keep model calls out of the chat stream.** The four structured calls (the router's
intent, parse, classify and extract) carry the tag `NOSTREAM_TAG` (`langsmith:nostream`, in
`constants.ts`), which LangGraph's `messages` stream mode skips, so neither document content nor the
router's `{"intent": ...}` JSON reaches the client as assistant messages. Tag with
`.withConfig({ tags })` on the structured runnable; never bind `callbacks` there, because callbacks in
an explicit config replace the graph's own (including the stream handler) instead of adding to them. A
new structured call in a node needs the tag too; the streaming test in `indexing.test.ts` fails when one
leaks.

**Chunking.** `chunkMarkdown` in `src/indexing/chunk.ts` is deterministic: it cuts the Markdown
into sections on headings (ignoring fenced code), then splits each section with
`RecursiveCharacterTextSplitter.fromLanguage('markdown')` from `@langchain/textsplitters`, measured
in tokens (`js-tiktoken` `cl100k_base`, in `src/indexing/tokens.ts`). The budget is
`CHUNK_TOKENS = 512` with `CHUNK_OVERLAP_TOKENS = 64` in `constants.ts`. Each chunk is prefixed with
its heading path (`Biscuit › Vaccinations › Rabies`) and the prefix counts against the budget.

**Embedding.** `createVoyageEmbedder(apiKey, fetch?)` in `src/indexing/embedder.ts` posts to Voyage's
`/v1/embeddings` with `voyage-4`, `input_type: 'document'` and `output_dimension` set to
`EMBEDDING_DIMENSIONS` (1024), batching within 1000 inputs and a token budget below Voyage's 320K,
and ordering vectors by `index`. Non-2xx and connection failures throw `EmbeddingError` with a
fixed-string `kind` (`unauthorized`, `rate_limited`, `rejected`, `unavailable`, `bad_response`);
`processIndexingJob` turns any of them into the fixed embed failure reason. Tests inject `fetch`.

**Job-id handoff.** A conversation names its job on the **latest human message only**: in the
`additional_kwargs` field `CORGI_JOB_ID_KEY` (exported by `@corgi-ai/shared`, so web and agent agree
without importing each other), or as `job id: <uuid>` in the text, UUID only so "Great job: thanks"
yields nothing. An id in an earlier message is ignored.

A state field each run replaces is a plain field (a last-value channel), not a `ReducedValue`:
returning `[]` to a merging reducer does not clear it.

Test it with `FakeStructuredModel` / `structuredAnswers` from `src/indexing/testing.ts` (one response per
structured call, in order: router, parser, classifier, extractor), plus `fakeStore` / `fakeEmbedder`.
`FakeListChatModel` ignores `includeRaw`, which the parse step needs, so `FakeStructuredModel` returns
`{ raw, parsed }` and can stamp a stop reason on the raw message. A stream test needs `subgraphs: true`
(the indexing branch is a subgraph). Assert the reply from the `values` stream
(`streamMode: ['messages', 'values']`), not `messages`: a reply built by a node is not guaranteed to
reach `messages` under default callback settings, and the test must not set
`LANGCHAIN_CALLBACKS_BACKGROUND`. Use `messages` only to assert what must not be there.

**Failure replies.** A reason a retry cannot change (`isPermanentReason` in `process-job.ts`: too long,
no content, no chunks) is stated in the reply with "Trying again will not change that." A refused
claim whose job reads `failed` is claimed **once more** before anything is concluded, because a
failed job below the cap is always claimable and the first refusal may just mean another processor
held it; only a second refusal means the attempts are used up, and that reply says so ("it has used
all its processing attempts and will not be retried") with the last reason as context. Transient
failures keep `INDEXING_REPLY.FAILED`.

## The poller

`createPoller({ store, process, intervalMs, graceMs, log })` in `src/indexing/poller.ts` lists pending indexing
jobs and runs `process` on each. Ticks are scheduled with `setTimeout` after the previous one finishes,
so they never overlap; the timer is `unref`'d; `stop()` clears it and waits for the job in flight.
A job younger than `INDEXING_POLL_GRACE_MS` (by `createdAt`) is skipped, so a job submitted from a
conversation is left to the run that submitted it; one nobody asks for is picked up once the grace
period passes. An unreachable API is logged and survived. `src/server.ts` starts it after `startServer()`
resolves (the server and the loop share the process) when `INDEXING_POLL_ENABLED` is true, and
stops it before `cleanup()` on SIGINT/SIGTERM. Tests drive it with `mock.timers` and never
import `server.ts`, so the suite starts no background work.

## Classes for collaborators, functions for graph pieces

Per `corgi-conventions`, the injected collaborators are classes implementing their interfaces —
the store client (`CorgiStore`), the `Embedder`, the poller, the chunker — taking their own
dependencies (`fetch`, API URL, timeouts) through the constructor. Nodes, routers and graph
factories stay functions, since LangGraph calls them as functions. The current `indexing/` code
is factory-based and predates this; new collaborators are classes.

## Test with a fake model

Tests are for **graph nodes** (one node's behaviour with a fake model and fake deps) and **graph
integration** (the compiled graph or subgraph run end-to-end with fakes), per `corgi-architecture`
› What gets tested. Don't test the values in `constants.ts` or `prompts/`, or helpers on their own. Graph tests must need no API key and no network. Use the fakes in `@/indexing/testing.ts`
(`structuredAnswers` / `FakeStructuredModel` for structured calls, `fakeDeps` for the store and
embedder), which build on `@langchain/core/utils/testing`. `FakeStructuredModel`'s
`withStructuredOutput` JSON-parses the next response and ignores the schema, so the router's own
Zod check is the only validation the classifier gets in tests. In the example the message names
no job id, so the indexing branch asks for one and touches no store:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HumanMessage } from '@langchain/core/messages';
import { createCorgiGraph } from '@/graph.ts';
import { fakeDeps, structuredAnswers } from '@/indexing/testing.ts';

test('router sends an upload to the indexing branch', async () => {
  const model = structuredAnswers({ intent: 'indexing' });
  const graph = createCorgiGraph(model, fakeDeps());

  const result = await graph.invoke({ messages: [new HumanMessage('save this vet report')] });

  assert.equal(result.intent, 'indexing');
});
```

Drive storage through the injected-interface pattern instead of a real database —
`persistence/threads.test.ts` runs the Postgres thread saver against PGlite through the
`Queryable` interface.

## Environment

The agent's variables are declared in `apps/agent/src/env.schema.ts` (the schema and the pure
`parseEnv`), evaluated by `apps/agent/src/env.ts`, and mirrored
in `apps/agent/.env.example` — the same pair as `apps/api`. `ANTHROPIC_API_KEY` is
required, so the process exits 1 with a readable error when it is missing. Also required:
`VOYAGE_API_KEY` (Claude has no embeddings endpoint, so indexing embeds with Voyage `voyage-4`) and `DATABASE_URL`, which must be a PostgreSQL URL. `DATABASE_URL` is
validated but not yet consumed — thread persistence is not wired into `src/agent.ts` — so it is
declared to match the `agent-server` spec rather than left in `.env.example` for the app to
ignore. Defaulted: `API_URL` (`http://localhost:3000`), `INDEXING_POLL_ENABLED` (`true`) and
`INDEXING_POLL_INTERVAL_MS` (`5000`, must be positive) and `INDEXING_POLL_GRACE_MS` (`60000`, zero allowed).

Changing the graph's observable behaviour means the `agent-server` capability in
`openspec/specs/` needs to change with it — propose an OpenSpec change rather than editing the
graph ad hoc. Finish with `npm run check`.
