---
name: corgi-conventions
description: Use when writing or changing any code in the corgi-ai monorepo - keeping the diff surgical and simple, keeping only critical comments, how to import, how to read configuration and which env variables exist, how to make code testable and how to write tests, or where a dependency belongs. Pair with corgi-architecture for where code goes. Read this before the first edit, not after review.
---

# Writing code in corgi-ai

This skill covers how code is written anywhere in the repo. Where code goes and how the layers
connect — the API tiers, class-first design, migrations, what gets tested, the repo layout — is
`corgi-architecture`; read it alongside this one. For an HTTP endpoint use `corgi-api-route`, for
graph work in `apps/agent` use `corgi-agent-graph`.

Every workspace is self-contained (its own `package.json`, `tsconfig.json`, `eslint.config.ts`
and scripts); anything identical across workspaces is shared through a workspace package, never
copy-pasted.

## Surgical changes only

Change exactly what the request or the current task asks for, and nothing else. Every line in
the diff must trace back to it.

- **No drive-by edits.** No refactors, renames, reformatting, reordering, import shuffling or
  "while I'm here" cleanups in code the task does not need to touch — even when the existing
  code breaks a convention in this skill. Leave it and report it.
- **No speculative code.** No extra parameters, options, abstractions, helpers, fallbacks or
  error handling for cases the task does not have. No new dependency unless the task names it.
- **No touching unrelated comments, docs or tests.** Don't reword, add to or delete comments
  on lines you are not otherwise changing, unless the task is a comment cleanup.
- **Clean up your own orphans.** Remove the imports, variables, functions and files that your
  change made unused. Pre-existing dead code is not yours: report it instead of deleting it.
- **Match the surrounding code** rather than introducing a new style in one spot.
- **Smallest diff that does the job.** If two approaches work, take the one that changes fewer
  lines and files.
- **Report, don't fix.** Anything else worth changing — a bug, a stale doc, a convention
  violation — goes in your final report as a suggested follow-up (its own request or OpenSpec
  task), not into this diff.

The required companion edits are part of the task, not scope creep: the test for the code you
changed, the `.env.example` entry for a new variable, and the `AGENTS.md`/skill update when the
architecture moves (see below).

Before finishing, read your own `git diff` and revert every hunk that the task does not require.

## Imports

- Inside `apps/*`, import internal modules through the `@/` alias **with an explicit
  `.ts`/`.tsx` extension**: `import { initApi } from '@/api.ts';`. Never a relative path.
  `apps/agent/src/agent.ts` currently mixes both styles in one file — don't copy it.
- Inside `packages/*`, use **relative** imports only, also with the extension. `@/`
  resolves against the consuming workspace, so it would break there.
- Import shared code by package name: `import { healthResponseSchema } from '@corgi-ai/shared';`.
- Apps never import each other. Web reaches the API over HTTP at `/api/v1/*` and the agent
  over the Agent Server protocol at `/agent`.
- `import type` for type-only imports — `verbatimModuleSyntax` is on and
  `consistent-type-imports` is an error.
- `import { z } from 'zod';` is the house style.
- **Named exports only.** No default exports in new code.
- `apps/web/src/components/ui/**` is vendored shadcn/ui output and is exempt from the
  import-extension rule above; see Comments for how it is maintained.

## Simplicity first

Write the minimum code that solves the problem. Nothing speculative.

- **No features beyond what was asked.** No extra parameters, options or flags, and no
  configurability nobody requested.
- **No abstractions for single-use code.** A helper, interface or wrapper earns its place with a
  second caller, not before.
- **No error handling for impossible cases.** Don't guard against states the types and the code
  already rule out; a value Zod has parsed is trusted as typed. The one sanctioned guard is
  narrowing after `RETURNING`, nowhere else:
  `if (!row) throw new Error('... returned no row')`. It narrows `T | undefined` and is not
  speculative, so reviewers don't flag it.
- **Use the constant, never a copy of its value.** Code and text that state a defined value
  (a limit, a size, a count) derive it from its constant.
- **Define it once.** A value or piece of logic that a second file needs moves to one shared
  place (the workspace's constants or a helper class); never copy it.
- **If 200 lines could be 50, rewrite it.** Ask: would a senior engineer call this
  overcomplicated? If yes, simplify before you hand it off.

## Comments

**Only critical comments.** A comment stays only if, without it, a careful reader could "fix" the
code into a bug:

- a race or concurrency guard;
- an ordering or atomicity invariant;
- a library or driver quirk;
- a constraint imposed from outside the code (an upstream API, a protocol, a deliberate pin);
- a security invariant (raw error text, keys or connection strings must never reach users or logs).

Everything else is deleted, or never written: rationale, history, edit narration (`// Added X`),
comments that restate the code, file headers, section banners, `// TODO`, commented-out code and
`// Arrange` / `// Act` / `// Assert` in tests. Names, types and tests carry the meaning; if code
needs a comment to be understood, rename or restructure it instead.

- The rule applies to `.ts`, `.tsx` and `.sql` files under `apps/*` and `packages/*`, in code and
  tests alike.
- A reason that must be recorded but is not critical by the rule above — a design choice, a value
  chosen deliberately — goes in your report and the OpenSpec change's `design.md`, where it is
  reviewed with the decision.
- Outside a task that asks for comment cleanup, don't delete, reword or move comments on lines
  you are not otherwise changing. If you rewrite a commented line, the comment goes with the old
  line unless it is still critical. When the task asks for cleanup, apply the rule to every
  comment in scope.
- Lint-disable directives (`// eslint-disable-next-line ...`) are configuration, not comments, and
  still need the task to require them.
- A comment a lint rule requires, such as the one that keeps an intentional empty `catch` from
  failing `no-empty`, stays; keep it to what the empty block means.
- `apps/web/src/components/ui/**` is vendored shadcn/ui output: regenerated with the shadcn CLI,
  excluded from lint, exempt from the comment and import-extension rules, and never hand-edited
  beyond a type fix recorded in the change's `design.md`.

The same goes for prose you write *about* the code. Don't restate the diff in a commit message
or PR body; say why the change was needed.

## Configuration

Environment config is per app and comes in a pair of files. The reference implementation is
`apps/api/src/env.schema.ts` + `apps/api/src/env.ts`:

- `env.schema.ts` holds the Zod schema, the `Env` type and a **pure** `parseEnv(source)`.
  Tests import this, so they never need real configuration.
- `env.ts` calls `parseEnv(process.env)` at import time; on a `ZodError` it writes
  `z.prettifyError(err)` to stderr and `process.exit(1)`. App code imports `env` from here.

Rules:

- Application code reads the exported `env`, **never `process.env` directly**.
- Every new variable also goes into that app's committed `.env.example`. The `.env` files are
  gitignored. Scripts load them with Node's `--env-file-if-exists`.
- Only `VITE_*` variables reach the browser bundle, so never put a secret in one.
- Never commit secrets. `ANTHROPIC_API_KEY` and `DATABASE_URL` come from the environment.

| App   | Declared in         | Variables                                                                                                                                                                                                       |
| ----- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| api   | `src/env.schema.ts` | `PORT`, `HOST`, `DATABASE_URL` (required), `JOB_LEASE_SECONDS`, `JOB_MAX_ATTEMPTS`, `IMAGE_STORAGE_DIR`                                                                                                         |
| agent | `src/env.schema.ts` | `PORT`, `HOST`, `CORS_ORIGINS`, `ANTHROPIC_API_KEY`, `VOYAGE_API_KEY`, `DATABASE_URL` (required, unused until thread persistence), `ANTHROPIC_MODEL`, `API_URL`, `INDEXING_POLL_*`, optional `LANGSMITH_*`       |
| web   | `vite.config.ts`    | `WEB_PORT`, `API_URL`, `AGENT_URL`                                                                                                                                                                              |

## Make it testable by injecting its dependencies

This is the most important convention here, and the thing most worth copying. Nothing that
talks to the outside world is constructed where it is used; it arrives as a parameter, typed
as the **narrowest interface that expresses what the code needs**.

- `initApi(app, deps)` takes `ApiDeps` — a `HealthCheckedDatabase` (just
  `{ ping(): Promise<void> }`) plus the `JobService`, `IndexingJobService` and `CorgiService`
  interfaces — see `apps/api/src/api.ts` and `src/routes/health.ts`. Routes get services, never
  DAOs or the database.
- `createPostgresThreadSaver(db, checkpointer)` takes a `Queryable`, which is just
  `{ query(text, params?) }`, so PGlite can stand in for a real `pg.Pool` —
  see `apps/agent/src/persistence/threads.ts`.
- Graph factories take a `BaseChatModel` so a fake model can stand in for Claude.

The payoff is the hard requirement that follows: **the whole test suite runs with no
`DATABASE_URL`, no `ANTHROPIC_API_KEY`, no Postgres and no network.** CI runs it that way. If
a change makes a test need any of those, the dependency is in the wrong place.

## Tests

**Which tests to write is defined in `corgi-architecture` › What gets tested**: API routes,
services and DAOs; agent graph nodes and graph integration; never constants, types or utils on
their own. `corgi-testing` is the full procedure `corgi-tester` follows; the essentials:

- `apps/api` and `apps/agent`: the built-in runner — `node:test` with `node:assert/strict`.
- `apps/web`: Vitest + Testing Library (jsdom), `*.test.tsx` beside the component.
- Tests live next to the code they test.
- Fastify: build with `initApi`, drive with `app.inject(...)`, and close in
  `t.after(() => app.close())`.
- Databases: PGlite, not a server. See `apps/agent/src/persistence/threads.test.ts`.
- Assert what must **not** happen too. `health.test.ts` checks that the 503 body carries no
  connection string: `assert.doesNotMatch(res.body, /ECONNREFUSED|secret|postgres:/)`.
- Don't let a test depend on wall-clock ordering. Rows written in quick succession share a
  timestamp, and the tie-break then decides the order. Set the values the assertion depends on
  explicitly.
- Validate request input **and** LLM structured output with Zod.

## TypeScript and lint settings that will bite

From `packages/config`: `strict`, plus `noUncheckedIndexedAccess` (indexing an array gives
`T | undefined`), `exactOptionalPropertyTypes`, `noImplicitReturns`,
`noFallthroughCasesInSwitch`, `verbatimModuleSyntax`, `allowImportingTsExtensions` and
`noEmit`. ESLint runs `strictTypeChecked` + `stylisticTypeChecked`, so `no-console` warns,
template literals reject non-strings (`${String(n)}`), and arrow shorthands may not return a
void expression. Unused parameters must be prefixed `_` to be allowed.

Handle `undefined` explicitly rather than reaching for `!`.

## Dependencies

- Add to a workspace, never the root: `npm install <pkg> -w @corgi-ai/<name>` (`-D` for dev).
  The root `package.json` carries only repo-wide tooling.
- **Declare everything you import in that workspace's own manifest.** npm hoisting makes an
  undeclared package work locally and fail on a clean install. `apps/agent` imports
  `hono/http-exception` without declaring `hono` — that is the bug, not the pattern.
- Keep `packages/config`'s tooling in `devDependencies`. npm treats workspaces as production
  dependencies of the root, so anything in its `dependencies` would ship in the API image.
- All LangChain/LangGraph packages belong to `apps/agent`. `apps/api` and `packages/shared`
  must stay free of them — the production API image is verified to contain no `@langchain/*`.
- `@langchain/langgraph-api` is pinned to an exact version because its embed API is
  experimental, and the root `overrides` pins its `typescript` peer to the repo's TypeScript.
  Re-check that override when bumping either.

## When the architecture moves, the docs move with it

If your change moves, adds or removes a directory, rewires how a layer is wired, adds or drops a
dependency, or changes a convention, then updating `AGENTS.md`, `corgi-architecture` and whichever
other skill under `.agents/skills/` covers the area is part of the change, not a follow-up. A
skill that drifts is read as instruction rather than description. Edit the file under `.agents/`
— `.claude/skills/` and `.cursor/skills/` are symlinks to it.

Skill and agent text states patterns and conventions in a line or two; never a change's file
names, identifiers, behaviour or history, which live in the code, specs and `.agents/learnings.md`.

## Before you finish

Read your `git diff` once more: revert any hunk the task does not need and delete every comment
you added that is not critical. Then run `npm run check` from the repo root — `typecheck`, `lint`, `format:check` and `test`. It
must exit 0, judged by its own exit code: never pipe it through `tail` or `head` without
`set -o pipefail`. The pre-commit hook runs lint-staged plus the type checker, and CI runs the full
gate followed by `npm run build` and a Docker build.

Don't bump versions, create tags or run release scripts unless asked.
