# Proposal

## Why

`apps/agent` no longer matches the `agent-server` and `agent-contract` specs, and nothing in the
toolchain notices: `npm run check` is green and `openspec validate --strict` passes on every
spec. An unproposed refactor replaced `src/graphs/corgi.ts` + `src/graphs/index.ts` with
`src/agent.ts`, adding an intent router and an indexing subgraph. The specs still describe the
single-node graph that refactor deleted, the tests that proved four of their scenarios were
deleted with it, and the new graph introduced a state field that violates the contract. This is
the third time this repo has drifted where a change was skipped, and the first two are already
recorded in `AGENTS.md`.

## What Changes

- **Spec the real graph.** Replace `agent-server`'s "Minimal conversational graph" requirement,
  which describes one Claude node appending one reply, with requirements that describe intent
  routing: a router that classifies the request, an indexing branch and a search branch.
- **Every run ends with a reply the user can read.** **BREAKING** (internal only): the router's
  `"Successfully identified the intent of the message. Intention is <intent>"` message is
  internal bookkeeping and stops being appended to the conversation. Today a run routed to
  indexing ends with _only_ that message, because the indexing subgraph has no `messages`
  channel and appends nothing. Each branch becomes responsible for its own user-facing
  assistant message.
- **Fix the contract violation.** `CorgiState` carries a custom field `indexingState` defined in
  `apps/agent/src/subgraphs/indexing/state.ts`, not in `packages/shared`. It is also dead: the
  parent state and the subgraph's `IndexingState` share no keys, so the subgraph receives
  defaults and returns nothing. Drop it from the parent state and give the indexing subgraph the
  keys it actually needs.
- **Make the contract enforceable.** `agent-contract`'s guard scenario only catches a field
  _removed_ from the shared schema while something still uses it. A field _added_ to graph state
  but missing from shared — exactly what happened — cannot fail a typecheck. Add a scenario that
  covers that direction.
- **Restore the testability decisions.** `src/agent.ts` builds `ChatAnthropic` and a
  `MemorySaver` at module scope beside `createCorgiGraph`, so importing the factory evaluates
  `env` and exits when `ANTHROPIC_API_KEY` is absent. Split the factory from the configured
  instance, and split `env.schema.ts` (pure `parseEnv`) from `env.ts` (evaluated `env`). Both
  were decisions 2 and 4 of the archived `add-agent-app` change; both were reversed in code.
  Restore the graph, router and env tests that went with them — `apps/agent` currently has no
  test for any of the three.
- **Declare `hono`.** `src/persistence/threads.ts` imports `hono/http-exception`, but `hono` is
  in no workspace manifest; it resolves only by hoisting from `@langchain/langgraph-api`'s
  transitive tree, so a dedupe or a runtime bump breaks the build.
- **Documentation in the same change.** `AGENTS.md` states the "every custom state field lives in
  `packages/shared`" invariant while the code violates it, and
  `.agents/skills/corgi-agent-graph/SKILL.md` prints `indexingState: indexingStateSchema` as its
  model example of correct state — canonizing the violation — while admitting the module-scope
  problem 15 lines earlier.

### Decisions taken

- **`indexingState` is dropped from parent state rather than moved into `packages/shared`.** The
  contract exists so the web app can type `useStream` without importing the agent; its intended
  contents are client-observable fields such as retrieved sources. A field no client reads, and
  which is currently wired to nothing, does not belong in it. This was raised during exploration
  and deferred; it is settled here so the rest can proceed, and it is the reversible choice — if
  the field later becomes client-observable, it is added to `corgiAgentStateSchema` then.

## Capabilities

### New Capabilities

<!-- None. Both affected capabilities already exist. -->

### Modified Capabilities

- `agent-server`: "Minimal conversational graph" is replaced by intent-routing requirements
  covering the router, the indexing branch and the not-yet-implemented search branch, and
  requiring every run to end with a user-facing assistant message.
- `agent-contract`: the custom-state requirement gains a scenario that catches a state field
  added to the graph but absent from the shared schema.

## Impact

- **`apps/agent`:** `src/agent.ts` splits into a graph factory and a configured instance;
  `src/env.ts` splits into `env.schema.ts` + `env.ts`; `CorgiState` loses `indexingState`; the
  indexing subgraph gains the state keys it needs; `ConditionalEdgeRouter`'s `Omit<NodeNames,
'router'>` becomes `Exclude`, which is what actually subtracts from a string union; the two
  `no-console` warnings in `src/agent.ts` and `src/tools/index.ts` go.
- **New tests in `apps/agent`:** graph and router tests driven by a fake chat model, and env
  tests — all offline and credential-free, as `agent-server` requires.
- **Dependencies:** `hono` becomes an explicit dependency of `@corgi-ai/agent`, pinned to the
  version `@langchain/langgraph-api` already resolves, so `npm ls hono` stays deduplicated.
- **`packages/shared`:** unchanged. `corgiAgentStateSchema` keeps only `intent`.
- **Docs:** `AGENTS.md` and `.agents/skills/corgi-agent-graph/SKILL.md`.
- **No API, web, database or infrastructure change.**

## Out of scope

Do not widen the change to any of these:

- **Implementing search or indexing.** The search branch stays a stub and the indexing subgraph
  stays a no-op pipeline. This change makes the specs describe that honestly and makes the graph
  testable; it does not build retrieval, parsing or embedding.
- **The agent's `DATABASE_URL`, Postgres thread persistence and `createEmbedServer`.** Specified
  by `agent-server`'s durable-state requirements and still unimplemented. `hono` is declared here
  only because existing committed code already imports it.
- **The development Docker Compose stack.** The whole `dev-environment` capability is unmet and
  stays that way here.
- **Document upload, ingestion, retrieval and the chat UI.** Still unimplemented.
- **`useStream` in `apps/web`.** The contract is corrected; no web code is written.
- **Adding owner annotations or verification commands to the two archived changes' task lists.**
