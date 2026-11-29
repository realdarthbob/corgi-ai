# Design

## Context

See proposal.md for motivation. The facts below were checked in `@langchain/langgraph-api@1.7.2` as installed:

- `startServer(options, storage?: { ops?: Ops })` lets you replace only `ops` (assistant, thread and run metadata). The checkpointer is a module singleton (`storage/checkpoint.mjs`: `export const checkpointer = new InMemorySaver()`). `graph/load.mjs` assigns it to every compiled graph unconditionally, and `FileSystemOps` calls it directly. A checkpointer set on the graph is overwritten.
- `@langchain/langgraph-api/experimental/embed` exports `createEmbedServer({ graph, threads, checkpointer, store?, upgradeWebSocket? })`. It returns a bare Hono app with the thread routes (`/threads`, `/threads/:id`, `/threads/search`, `/threads/:id/state`, `/threads/:id/history`, ...), run routes (`/threads/:id/runs`, `/threads/:id/runs/stream`, `/runs/stream`, stream/cancel), and protocol routes (`/threads/:id/commands`, `/threads/:id/stream/events`). It has no listener, no CORS, no `/ok`, no `/assistants` and no Studio. The assistant id in a run is looked up as a key in the `graph` map.
- Embed's `DELETE /threads/:id` only calls `threads.delete(id)`. Checkpoints are not removed unless the thread store removes them.
- Embed's `getGraph(id)` does `options.graph[id]` and then assigns properties on it. For an unknown id this throws a `TypeError` (a server error), but the spec requires a client error.
- Agent tests import `env.schema.ts` and drive `createCorgiGraph` with fake models. The API's `initApi` does not import `env.ts`, so tests build the app without environment variables.
- Node's `--env-file-if-exists` and Vite's `loadEnv` both let existing process environment variables win over `.env` values.

## Goals / Non-Goals

**Goals:**

- Durable agent threads and checkpoints in Postgres, without changing the agent/web contract.
- An API database layer with migrations and a health signal, ready for domain tables.
- `docker compose up` runs the whole stack with hot reload.
- All tests stay offline: no Postgres server and no API key.

**Non-Goals:**

- A LangGraph long-term memory `store` (`BaseStore`). The embed server accepts one, but nothing uses it yet.
- WebSocket transport for the protocol routes. `useStream` uses SSE.
- Connection pooling or tuning, read replicas, backups.
- Production compose, production images for the agent or web, and Postgres in CI.

## Decisions

### 1. Agent server: `createEmbedServer` wrapped in our own Hono app

`server.ts` builds an outer Hono app and serves it with `@hono/node-server` on `env.HOST:env.PORT`:

```
outer Hono app
  |-- cors({ origin: env.CORS_ORIGINS })          hono/cors
  |-- GET /ok  -> 200 { ok: true }
  |-- assistant guard on POST /threads/:id/runs(/stream), POST /runs/stream:
  |     body.assistant_id not in graph map -> 404 { error } (no run started)
  `-- route('/', createEmbedServer({ graph: { [CORGI_ASSISTANT_ID]: graph }, threads, checkpointer }))
```

- The guard reads a cloned request body, so the embed route still gets the original. It keeps the existing "Unknown assistant" scenario intact.
- `hono` becomes a direct dependency of the agent, pinned to the version `@langchain/langgraph-api` resolves, so one Hono instance is shared.
- `@langchain/langgraph-api` stays pinned exactly. Every bump of it is treated as a review point for the embed API.
- `/ok` keeps the URL the dev proxy spec already uses (`/agent/ok`).
- **Alternatives:** the self-hosted LangGraph Platform image (licensing/hosting question, adds Redis), our own SSE layer (breaks `useStream`), patching the singleton (fragile). These were rejected during exploration.

### 2. Checkpointer: `PostgresSaver` on a shared `pg.Pool`

- `src/persistence/pool.ts` builds a single `pg.Pool` from `env.DATABASE_URL`. `PostgresSaver` (from `@langchain/langgraph-checkpoint-postgres`) is built from that pool, and the thread store uses it too.
- On startup, `server.ts` runs `checkpointer.setup()` and the thread-table setup before it starts listening (spec: "Storage prepared on startup"). Both are idempotent. If either fails, the agent logs `Agent database unreachable: <message>` without the URL and exits 1.
- `graphs/index.ts` still exports the graph from `createCorgiGraph(model)`, compiled without a checkpointer. Embed assigns the checkpointer at run time, so the graph factory doesn't change.

### 3. Thread store: our `ThreadSaver` on a minimal query interface

- `createPostgresThreadSaver(db: Queryable, checkpointer: BaseCheckpointSaver)`, where `Queryable = { query(text, params?): Promise<{ rows: unknown[] }> }`. Both `pg.Pool` and PGlite satisfy this, so tests run the real SQL in-process.
- Table `agent_threads(thread_id uuid primary key, metadata jsonb not null default '{}', created_at timestamptz, updated_at timestamptz)`, created with `CREATE TABLE IF NOT EXISTS`. There is no migration tool on the agent side: one table plus the saver's own self-managed tables doesn't justify one.
- `get`: if the thread is missing, it throws Hono's `HTTPException(404)`, so embed returns a client error.
- `set`: `put` upserts and replaces the metadata. `patch` merges it (`metadata || $2`) and creates the thread if it's missing. Both update `updated_at`.
- `delete`: deletes the row and calls `checkpointer.deleteThread(id)` (spec: "Deleted thread").
- `search`: filters on metadata containment (`metadata @> $1`), sorts on the requested column, and yields `{ thread, total }` with `total` from `count(*) over ()`.
- Sort columns are taken from a whitelist map and never interpolated from input.

### 4. Agent env

`DATABASE_URL` is added to `env.schema.ts` as a required `z.url()` with a `postgres:` / `postgresql:` protocol refinement. The existing `loadEnv` error path already prints the variable name. `env.schema.test.ts` gains cases for missing and non-Postgres URLs, and its existing "defaults" case now also sets `DATABASE_URL`.

### 5. API data layer: Drizzle ORM on `pg`, migrations with drizzle-kit

- **Why Drizzle:** it's TypeScript source with no codegen step, it has first-class pgvector column types for the later embeddings work, and drizzle-zod is available for schemas. Kysely would also have worked. Drizzle wins on built-in migrations and vector support. Prisma's generator and engine don't fit the "run TS via tsx, no build" setup.
- **Why `pg`:** the agent already needs `pg` for the checkpoint saver, so the repo uses one Postgres driver.
- **Files:** `apps/api/src/db/client.ts` has `createDatabase(url)`, which returns `{ db, ping(), close() }`. `src/db/schema.ts` is empty for now. `drizzle.config.ts` sets `schema: ./src/db/schema.ts` and `out: ./drizzle`. `src/db/migrate.ts` runs `drizzle-orm/node-postgres/migrator`.
- **First migration:** a custom migration (`drizzle-kit generate --custom`) holding `CREATE EXTENSION IF NOT EXISTS vector;`.
- **Scripts:** `db:generate` (drizzle-kit generate) and `db:migrate` (`tsx --env-file-if-exists=.env src/db/migrate.ts`).
- **Startup without the database:** `pg.Pool` connects lazily, so the API starts with the database down. A `pool.on('error')` handler logs idle-client errors instead of crashing. Migrations are not run at API startup (see decision 7).

### 6. API health and dependency injection

- `initApi(app, deps: { database: { ping(): Promise<void> } })`. `index.ts` builds the real database from `env` and passes it in, and closes the pool in an `onClose` hook. Tests pass a fake `ping` that resolves or rejects, so they need no `DATABASE_URL`.
- The health route calls `ping()` (`select 1`) with a 2-second timeout. It returns 200 `{status:'ok'}`, or 503 `{status:'error'}` with the error logged server-side only.
- `packages/shared` `healthResponseSchema` becomes `z.object({ status: z.enum(['ok', 'error']) })`.
- `apps/api/src/env.ts` adopts the agent's `loadEnv` pattern (a pretty Zod error and exit 1), so the missing-`DATABASE_URL` message is readable.
- Migration test: run the real migrator against PGlite (`@electric-sql/pglite` with its `vector` extension, through `drizzle-orm/pglite/migrator`) twice. Assert that it's idempotent and that `vector` is in `pg_extension`. This is offline and covers the "Versioned schema migrations" and "Vector extension available" requirements.

### 7. Dev compose

```
docker-compose.yml (repo root)
  postgres  pgvector/pgvector:0.8.7-pg18
            env POSTGRES_USER/PASSWORD=corgi (dev-only)   port 5432:5432
            volume pgdata:/var/lib/postgresql
            ./infrastructure/postgres/init -> /docker-entrypoint-initdb.d (creates corgi_api, corgi_agent)
            healthcheck: pg_isready
  api       image corgi-ai-dev   command: npm run db:migrate -w @corgi-ai/api && npm run dev -w @corgi-ai/api
            env DATABASE_URL=postgres://corgi:corgi@postgres:5432/corgi_api, HOST=0.0.0.0
            depends_on postgres: service_healthy             port 3000:3000
  agent     image corgi-ai-dev   command: npm run dev -w @corgi-ai/agent
            env DATABASE_URL=...@postgres:5432/corgi_agent, HOST=0.0.0.0, CORS_ORIGINS=http://localhost:5173
            depends_on postgres: service_healthy             port 2024:2024
  web       image corgi-ai-dev   command: npm run dev -w @corgi-ai/web -- --host 0.0.0.0
            env API_URL=http://api:3000, AGENT_URL=http://agent:2024
            depends_on api, agent: service_started           port 5173:5173
  all apps: volumes .:/app  +  anonymous volume /app/node_modules ; no restart policy
```

- **One dev image** (`infrastructure/Dockerfile.dev`, `node:26-alpine`): it copies the root and workspace manifests and runs `npm ci` for all workspaces. Its own `Dockerfile.dev.dockerignore` sends only manifests. The image only holds `node_modules`, and the source comes from the bind mount. That's one build instead of three.
- **`node_modules` isolation:** an anonymous volume at `/app/node_modules` hides the host's (macOS) modules from the Linux containers. After a dependency change: `docker compose build && docker compose up -V`. This is documented in the README.
- **Secrets:** compose sets only non-secret variables. `ANTHROPIC_API_KEY` reaches the agent because the bind-mounted `apps/agent/.env` is loaded by the existing `--env-file-if-exists` flag. Compose `environment` values take precedence over `.env`, so `DATABASE_URL`/`HOST` from compose win over a developer's localhost values. Nothing secret is in the compose file (spec: "Secrets stay out of the compose file").
- **No restart policy:** a missing API key exits the agent once instead of crash-looping. `depends_on: service_healthy` already handles the startup ordering.
- **Migrations in the API command** rather than a separate one-shot service: four services, as the spec describes, and a failed migration visibly stops the API.
- **Host-side `npm run dev`** keeps working: Postgres is published on `localhost:5432`, and each `.env.example` documents the `localhost` URLs.

## Risks / Trade-offs

- [Risk] `createEmbedServer` is experimental and has no semver guarantees. Its route subset may lack something `useStream` needs (for example thread creation with `if_exists`, or `multitask_strategy`). → Mitigation: the first task is a spike that streams a run through `@langchain/langgraph-sdk` (the client `useStream` uses) against the embed server and reads the thread state back. If a route is missing, stop and revisit the approach before building on it. The package stays pinned exactly.
- [Risk] Request-body cloning in the assistant guard costs a little per run request. → Acceptable: run requests are small JSON bodies.
- [Trade-off] Studio and `/assistants` are gone. → Studio wasn't a spec requirement. If it's needed later, a dev-only `startServer` entrypoint (in-memory) could run it separately.
- [Risk] File watching through Docker Desktop bind mounts on macOS can miss events. → Mitigation: Docker Desktop's VirtioFS delivers inotify events. If watch fails, set `CHOKIDAR_USEPOLLING`/Vite `server.watch.usePolling` through compose env. This is documented as a troubleshooting note, not the default.
- [Risk] The anonymous `node_modules` volume goes stale after dependency changes. → Mitigation: `up -V` in the README, and the dev image's layer cache keys on `package-lock.json`.
- [Trade-off] The agent creates its tables at runtime instead of through migrations. → It's one table with additive `IF NOT EXISTS` DDL. Revisit when the agent schema grows.
- [Trade-off] Dev Postgres credentials (`corgi`/`corgi`) are in the compose file. → They're local-only and documented as such. They're not third-party secrets, and production never uses this file.
- [Risk] The production API image (`infrastructure/Dockerfile`) now needs `DATABASE_URL`. The README's `docker run` example would exit. → Mitigation: update the README example to pass `-e DATABASE_URL=...`. The image's build doesn't change.

## Migration Plan

Nothing is deployed. Developers pull, `npm install`, add `DATABASE_URL` to `apps/api/.env` and `apps/agent/.env` (or use compose), and run `docker compose up`. Existing `.langgraph_api/` dev files are abandoned. Threads created under the in-memory server are not migrated. Rollback is reverting the change.

## Open Questions

- Whether to add a LangGraph `PostgresStore` for long-term agent memory. This can wait until a feature needs it, and the embed server's `store` option makes it additive.
