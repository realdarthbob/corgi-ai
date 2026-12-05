# Tasks

## 1. Rules first: conventions and agent prompts (documentation work)

- [x] 1.1 In `.agents/skills/corgi-conventions/SKILL.md`, replace the _Comments_ section with the critical-only rule from design.md §8. That covers what may stay, what is deleted, that the rule applies to `.ts`/`.tsx`/`.sql`, and that "leave existing comments alone" no longer applies to cleanup the task asks for. Add a _Simplicity first_ section adapted from Karpathy §2:
  - minimum code, nothing speculative;
  - no single-use abstractions;
  - no unrequested configurability;
  - no error handling for impossible cases, except the `RETURNING` narrowing guard;
  - "would a senior engineer call it overcomplicated?".

  Add the own-orphans bullet to _Surgical changes only_. Update the skill's `description` if it says "adding no comments". Verify: `npx prettier --check .agents/skills/corgi-conventions/SKILL.md` passes, and `grep -n "Leave existing comments alone" .agents/skills/corgi-conventions/SKILL.md` returns nothing.

- [x] 1.2 Update the comment and simplicity wording in `.claude/agents/corgi-api-impl.md`, `corgi-agent-impl.md`, `corgi-web-impl.md` and `corgi-tester.md`, from "add no comments" to "only critical comments, per corgi-conventions". Add _speculative or overcomplicated code_ and _non-critical comments_ as checks in `corgi-architecture-verifier.md` and `corgi-reviewer.md`. Update the _No comments in implementation_ and _Surgical changes only_ invariants in `AGENTS.md` to match. Verify: `npx prettier --check AGENTS.md .claude/agents/*.md` passes, and `grep -rn "add no comments" AGENTS.md .claude/agents` returns nothing.

## 2. apps/api: migrations and test database (corgi-api-impl)

- [x] 2.1 Create `apps/api/migrations/V001_initial_schema.sql` with today's final schema, keeping the column, constraint and index names from design.md §5. Change `createTestDatabase` in `src/testing.ts` to `exec` every `migrations/V*.sql` in order on the PGlite client. It still wraps the client with Drizzle for now. Delete `src/db/schema.test.ts` and `src/db/migrate.test.ts`. Verify: `npm test -w @corgi-ai/api` passes.
- [x] 2.2 Trim `src/routes/documents.test.ts` and `src/routes/jobs.test.ts` to HTTP-response assertions only, deleting every assertion that reads a table through `db`/`ctx.db`. Do not delete any test whose response assertions still stand. Verify: `grep -n "\.select()" apps/api/src/routes/*.test.ts` returns nothing, and `npm test -w @corgi-ai/api` passes.

## 3. apps/api: plain-SQL data layer (corgi-api-impl)

- [x] 3.1 Run `npm install pgvector -w @corgi-ai/api`. Add `src/db/queryable.ts` (`Queryable`) and the row schemas in `src/db/schemas/{corgis,documents,indexing_jobs}.ts` per design.md §3. Verify: `npm run typecheck -w @corgi-ai/api` passes.
- [x] 3.2 Rewrite `CorgiDao`, `DocumentDao` and `JobDao` as factories over a `Queryable`, with parameterised SQL. Every returned row is parsed through its row schema. `date` columns are read as `::text` and vectors written with `pgvector.toSql`. Add `dao/transaction-runner.ts` (`TransactionRunner`, `daosOver`, `createPgTransactionRunner`) per design.md §2. Switch the services to `TransactionRunner` and change `CorgiService.upsertProfile` to take a `CorgiDao`. Change `db/client.ts` to plain `pg.Pool` and wire `src/index.ts`. In `src/testing.ts`, add the PGlite runner over `pglite.transaction`. Rewrite the service tests against fake DAOs and a fake runner, and the DAO tests with raw-SQL setup. Add these DAO tests:
  - a `TransactionRunner` rollback test;
  - `insertChunks` accepting 1024 floats and refusing a wrong dimension;
  - an `upsert` identity test.

  Verify: `npm test -w @corgi-ai/api` and `npm run typecheck -w @corgi-ai/api` pass, and `grep -rn "drizzle" apps/api/src` returns nothing.

- [x] 3.3 Delete `src/db/schema.ts`, `src/db/types.ts`, `src/db/migrate.ts`, `src/db/migrations.ts`, `drizzle.config.ts` and `apps/api/drizzle/`. Remove the `db:generate`/`db:migrate` scripts and the Drizzle block in `eslint.config.ts`. Run `npm uninstall drizzle-orm drizzle-kit -w @corgi-ai/api`, and drop the `drizzle` entry from `.prettierignore` if it is only there for those files. Verify: `npm run check` passes, and `grep -rln drizzle --exclude-dir=node_modules --exclude-dir=archive . | grep -v package-lock` lists only this change's files.
- [x] 3.4 Apply the comment rule (design.md §8) to every `.ts` and `.sql` file in `apps/api`. Verify: `npm run check` passes, and `git diff --stat apps/api` shows only comment removals for files no other task touched.
- [x] 3.5 Update the docs for the new data layer (documentation work, paired with 3.1–3.3):
  - `corgi-architecture`: remove the Drizzle and migration items from _Known drift_, mark `migrations/` as current in the layout, and add the `::text`/`Buffer`/`pgvector.toSql` handling and the PGlite transaction runner.
  - `corgi-api-route`: remove "the repo has not switched yet", and make the migration, row schema, DAO and test steps match the code.
  - `AGENTS.md`: update anything that mentions Drizzle or `db:migrate`.

  Verify: `grep -rn -i "drizzle\|db:migrate\|db:generate" AGENTS.md README.md .agents/skills/corgi-*` returns nothing, and `npx prettier --check AGENTS.md .agents/skills` passes.

## 4. apps/agent: comment cleanup (corgi-agent-impl)

- [x] 4.1 Apply the comment rule (design.md §8) to every `.ts` file in `apps/agent`, keeping only critical comments, for example the checkpointed-`intent` overwrite in `graph.ts`. Verify: `npm run check -w @corgi-ai/agent`, or `npm run check` from the root, passes, and the diff contains only removed comment lines.

## 5. apps/web and packages: comment cleanup (corgi-web-impl, corgi-api-impl)

- [x] 5.1 (corgi-web-impl) Apply the comment rule to `.ts`/`.tsx` files in `apps/web`. Verify: `npm test -w @corgi-ai/web` passes, and the diff contains only removed comment lines.
- [x] 5.2 (corgi-api-impl) Apply the comment rule to `.ts` files in `packages/shared` and `packages/config`. Verify: `npm run check` passes, and the diff contains only removed comment lines.

## 6. Integration

- [x] 6.1 Run the full gate and validate the change. Verify:
  - `npm run check` exits 0;
  - `openspec validate remove-drizzle-orm --strict` passes;
  - `V001_initial_schema.sql` needs no separate check: every DAO and route test already applies it to PGlite.

## Workflow follow-up

- Each developer recreates `corgi_api` and applies `apps/api/migrations/V001_initial_schema.sql` by hand (design.md, _Migration Plan_).
- Run the verifier → tester → reviewer → learner loop per `openspec/config.yaml`, then `/opsx:archive`.
