# Proposal

## Why

The architecture skills already require a database-first API: plain SQL migrations named `V<NNN>_<description>.sql`, applied by hand, and DAOs that write parameterised SQL and parse rows through hand-written schemas. The code still uses Drizzle ORM and drizzle-kit, so it contradicts its own documentation, and every agent working in `apps/api` has to work through the "Known drift" exception. The codebase is also full of comments that restate the code or record its history, and the conventions do not yet name the simplicity rules that keep diffs small.

## What Changes

- **BREAKING** Drizzle is removed: `drizzle-orm`, `drizzle-kit`, `drizzle.config.ts`, `apps/api/drizzle/` (SQL, snapshots, journal), `src/db/schema.ts`, `src/db/types.ts`, `src/db/migrate.ts`, `src/db/migrations.ts` and the `db:generate` / `db:migrate` scripts.
- **BREAKING** The schema history restarts: one `apps/api/migrations/V001_initial_schema.sql` holds today's final schema (pgvector, enums, the four tables, their indexes). Existing development databases are dropped and recreated. There is no migration runner and no tracking table. The owner applies each file by hand with `psql`, in version order.
- The data layer becomes plain SQL over the `pg` driver. A `Queryable` interface (`{ query(text, params) }`) is satisfied by `pg.Pool`, a `pg` transaction client and PGlite. Zod row schemas in `src/db/schemas/<table>.ts` mirror the columns and handle serialisation: `date` columns are read as `::text`, `bytea` is normalised to `Buffer`, and vectors are written with `pgvector.toSql`.
- Transactions move into the DAO tier. `TransactionRunner.run(fn)` hands `fn` DAOs bound to one transaction, so services no longer take a database handle, and `CorgiService.upsertProfile` takes a transaction-bound `CorgiDao` instead of a `tx`.
- Tests: PGlite applies `migrations/*.sql` in order. `db/schema.test.ts` and `db/migrate.test.ts` are deleted. Route tests assert on HTTP responses only. DAO tests set up state with raw SQL and add a `TransactionRunner` rollback test. The Drizzle import ban is removed from `apps/api/eslint.config.ts`.
- Comment cleanup across `.ts`, `.tsx` and `.sql` files in `apps/*` and `packages/*`. Only critical comments survive: a race or concurrency guard, an ordering or atomicity invariant, a library or driver quirk, or a constraint imposed from outside.
- The rules are recorded where agents read them:
  - `corgi-conventions` gets the new comment rule, which replaces "leave existing comments alone", and a _Simplicity first_ section adapted from Karpathy's guidelines, plus the own-orphans cleanup rule.
  - `corgi-architecture` and `corgi-api-route` lose their Drizzle drift.
  - The comment and simplicity rules also go into `AGENTS.md` and the implementer, tester, verifier and reviewer agent prompts.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `api-database`: _Versioned schema migrations_ no longer promises a single repeatable migrate command that records what it applied. Migrations become committed SQL files, applied by hand in version order.

## Impact

- **Code**: `apps/api` (db, dao, services, wiring in `src/index.ts`, `src/testing.ts`, tests, `eslint.config.ts`, `package.json`). Comment-only edits in `apps/agent`, `apps/web` and `packages/*`.
- **Dependencies**: `drizzle-orm` and `drizzle-kit` are removed from `@corgi-ai/api`, and `pgvector` is added. `package-lock.json` changes.
- **Operations**: anyone with a database migrated by Drizzle recreates it and applies `V001_initial_schema.sql` by hand. Nothing in Docker or CI runs migrations.
- **Docs**: `AGENTS.md`, `.agents/skills/corgi-conventions`, `corgi-architecture`, `corgi-api-route`, `.claude/agents/corgi-{api,agent,web}-impl.md`, `corgi-tester.md`, `corgi-architecture-verifier.md`, `corgi-reviewer.md`, `openspec/specs/api-database`.
- **HTTP API**: none. Every endpoint keeps its request and response contract.

## Out of scope

- Converting DAOs or services to classes, and the `services/<name>/` folder layout. DAOs stay factory functions.
- An ESLint ban on `@/db/*` in routes or services.
- Reading embeddings back, `pgvector.registerTypes`, retrieval or search.
- Any migration runner, tracking table or npm migration script.
- Comments in non-code files: `.env.example`, Dockerfile, CI YAML, `infrastructure/` SQL, markdown, skills and OpenSpec artifacts.
- Changing endpoint behaviour, the agent's graphs, or the web app beyond deleting comments.
