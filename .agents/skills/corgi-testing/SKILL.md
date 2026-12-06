---
name: corgi-testing
description: Use when testing a change in the corgi-ai monorepo - deciding which tests a diff needs, writing node:test or Vitest tests with injected fakes and PGlite, running the gate, and judging whether a completion claim is backed by passing tests. The procedure corgi-tester follows after corgi-architecture-verifier returns MATCHES.
---

# Testing a change in corgi-ai

`corgi-architecture` › What gets tested decides **which** tests may exist; `corgi-conventions`
covers the code style tests share with everything else. This skill is **how** to test a change:
work out what the diff needs, write what is missing, run it, and report with evidence.

## 1. Map the diff to the tests it needs

Read `git status`, `git diff` and `git diff --staged`, including untracked files. For every
changed file, decide which test kind covers it:

| Changed                                   | Covered by                                                             |
| ----------------------------------------- | ---------------------------------------------------------------------- |
| `apps/api/src/routes/<r>.ts`              | `routes/<r>.test.ts`: `initApi` + `app.inject`, fake or PGlite-backed services |
| `apps/api/src/services/<n>/...`           | `<n>.service.test.ts`: fake DAOs and a fake `TransactionRunner`         |
| `apps/api/src/dao/<n>.dao.ts`             | `<n>.dao.test.ts`: against a PGlite with every migration applied        |
| `apps/api/src/utils/*`, row schemas       | Through the route or service that uses it, never on its own             |
| `apps/api/src/storage/*`                  | Through its service (a fake store) and routes (the real store over a temp directory from `buildTestApp`) |
| `apps/agent/src/graph.ts`, `subgraphs/*`  | Node tests (one node, fake model and deps) and graph integration tests  |
| `apps/agent/src/indexing/*`               | Through `processIndexingJob` / the subgraph with `fakeDeps()`           |
| `apps/web/src/**/*.tsx`                   | Component behaviour through Testing Library                             |
| `packages/shared/*`, constants, prompts   | Through the consumer that parses or uses it; no test of its own         |

A behaviour the diff adds with no test exercising it is a gap. A test of a kind the table does
not allow (constants, types, env values, a util in isolation, library behaviour) is a finding,
not coverage.

Deleted assertions are part of the diff. For every test or assertion the diff removes, name the
test that still covers that behaviour; a behaviour with none is a gap, even when the task asked
for the deletion.

## 2. Write the missing tests

- **Only test files.** You may create or edit `*.test.ts` / `*.test.tsx` and the existing test
  helpers (`apps/api/src/testing.ts`, `apps/api/src/fake.ts`, `apps/agent/src/indexing/testing.ts`).
  Production code is the implementer's: if a test exposes a bug, report it, don't fix it.
- **Only critical comments in tests**, per `corgi-conventions`. No `// Arrange` / `// Act` /
  `// Assert`, no narration. The test name says what is checked; the assertions say how.
- **One behaviour per test**, named as the observable outcome:
  `'POST /api/v1/indexing-jobs/:id/claim returns 409 when the lease is held'`.
- **Fakes, not the world.** No `DATABASE_URL`, no `ANTHROPIC_API_KEY`, no Postgres server, no
  network. Inject a fake through the narrow interface; `fake<T>(partial)` in `apps/api/src/fake.ts`
  builds one. Graphs get `structuredAnswers` / `FakeStructuredModel` and `fakeDeps()`.
- **Databases are PGlite** with every migration applied in version order, so DAO and route tests
  run against the real schema.
- **Fastify:** build with `initApi`, drive with `app.inject`, always `t.after(() => app.close())`.
  Parse the response through the shared Zod schema so contract drift fails the test.
- **Failure paths too.** A rejecting fake for every error branch the diff adds, and assert what
  must not happen: `assert.doesNotMatch(res.body, /ECONNREFUSED|secret|postgres:/)`.
- **Deterministic.** Never depend on wall-clock ordering, insertion order or timing; set the
  values an assertion depends on explicitly. Pollers and timers use `mock.timers`.
- **A component's own writes round-trip.** When a component writes state it also reads back
  (the URL, a context), test that its own write, normalisation such as trimming included, does
  not reset what the user is editing: type, let the debounce fire, then type again.
- `node:test` + `node:assert/strict` in api and agent; Vitest + Testing Library in web, querying
  by role and accessible name.
- Web tests render pages through `renderApp` in `apps/web/src/test-utils.tsx`, so routing and the
  shell are exercised as a user sees them; `apps/web/src/test-setup.ts` provides Testing Library
  cleanup and the `window.matchMedia` stub jsdom lacks. Each web module keeps its test data builders
  (`makeJob`, `makeCorgi`) in its own `test-fixtures.ts`; a module's tests never import another
  module's fixtures. Web data access is tested by rendering pages through `renderApp` with the
  HTTP class over a fake `fetch` that returns `Response` objects and records requests.
  Vendored shadcn quirks: `BreadcrumbPage` has `role="link"`, so scope link
  queries with `within(getByRole('navigation', { name: 'breadcrumb' }))` or the sidebar; the
  sidebar has no landmark role, so it alone is located by `[data-slot="sidebar"]`.

## 3. Run it

From the repo root, in this order, and keep the output:

1. The tests you touched: `npm test -w @corgi-ai/<workspace>`.
2. Anything ordering- or timing-sensitive three times; a test that passes once and fails once is
   failing.
3. The full gate: `npm run check`. Add `npm run build -w @corgi-ai/web` when the web bundle
   could be affected.

## 4. Report

Start with one verdict line:

- **`PASS`** — every behaviour in the diff is covered by an allowed test, and the gate exits 0.
- **`FAIL`** — a test fails, the gate fails, or a behaviour is uncovered and you could not
  cover it with a test file alone.

Then list:

- **Tests added or changed**, each with the behaviour it covers.
- **Failures**, one entry per failure, addressed to the owning implementer:

```
[owner: corgi-api-impl] apps/api/src/services/job/job.service.ts:42
Test: job.service.test.ts › 'claim returns expired when the lease ran out'
Expected: { kind: 'expired' }
Actual: { kind: 'claimed' }
Likely cause: lease comparison uses <= where the spec says strictly before
```

- **Disallowed tests found** in the diff (kind and file).
- **Commands run** with their exit codes. A claim with no output behind it is not a pass.

The caller sends failures back to the owner and runs `corgi-tester` again until the verdict is
`PASS`. Never weaken, skip (`test.skip`, `.only`) or delete a test to get there.
