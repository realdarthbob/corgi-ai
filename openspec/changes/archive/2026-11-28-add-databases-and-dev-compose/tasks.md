# Tasks

> **Archive note (2026-11-28).** Ticks for 3.1, 4.1, 4.2, 4.3, 4.5 and 5.3 were corrected to
> `[x]` after archiving: all six were implemented and verified but left unticked, so the change
> archived reporting 3/21 when roughly 9/21 was built. Two caveats stay on the record: 4.2's
> text says `apps/api/src/env.ts`, but the implementation split it into `env.schema.ts` (pure,
> testable) + `env.ts` (evaluated), which is the better shape and what `AGENTS.md` documents;
> and 5.3's code landed ahead of its prerequisite 5.1, which is why `apps/agent` imports
> `hono/http-exception` without declaring `hono`.

## 1. Spike: embed server against `useStream`'s client

- [x] 1.1 In a scratch script (not committed), serve `createEmbedServer({ graph: { corgi: createCorgiGraph(fakeModel) }, threads: <in-memory ThreadSaver>, checkpointer: new MemorySaver() })` with `@hono/node-server`. Use `@langchain/langgraph-sdk`'s `Client` to create a thread, stream a run on assistant `corgi` (`streamMode: ['values', 'messages-tuple']`), and read `threads.getState`. Verify the stream yields the assistant reply and the state holds both messages. If any call `useStream` makes is missing or fails, stop and revisit design decision 1 with the user before continuing.

## 2. Shared contract

- [x] 2.1 Change `healthResponseSchema` in `packages/shared/src/health.ts` to `status: z.enum(['ok', 'error'])`. Verify `npm run typecheck` passes in every workspace.

## 3. Postgres and the dev image

- [x] 3.1 Add `infrastructure/postgres/init/01-create-databases.sql`, which creates `corgi_api` and `corgi_agent`. Verify with `docker run` of `pgvector/pgvector:0.8.7-pg18` using that mount: `psql -l` lists both databases and `CREATE EXTENSION vector` succeeds in `corgi_api`.
- [ ] 3.2 Add `infrastructure/Dockerfile.dev` (`node:26-alpine`, copies the root and workspace manifests, `npm ci` for all workspaces) and `infrastructure/Dockerfile.dev.dockerignore` (manifests only). Verify `docker build -f infrastructure/Dockerfile.dev -t corgi-ai-dev .` succeeds and the build context contains no `src/` files.

## 4. API database

- [x] 4.1 Add `drizzle-orm` and `pg` to `@corgi-ai/api`, and add `drizzle-kit`, `@electric-sql/pglite` and `@types/pg` as dev dependencies. Verify `npm install` succeeds and `npm ls drizzle-orm pg -w @corgi-ai/api` resolves.
- [x] 4.2 Add `DATABASE_URL` (required, `postgres:`/`postgresql:` URL) to `apps/api/src/env.ts`, adopting the agent's `loadEnv` pretty-error pattern, and add it to `apps/api/.env.example` with the localhost dev URL. Verify that `npm start -w @corgi-ai/api` without it exits 1 with a message naming `DATABASE_URL`.
- [x] 4.3 Add `src/db/client.ts` (`createDatabase(url)` → `{ db, ping, close }`, lazy `pg.Pool` with an `error` handler), an empty `src/db/schema.ts`, and `drizzle.config.ts`. Verify typecheck and lint pass.
- [x] 4.4 Generate a custom initial migration in `apps/api/drizzle/` with `CREATE EXTENSION IF NOT EXISTS vector;`, add `src/db/migrate.ts` and the `db:generate` / `db:migrate` scripts. Add `src/db/migrate.test.ts`, which runs the migrations twice against PGlite with the vector extension and asserts that no error occurs and that `vector` is present in `pg_extension`. Verify `npm test -w @corgi-ai/api` passes.
- [x] 4.5 Change `initApi(app, { database })` so the health route pings with a 2-second timeout and returns 200 `{status:'ok'}` or 503 `{status:'error'}`, logging the error server-side only. Wire the real database and the `onClose` pool shutdown in `src/index.ts`. Update `health.test.ts` with a resolving fake (200) and a rejecting fake (503, body has no error details). Verify the tests pass with no `DATABASE_URL` set.

## 5. Agent persistence and server

- [ ] 5.1 Add `@langchain/langgraph-checkpoint-postgres`, `pg`, `@hono/node-server` and `hono` (pinned to the version `@langchain/langgraph-api` resolves) to `@corgi-ai/agent`, add `@electric-sql/pglite` and `@types/pg` as dev dependencies. Verify `npm ls hono -w @corgi-ai/agent` shows a single deduplicated version.
- [ ] 5.2 Add required `DATABASE_URL` to `env.schema.ts` and `apps/agent/.env.example`. Update `env.schema.test.ts` (the defaults case sets `DATABASE_URL`, and new cases cover a missing URL and a non-Postgres URL). Verify the tests pass.
- [x] 5.3 Add `src/persistence/pool.ts` and `src/persistence/threads.ts` (`createPostgresThreadSaver(db, checkpointer)` with `setup()`, `get`/`set`/`delete`/`search` as in design decision 3, and whitelisted sort columns). Add `threads.test.ts` against PGlite: put/get, patch merge, get of a missing thread throws a 404 `HTTPException`, delete calls `checkpointer.deleteThread`, search filters by metadata and reports `total`, and `setup()` runs twice without error. Verify the tests pass offline.
- [ ] 5.4 Split the HTTP app into an env-free `src/app.ts` (`createAgentApp({ graphs, threads, checkpointer, corsOrigins })`: CORS, `GET /ok`, the unknown-assistant guard and the mounted embed server). Add `app.test.ts` using `app.request(...)` with a fake model, `MemorySaver` and an in-memory thread saver. It covers `/ok` → 200, an allowed origin receiving CORS headers and a disallowed one not, an unknown `assistant_id` → 404 with no run, and a streamed run on `corgi` appending one assistant message. Verify the tests pass.
- [ ] 5.5 Rewrite `src/server.ts`: build the pool, `PostgresSaver` and thread saver, run both `setup()` calls (on failure log `Agent database unreachable` without the URL and exit 1), and serve `createAgentApp` with `@hono/node-server` on `env.HOST:env.PORT`. Verify against a local Postgres that `curl localhost:2024/ok` returns 200, that a thread created with the SDK client still returns its messages after restarting the agent, and that stopping Postgres and starting the agent exits 1 with the expected message.
- [ ] 5.6 Remove the `.langgraph_api/` entry from `.gitignore` and the dev-storage comment in `server.ts`. Verify `git grep langgraph_api` only matches archived OpenSpec files.

## 6. Dev compose

- [ ] 6.1 Add `docker-compose.yml` at the repo root with the `postgres`, `api`, `agent` and `web` services, as in design decision 7 (healthcheck, `depends_on` conditions, bind mount plus anonymous `node_modules` volume, the named `pgdata` volume, no restart policy, no secrets). Verify `docker compose config` succeeds and its output contains no `ANTHROPIC_API_KEY` value.
- [ ] 6.2 Verify the stack end to end on an empty volume: `docker compose up` brings all four services up, `curl localhost:5173/api/v1/health` returns `{"status":"ok"}`, `curl localhost:5173/agent/ok` returns 200, and editing `apps/api/src/api.ts` restarts only the API.
- [ ] 6.3 Verify persistence and failure modes: create a thread through `localhost:5173/agent` with the SDK client, run `docker compose down` and then `up`, and check that the thread state still has its messages. Then `down -v` followed by `up` starts with empty databases. With `ANTHROPIC_API_KEY` removed from `apps/agent/.env`, only the agent exits, naming the variable.

## 7. Documentation

- [ ] 7.1 Update `README.md`: `docker compose up` as the primary way to run the stack, `up -V` after dependency changes, the polling fallback for file watching, `DATABASE_URL` in the configuration section, `db:migrate`, the `docker run -e DATABASE_URL=...` example for the production API image, and the roadmap entry. Verify the documented commands run as written.
- [ ] 7.2 Update `AGENTS.md`: the layout (`apps/agent/src/app.ts`, `persistence/`, `apps/api/src/db/`, `drizzle/`, `docker-compose.yml`, `infrastructure/postgres/`, `Dockerfile.dev`), the embed server and exact-pin note, database ownership (API owns `corgi_api` and future embeddings, agent owns `corgi_agent`), the injected-database test convention and PGlite usage, and the current status line. Verify that `npm run format:check` passes.

## 8. Integration check

- [ ] 8.1 Run `npm run check` and `npm run build` from the root with no `DATABASE_URL` or `ANTHROPIC_API_KEY` set and no Postgres running. Verify both exit 0, matching CI. Build the production API image (`docker build -f infrastructure/Dockerfile -t corgi-ai .`) and verify it still builds and contains no `@langchain/*` packages.

## Workflow follow-up

- Archive `add-agent-app` before this change is archived, so the `agent-server` delta applies on top of the archived spec.
- Archive this change after review.
