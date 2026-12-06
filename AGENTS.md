# AGENTS.md

Guidance for AI coding agents working in this repository. This file is the map and the
invariants; how to build things lives in the project skills. Read the relevant skill before
writing code rather than inferring conventions from whichever file you opened.

## Project

**Corgi AI** is an agentic system for managing corgis: users upload documents about their
corgis (health records, vet reports, pedigrees, feeding plans), an agent indexes them, and users
ask questions through a chat interface.

Status: **early**. Built: the Fastify API (jobs (batches of up to five documents), documents,
indexing jobs, corgis, pgvector chunks), the LangGraph agent with an intent router, an indexing
subgraph that stores a whole job named in the conversation and a background poller, the web
console shell (sidebar, header, chat and settings placeholders) with the Jobs list, detail and
New job form for multi-document jobs and the Corgis list and detail (the console reads and
creates through the API), the corgi photo the agent cuts from a document and the API stores and
serves, the API Docker image and CI/CD. **Not built:** retrieval/search, the chat UI,
the agent's Postgres thread persistence and the dev Docker Compose stack (the last two are
specified in `openspec/specs/`). Don't assume they exist.

[README.md](README.md) has setup, Docker, releases and the roadmap.

## Skills

| Skill                   | Use it when                                                                                 |
| ----------------------- | ------------------------------------------------------------------------------------------- |
| `corgi-architecture`    | Deciding where code goes or how layers connect; the layout, tiers, migrations, test scope   |
| `corgi-conventions`     | Writing any code: surgical diffs, comments, imports, config, dependencies                   |
| `corgi-api-route`       | Adding or changing an endpoint in `apps/api`                                                |
| `corgi-agent-graph`     | Writing graphs, subgraphs, nodes, state or tools in `apps/agent`                            |
| `corgi-testing`         | Testing a change: which tests a diff needs, how to write and run them, the PASS/FAIL report |
| `corgi-self-correction` | Learning from a finished change: proposing skill/agent updates for human approval           |

Also available: `langchain-*` (vendored LangChain stack guidance, pinned in `skills-lock.json`),
`c4-architecture` (C4 diagrams), `grill-me` (stress-test a plan; run it before `/opsx:propose`)
and the `openspec-*` workflow skills.

`.agents/skills/` is the canonical tree; each skill is symlinked into `.claude/skills/` and
`.cursor/skills/` (`ln -s ../../.agents/skills/<name> .claude/skills/<name>`). The `openspec-*`
skills are the exception: the openspec CLI generates a real copy per tool, so never symlink or
hand-edit them — run `openspec update`.

MCP servers (`.mcp.json`): `docs-langchain` and `reference-langchain` for LangChain/LangGraph,
`context7` for other libraries. Verify LangChain APIs there rather than from memory.

## How work happens

**OpenSpec drives changes.** `openspec/specs/` holds settled capabilities, `openspec/changes/`
in-flight ones. Anything beyond a trivial fix is a change (`/opsx:propose`, `/opsx:apply`,
`/opsx:archive`); `openspec/config.yaml` wires the agent loop below into that workflow.

**Agents** (`.claude/agents/`):

| Agent                         | Model  | Role                                                                 |
| ----------------------------- | ------ | -------------------------------------------------------------------- |
| `corgi-planner`               | Opus   | Turns a request into an OpenSpec change or task plan; writes no code |
| `corgi-api-impl`              | Sonnet | Implements in `apps/api`                                             |
| `corgi-agent-impl`            | Sonnet | Implements in `apps/agent`                                           |
| `corgi-web-impl`              | Sonnet | Implements in `apps/web`                                             |
| `corgi-architecture-verifier` | Opus   | Checks the work matches `corgi-architecture`; sends it back if not   |
| `corgi-tester`                | Sonnet | Writes missing tests (test files only), runs the gate; PASS or FAIL  |
| `corgi-reviewer`              | Opus   | Reviews correctness, conventions, specs and the gate                 |
| `corgi-learner`               | Opus   | Turns the loop's findings into proposed skill/agent edits            |

The loop is **plan → implement → verify architecture → test → review → learn**. Each
implementer owns one workspace and hands off the rest. When the verifier returns `REIMPLEMENT`
or the tester returns `FAIL`, the findings go back to the owning implementer and that step runs
again until it returns `MATCHES` / `PASS`; only then does `corgi-reviewer` review. The verifier,
reviewer and learner cannot edit files, and the tester edits only test files, so every finding
is seen rather than silently fixed.

**Self-correction needs a human.** After review, every finding is logged in
`.agents/learnings.md`. Every few changes (or on request) `corgi-learner` proposes edits only for
mistakes that recur and that no rule covers, per `corgi-self-correction`; no edit is the default.
Each proposal is put to the human, and only approved ones are applied. No agent edits a skill or
agent prompt on its own judgement.

## Commands

```bash
npm install            # every workspace
npm run dev            # api :3000 + agent :2024 + web :5173
npm test               # all tests
npm run check          # typecheck + lint + format:check + test; must pass before committing
npm run build          # workspaces with a build (web)
```

One workspace: `npm run <script> -w @corgi-ai/<api|agent|web|shared|config>`. Add a dependency
with `npm install <pkg> -w @corgi-ai/<name>`, never to the root.

## Invariants

- **Surgical and simple changes only.** Every line of a diff traces back to the request or
  task. No unplanned refactors, renames, reformatting or cleanups; report anything else instead.
  Write the minimum code: nothing speculative, no single-use abstractions, no unrequested
  configurability. Remove what your own change orphaned.
- **Only critical comments.** A comment stays only for a race or concurrency guard, an ordering
  or atomicity invariant, a library or driver quirk, an outside constraint, or a security
  invariant, per
  `corgi-conventions`. Any other reason that must be recorded goes in the report or the change's
  `design.md`.
- **The architecture in `corgi-architecture` holds.** In short: apps never import each other;
  the API is routes → services → DAO, only DAOs touch the database and only `storage/` touches
  the filesystem; logic is class-based; the database is designed first in pure-SQL migrations
  named `V<NNN>_<description>.sql`, applied by hand, with hand-written row schemas and no ORM;
  graph factories read no env.
- **Tests cover business logic only:** API routes, services and DAOs; agent graph nodes and
  graph integration. Never constants. The suite runs with no credentials, no database server
  and no network.
- **All `@langchain/*` lives in `apps/agent`.** `apps/api` and `packages/shared` stay free of it.
- **Every custom top-level graph state field is defined in `packages/shared`.**
- **Config is per app**: code reads the exported `env`, never `process.env`, and every variable
  is in that app's `.env.example`. Never commit secrets.
- **Validate request input and LLM structured output with Zod.**
- **Architecture moves update the docs in the same change**: `AGENTS.md` and the affected skill.
- **Don't bump versions, create tags or run release scripts unless asked.**
