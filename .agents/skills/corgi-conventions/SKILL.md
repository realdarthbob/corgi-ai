---
name: corgi-conventions
description: Use when writing or changing any code in the corgi-ai monorepo - choosing where a file goes, how to import it, how to read configuration, what to comment and what not to, how to make something testable, or where a dependency belongs. Read this before the first edit, not after review.
---

# Writing code in corgi-ai

This repo is an npm-workspaces monorepo with no build orchestrator. Every workspace is
self-contained: its own `package.json`, `tsconfig.json`, `eslint.config.ts` and scripts.
Anything identical across workspaces is shared through a workspace package, never
copy-pasted.

```
apps/api      @corgi-ai/api      Fastify REST API, :3000. No @langchain/* ever.
apps/agent    @corgi-ai/agent    LangGraph agent server, :2024. All @langchain/* lives here.
apps/web      @corgi-ai/web      React + Vite, :5173. Proxies /api and /agent in dev.
packages/shared  @corgi-ai/shared   Zod schemas and types shared by the apps. No @langchain/*.
packages/config  @corgi-ai/config   tsconfig.base.json + eslint.base.ts.
```

For adding an HTTP endpoint, use `corgi-api-route`. For graph work in `apps/agent`, use
`corgi-agent-graph`. This skill covers what applies everywhere.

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
- `import { z } from 'zod';` is the house style. (`import * as z from 'zod'` appears in a
  couple of agent files; prefer the named form in new code.)
- **Named exports only.** No default exports in new code.

## Comments

Comments explain **why**, never what. The code already says what it does, and a comment that
restates it is noise that goes stale the moment the line changes. The bar: a comment must carry
something a competent reader could not recover from the code itself. The existing ones in this
repo are the standard to match:

```ts
// Dependencies are injected so tests can build the app without DATABASE_URL or a server.

// The pool connects lazily, so the API starts (and serves) while the database is down
// and picks it up once it is reachable.

// Details stay in the server log; the client only learns that the check failed
```

Each records a decision or a constraint. Write one when a non-obvious constraint forced the
shape of the code, a workaround exists for an upstream bug or an experimental API, an invariant
holds that the types cannot express, or a specific value was chosen for a reason (why a
2-second ping timeout, why this model). **If you cannot name the reason, delete the comment.**

Do not write:

- **Restatements of the code** — `// Create the pool`, `// Loop over the rows`,
  `// Return the result`, `// Import dependencies`.
- **Section banners** — `// INDEXING`, `// ---- HELPERS ----`. `apps/agent/src/tools/index.ts`
  has `// INDEXING` and `// SEARCHING`, and the second labels nothing at all. Don't copy that;
  if a file needs internal signposts it wants splitting.
- **Narration of your edit** — `// Added DATABASE_URL`, `// Updated to use Drizzle`, `// NEW:`,
  `// Changed per review`. Git history records that, and the comment is wrong by the next commit.
- **Docblocks that restate the signature** — `@param url The url` adds nothing over the type.
  Skip JSDoc unless it documents behaviour the types don't.
- **Leftovers** — `// TODO: implement`, `// for now`, commented-out code. Finish it, delete it,
  or if it must be tracked, put it in the OpenSpec change's task list where it will be seen.
- **Hedging** — `// this is a bit hacky but...`. Either fix it or state the real constraint.

The same goes for prose you write *about* the code. Don't restate the diff in a commit message
or PR body; say why the change was needed. Don't leave a file-top summary that duplicates the
exports.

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

## Make it testable by injecting its dependencies

This is the most important convention here, and the thing most worth copying. Nothing that
talks to the outside world is constructed where it is used; it arrives as a parameter, typed
as the **narrowest interface that expresses what the code needs**.

- `initApi(app, { database })` takes a `HealthCheckedDatabase`, which is just
  `{ ping(): Promise<void> }` — see `apps/api/src/api.ts` and `src/routes/health.ts`.
- `createPostgresThreadSaver(db, checkpointer)` takes a `Queryable`, which is just
  `{ query(text, params?) }`, so PGlite can stand in for a real `pg.Pool` —
  see `apps/agent/src/persistence/threads.ts`.
- Graph factories take a `BaseChatModel` so a fake model can stand in for Claude.

The payoff is the hard requirement that follows: **the whole test suite runs with no
`DATABASE_URL`, no `ANTHROPIC_API_KEY`, no Postgres and no network.** CI runs it that way. If
a change makes a test need any of those, the dependency is in the wrong place.

## Tests

- `apps/api` and `apps/agent`: the built-in runner — `node:test` with `node:assert/strict`.
- `apps/web`: Vitest + Testing Library (jsdom), `*.test.tsx` beside the component.
- Tests live next to the code they test.
- Fastify: build with `initApi`, drive with `app.inject(...)`, and close in
  `t.after(() => app.close())`.
- Databases: PGlite, not a server. See `apps/api/src/db/migrate.test.ts` and
  `apps/agent/src/persistence/threads.test.ts`.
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
dependency, or changes a convention, then updating `AGENTS.md` and **this skill** (or whichever
skill under `.agents/skills/` covers the area) is part of the change, not a follow-up. `AGENTS.md`
already went stale once by documenting deleted files; a skill that drifts is worse, because it is
read as instruction rather than description. Edit the file under `.agents/` — `.claude/skills/`
and `.cursor/skills/` are symlinks to it.

## Before you finish

Run `npm run check` from the repo root — `typecheck`, `lint`, `format:check` and `test`. It
must exit 0. The pre-commit hook runs lint-staged plus the type checker, and CI runs the full
gate followed by `npm run build` and a Docker build.

Don't bump versions, create tags or run release scripts unless asked.
