# Design

## Context

See `proposal.md` for the motivation and `specs/` for the required behavior.

Current state that shapes the approach:

- **Monorepo:** npm workspaces with no orchestrator. Every workspace is self-contained (its own `package.json`, `tsconfig.json` extending `@corgi-ai/config/tsconfig.base.json`, `eslint.config.ts` extending `@corgi-ai/config/eslint`, and scripts). Root scripts aggregate with `--workspaces --if-present`.
- **`apps/api` patterns to mirror:**
  - Zod-validated env in `src/env.ts`, with a pure `parseEnv()` plus an exported `env`.
  - `.env` loaded through `tsx --env-file-if-exists=.env`.
  - `node:test` tests run through `tsx`.
  - The `@/` alias with explicit `.ts` extensions.
- **`apps/api/package.json`** declares `@langchain/anthropic`, `@langchain/core` and `@langchain/langgraph`, but no source file imports them.
- **API image size.** `npm ci --omit=dev -w @corgi-ai/api` previously pulled `react` and `react-dom` into the API image through `@langchain/langgraph-sdk`'s optional React peer. Moving LangGraph out of `api` should remove that too.
- **Versions at time of writing:** `@langchain/langgraph-api` and `@langchain/langgraph-cli` 1.7.2, `@langchain/langgraph-sdk` 1.16.0. The Agent Server defaults to port 2024. CORS is configured with `http.cors` (`allow_origins`, …).

## Goals / Non-Goals

**Goals:**

- `apps/agent` follows the same conventions as `apps/api` (env, scripts, tests, lint), so nothing about it is special.
- One entrypoint owns configuration, so the same code path works in dev now and in a container later.
- The graph's logic can be tested with a fake chat model, so no key or network is needed.

**Non-Goals:**

- Choosing a production checkpointer or store, or a hosting target.
- Calling the agent from `apps/api`. Nothing in the API talks to the agent in this change.
- Exercising `useStream` in the browser. Only the proxy and the contract are prepared.

## Decisions

### 1. Own entrypoint calling `startServer`, not the `langgraphjs dev` CLI

`apps/agent/src/server.ts` validates the env, then starts the Agent Server in-process with `startServer` from `@langchain/langgraph-api`. It passes `port`, `host`, the graph registration and `http.cors.allow_origins` from the validated env. The scripts are `dev: tsx watch --env-file-if-exists=.env src/server.ts` and `start: tsx --env-file-if-exists=.env src/server.ts`.

- **Why:** `langgraph.json` is static JSON, and CLI flags can't read `.env`. So with the CLI, the port and CORS origins would be hard-coded or duplicated, and there would be no Zod validation. Owning the entrypoint gives the same env story as `apps/api`, and later a single `CMD` for a container.
- **Alternative: `langgraphjs dev` + `langgraph.json`.** Zero glue code and a built-in Studio link. Rejected for the config reasons above. LangGraph Studio still works by pointing it at the running server URL.
- **Trade-off:** `startServer` is less documented than the CLI. Pin `@langchain/langgraph-api` to an exact version, and verify the API with a spike before building on it (tasks section 1).
- **Spike result (`@langchain/langgraph-api@1.7.2`, `@langchain/langgraph@1.7.4`, Node 26.13):**
  - **Import path:** `startServer` and `StartServerSchema` are exported from `@langchain/langgraph-api/server`, not the package root, which exports only `spawnServer`.
  - **Options:** build them with `StartServerSchema.parse({...})`, which fills the `http.disable_*` defaults, so no type cast is needed.
  - **Return value:** the call returns `{ host }`.
  - **Graph paths:** they are resolved relative to `cwd`.
  - **Dev storage:** the server writes to `<cwd>/.langgraph_api/`, which must be gitignored.
  - **Verified:** streaming through the SDK client works, an unknown assistant returns 404, and CORS `allow_origins` is enforced.
  - **Peer conflict:** the package declares a non-optional peer `typescript@^5.5.4`, used only by its graph-schema parser for Studio, while the repo uses TypeScript `~6.0`. It is resolved with a root `overrides` entry that pins that peer to the repo's TypeScript, and the dependency is recorded in `AGENTS.md`.

### 2. Graph = factory + server-registered instance

- **`src/graphs/corgi.ts`** exports `createCorgiGraph(model)`. It builds and compiles the `StateGraph` with no env access.
- **`src/graphs/index.ts`** creates the configured `ChatAnthropic` from `env` and exports `graph = createCorgiGraph(model)`. This is what `startServer` registers under `CORGI_ASSISTANT_ID`.
- **Tests** import only the factory and pass a fake chat model from `@langchain/core/utils/testing`. This satisfies "tests run without credentials" from the spec.
- **Alternative:** one module that reads env at import, with tests setting a dummy key. Rejected because it's fragile and couples tests to env parsing.

### 3. State = LangGraph messages + shared custom schema

- **`packages/shared/src/agent.ts`** exports:
  - `CORGI_ASSISTANT_ID = 'corgi'`
  - `corgiAgentStateSchema`, a Zod object holding the custom fields only. It is empty initially and is the extension point for later fields such as retrieved sources.
  - `type CorgiAgentState`
- **The agent** builds its state as `new StateSchema({ messages: MessagesValue, ...corgiAgentStateSchema.shape })`. `StateSchema` is LangGraph's current recommended state API and accepts Zod 4 fields directly. Verified in the spike.
- **The web app**, in a later change, types the hook as `useStream<{ messages: Message[] } & CorgiAgentState>` with `Message` from `@langchain/langgraph-sdk`, a web dependency.

Why the messages channel isn't in `shared`: its types come from LangChain, and the spec forbids LangChain in `shared`. The SDK already types messages on the client.

Alternative: export `typeof graph` from the agent to the web app, as the LangGraph docs show. Rejected because it makes web depend on the agent app and puts LangGraph types into the web typecheck.

### 4. Env schema

`apps/agent/src/env.ts`:

| Variable            | Default                 | Description                                                                                                |
| ------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------- |
| `PORT`              | `2024`                  | integer 1–65535                                                                                            |
| `HOST`              | `0.0.0.0`               | bind address                                                                                               |
| `CORS_ORIGINS`      | `http://localhost:5173` | comma-separated list, trimmed, each must be a URL                                                          |
| `ANTHROPIC_API_KEY` | none (required)         | Claude API key                                                                                             |
| `ANTHROPIC_MODEL`   | `claude-opus-5-5`       | the current default Claude model, overridable per environment, e.g. `claude-sonnet-5-5` for a cheaper demo |

`.env.example` lists all of them, with the API key left empty.

Implementation note: unlike `apps/api`, the agent has a _required_ variable. Evaluating `env` at import would therefore make the pure `parseEnv()` untestable without a key, so the agent splits it in two:

- **`src/env.schema.ts`**: the schema and `parseEnv()`, which tests import.
- **`src/env.ts`**: `export const env = parseEnv(process.env)`, which app code imports.

Variable names follow `apps/api` (plain `PORT`/`HOST` per app, not `AGENT_PORT`), because each app has its own `.env`.

### 5. Health check uses the server's built-in route

The Agent Server exposes `GET /ok`, which returns `{"ok":true}` and is part of the meta routes, so `http.disable_meta` must stay false. The spec's health endpoint maps to it. Confirmed in the spike, so no custom `http.app` is needed.

### 6. Web dev proxy

`apps/web/vite.config.ts` adds `'/agent': { target: env.AGENT_URL ?? 'http://localhost:2024', changeOrigin: true, rewrite: p => p.replace(/^\/agent/, '') }`. Vite's proxy streams responses, so SSE from runs passes through unbuffered.

Through the proxy the browser is same-origin, so CORS only matters when the web app is served from a different origin than the agent (direct calls, or production). That's why both exist.

`apps/web/.env.example` gains `AGENT_URL`.

### 7. Root wiring

- **Root `dev`:** `concurrently -n api,agent,web …`.
- **No new root scripts otherwise:** the agent's `test`, `typecheck` and `lint` are picked up by the existing aggregate scripts.
- **`start` stays API-only**, matching current behavior. Each app is started with `-w` in production.

## Risks / Trade-offs

- **[Risk] `startServer`'s programmatic API differs from the documented shape, or is internal in the pinned version.** → Mitigation: spike first (tasks section 1). Fallback: the `langgraphjs dev` CLI with `--port` and `--host` passed through a tiny Node launcher that reads the validated env and spawns it. The specs don't change.
- **[Risk] `@langchain/langgraph-api` may not support Node 26.** Its Docker metadata mentions Node 20. → Mitigation: the spike runs the server on the repo's Node 26. If it fails, pin a working version and record the constraint in `AGENTS.md`.
- **[Risk] Zod 4 compatibility with LangGraph's Zod state helpers.** → Mitigation: verify in the spike. Fallback: an `Annotation`-based state whose custom fields are derived from the shared Zod schema's inferred type.
- **[Trade-off] In-memory threads are lost when the agent restarts.** This is acceptable for the demo. A durable checkpointer comes with the hosting decision.
- **[Risk] npm workspace hoisting keeps LangChain in the API image even after the move.** → Mitigation: an explicit verification task that builds the image and lists `node_modules` (spec: "API no longer ships agent dependencies").
- **[Trade-off] The default model ID is hard-coded in the env schema.** Updating models is a one-line change, or done per environment through `ANTHROPIC_MODEL`.

## Migration Plan

Nothing is deployed, so there's no runtime migration. The dependency move and the new workspace land together in one change. Rollback is reverting the change. Developers run `npm install` and copy `apps/agent/.env.example` to `.env` with their key.

## Open Questions

- **Production hosting** of the Agent Server (license or self-host terms, persistence backing). Deferred by the user, and it doesn't affect this change's code shape.
- **Who triggers ingestion** of uploaded documents (API to agent call, queue, or direct upload to the agent). This is for the retrieval change.
