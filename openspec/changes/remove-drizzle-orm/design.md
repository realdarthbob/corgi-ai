# Design

## Context

`apps/api` reaches Postgres through Drizzle:

- table definitions in `src/db/schema.ts`;
- an `AppDatabase` handle (`PgDatabase<...>`) that every DAO method takes as its first argument;
- `db.transaction(tx => ...)` called from `DocumentService.submit` and `JobService.recordResult`;
- drizzle-kit migrations in `apps/api/drizzle/`, applied by `src/db/migrate.ts`.

Tests run the same code against PGlite through `drizzle-orm/pglite`. `CorgiService.upsertProfile(tx, profile)` passes the transaction handle from one service to another.

The target is already described in `corgi-architecture` and `corgi-api-route`. This change makes the code match them, within the scope set in `proposal.md`. The motivation is in proposal.md, under _Why_. The changed requirement is in `specs/api-database/spec.md`.

## Goals / Non-Goals

**Goals:**

- One driver-neutral seam (`Queryable`) that `pg.Pool`, a `pg` pool client, PGlite and a PGlite transaction all satisfy without adapters.
- Every row a DAO returns is parsed through a hand-written Zod row schema, and node-postgres and PGlite produce identical domain values.
- Atomicity is unchanged: a submitted document never exists without its job, and a recorded result writes corgi, chunks, document link and job state as one unit.
- The HTTP contract is untouched. Every existing route test that asserts on responses keeps passing unchanged.

**Non-Goals:**

- A query builder, a SQL template helper or any generic "repository" abstraction.
- Reading vectors back, or `pgvector.registerTypes`.

## Architecture

The API's data path after the change:

```mermaid
C4Component
  title Component Diagram - apps/api data path (after remove-drizzle-orm)

  Container_Ext(agent, "Agent", "LangGraph", "Claims jobs and posts results")
  ContainerDb(pg, "corgi_api", "PostgreSQL + pgvector", "Schema from migrations/V001_initial_schema.sql, applied by hand")

  Container_Boundary(api, "apps/api") {
    Component(routes, "routes/*", "Fastify plugins", "Zod-validate, call one service, map outcome to status")
    Component(services, "services/*", "Factories", "Business rules; never see a client")
    Component(runner, "TransactionRunner", "dao/", "BEGIN, builds tx-bound DAOs, COMMIT or ROLLBACK")
    Component(daos, "CorgiDao / DocumentDao / JobDao", "dao/", "Parameterised SQL over a Queryable")
    Component(schemas, "Row schemas", "db/schemas/*, Zod", "Parse rows: date text, bytea Buffer")
    Component(client, "createDatabase", "db/client.ts, pg.Pool", "Queryable + ping + connect + close")
  }

  Rel(agent, routes, "Claims, posts results", "HTTP/JSON")
  Rel(routes, services, "Calls")
  Rel(services, daos, "Reads outside a transaction")
  Rel(services, runner, "run(daos => ...)")
  Rel(runner, daos, "Builds over the tx client")
  Rel(daos, schemas, "Parses every row")
  Rel(daos, client, "query(text, params)")
  Rel(client, pg, "SQL", "pg wire protocol")
```

The flow for recording a result:

```mermaid
C4Dynamic
  title Dynamic Diagram - POST /api/v1/jobs/:id/result

  Container_Ext(agent, "Agent", "LangGraph")
  ContainerDb(pg, "corgi_api", "PostgreSQL")
  Container_Boundary(api, "apps/api") {
    Component(route, "jobs route", "Fastify")
    Component(svc, "JobService.recordResult", "service")
    Component(runner, "TransactionRunner", "dao/")
    Component(daos, "tx-bound DAOs", "dao/")
  }

  Rel(agent, route, "1. POST result", "JSON")
  Rel(route, svc, "2. recordResult(id, result)")
  Rel(svc, runner, "3. run(fn)")
  Rel(runner, pg, "4. BEGIN on a pooled client")
  Rel(svc, daos, "5. lockForResult, upsert, insertChunks, recordParsed, finish")
  Rel(daos, pg, "6. Parameterised SQL")
  Rel(runner, pg, "7. COMMIT, or ROLLBACK if fn threw; release")
```

## Decisions

### 1. `Queryable` is the only database type DAOs know

`db/queryable.ts` exports `interface Queryable { query(text: string, params?: unknown[]): Promise<{ rows: unknown[] }> }`. It is not generic: every row is parsed through a Zod row schema anyway, and a type parameter used once fails `no-unnecessary-type-parameters`. `pg.Pool`, `pg.PoolClient`, `PGlite` and PGlite's `Transaction` all match it structurally, so no wrapper is written.

DAO factories take it once: `createJobDao(q: Queryable)`. Their methods lose the leading `db` argument.

_Alternative:_ keep `(q, ...)` as the first argument of every method and let services pass a client. Rejected, because the skill forbids services from seeing a client, and the result would match neither the old architecture nor the documented one.

### 2. `TransactionRunner` builds the DAOs, and each driver gets its own runner

```ts
interface TransactionDaos {
  corgis: CorgiDao;
  documents: DocumentDao;
  jobs: JobDao;
}
interface TransactionRunner {
  run<T>(fn: (daos: TransactionDaos) => Promise<T>): Promise<T>;
}
```

- **Production:** `createPgTransactionRunner(pool)`, in `dao/transaction-runner.ts`, does `pool.connect()`, `BEGIN`, `fn(daosOver(client))`, then `COMMIT`, or `ROLLBACK` and rethrow, and finally `release()`.
- **Tests:** `src/testing.ts` builds a runner over `pglite.transaction(tx => fn(daosOver(tx)))`. PGlite has one connection: issuing a raw `BEGIN` on it while another test path queries concurrently, as the concurrent-claim tests do, would interleave statements inside one transaction. `PGlite.transaction` serialises transactions, which is the behaviour Drizzle's PGlite driver relied on.

`daosOver(q)` lives beside the runner, so both runners build the same set.

Changes to the services:

- `DocumentService.submit` and `JobService.recordResult` call `transactions.run(...)`.
- Reads outside a transaction (`list`, `get`, `claim`) use DAOs built over the pool.
- `CorgiService.upsertProfile(corgis: CorgiDao, profile)` receives the transaction-bound DAO from `recordResult`'s callback.

_Alternative:_ `AsyncLocalStorage` to make the transaction implicit. Rejected: hidden state, and more machinery than two call sites justify.

### 3. Row schemas parse; SQL makes the types driver-neutral

Each table has one schema in `db/schemas/<table>.ts`, in snake_case as the database returns it. DAOs map parsed rows to the shared domain types (`IndexingJob`, `CorgiListItem`, ...) or to DAO-local types (`StoredDocument`).

Verified driver behaviour (node-postgres 8 defaults; PGlite 0.4 source, `packages/pglite/src/types.ts`):

| Postgres type                    | node-postgres returns    | PGlite returns                        | Handling                                                                         |
| -------------------------------- | ------------------------ | ------------------------------------- | -------------------------------------------------------------------------------- |
| `date`                           | `Date` at local midnight | `Date` (same parser as `timestamptz`) | SELECT `birth_date::text`, `document_date::text`; schema `z.string().nullable()` |
| `timestamptz`                    | `Date`                   | `Date`                                | `z.date()`; DAO calls `.toISOString()`                                           |
| `bytea`                          | `Buffer`                 | `Uint8Array`                          | `z.instanceof(Uint8Array).transform(b => Buffer.from(b))`                        |
| `vector`                         | text `'[...]'`           | text                                  | Not selected; written as `$n` with `pgvector.toSql(embedding)`                   |
| enums, `uuid`, `text`, `integer` | string / number          | string / number                       | `z.enum([...])` from the shared tuples, `z.string()`, `z.number().int()`         |

The `::text` cast was chosen over `pg.types.setTypeParser(1082, ...)`, because the type parser is process-global and applies only to node-postgres, which would make PGlite tests disagree with production.

`bytea` parameters are passed as `Buffer`. PGlite's serialiser accepts any `Uint8Array`, and `Buffer` is one.

### 4. pgvector: `toSql` only

`pgvector/pg` provides `toSql`, `fromSql` and `registerTypes`. Verified via the pgvector-node docs:

- `registerTypes(client)` queries the type OID and registers parsers on a node-postgres client only.
- `toSql(number[])` returns the text form, which works as a parameter on both drivers.

`insertChunks` uses `toSql`. A future DAO that reads `embedding` would parse it with `fromSql` in the row schema, which works on both drivers, rather than calling `registerTypes`.

### 5. One baseline migration, applied by hand; tests `exec` it

- `apps/api/migrations/V001_initial_schema.sql` contains the final schema:
  - `CREATE EXTENSION IF NOT EXISTS vector`;
  - the four enums;
  - `corgis`, `documents`, `indexing_jobs` and `document_chunks` with their defaults, foreign keys and indexes, including `document_chunks_embedding_idx USING hnsw (embedding vector_cosine_ops)`.
- The columns, constraint names and index names stay identical to what the Drizzle migrations produced, so SQL that names them keeps working.
- `src/testing.ts` reads every `migrations/V*.sql` in lexical order, which equals version order with zero-padding, and runs each with `pglite.exec(sql)`. `exec` runs multi-statement text; `query` does not.

The API process neither reads nor applies the files (see the spec delta).

### 6. Atomic statements stay single statements

The conditional claim (`UPDATE ... WHERE id = $1 AND <claimable> RETURNING *`), the corgi upsert (`INSERT ... ON CONFLICT (normalized_name) DO UPDATE SET breed = coalesce(corgis.breed, excluded.breed), ...`), `failExhaustedLeases` and `SELECT ... FOR UPDATE` are translated one-to-one into SQL text. The claimable predicate and claim order become `const` SQL fragments shared by `list` and `claim`, with values bound as parameters.

### 7. Tests

- **Route tests** (`documents.test.ts`, `jobs.test.ts`): only HTTP-response assertions remain. Assertions that read tables are deleted. The "a storage failure leaves nothing behind" and "a failure part-way leaves the job claimable" behaviours are covered once, at the DAO tier.
- **DAO tests:**
  - a `TransactionRunner` rollback test (a throw inside `run` leaves no rows);
  - `insertChunks` accepting a 1024-float vector and refusing a wrong dimension;
  - `CorgiDao.upsert` resolving the same `normalized_name` to one row.
  - Setup that has no DAO method, such as pushing a lease into the past, uses raw `client.query`.
- **Deleted:** `db/schema.test.ts` and `db/migrate.test.ts`. Neither is an allowed test kind, and every DAO and route test applies the migration anyway.

### 8. The comment rule

A comment stays only if, without it, a careful reader could "fix" the code into a bug:

- a race or concurrency guard;
- an ordering or atomicity invariant;
- a library or driver quirk;
- a constraint imposed from outside.

Everything else is deleted: rationale, history, restating the code, file headers. The rule applies to `.ts`, `.tsx` and `.sql` files under `apps/*` and `packages/*`.

The design rationale removed from `schema.ts` is recorded here:

- `corgi_breed` is an enum rather than a CHECK constraint, because the domain is closed at two values and `ALTER TYPE` is deliberate friction.
- `indexing_job_outcome` is separate from `status`, so "retry failed jobs" never re-runs a correctly rejected document.
- `document_chunks.corgi_id` is denormalised, so retrieval filters by corgi without a join.

`if (!row) throw new Error('... returned no row')` after `RETURNING` stays as a pattern. It narrows the type and is not speculative error handling. `corgi-conventions` says so, so reviewers do not flag it.

## Risks / Trade-offs

- [Dev databases built by Drizzle have a different history and a `drizzle` schema] → Drop and recreate, then apply V001. Nothing in production depends on them, because this is a test project.
- [The hand-written row schema drifts from the SQL] → Every DAO test parses real PGlite rows through the schema, so a mismatch fails the suite.
- [Mistakes in raw SQL strings are not caught by the type checker] → The DAO tests run every statement against the real schema, and `$n` parameters rule out injection.
- [PGlite's serialised `transaction` hides lock contention that `pg` would show] → It is the same trade-off the suite already makes with Drizzle. `FOR UPDATE` and the conditional UPDATEs are still exercised.
- [Deleting comments loses context] → Rationale moves into this design, and the keep rule protects anything a reader needs to avoid breaking the code.

## Migration Plan

1. Land the change. `npm run check` is green.
2. Each developer runs `dropdb corgi_api && createdb corgi_api` (or recreates the compose volume), then `psql "$DATABASE_URL" -f apps/api/migrations/V001_initial_schema.sql`.
3. Rollback: revert the commit and recreate the database from the Drizzle migrations.
