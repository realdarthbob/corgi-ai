# Proposal

## Why

The agent keeps threads and checkpoints in an in-memory saver that the Agent Server runtime flushes to local JSON files, and the API has no database at all. Before document upload, ingestion or retrieval can be built, both apps need durable Postgres storage, and developers need one command that runs the whole stack.

## What Changes

- Add PostgreSQL with two databases: `corgi_api`, owned by the API (the pgvector extension is enabled because the API will own embeddings later), and `corgi_agent`, owned by the agent.
- **API:** connect to `corgi_api` through a required `DATABASE_URL`. Add migration tooling and an `npm run db:migrate` script, with no domain tables yet. The health endpoint reports whether the database is reachable.
- **Agent:** move off `startServer()` from `@langchain/langgraph-api`, which hard-wires an in-memory checkpointer that cannot be replaced, and onto the package's experimental `createEmbedServer`. It is backed by a Postgres checkpointer and a Postgres thread store in `corgi_agent`. The agent now serves HTTP, CORS and its `/ok` health endpoint itself.
- **Agent:** `DATABASE_URL` is now required. **BREAKING** for local setups: the agent no longer starts with only `ANTHROPIC_API_KEY` set.
- **Agent:** LangGraph Studio and the `/assistants` routes are no longer served. The web contract (`useStream` with assistant id `corgi`) does not change.
- Add a development `docker-compose.yml` that runs Postgres, the API, the agent and the web app together. Source is bind-mounted and the apps hot reload. One shared development Dockerfile serves all three apps.
- Document the new setup in `README.md`, `AGENTS.md` and each app's `.env.example`.

**Out of scope:** domain tables (corgis, documents, embeddings), the MCP server that will let the agent reach API data, production images and hosting for the agent and web, CI changes (no Postgres service in CI), authentication.

## Capabilities

### New Capabilities

- `api-database`: the API's connection to its own Postgres database: configuration, migrations, pgvector availability, and reporting database health.
- `dev-environment`: a single command that starts the full local stack (database, API, agent, web) with hot reload and persistent data.

### Modified Capabilities

- `agent-server`: environment configuration now requires a database URL, and conversation threads and checkpoints are stored durably and survive agent restarts.

## Impact

- **Code:** `apps/agent/src/server.ts` (rewritten), the agent env schema, new agent persistence modules, the API env, `api.ts`, the health route, new API database modules, and `packages/shared` (the health response schema gains an error state).
- **Dependencies:** agent adds `@langchain/langgraph-checkpoint-postgres`, `pg` and `@hono/node-server`. API adds `drizzle-orm` and `pg`, plus `drizzle-kit` and `@electric-sql/pglite` as dev dependencies. `@langchain/langgraph-api` stays pinned to an exact version because the embed API is experimental.
- **Infrastructure:** a new `docker-compose.yml`, a shared development Dockerfile, and a Postgres init script. The existing production API image now needs `DATABASE_URL` at runtime.
- **Developer workflow:** `docker compose up` becomes the primary way to run the stack. `npm run dev` keeps working against any reachable Postgres.
- **Ordering:** depends on the in-flight `add-agent-app` change (it replaces that change's `server.ts`). Archive `add-agent-app` first so this change's `agent-server` delta builds on the archived spec.
