# Tasks

Every verification command below runs with no `ANTHROPIC_API_KEY`, no `DATABASE_URL`, no
Postgres and no network. Prefix agent test runs with `env -u ANTHROPIC_API_KEY` so a developer's
shell key cannot mask a module that still reads `env` at import.

## 1. Dependency and stale spec inventory

- [x] 1.1 **corgi-agent-impl.** Declare `hono` as a dependency of `@corgi-ai/agent` at `4.13.18`,
      the version `@langchain/langgraph-api@1.7.2` already resolves (design decision 6). Verify
      that `npm ls hono -w @corgi-ai/agent` shows a single deduplicated `hono@4.13.18`, that
      `grep '"hono"' apps/agent/package.json` matches, and that `npm run check` passes.
- [x] 1.2 **Documentation.** In `AGENTS.md` "How work happens here", the settled capabilities are
      listed as `agent-contract`, `agent-server`; list all four (`agent-contract`, `agent-server`,
      `api-database`, `dev-environment`). Verify that `npx openspec list --specs` matches the
      sentence and that `npm run format:check` passes.

## 2. Testable env (design decision 3, restoring archived decision 4)

- [x] 2.1 **corgi-agent-impl.** Split `apps/agent/src/env.ts` into `src/env.schema.ts` (the Zod
      schema, `type Env` and the pure `parseEnv()`, no import-time side effects) and `src/env.ts`
      (`loadEnv()` and the exported `env`, unchanged behavior). Add `src/env.schema.test.ts`
      covering: defaults when only `ANTHROPIC_API_KEY` is set (port 2024, host `0.0.0.0`, origin
      `http://localhost:5173`, model `claude-opus-5-5`), a custom `PORT`, comma-separated
      `CORS_ORIGINS` with whitespace and empty entries, a missing key, a non-numeric and an
      out-of-range port, empty strings treated as unset, and both `LANGSMITH_*` refinements. These
      are the `agent-server` "Environment configuration" scenarios that lost their tests. Verify
      with `env -u ANTHROPIC_API_KEY npm test -w @corgi-ai/agent` and `npm run check`.
- [x] 2.2 **Documentation.** Update `AGENTS.md`: the agent row of the Environment config table
      becomes `src/env.schema.ts` (+ `src/env.ts` wrapper), matching the api row, and the
      `apps/agent` layout lists both files. Check `.agents/skills/corgi-conventions/SKILL.md`'s
      env section and update it if it describes the agent's env as one file. Verify with
      `npm run format:check` and by grepping both files for `schema and env in one file` (no
      matches).

## 3. Testable graph (design decision 3, restoring archived decision 2)

- [x] 3.1 **corgi-agent-impl.** Create `apps/agent/src/graph.ts` holding `CorgiState`, the router
      node, the routing function, the branch nodes and `createCorgiGraph(model)`, importing
      nothing from `@/env.ts`. Reduce `src/agent.ts` to the configured instance: `ChatAnthropic`
      from `env`, the `MemorySaver` and `export const graph = createCorgiGraph(model)`. Leave
      `src/server.ts`'s registration string `./src/agent.ts:graph` unchanged. In the same task:
      replace `Omit<NodeNames, 'router'>` with `Exclude<NodeNames, 'router'>`, and remove the
      `console.log` calls in the search node and in `src/tools/index.ts`. Behavior is unchanged in
      this task. Add `src/graph.test.ts` with the two "Graph is testable without credentials"
      scenarios: the graph builds with a fake chat model, and importing `src/graph.ts` neither
      reads the environment nor exits the process. Verify with
      `env -u ANTHROPIC_API_KEY npm test -w @corgi-ai/agent`, that
      `npm run lint -w @corgi-ai/agent` reports 0 warnings, that
      `grep -n "agent.ts:graph" apps/agent/src/server.ts` still matches, and `npm run check`.
- [x] 3.2 **Documentation.** Update `AGENTS.md`'s `apps/agent` layout: `graph.ts` holds the state,
      router, branches and factory; `agent.ts` holds the configured `corgi` instance. In
      `.agents/skills/corgi-agent-graph/SKILL.md`, delete the paragraph saying
      `apps/agent/src/agent.ts` currently breaks the factory rule, and update the skill's layout
      section to name `src/graph.ts` for the factory and `src/agent.ts` for the registered
      instance. Verify with `npm run format:check` and
      `grep -n "currently breaks this" .agents/skills/corgi-agent-graph/SKILL.md` (no matches).

## 4. Contract and branch behavior (design decisions 2, 4 and 5)

- [x] 4.1 **corgi-agent-impl.** Remove `indexingState` from `CorgiState` and add
      `messages: MessagesValue` to `IndexingState`, so the subgraph shares exactly `messages`
      with the parent and `documentPath` stays private to it (design decisions 1 and 2). Add the
      contract test from design decision 5 to `src/graph.test.ts`: the top-level state's keys
      equal `messages` plus the keys of `corgiAgentStateSchema.shape`, and on failure the
      assertion message names every extra key. Verify with
      `env -u ANTHROPIC_API_KEY npm test -w @corgi-ai/agent`; then temporarily add a dummy field
      to `CorgiState`, confirm the test fails naming it, and revert. `npm run check` passes.
- [x] 4.2 **corgi-agent-impl.** Change the router so it returns only `{ intent }` and appends no
      message, and make the routing function's fallback route to a new node that appends a
      "request not understood" assistant reply instead of routing to `END`. Before writing the
      tests, confirm against the `reference-langchain` MCP which test chat model in
      `@langchain/core/utils/testing` supports `withStructuredOutput(..., { method: 'jsonSchema' })`;
      if none does, use a minimal stub satisfying `BaseChatModel` for the classifier and record
      the finding in `design.md`. Tests in `src/graph.test.ts`: an indexing intent is routed to the
      indexing branch, a search intent to the search branch, the chosen intent is readable from the
      result state, no message mentions the chosen intent, and the fallback path ends with the
      "not understood" reply (drive it through the routing function with a state that has no
      intent). Verify with `env -u ANTHROPIC_API_KEY npm test -w @corgi-ai/agent` and
      `npm run check`.
- [x] 4.3 **corgi-agent-impl.** Give the indexing subgraph a node that appends one assistant reply
      saying the request was understood and that storing documents is not available yet, and
      change the search node's reply to say search is not implemented yet. Tests: a run routed to
      indexing ends with the human message followed by exactly one assistant message containing
      that acknowledgement, and the same for search; neither run throws. These cover the
      `agent-server` "Every run ends with a reply to the user", "Indexing branch acknowledges the
      request" and "Search branch reports that search is unavailable" scenarios. Verify with
      `env -u ANTHROPIC_API_KEY npm test -w @corgi-ai/agent` and `npm run check`.
- [x] 4.4 **Documentation.** In `.agents/skills/corgi-agent-graph/SKILL.md`, replace the state
      example that shows `indexingState: indexingStateSchema` with one matching the code: the
      top-level state is `messages` plus `corgiAgentStateSchema.shape`, and a subgraph shares
      `messages` with the parent while keeping its own keys private. Add that the router records
      the intent in state and appends no message, and that every branch, including the fallback,
      appends a reply. In `AGENTS.md`, reword the invariant to "every custom field of the
      top-level graph's state is defined in `packages/shared`; subgraph-private state is not part
      of the contract", and note that the contract test in `apps/agent/src/graph.test.ts`
      enforces it. In `README.md`, replace "an agent server with a minimal Claude graph" with a
      description of the routing graph and its stub branches. Verify with `npm run format:check`
      and `grep -rn "indexingState" AGENTS.md README.md .agents/skills/` (no matches).

## 5. Integration check

- [x] 5.1 **corgi-agent-impl.** From the repo root, run
      `env -u ANTHROPIC_API_KEY -u DATABASE_URL npm run check` and `npm run build` with no
      Postgres running. Verify both exit 0, that `npm run lint -w @corgi-ai/agent` reports 0
      warnings, and that `npx openspec validate align-agent-graph-and-contract --strict` passes.

## Workflow follow-up

- Get a `corgi-reviewer` review of the finished work before reporting the change complete, and
  report its findings.
- Optionally, with a real `ANTHROPIC_API_KEY` and locally only: start the agent, check
  `curl localhost:2024/ok` returns 200, and stream one run per intent with the SDK client.
- Archive the change with `/opsx:archive` after review.
