# Design

## Context

See `proposal.md` — Why. The current shape of `apps/agent` that constrains the approach:

- **`src/agent.ts` holds four things at once:** `CorgiState`, the router node, `createCorgiGraph`,
  and — at module scope — `new ChatAnthropic(...)` built from `env`, a `MemorySaver`, and the
  exported `graph`. Importing the file to reach the factory therefore evaluates `env`, which
  calls `process.exit(1)` when `ANTHROPIC_API_KEY` is absent. That is why the graph has no test.
- **`src/env.ts` is a single module** holding the schema, `parseEnv()` and the evaluated `env`.
  `apps/api` has the two-file form (`env.schema.ts` + `env.ts`) and a passing test; the agent,
  which is the app with a _required_ variable, does not.
- **`CorgiState`** = `{ messages, indexingState, ...corgiAgentStateSchema.shape }`, where
  `corgiAgentStateSchema` contributes only `intent`.
- **`IndexingState`** = `{ documentPath }` and has no `messages` channel.
- **`src/tools/index.ts`** defines an `indexing` tool that nothing imports. It is untouched here.
- **Existing tests:** `src/persistence/threads.test.ts` only (7 tests, PGlite, offline). Nothing
  covers the graph, the router or env.

## Goals / Non-Goals

**Goals:**

- The specs describe the graph that is actually served, and each spec scenario has a test.
- `createCorgiGraph(model)` is importable and runnable with no environment and no credentials.
- The contract violation is removed, and an added-field violation fails a test rather than
  passing silently.
- `npm run check` stays green after every task, and `npm ls hono -w @corgi-ai/agent` stays
  deduplicated.

**Non-Goals (design-level, beyond the proposal's out-of-scope list):**

- No change to `CorgiState`'s `messages` channel or to how the Agent Server registers the graph
  beyond the module path.
- No new intent value. The classifier keeps the two-value shared enum; see decision 4.
- No reducer or `Command.PARENT` routing between the subgraph and the parent.

## Decisions

### 1. Verified: a compiled subgraph exchanges only _shared_ state keys

Checked against the LangGraph JS docs (`oss/javascript/langgraph/use-subgraphs`,
"Add a subgraph as a node") rather than assumed: _"When the parent graph and subgraph share
state keys, you can pass a compiled subgraph directly to `add_node`. No wrapper function is
needed — the subgraph reads from and writes to the parent's state channels automatically."_ The
worked example annotates one key as _"shared with the parent graph state"_ and another as
_"private to the SubgraphState and is not visible to the parent graph"_.

`CorgiState` and `IndexingState` currently share **no** keys, so the indexing node receives
schema defaults and its return value updates nothing. The field `indexingState` on the parent is
never read or written by anything — it is not the channel the subgraph uses.

### 2. `indexingState` is removed from the parent; the subgraph shares `messages` instead

`IndexingState` gains `messages: MessagesValue`, which the parent already has. That one shared
key is what makes the subgraph work: it can read the conversation that triggered it and append
its reply, and the append lands on the parent's channel. `documentPath` stays declared only on
`IndexingState`, where the docs confirm it is private and invisible to the parent.

- **Why this over moving `indexingStateSchema` into `packages/shared`:** the contract exists so
  `apps/web` can type `useStream` without importing the agent, and its intended contents are
  client-observable fields. `documentPath` is subgraph-internal and no client reads it. Putting
  it in shared would widen the published contract to describe the agent's internals and leave
  the dead parent channel in place.
- **Why this over amending the `agent-contract` requirement** to cover only client-observable
  fields: the requirement as written becomes _true_ under this decision, so there is nothing to
  weaken. The new `agent-contract` scenario records that subgraph-private state is out of scope,
  which is the narrow part of that reading worth keeping.
- **Reversible:** if indexing state later becomes something the chat UI renders, it is added to
  `corgiAgentStateSchema` then, which is the normal path for a new contract field.

### 3. Three modules where there is now one, restoring archived decisions 2 and 4

| Module              | Holds                                                                                 | Reads `env`? |
| ------------------- | ------------------------------------------------------------------------------------- | ------------ |
| `src/graph.ts`      | `CorgiState`, the router node, the branches, `createCorgiGraph(model, checkpointer?)` | no           |
| `src/agent.ts`      | `ChatAnthropic` from `env`, `MemorySaver`, `export const graph`                       | yes          |
| `src/env.schema.ts` | the Zod schema and pure `parseEnv()`                                                  | no           |
| `src/env.ts`        | `export const env = loadEnv()`                                                        | yes          |

`src/server.ts` keeps registering `./src/agent.ts:graph`, so the Agent Server entrypoint and the
`langgraph` registration path do not move. Tests import `src/graph.ts` and `src/env.schema.ts`
and never touch `src/agent.ts`.

- **Why keep the configured instance in `agent.ts`** rather than restoring the archived
  `graphs/index.ts` name: `server.ts` already points there, `AGENTS.md` documents that path, and
  the archived layout nested a single graph under a `graphs/` directory for no remaining reason.
  The decision being restored is the _separation_, not the filenames.
- **Deviation found during implementation: the factory also takes an optional checkpointer.**
  This section originally specified `createCorgiGraph(model)` with the `MemorySaver` living only
  in `agent.ts`. The multi-turn stale-intent test (decision 8) needs a checkpointed thread, so the
  factory accepts `checkpointer?: BaseCheckpointSaver` and `agent.ts` passes `new MemorySaver()`.
  It is still env-free: the caller injects the store, and the factory never chooses one. Because
  of `exactOptionalPropertyTypes`, `compile` receives `...(checkpointer && { checkpointer })`
  rather than `checkpointer: undefined`.

### 4. The unroutable branch gets a reply instead of `END`

`routingDecision` used to fall through to `END`, which would end a run with no assistant message —
forbidden by the new "Every run ends with a reply to the user" requirement. The fallback now
routes to a node that appends a "did not understand" reply.

The fallback is reached whenever the classifier's answer fails the router's Zod check: the router
validates with `safeParse` and, on failure, records no intent (decisions 7 and 8). A provider
error from the classifier is not "unroutable" and still fails the run. With the production
model's structured output constrained to the enum, this path should be rare, but it is real and
covered by a full-run test rather than only by unit tests of the routing function.

- **Known limitation, deliberately not fixed here:** with a two-value enum, an off-topic message
  such as "Hello" is still forced into `indexing` or `search` and gets that branch's reply.
  Adding a third intent is a contract change to `packages/shared` and belongs in the change that
  gives the branches real behavior.

### 5. The added-field check is a test, not a type

The new `agent-contract` scenario cannot be enforced by `tsc`: nothing fails when the graph has
a field the shared schema lacks. It is enforced by a unit test that compares the top-level
graph's state keys against `Object.keys(corgiAgentStateSchema.shape)` plus `messages`, and fails
naming any extra key. This is the gap that let the drift through — the existing typecheck
scenario only catches a _removal_ while a consumer still uses the field.

### 6. `hono` is declared at the version already resolved

`npm ls hono -w @corgi-ai/agent` reports a single `hono@4.13.18`, deduplicated across
`@langchain/langgraph-api@1.7.2`'s `@hono/node-server`, `@hono/node-ws` and `@hono/zod-validator`.
Declaring `hono@4.13.18` keeps one copy. `@langchain/langgraph-api` is pinned exactly, so this
pin needs revisiting whenever that pin moves — noted because it is the kind of coupling the next
change should not have to rediscover.

- **Why not drop the `hono/http-exception` import instead:** the Agent Server's embed `ThreadSaver`
  contract signals a missing thread with an HTTP 404, and `HTTPException` is how that is raised.
  Replacing it would change `threads.ts`'s behavior, and its 7 passing tests assert the 404.

### 7. Verified during implementation: the test model's structured output does not validate

Read from the installed `@langchain/core@1.4.1` source (`utils/testing/chat_models.js`), not from
docs. Of the exported fakes, only `FakeListChatModel` and `FakeStreamingChatModel` override
`withStructuredOutput`; `FakeChatModel` does not. The override ignores both the schema and the
`method` option, so `{ method: 'jsonSchema' }` is accepted silently. It returns the first tool
call's `args`, or `JSON.parse` of a string `content`, and otherwise throws "No structured output
found". The classifier in tests is therefore
`new FakeListChatModel({ responses: [JSON.stringify({ intent })] })`, with no hand-written stub.

Consequence for the code: under the fake, **nothing validates the classifier's answer except the
router's own Zod check**, so the router validates with `routerSchema.safeParse` rather than
trusting the model wrapper. That is also what makes the unroutable path testable — a fake
answer outside the enum reaches the router intact. The stock `BaseChatModel.withStructuredOutput`
routes through tool calling and would not honour `jsonSchema` either; the production
`ChatAnthropic` provides its own.

### 8. Verified during implementation: an explicit `undefined` clears a checkpointed channel

`intent` is checkpointed, so a router that omitted the key on an unroutable turn would leave the
previous turn's intent to choose the branch again. The router returns
`{ intent: undefined }` instead, which `routingDecision` sends to `fallback`.

Verified three ways against the installed `@langchain/langgraph`: its `_getUpdates`
(`dist/graph/state.js`) filters node updates by key membership only, so an `undefined` value is
kept and written; a probe with the same `StateSchema` shape, a `MemorySaver` and one thread
showed turn 2's `undefined` replacing turn 1's value; and mutating the router to return `{}` makes
the multi-turn test in `src/graph.test.ts` fail with the stale `indexing` branch re-running.

Rejected alternative: returning a `Command` with `goto: 'fallback'` from the router. It routes
correctly but leaves the stale intent in stored state, so thread state would misreport it.

**Upgrade hazard:** this relies on LangGraph JS writing explicit `undefined` updates. If a future
`@langchain/langgraph` drops them, the multi-turn test fails — which is the intended alarm.

## Risks / Trade-offs

- **[Risk] Adding `messages: MessagesValue` to `IndexingState` makes the subgraph's appends land
  on the parent's message history, which is the intent — but a future subgraph node that returns
  `messages` accidentally would now pollute the conversation.** → Mitigation: the subgraph's
  reply is appended by exactly one node, and the graph test asserts the message count for an
  indexing run.
- **[Risk] Removing the router's bookkeeping message is observable.** → Mitigation: it is
  internal and `apps/web` has no chat UI, so no client depends on it. Recorded as BREAKING
  (internal only) in the proposal, and the intent remains readable from thread state.
- **[Risk] Splitting `agent.ts` changes the module the Agent Server loads.** → Mitigation:
  `server.ts`'s registration string is unchanged; `agent.ts` keeps exporting `graph`. Verified
  by starting the agent and calling `/ok`.
- **[Trade-off] The two-value intent enum still misroutes off-topic messages.** Accepted and
  documented in decision 4 rather than widening this change into a contract change.
- **[Trade-off] `src/tools/index.ts` keeps its unused `indexing` tool.** Removing the file's
  `no-console` warning is in scope; wiring or deleting the tool is not.

## Migration Plan

Nothing is deployed and no data is stored, so there is no runtime migration. Developers need no
new environment variable and no `.env` change. `npm install` is required once, for `hono`.
Rollback is reverting the change.

## Open Questions

None that affect the specs, the approach or the task breakdown.
