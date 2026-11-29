# Proposal

## Why

All agentic AI work (LangGraph graphs, Claude calls, and later retrieval and ingestion) needs a home that runs and deploys separately from the REST API, and that the web app can stream from directly with LangGraph's `useStream` hook. Right now the LangChain dependencies are declared in `apps/api` but no code uses them. Moving them out now, before any agent code exists, costs almost nothing and keeps the API small.

## What Changes

- Add a new workspace `apps/agent` (`@corgi-ai/agent`) that runs as its own process and serves LangGraph graphs over the LangGraph Agent Server protocol, the protocol `useStream` from `@langchain/langgraph-sdk/react` speaks.
- Ship a minimal graph (`corgi`): a single Claude node that replies to the conversation. It exists to prove the server, the protocol and LangGraph Studio work end to end, not to deliver product features.
- Give the agent its own validated env config (port, host, allowed CORS origins, Anthropic API key, model), `.env.example`, tests, lint and typecheck, following the existing per-workspace pattern.
- Add the agent/web contract to `packages/shared`: the assistant id and the Zod schema for the graph's custom state. The web app gets its types from there, never by importing from `apps/agent`.
- Remove `@langchain/anthropic`, `@langchain/core` and `@langchain/langgraph` from `apps/api`. **BREAKING** (internal only): `apps/api` no longer provides any LangChain dependency. Nothing imports them today.
- Wire up dev: root `npm run dev` also starts the agent, and the Vite dev server proxies `/agent` to the agent, the same way it proxies `/api`.
- Update `AGENTS.md` and `README.md` for the new app, its port and its role.

Assumption: the scope is "scaffold plus a minimal working graph", as proposed during exploration. The user did not pick the scaffold-only alternative.

Out of scope:

- Any chat UI in `apps/web`. `useStream` is not used yet.
- Retrieval, document ingestion, and deciding who triggers ingestion.
- A production Docker image and hosting for the agent. The hosting/licensing question for the Agent Server is deferred. The code is written so it can be containerized later.
- Durable thread persistence. The demo uses the server's in-memory store.
- Authentication.

## Capabilities

### New Capabilities

- `agent-server`: the standalone agent process. How it serves graphs over the Agent Server protocol, how it is configured (port, host, CORS, model credentials), and how clients reach it, including the web dev proxy.
- `agent-contract`: the shared contract between the agent and its clients. The assistant id and the custom state schema, published from `packages/shared` without LangChain dependencies.

### Modified Capabilities

<!-- None: no specs exist yet under openspec/specs/. -->

## Impact

- **New workspace:** `apps/agent` with its own `package.json`, `tsconfig.json`, `eslint.config.ts`, `.env.example` and tests.
- **Dependencies:**
  - The LangChain packages move from `apps/api` to `apps/agent`.
  - New: `@langchain/langgraph-api`, the Agent Server runtime.
  - `package-lock.json` changes.
  - The API Docker image should no longer contain LangChain packages. This needs verifying, because of npm workspace hoisting.
- **`packages/shared`:** new agent contract module and export.
- **`apps/web`:** a new `/agent` proxy entry and an `AGENT_URL` env var. No UI change.
- **Root:**
  - The `dev` script runs three processes.
  - The ports are API 3000, web 5173 and agent 2024.
- **Docs:** `AGENTS.md` (layout, conventions on importing contract types) and `README.md` (setup, configuration table, roadmap).
- **CI:** the agent's tests, lint and typecheck join the aggregate scripts automatically. The tests must not need a real Anthropic API key.
