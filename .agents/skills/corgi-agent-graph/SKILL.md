---
name: corgi-agent-graph
description: Use when writing or changing LangGraph code in the corgi-ai agent app (apps/agent) - graphs, subgraphs, nodes, routers, state schemas, tools or the agent's Claude model wiring. Covers the env-free factory pattern, the shared state contract and testing graphs with fake chat models.
---

# Working on the Corgi agent graph

`apps/agent` is a standalone process on :2024 serving graphs over the LangGraph Agent Server
protocol. It owns **all** `@langchain/*` dependencies in this repo; `apps/api` and
`packages/shared` must stay free of them.

Read `corgi-conventions` for imports, env and dependency rules. For questions about the
LangChain stack itself — which abstraction to reach for, current library APIs — use
`langchain-build-agent` and the `docs-langchain` / `reference-langchain` MCP servers; the
stack moves fast, so verify recalled APIs against them rather than trusting memory. This skill
is specifically how graphs are structured *here*.

## Graph factories take a model and read no environment

Every graph and subgraph is built by a factory whose inputs are injected: a `BaseChatModel`, and
for the root graph an optional `BaseCheckpointSaver`. A subgraph takes only the model; it
inherits the parent's checkpointer.

```ts
export const createCorgiGraph = (model: BaseChatModel, checkpointer?: BaseCheckpointSaver) =>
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

Here the root factory lives in `src/graph.ts`, which imports nothing from `@/env.ts`, and the
registered instance lives in `src/agent.ts` — the only graph module that reads `env`. It builds
`ChatAnthropic` and the checkpointer and calls `createCorgiGraph(model, checkpointer)`. Tests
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
its reply, and keep its working state on the subgraph's own `StateSchema`:

```ts
const IndexingState = new StateSchema({
  messages: MessagesValue, // shared with the parent
  documentPath: z.string().default('') // private to the subgraph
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
src/agent.ts                     the registered instance: model and checkpointer from env
src/constants.ts                 prompts and routing keys
src/subgraphs/<name>/state.ts    the subgraph's Zod shape and StateSchema
src/subgraphs/<name>/nodes.ts    its nodes, one exported function each
src/subgraphs/<name>/index.ts    its factory
src/tools/                       tool definitions
src/persistence/                 thread and checkpoint storage
```

- Named exports throughout. The existing subgraph and tools files use default exports; don't
  follow them.
- Routing keys and prompts live in `constants.ts`, declared `as const` so the values stay
  literal types rather than widening to `string` and silently failing to match the state's
  enum.
- A subgraph is added as a node: `.addNode('indexing', createIndexingGraph(model))`.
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
the state will not accept:

```ts
const routerSchema = z.object({ intent: corgiIntentSchema });
const classifier = model.withStructuredOutput(routerSchema, { method: 'jsonSchema' });
```

Validate all LLM structured output with Zod. Give every tool and every field a `.describe()`
— the model reads them. A tool is only real once it is bound to a model or reached from a
node; `src/tools/index.ts` is currently defined and never consumed, which does nothing.

## Test with a fake model

Graph tests must need no API key and no network. Use the fakes from
`@langchain/core/utils/testing`:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HumanMessage } from '@langchain/core/messages';
import { FakeListChatModel } from '@langchain/core/utils/testing';
import { createCorgiGraph } from '@/graph.ts';

test('router sends an upload to the indexing branch', async () => {
  // Its withStructuredOutput ignores the schema and JSON.parses the response, so the
  // router's own Zod check is the only validation the classifier gets in tests.
  const model = new FakeListChatModel({ responses: [JSON.stringify({ intent: 'indexing' })] });
  const graph = createCorgiGraph(model);

  const result = await graph.invoke({ messages: [new HumanMessage('save this vet report')] });

  assert.equal(result.intent, 'indexing');
});
```

Drive storage through the injected-interface pattern instead of a real database —
`persistence/threads.test.ts` runs the Postgres thread saver against PGlite through the
`Queryable` interface.

## Environment

The agent's variables are declared in `apps/agent/src/env.schema.ts` (the schema and the pure
`parseEnv`, covered by `env.schema.test.ts`), evaluated by `apps/agent/src/env.ts`, and mirrored
in `apps/agent/.env.example` — the same pair as `apps/api`. `ANTHROPIC_API_KEY` is
required, so the process exits 1 with a readable error when it is missing. Note that
`DATABASE_URL` is currently in `.env.example` but not in the schema — add it there when wiring
persistence.

Changing the graph's observable behaviour means the `agent-server` capability in
`openspec/specs/` needs to change with it — propose an OpenSpec change rather than editing the
graph ad hoc. Finish with `npm run check`.
