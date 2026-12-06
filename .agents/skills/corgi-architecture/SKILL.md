---
name: corgi-architecture
description: Use when deciding where code belongs or how layers connect in the corgi-ai monorepo, and when verifying that an implementation matches the architecture - process boundaries, database ownership, the API's three tiers (routes, services, DAO), class-first design, database-first pure-SQL migrations with hand-written row schemas, the agent graph structure, what gets tested, and the repo layout. The authority the corgi-architecture-verifier checks against.
---

# Corgi AI architecture

This skill is the single source for **how the system is put together** and which shape each
piece of code must take. `corgi-conventions` covers code style (imports, comments, config,
dependencies); `corgi-api-route` and `corgi-agent-graph` are step-by-step how-tos. When they
disagree with this skill, this skill wins and the other one is stale.

Every rule here is a **target**. Where the current code has not caught up, the gap is listed
under [Known drift](#known-drift). New code follows the target; existing code is converted
only by a task that is that conversion (changes are always surgical).

## System

```
browser ──HTTP /api/v1/*──▶ apps/api   (Fastify, :3000) ──▶ Postgres corgi_api
   │                           ▲
   └──Agent Server /agent──▶ apps/agent (LangGraph, :2024) ──▶ Postgres corgi_agent
                               │
                               ├──HTTP GET /api/v1/jobs/:id────┐ (the agent's only paths
                               └──HTTP /api/v1/indexing-jobs/*─┘  to corgi_api)
```

- **Three processes, no shared code between apps.** Apps never import each other. The shared
  contract lives in `packages/shared` (Zod schemas, types and the constants both apps
  enforce; free of `@langchain/*`).
- **One database per app.** The API owns `corgi_api` (corgis, jobs, documents, indexing jobs,
  pgvector chunks). The agent owns `corgi_agent` (threads and checkpoints). The agent reads and writes
  `corgi_api` data **only through the API's HTTP endpoints**, never with a connection.
- **All LangChain/LangGraph code lives in `apps/agent`.** The production API image is verified
  to contain no `@langchain/*`.
- **Every custom field of the top-level graph state is defined in `packages/shared`**
  (`corgiAgentStateSchema`); web types `useStream` as `{ messages: Message[] } & CorgiAgentState`,
  never `typeof graph`.

## Class first

Code that holds logic or talks to something is a **class**: services, DAOs, the transaction
runner, HTTP/API clients, embedders, pollers, parsers, chunkers, utils.

- No new `createX()` factory functions that return an object literal of closures.
- Each class `implements` a narrow interface. Its collaborators are **constructor parameters
  typed as interfaces**, constructed only in the app's entrypoint, so tests pass fakes.
- Stateless helpers are classes with `static` methods (`MimeTypes.resolve(...)`), not loose
  exported functions.
- **Framework-shaped code stays a function**, because the framework calls it as one: Fastify
  route plugins and handlers, React components and hooks, LangGraph nodes, routers and graph
  factories, and entrypoints (`index.ts`, `server.ts`).

## API: three tiers

```
routes/   ──▶   services/   ──▶   dao/   ──▶   database
 HTTP           rules +           queries
 only           transactions      only
```

One direction only. Nothing skips a tier, nothing calls upward.

| Tier       | Holds                                                                  | Must not                                                                                 |
| ---------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `routes/`   | One Fastify plugin per resource: Zod-validate input, call one service method, map its outcome to a status | Import a DAO or `@/db/*`; write SQL; hold a business rule |
| `services/` | Classes with the business rules; return typed outcome unions (`{ kind: ... }`) | Import `fastify` or `@/db/*`; receive a `Database`/`Queryable`; write SQL |
| `dao/`      | Classes that are **the only code that runs SQL**, plus the `TransactionRunner` | Hold a business rule; import `fastify`; return raw rows (parse them into shared domain types) |
| `utils/`   | Classes with static methods (names, safe error replies)                | Import any tier                                                                          |
| `storage/`  | Classes behind an interface that are **the only code touching the filesystem**; called by services | Import any tier; be imported by routes, DAOs or utils |
| `db/`       | Infrastructure: the `pg` client, the `Queryable` interface, hand-written row schemas | Hold queries or rules |

- **No direct database access outside `dao/`.** Not in services, routes, utils or tests of
  services.
- **No filesystem access outside `storage/`.** The database stores a file's path relative to the
  configured storage root, never an absolute one, and the store refuses a path that escapes the
  root.
- **No ORM and no query builder.** DAOs write parameterised SQL (`$1`, `$2`, never string
  interpolation of values) against an injected `Queryable` (`{ query(text, params) }`), which
  `pg.Pool`, a `pg` transaction client and PGlite all satisfy.
- **Row schemas are hand-written.** Each table has a Zod schema in `src/db/schemas/<table>.ts`
  mirroring its columns (snake_case, as the database returns them). A DAO parses every row
  through it and maps it to the shared domain type before returning. The SQL and schema make
  node-postgres and PGlite agree: `date` columns are selected as `::text` (schema
  `z.string().nullable()`), `bytea` is normalised with
  `z.instanceof(Uint8Array).transform((b) => Buffer.from(b))`, and vectors are written as a
  parameter with `pgvector.toSql(embedding)` and never selected.
- **Transactions go through the DAO tier.** `TransactionRunner.run(fn)` takes a client, runs
  `BEGIN`, builds DAOs over that client, passes them to `fn`, then `COMMIT`s (or `ROLLBACK`s on
  throw) and releases it; a service never sees the client. `daosOver(q)` in
  `dao/transaction-runner.ts` builds the DAO set for both runners: `createPgTransactionRunner`
  in production, and in tests a runner over `pglite.transaction(...)`, because PGlite has one
  connection and a raw `BEGIN` would interleave concurrent test statements.
- **Atomic-SQL exception.** A rule that would race if split (the conditional job claim, the
  corgi `coalesce` upsert) stays as one statement in its DAO; the service supplies its inputs.
- **Derived-value exception.** A value a list filters and pages by is computed in the DAO's SQL;
  the service supplies its inputs.
- **One folder per service:** `services/<name>/<name>.service.ts` beside
  `services/<name>/<name>.service.test.ts`, plus anything private to that service. No loose files
  in `services/`, no `index.ts` barrels.
- **Wiring happens once**, in `src/index.ts`, with `new`: DAOs → `TransactionRunner` → services
  → `initApi(app, deps)`. `ApiDeps` holds services.

## API: database first

The database is designed in SQL first; the TypeScript follows it by hand.

1. Write the migration: plain SQL in `apps/api/migrations/`, named
   **`V<NNN>_<change_description>.sql`** — three-digit, zero-padded, consecutive, lowercase
   snake_case: `V001_initial_schema.sql`.
2. Apply it by hand, in version order: `psql "$DATABASE_URL" -f apps/api/migrations/V001_initial_schema.sql`.
3. Write or update the matching row schema in `src/db/schemas/<table>.ts`, then the DAO.

- **No ORM, no migration tool, no codegen.** No generated snapshots or journals, no migration runner or tracking table in the app.
- A migration is immutable once committed. A correction is a new `V<NNN+1>_...` file. Before
  any database running it is deployed, the human may approve an edit in place.
- Tests apply every file in `apps/api/migrations/`, in version order, to a fresh PGlite
  (`pglite.exec(sql)`), so DAO and route tests run against the real schema.

## Agent

- **Graph factories are env-free.** `createCorgiGraph(model, deps, checkpointer?)` and every
  subgraph factory take their model and collaborators as parameters. Only `env.ts`, `runtime.ts`,
  `agent.ts` and `server.ts` read `env` or construct real clients.
- **The root graph routes by intent** into subgraphs (`subgraphs/<name>/`: factory, nodes,
  state). Subgraph-private state is not part of the shared contract.
- **One indexing pipeline.** `processIndexingJob` in `src/indexing/` is reached from both the chat
  branch and the background poller; nothing reimplements its steps.
- **Collaborators are classes** behind interfaces: the API store client, the embedder, the
  poller. A deterministic pipeline calls an injected client, not a model-facing tool.
- Prompts live in `src/prompts/`, constants in `src/constants.ts` (`as const`).
- **The model decides content; code transforms pixels.** Code crops a photo where the model
  located it and never searches for or guesses one itself.

## Web

React components and hooks are functions; API clients and other non-component logic are
classes. Web reaches the API at `/api/v1/*` and the agent at `/agent`, parsing every response
through the shared Zod schema.

- Each feature is a `src/modules/<name>/` folder owning its `api/`, `hooks/`, `components/`,
  `pages/` and `types.ts`. Modules never import each other (a job links to a corgi by path string),
  and nothing in `lib/` or `components/` imports a module.
- Data access is an interface (`JobsApi`, `CorgisApi`) with an HTTP class implementation that
  takes `fetch` through its constructor, supplied through a React context (`JobsApiContext`,
  `useJobsApi`) and constructed only in `main.tsx`. The in-memory implementations are test
  doubles only. Tests pass fakes through `renderApp`.
- Contracts come from `packages/shared`; UI-only types live in the module's `types.ts`.
- Data loads through `lib/use-async.ts`; stateless helpers such as `lib/paging.ts` are classes with
  static methods.
- `components/ui/` is vendored shadcn output: regenerated with the CLI, lint-ignored, never
  hand-edited.

## What gets tested

Tests exist **only** for business logic and integration:

| Workspace | Test                                                                                |
| --------- | ----------------------------------------------------------------------------------- |
| api       | **Routes** (`app.inject` over migrated PGlite), **services** (against fake DAOs and a fake `TransactionRunner`), **DAOs** (against migrated PGlite) |
| agent     | **Graph nodes** (one node's behaviour with fake model and deps) and **graph integration** (the compiled graph end-to-end with fakes) |
| web       | Component behaviour through Testing Library                                         |

No tests for constants, types, re-exports, utils on their own, env-schema values, trivial
pass-throughs, or library behaviour. A util is covered through the service or route that uses
it. The whole suite runs with no credentials, no database server and no network.

## Repo layout

```
apps/
  api/
    migrations/         V001_initial_schema.sql, V002_add_corgi_image_path.sql, ... applied by hand
    src/
      index.ts          entrypoint: database, DAOs -> TransactionRunner -> services -> routes
      env.schema.ts     Zod env schema + pure parseEnv()
      env.ts            evaluated env; exits 1 on invalid config
      api.ts            initApi(app, deps): registers every route plugin under /api/v1
      testing.ts        test helpers (PGlite app, seeded submissions, inert deps)
      fake.ts           fake<T>(partial) for interface fakes
      db/               client.ts (pg.Pool), queryable.ts (Queryable), schemas/<table>.ts (Zod rows)
      dao/              <name>.dao.ts (+ test), transaction-runner.ts (TransactionRunner, daosOver)
      services/         <name>/<name>.service.ts + <name>.service.test.ts
      utils/            names.ts, errors.ts
      storage/          filesystem stores (images), behind interfaces
      routes/           <resource>.ts + <resource>.test.ts, one plugin per resource
  agent/
    src/
      server.ts         entrypoint: startServer(), then the indexing poller; graceful shutdown
      env.schema.ts / env.ts
      runtime.ts        builds model, store client and embedder from env
      graph.ts          CorgiState, router, branches, createCorgiGraph (env-free)
      agent.ts          the registered `corgi` instance
      constants.ts      routing keys, chunk sizes, timeouts, fixed replies
      prompts/          every model prompt
      indexing/         store client, embedder, chunker, tokens, processIndexingJob, poller, test fakes
      subgraphs/<name>/ index.ts (factory), nodes.ts, state.ts
      persistence/      Postgres thread saver (not yet wired in)
  web/                  React + Vite; vite.config.ts proxies /api and /agent
    components.json     shadcn CLI config
    src/
      main.tsx          entrypoint: imports index.css, constructs the module APIs, renders App
      index.css         Tailwind v4 + shadcn theme
      test-setup.ts     Vitest setup: Testing Library cleanup, matchMedia stub
      test-utils.tsx    renderApp(path, apis) for tests: MemoryRouter + API contexts + AppRoutes
      app/              App.tsx (BrowserRouter + API contexts), routes.tsx (AppRoutes), App.test.tsx
      components/       ui/ (vendored shadcn, lint-ignored), layout/ (sidebar, header, layout), pager.tsx
      lib/              utils.ts (cn) and other shared helpers
      modules/<name>/   one feature each: api/, hooks/, components/, pages/, types.ts, test-fixtures.ts
packages/
  shared/               Zod contract and constants shared by the apps, incl. the agent state contract
  config/               tsconfig.base.json + eslint.base.ts
infrastructure/         API Dockerfile, Postgres init (creates corgi_api and corgi_agent)
openspec/               specs/ settled capabilities, changes/ in-flight ones
```

When a change moves, adds or removes a directory or rewires a layer, this skill and `AGENTS.md`
are updated in the same change.

## Known drift

The code predates these rules in the following places. Don't copy them, and don't fix them
outside a task that is that fix:

- The `document` and `indexing-job` DAOs, the indexing-job service and the `TransactionRunner`
  are `createX()` factories, not classes; API utils are plain functions.
- Agent collaborators in `src/indexing/` are factory-based.
- The agent's Postgres thread persistence and the dev Docker Compose stack are specified in
  `openspec/specs/` but not built. Retrieval/search and the chat UI do not exist.
- `eslint.config.ts` does not yet forbid services from importing `@/db/*`.

## Verification checklist

What `corgi-architecture-verifier` checks on a diff. Each item maps to a section above.

1. No app imports another; shared types come from `packages/shared`; no `@langchain/*` outside
   `apps/agent`.
2. The agent touches `corgi_api` data only over HTTP.
3. API calls flow routes → services → DAO only; no tier skipped or reversed.
4. No SQL, `Queryable` or `@/db/*` import outside `dao/` and `db/`; transactions go
   through `TransactionRunner`; no ORM or query-builder dependency added; SQL is parameterised;
   every row a DAO returns is parsed through its hand-written row schema.
5. No filesystem access outside `storage/`; only services import it; stored paths are relative
   to the configured root.
6. New logic and clients are classes behind interfaces with constructor injection; only
   framework-shaped code is a function.
7. New services sit in `services/<name>/` with their test.
8. New migrations are pure SQL named `V<NNN>_<description>.sql`, next in sequence; no committed
   migration was edited; a schema change comes with its updated row schema; no migration tool
   or codegen was introduced.
9. Graph and subgraph factories read no `env`; new top-level state fields are in
   `packages/shared`.
10. New tests are only of the allowed kinds; no constant, type or util-only tests.
11. If the layout or wiring moved, this skill and `AGENTS.md` changed with it.
