# AGENTS.md

Guidance for AI coding agents working in this repository.

This file is the **map**: what exists, where it lives, and the invariants that must hold. The
procedural "how do I implement this here" knowledge lives in the project skills below — read
the relevant one before writing code, rather than inferring conventions from whichever file
you happened to open.

## Project overview

**Corgi AI** is an agentic AI system for a Corgi Management System. Users upload documents
describing their corgis (health records, vet reports, pedigree papers, feeding plans, training
notes, etc.), and an AI agent ingests them and answers questions by retrieving the relevant
information from those documents. Users interact through a chat interface.

Current status: **early**. In place: the Fastify API (root and health endpoints, plus its
Postgres database through Drizzle with committed migrations and pgvector enabled), an agent
server whose graph routes by intent into an indexing subgraph and a search stub, a bare React
app, tooling, the API Docker image and CI/CD. **Specified but not built:** the agent's Postgres
thread persistence and the development Docker Compose stack — the `dev-environment` spec and
the `agent-server` durable-state requirements describe them, and no code implements them yet,
so treat those specs as a to-do list rather than a description. Document upload, ingestion,
retrieval and the chat UI are **not implemented** — do not assume they exist.

See [README.md](README.md) for the product overview, setup, Docker, release instructions and
roadmap.

## How work happens here

**OpenSpec drives changes.** `openspec/specs/` holds settled capabilities (`agent-contract`,
`agent-server`, `api-database`, `dev-environment`); `openspec/changes/<name>/` holds in-flight ones
as a proposal, design, delta specs and a task list. For anything beyond a trivial fix, propose a
change and work its tasks rather than coding ad hoc — the two places this repo has drifted from its
own specs are both places where that was skipped. Use the `openspec-*` skills (`/opsx:propose`,
`/opsx:apply`, `/opsx:archive`, and `/opsx:explore` to think something through first).

**Agents.** The repo defines its own specialists in `.claude/agents/`, so work can be split by
role and by workspace:

| Agent              | Model  | Role                                                                    |
| ------------------ | ------ | ----------------------------------------------------------------------- |
| `corgi-planner`    | Opus   | Turns a request into an OpenSpec change or a task plan. Writes no code. |
| `corgi-api-impl`   | Sonnet | Implements in `apps/api` — routes, Drizzle, database wiring             |
| `corgi-agent-impl` | Sonnet | Implements in `apps/agent` — graphs, subgraphs, tools, persistence      |
| `corgi-web-impl`   | Sonnet | Implements in `apps/web` — components, chat UI, `useStream`             |
| `corgi-reviewer`   | Opus   | Reviews finished work against the conventions, specs and the gate       |

The intended loop is **plan → implement → review**: `corgi-planner` produces ordered tasks each
naming its files, owner and verification command; the implementers execute only the tasks they
own, in parallel when the tasks are independent; `corgi-reviewer` checks the result before it is
committed. The reviewer has no `Write` or `Edit` tools on purpose — it reports findings instead
of silently fixing them, so each one is seen.

`openspec/config.yaml` wires that loop into the OpenSpec workflow, so it applies whether or not
anyone remembers it: `rules.tasks` makes `/opsx:propose` emit tasks that name an owning agent and
a credential-free verification command, `operations.apply.guidance` tells `/opsx:apply` to
dispatch each task to the owning agent and to get a `corgi-reviewer` review before reporting
complete, and `operations.archive.guidance` makes `/opsx:archive` check that the docs and skills
match the architecture the change leaves behind. OpenSpec treats these as prompt-level inputs
rather than enforced checks — they shape what the workflow does, they do not compel it.

Each implementer is scoped to one workspace and hands off rather than reaching across. They all
invoke the skills below, so conventions live in one place rather than being restated per agent.

**Project skills** carry the implementation conventions:

| Skill               | Use it when                                                                    |
| ------------------- | ------------------------------------------------------------------------------ |
| `corgi-conventions` | Writing or changing any code here — imports, config, testability, dependencies |
| `corgi-api-route`   | Adding or changing an endpoint in `apps/api`                                   |
| `corgi-agent-graph` | Writing graphs, subgraphs, nodes, state or tools in `apps/agent`               |

**A change that moves the architecture updates its documentation in the same change.** If you
move, add or remove a directory, rewire how a layer is wired, add or drop a dependency, or
change a convention, then updating `AGENTS.md` **and** the affected skill under
`.agents/skills/` is part of the work — not a follow-up. This file already went stale once by
describing deleted files and an env split that had swapped between two apps, and the skills
will rot the same way if they are treated as someone else's problem. When a plan has an
architecture task, it needs the matching documentation task beside it.

**Vendored skills** cover the LangChain stack: `langchain-build-agent` (what to build with),
`langchain-agent-tracing` and `langchain-agent-monitoring` (LangSmith), and
`langchain-eval-engineering` (evals and benchmarks). They are pinned in `skills-lock.json`.

**Where skills live.** `.agents/skills/` is the canonical tree. The project and LangChain
skills exist there once and are symlinked into `.claude/skills/` and `.cursor/skills/` — edit
the file under `.agents/`, and add a new skill by creating it there and symlinking it into both
(`ln -s ../../.agents/skills/<name> .claude/skills/<name>`).

The six `openspec-*` skills are the exception: they are **generated per tool** by the openspec
CLI and differ by the invocation syntax each harness uses (`/opsx:apply` for Claude,
`/opsx-apply` for Cursor, `$openspec-apply-change` for Codex). They are deliberately real
copies in all three trees. Do not symlink them — `openspec update` writes _through_ symlinks,
so the tools overwrite each other and the canonical copy ends up with another harness's syntax.
Change them by editing the openspec templates or running `openspec update`, never by hand.

**MCP servers** (`.mcp.json`): `docs-langchain` and `reference-langchain` for LangChain/LangGraph
documentation and API reference, `context7` for other libraries. The LangChain stack changes
quickly — check current APIs against these rather than relying on recall.

## Monorepo layout

npm workspaces, no build orchestrator. Every workspace is **self-contained**: its own
`package.json` (deps and devDeps), `tsconfig.json`, `eslint.config.ts` and scripts. Anything
identical across workspaces is shared through a workspace package, not copy-pasted.

```
package.json            # root: workspaces list, aggregate scripts, repo-wide tooling only
prettier.config.js      # one Prettier config for the whole repo
apps/
  api/                  # @corgi-ai/api — Fastify REST API (no LangChain deps)
    drizzle/            # generated migrations, committed; meta/ is Prettier-ignored
    drizzle.config.ts   # drizzle-kit: schema -> ./drizzle (migrations applied by src/db/migrate.ts)
    src/
      index.ts          # entrypoint: builds the database, calls initApi, listens on env.HOST:env.PORT
      env.schema.ts     # Zod env schema + pure parseEnv() (tests import this)
      env.ts            # evaluated env; exits 1 with a readable error on invalid config
      api.ts            # initApi(app, deps): registers the root route and all route plugins
      db/
        client.ts       # createDatabase(url, onError) -> { db, ping, close } over a lazy pg.Pool
        schema.ts       # Drizzle table definitions (no domain tables yet)
        migrations.ts   # MIGRATIONS_FOLDER, deliberately env-free so tests can import it
        migrate.ts      # `npm run db:migrate` entrypoint
      routes/           # one Fastify plugin per resource, mounted under /api/v1/<resource>
        health.ts
        health.test.ts  # tests live next to the code they test
  agent/                # @corgi-ai/agent — LangGraph Agent Server, its own process (:2024)
    src/
      server.ts         # entrypoint: startServer() from @langchain/langgraph-api/server
      env.schema.ts     # Zod env schema + pure parseEnv() (tests import this)
      env.ts            # evaluated env; exits 1 with a readable error on invalid config
      graph.ts          # CorgiState, router, branches, createCorgiGraph(model, checkpointer?); env-free
      agent.ts          # the registered `corgi` instance: ChatAnthropic from env + MemorySaver
      constants.ts      # routing keys and prompts
      subgraphs/
        indexing/       # index.ts (factory), nodes.ts, state.ts
      tools/            # tool definitions (not yet wired into the graph)
      persistence/      # pool.ts, threads.ts — Postgres thread saver (not yet wired in)
  web/                  # @corgi-ai/web — React + Vite frontend (bare scaffold)
    vite.config.ts      # dev proxies /api -> api, /agent -> agent (prefix stripped), Vitest config
    src/
packages/
  config/               # @corgi-ai/config — tsconfig.base.json + eslint.base.ts extended by every workspace
  shared/               # @corgi-ai/shared — Zod schemas/types shared by the apps (TS source, no build)
                        #   incl. the agent contract: CORGI_ASSISTANT_ID, corgiAgentStateSchema
infrastructure/         # API Dockerfile, Postgres init script (creates corgi_api and corgi_agent)
.claude/agents/         # planner, per-app implementers and reviewer (see above)
.agents/skills/         # canonical skills; symlinked into .claude/skills/ and .cursor/skills/
                        #   (openspec-* are per-tool CLI copies, not symlinks — see above)
openspec/               # specs/ for settled capabilities, changes/ for in-flight ones
.github/workflows/      # ci.yml (check + build + docker), release.yml (tag-triggered GitHub release)
```

## Tech stack

- **Runtime:** Node.js 26 (see `.nvmrc`), ESM everywhere, TypeScript with `noEmit` (no compile step)
- **API:** Fastify 5, run via `tsx`; Drizzle ORM over `pg` against Postgres
- **Agent:** LangGraph (`@langchain/langgraph`) served by the Agent Server runtime (`@langchain/langgraph-api`, pinned exactly), Claude via `@langchain/anthropic`
- **Web:** React 19, Vite 8
- **Validation:** Zod 4
- **Tooling:** ESLint (flat config, `typescript-eslint`), Prettier, Husky + lint-staged
- **Tests:** api and agent use the built-in `node:test` runner with `node:assert/strict`; web uses Vitest + Testing Library (jsdom). Database tests run against PGlite, never a server.

## Commands

From the repo root (aggregate across workspaces):

```bash
npm install            # installs every workspace
npm run dev            # api :3000 + agent :2024 + web :5173 (web proxies /api and /agent)
npm start              # api only
npm test               # all workspace tests
npm run typecheck      # tsc --noEmit in each workspace
npm run lint           # eslint in each workspace
npm run format:check   # prettier --check (repo-wide)
npm run build          # build workspaces that have a build (web)
npm run check          # typecheck + lint + format:check + test — run before committing
```

One workspace: `npm run <script> -w @corgi-ai/<api|agent|web|shared|config>`, or `cd` into it
and run `npm run <script>`. API database: `npm run db:generate -w @corgi-ai/api` after changing
`src/db/schema.ts`, `npm run db:migrate -w @corgi-ai/api` to apply.
Add a dependency: `npm install <pkg> -w @corgi-ai/<name>` (use `-D` for dev). Never add
workspace deps to the root `package.json`.

## Invariants

These hold no matter what. Everything else about how to write code here is in
`corgi-conventions`, `corgi-api-route` and `corgi-agent-graph`.

- **Apps never import each other.** Web talks to the API over HTTP at `/api/v1/*` and to the
  agent over the Agent Server protocol (LangGraph `useStream`) at `/agent` in dev.
- **All LangChain/LangGraph code and dependencies live in `apps/agent`**, never `apps/api`. The
  production API image is verified to contain no `@langchain/*`.
- **`packages/shared` stays free of `@langchain/*`** so browser and server code can both import
  it. It holds the agent/web contract (`CORGI_ASSISTANT_ID`, `corgiAgentStateSchema`); the agent
  builds its state as `new StateSchema({ messages: MessagesValue, ...corgiAgentStateSchema.shape })`,
  and web types `useStream` as `{ messages: Message[] } & CorgiAgentState` — never `typeof graph`.
- **Every custom field of the top-level graph's state is defined in `packages/shared`**, as the
  `agent-contract` capability requires; subgraph-private state is not part of the contract. The
  contract test in `apps/agent/src/graph.test.ts` enforces it, since `tsc` cannot catch a field
  added to the graph but missing from shared.
- **Environment config is per app**, and application code reads the exported `env`, never
  `process.env` directly. Every new variable goes into that app's `.env.example` too.
- **The test suite runs with no credentials, no database and no network.** Inject dependencies
  as narrow interfaces so this stays true; CI depends on it.
- **Shared lint/TS rules live in `packages/config`**; workspace-specific ones (globals, React
  plugins, `lib`, `jsx`) stay in that workspace's config. Keep its tooling in `devDependencies`:
  npm treats workspaces as prod deps of the root, so its `dependencies` would end up in the
  production API image.
- **Validate request input and LLM structured output with Zod.**
- **Never commit secrets** (e.g. `ANTHROPIC_API_KEY`); read them from environment variables.
- **Don't bump versions, create tags or run release scripts unless asked.**

## Environment config

Where the variables are declared (`corgi-conventions` covers the schema/evaluated-env pattern
and the rules for adding one):

| App   | Declared in                                  | Variables                                                                                                                                         |
| ----- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| api   | `src/env.schema.ts` (+ `src/env.ts` wrapper) | `PORT`, `HOST`, `DATABASE_URL` (required)                                                                                                         |
| agent | `src/env.schema.ts` (+ `src/env.ts` wrapper) | `PORT`, `HOST`, `CORS_ORIGINS`, `ANTHROPIC_API_KEY` (required), `ANTHROPIC_MODEL`, optional `LANGSMITH_*` set. `DATABASE_URL` is not yet declared |
| web   | `vite.config.ts`                             | `WEB_PORT`, `API_URL`, `AGENT_URL`                                                                                                                |

> **Database ownership.** One database per app, both created by
> `infrastructure/postgres/init/01-create-databases.sql` when the Postgres volume is empty: the
> API owns `corgi_api` (pgvector is enabled there by its own migrations, and future embeddings
> live there), the agent owns `corgi_agent` (threads and checkpoints). The agent's
> `DATABASE_URL` is required by the `agent-server` spec but is **not yet declared** in
> `apps/agent/src/env.schema.ts`, and `apps/agent/.env.example` already lists it, so copying that file
> yields a variable the agent ignores. Docker Compose and the `createEmbedServer` migration are
> specified in `openspec/specs/dev-environment/spec.md` and not implemented.
