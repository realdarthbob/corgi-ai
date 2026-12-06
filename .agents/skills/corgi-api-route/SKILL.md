---
name: corgi-api-route
description: Use when adding, changing or testing an HTTP endpoint on the corgi-ai Fastify API (apps/api) - new routes under /api/v1/*, their request and response schemas, or their tests. Covers the route-plugin layout, the shared Zod contract and the inject-with-fakes test pattern.
---

# Adding an API route

The API is Fastify 5 in `apps/api`, run directly through `tsx` with no build step. Routes are
one plugin per resource, mounted under `/api/v1/<resource>`. Read `corgi-architecture` first for
the three tiers, DAO-only database access, class-first design and migrations, and
`corgi-conventions` for imports, env and dependency rules; this skill is the step-by-step how-to. Its surgical-changes
and comment rules apply here unchanged: touch only the route, service, DAO and tests the task
names, and write **only critical comments** — in the route, service, DAO, SQL and tests alike.

`apps/api/src/routes/health.ts` and `health.test.ts` are the reference implementation — read
them before writing a new route. **`apps/api` must never gain a `@langchain/*` dependency.**

## 1. Put the contract in `packages/shared`

Request and response shapes used by both the API and the web app are Zod schemas in
`packages/shared`, with types derived via `z.infer` — never hand-written interfaces, and never
duplicated on both sides.

In `packages/shared/src/corgi.ts`:

```ts
import { z } from 'zod';

export const corgiListItemSchema = corgiProfileSchema.extend({
  id: z.string().min(1),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime()
});

export const corgiPageResponseSchema = pageMetaSchema.extend({
  items: z.array(corgiListItemSchema)
});

export type CorgiPageResponse = z.infer<typeof corgiPageResponseSchema>;
```

Re-export it from `packages/shared/src/index.ts` (relative import, explicit extension). Keep
the schema free of `@langchain/*` so browser code can import it.

## 2. Write the route plugin

An async Fastify plugin in `apps/api/src/routes/<name>.ts`. Its collaborators (a service, never a DAO or
SQL — see section 7) arrive through an options interface, typed as the narrowest shape the route actually needs — that is what
lets the tests run with no database:

```ts
import type { FastifyInstance } from 'fastify';
import { corgiListQuerySchema, type CorgiPageResponse } from '@corgi-ai/shared';
import type { CorgiService } from '@/services/corgi/corgi.service.ts';
import { sendError, useSafeErrorHandler } from '@/utils/errors.ts';

export interface CorgiRouteOptions {
  service: CorgiService;
}

export async function corgiRoutes(app: FastifyInstance, options: CorgiRouteOptions) {
  useSafeErrorHandler(app);

  app.get('/', async (request, reply) => {
    const query = corgiListQuerySchema.safeParse(request.query);
    if (!query.success) return sendError(reply, 400, 'Invalid query');
    const payload: CorgiPageResponse = await options.service.list(query.data);
    return reply.send(payload);
  });
}
```

- Validate every piece of request input with Zod. Don't trust `request.body`.
- Type the response value with the shared type before sending it, so a contract change is a
  type error here.
- On failure, log the detail server-side with `request.log.error({ err }, '...')` and return a
  generic body. Error responses must never leak a connection string, credential or stack —
  `health.ts` is the model, and `health.test.ts` asserts the absence.
- Plugins are async by contract even with no `await`; `require-await` is off for this reason.

## 3. Register it

In `apps/api/src/api.ts`, under the versioned prefix, passing its dependencies through:

```ts
await app.register(corgiRoutes, { prefix: '/api/v1/corgis', service: deps.corgis });
```

Add the new collaborator to `ApiDeps` in the same file. The real implementation is constructed
once in `apps/api/src/index.ts` and handed in there — that is the only place that reads `env`
and touches the network. Register an `onClose` hook if it holds a resource.

## 4. Test it

`node:test` + `node:assert/strict`, in `apps/api/src/routes/<name>.test.ts`:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { corgiPageResponseSchema, type CorgiListItem } from '@corgi-ai/shared';
import { initApi, type ApiDeps } from '@/api.ts';
import { fake } from '@/fake.ts';
import type { CorgiService } from '@/services/corgi/corgi.service.ts';
import { inertDeps } from '@/testing.ts';

const biscuit: CorgiListItem = {
  id: 'corgi-1',
  name: 'Biscuit',
  breed: 'pembroke',
  birthDate: null,
  description: '',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z'
};
const page = { items: [biscuit], total: 1, page: 1, pageSize: 20 };
const service = fake<CorgiService>({ list: () => Promise.resolve(page) });

async function buildApp(overrides: Partial<ApiDeps> = {}) {
  const app = Fastify();
  await initApi(app, { database: reachable, ...inertDeps, corgis: service, ...overrides });
  return app;
}

test('GET /api/v1/corgis lists the stored corgis', async (t) => {
  const app = await buildApp();
  t.after(() => app.close());

  const res = await app.inject({ method: 'GET', url: '/api/v1/corgis' });

  assert.equal(res.statusCode, 200);
  assert.deepEqual(corgiPageResponseSchema.parse(res.json()), page);
});
```

- Build through `initApi` and drive with `app.inject` — never start a listener.
- Always `t.after(() => app.close())`.
- Parse the response through the shared schema, so the test fails if the route drifts from the
  contract.
- Cover the failure path with a rejecting fake, and assert the error body leaks nothing.
- No `DATABASE_URL`, no server, no network.
- Only critical comments in the test, per `corgi-conventions`. `corgi-testing` has the full procedure `corgi-tester` follows.

## 5. Document it

Add the method and path to the API table in `README.md`. If the route needs a new environment
variable, it goes in `apps/api/src/env.schema.ts` and `apps/api/.env.example` together.

Then run `npm run check`.

## 6. Database first: migration, then row schema, then DAO

The SQL is designed first and the TypeScript follows it by hand (`corgi-architecture` › API:
database first). No ORM, no migration tool, no codegen.

1. **Write the migration** in `apps/api/migrations/`, the next number in sequence:

   ```sql
   -- V004_add_corgi_birth_date.sql
   ALTER TABLE corgis ADD COLUMN birth_date date;
   ```

2. **Apply it by hand**: `psql "$DATABASE_URL" -f apps/api/migrations/V004_add_corgi_birth_date.sql`.
3. **Update the row schema** in `src/db/schemas/corgis.ts` to match the table exactly:

   ```ts
   export const corgiRowSchema = z.object({
     id: z.uuid(),
     name: z.string(),
     normalized_name: z.string(),
     birth_date: z.string().nullable()
   });

   export type CorgiRow = z.infer<typeof corgiRowSchema>;
   ```

4. **Use it in the DAO**: parse every returned row, then map it to the shared domain type.
   Select a `date` column as `birth_date::text`, so node-postgres and PGlite both return the
   `YYYY-MM-DD` string the schema expects.

Never edit a committed migration; a correction is another `V<NNN>_` file.

- **Vector columns**: `embedding vector(1024) NOT NULL` with an HNSW index
  (`USING hnsw (embedding vector_cosine_ops)`). The first migration enables pgvector. Keep the
  dimension in step with `EMBEDDING_DIMENSIONS` in `@corgi-ai/shared`. Write a vector as a
  parameter with `toSql(embedding)` from `pgvector/pg`; don't select it.
- **Closed value sets** (breed, job status, outcome) are Postgres enums (`CREATE TYPE ... AS
  ENUM`); the row schema uses `z.enum([...])` with the same values.
- **`bytea`** comes back as `Buffer` from `pg` and `Uint8Array` from PGlite; the row schema
  normalises it to `Buffer`.
- **Tests apply the real migrations** to a fresh PGlite with the vector extension:
  `new PGlite({ extensions: { vector } })` (from `@electric-sql/pglite/vector`), then
  `pglite.exec()` on every file in `apps/api/migrations/` in version order.

## 7. Layers: routes call services, services own the rules, only DAOs touch the database

```
src/routes/     HTTP only: validate input with Zod, call ONE service method, map its typed
                outcome to a status code and body. No SQL, no DAO.
src/services/   classes: business rules and transaction boundaries. One folder per service:
                <name>/<name>.service.ts + <name>/<name>.service.test.ts. No Fastify
                types, no database handle, no SQL.
src/dao/        classes: the only code that runs SQL (*.dao.ts), plus the
                TransactionRunner. No HTTP, no rules.
src/utils/      stateless helpers, classes with static methods. Import no other layer.
src/storage/    classes: the only code that touches the filesystem, called by services.
                Import no other layer.
src/db/         infrastructure: pg client, Queryable interface, schemas/<table>.ts.
```

**One folder per service.** `src/services/` holds only folders, never loose files:

```
src/services/
  job/
    job.service.ts        # JobService interface + the class implementing it
    job.service.test.ts
  indexing-job/
    indexing-job.service.ts
    indexing-job.service.test.ts
```

A new service gets its own folder with its class and its test; anything private to that service
(its outcome types, a helper class) lives in the same folder. No `index.ts` barrel — import the
file directly: `import { DefaultJobService } from '@/services/job/job.service.ts';`.

`apps/api/eslint.config.ts` enforces this with `no-restricted-imports`: routes may not import
`@/dao/*`, `@/db/*` or `@/storage/*` (or their relative forms, `**/dao/*`, `**/db/*`,
`**/storage/*`); services and DAOs may not import `fastify` / `@fastify/*`; utils import none of
the layers. A violation fails `npm run lint`.

- **Class first, not function first.** DAOs, services, utils and database access are classes;
  new code in these layers never uses the `createX()` factory-function style. Each class
  `implements` a narrow interface, and its collaborators are constructor parameters typed as
  those interfaces, so tests still pass fakes:

  ```ts
  export interface JobDao {
    get(id: string): Promise<Job | undefined>;
  }

  export class PgJobDao implements JobDao {
    constructor(private readonly db: Queryable) {}

    async get(id: string) {
      const { rows } = await this.db.query('SELECT * FROM jobs WHERE id = $1', [id]);
      const row = rows[0];
      return row === undefined ? undefined : toJob(jobRowSchema.parse(row));
    }
  }

  export class DefaultJobService implements JobService {
    constructor(
      private readonly jobs: JobDao,
      private readonly transactions: TransactionRunner
    ) {}
  }
  ```

  Utils are classes with `static` methods, since they hold no state. Fastify route plugins and
  handlers stay functions — that is Fastify's plugin contract — as do entrypoints (`index.ts`).
- **Only DAOs touch the database.** No SQL and no `Queryable` outside `src/dao/` (and the
  infrastructure in `src/db/`). Services never receive a database handle. **DAOs** take a
  `Queryable` in their constructor, use parameterised SQL only (`$1`, never interpolated values),
  parse each row through its row schema and return plain domain objects (shared types).
- **Transactions go through a DAO-layer runner, not the handle.** A `TransactionRunner` class in
  `src/dao/` exposes `run(fn)`: it takes a client, runs `BEGIN`, builds DAOs over that client
  (`new PgJobDao(client)`, ...), hands them to `fn`, then `COMMIT`s, or on a throw `ROLLBACK`s
  and rethrows the original error even if the `ROLLBACK` fails, and releases the client. A service that needs several writes to commit together calls
  `this.transactions.run(({ jobs, corgis }) => ...)` and never sees the client.
- **Services** hold the business rules and return a typed outcome union (`{ kind: 'claimed' |
  'not_found' | ... }`) that the route maps to a status. The real graph is wired once in
  `src/index.ts` with `new` (DAOs -> runner -> services -> `initApi`); `ApiDeps` holds services.
- **The atomic-SQL exception.** Two rules cannot be "service decides, DAO executes" without
  reintroducing a race, so their SQL stays in the DAO as one operation: the conditional claim
  (`UPDATE ... WHERE id = $1 AND <claimable> RETURNING`) and the corgi `coalesce` upsert. The
  service that owns the rule passes in its inputs (lease seconds); the DAO keeps one short
  comment naming the race, since that is a critical comment.
- **The derived-value exception.** A value a list filters and pages by is computed in the DAO's
  SQL, or `total` and the page would disagree; the service supplies its inputs.
- **Errors.** Call `useSafeErrorHandler(app)` (`utils/errors.ts`) in every plugin: Fastify's
  default 500 body contains `error.message`, which can carry SQL or a connection string. Error
  bodies use the shared `{ error }` shape.
- **Large bodies.** A result carries a 1024-float vector per chunk; raise `bodyLimit` on that
  route rather than globally.
- **Multipart uploads** register `@fastify/multipart` inside the plugin with limits from the
  shared constants, and drain every part before deciding anything. To report every bad file
  rather than abort on the first oversized one, set `throwFileSizeLimit: false` with `fileSize`
  one byte over the limit and let the service judge sizes; answer
  `app.multipartErrors.FilesLimitError` with 400.
- **Storing files.** `documents.content` is `bytea` (normalised to `Buffer` by the row schema,
  because PGlite returns `Uint8Array`). The API never parses a file; it checks type and size and
  stores the original. Files kept on disk (photos) go through a `storage/` class: the row holds the
  path relative to the storage root, the file is written before the transaction commits, and a
  replaced file is removed only after it commits.

### Claiming and terminal writes

- **Claim once.** Mutual exclusion is the conditional `UPDATE ... RETURNING`, never
  read-then-write. Zero rows means refused (`409`, or `404` after a follow-up existence check).
- **Lease, not lock.** A claim sets `lease_expires_at = now() + make_interval(secs => N)` and
  increments `attempts`; a `processing` job past its lease is claimable again. `N` is
  `JOB_LEASE_SECONDS`. Use database `now()`, and in tests expire a lease by updating the column
  rather than sleeping.
- **Bounded retries.** A `failed` job is claimable only while `attempts < JOB_MAX_ATTEMPTS`; the
  `IndexingJobService` supplies the cap and the DAO keeps it inside the single conditional `UPDATE`. The
  claimable list orders `pending`, then `failed`, then expired-lease jobs, so retries never starve
  new work.
- **One transaction for the terminal write.** `IndexingJobService.recordResult` locks the indexing job row
  (`SELECT ... FOR UPDATE`) inside `TransactionRunner.run`, then writes corgi, chunks, parsed
  document and job state through the DAOs it was handed.
  A job already `succeeded` returns its stored result and writes nothing (idempotent per job id).
- **Upsert preserves known details.** `INSERT ... ON CONFLICT (normalized_name) DO UPDATE` with
  `coalesce(corgis.col, EXCLUDED.col)` per column, so a new document only fills what is missing.

### Testing each layer

Only routes, services and DAOs get tests (`corgi-architecture` › What gets tested). No tests for
constants such as `MAX_FILE_BYTES` or `SUPPORTED_MIME_TYPES`, for exports, for utils on their own
or for env-schema values; a util is covered through the service or route that uses it.

- **Services**: tests in `services/<name>/<name>.service.test.ts`, against fake DAOs, no PGlite and no Fastify. `fake<T>(partial)` from
  `src/fake.ts` implements only the methods a test uses and throws on any other. Fake the runner as
  `{ run: (fn) => fn({ jobs, corgis }) }` over the fake DAOs. Assert what is *not* called (an unsupported type stores
  neither row; a repeat result writes nothing).
- **DAOs**: PGlite via `createTestDatabase(t)` from `src/testing.ts` (real migrations). Cover the
  atomic SQL: `Promise.all` of several claims yields exactly one winner; the upsert fills only
  missing details. Arrange state no DAO method writes (an expired lease, a backdated
  `created_at`) with raw `client.query`. Atomicity is tested here: a throw inside
  `TransactionRunner.run` leaves no rows.
- **Routes**: `buildTestApp(t)` wires real DAOs and services over migrated PGlite and returns
  `{ app, client, services }`; drive with `app.inject` and assert on HTTP responses only, never
  by reading tables. Override one service with a rejecting fake for the error path (`inertDeps`
  supplies services that fail loudly). `seedSubmission(services)` arranges a stored job with one document and
  its indexing job.
