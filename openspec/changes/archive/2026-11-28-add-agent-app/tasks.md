# Tasks

> **Archive note (2026-11-28).** Ticks for 4.1, 5.1 and 5.2 were corrected to `[ ]` after
> archiving: the artifacts they claimed (`src/env.test.ts`, `src/graphs/corgi.ts`,
> `src/graphs/corgi.test.ts`, `src/graphs/index.ts`) were deleted when `src/agent.ts` replaced
> the `graphs/` layout, leaving the agent with no env or graph tests. 4.1's text was also
> corrected: it had specified a single `env.ts`, contradicting design decision 4, and named
> `claude-sonnet-5-5` where design decision 4 and the code say `claude-opus-5-5`. 6.1 stays
> ticked — the entrypoint, env wiring and CORS all work — but the module it registers is the
> one 5.2 creates, and `server.ts` currently points at `./src/agent.ts:graph`.

## 1. Spike: confirm the Agent Server runtime

- [x] 1.1 In a scratch directory outside the repo, run `startServer` from `@langchain/langgraph-api` (pinned exact version) on Node 26 with a one-node Zod-state graph. Verify that it starts, that `GET /ok` returns 200, and that a run streams via `@langchain/langgraph-sdk`'s `client.runs.stream`. Record the working version and any API differences in `design.md` (decisions 1, 3, 5) before continuing. If `startServer` or Zod state fails, switch to the fallback named in design Risks and note it there.

## 2. Shared agent contract

- [x] 2.1 Add `packages/shared/src/agent.ts` exporting `CORGI_ASSISTANT_ID = 'corgi'`, `corgiAgentStateSchema` (an empty Zod object, commented as the custom-state extension point) and `type CorgiAgentState`. Re-export them from `packages/shared/src/index.ts`. Verify with `npm run typecheck -w @corgi-ai/shared` and `npm run lint -w @corgi-ai/shared`, and confirm `packages/shared/package.json` still has no `@langchain/*` dependency.

## 3. Agent workspace scaffold

- [x] 3.1 Create `apps/agent` with `package.json` (`@corgi-ai/agent`, private, ESM). Deps: `@corgi-ai/shared`, `@langchain/core`, `@langchain/langgraph`, `@langchain/anthropic`, `@langchain/langgraph-api` (exact version from 1.1), `tsx` and `zod`. devDeps mirror `apps/api`. Scripts: `start`, `dev` (`tsx [watch] --env-file-if-exists=.env src/server.ts`), `test`, `typecheck`, `lint` and `lint:fix`. Add `tsconfig.json` (types node, `@/*` paths) and `eslint.config.ts` with node globals, both extending `@corgi-ai/config`. Verify that `npm install` succeeds and that `node_modules/@corgi-ai/agent` links to `apps/agent`.
- [x] 3.2 Remove `@langchain/anthropic`, `@langchain/core` and `@langchain/langgraph` from `apps/api/package.json`, and update its description to drop "LangGraph agent". Verify `npm install`, then `npm run check -w @corgi-ai/api`, or the api's `typecheck`, `lint` and `test` all passing.

## 4. Agent configuration

- [ ] 4.1 Add `apps/agent/src/env.schema.ts` with a Zod schema for `PORT` (default 2024), `HOST` (default `0.0.0.0`), `CORS_ORIGINS` (comma-separated URLs, default `http://localhost:5173`), `ANTHROPIC_API_KEY` (required) and `ANTHROPIC_MODEL` (default `claude-opus-5-5`), exposing a pure `parseEnv()`, plus `src/env.ts` holding the evaluated `env` — the split is design decision 4, because a required variable makes `parseEnv()` untestable if env is evaluated at import. Add `src/env.schema.test.ts` covering defaults, a custom port, CORS list parsing, a missing key and an invalid port. Verify that `npm test -w @corgi-ai/agent` passes with no `ANTHROPIC_API_KEY` set.
- [x] 4.2 Add `apps/agent/.env.example` listing every variable, with the key left empty and short comments. Verify that `git check-ignore apps/agent/.env` matches and that `.env.example` is not ignored.

## 5. Corgi graph

- [ ] 5.1 Add `apps/agent/src/graphs/corgi.ts` exporting `createCorgiGraph(model)`, a single Claude node over the messages state extended with `corgiAgentStateSchema.shape`. Add `src/graphs/corgi.test.ts`, which invokes the graph with a fake chat model from `@langchain/core/utils/testing` and asserts that the result is the human message followed by exactly one AI message. Verify that `npm test -w @corgi-ai/agent` passes without network access or an API key.
- [ ] 5.2 Add `apps/agent/src/graphs/index.ts`, which builds `ChatAnthropic` from `env` (model and key) and exports `graph = createCorgiGraph(model)`. Verify with `npm run typecheck -w @corgi-ai/agent`.

## 6. Agent server entrypoint

- [x] 6.1 Add `apps/agent/src/server.ts`, which calls `startServer` with `env.PORT` and `env.HOST`, registers `{ [CORGI_ASSISTANT_ID]: <path to graphs/index.ts>:graph }`, and sets `http.cors.allow_origins` from `env.CORS_ORIGINS`. Exit non-zero with the Zod error on invalid env. Verify manually by:
  - with a valid `.env`, running `npm run dev -w @corgi-ai/agent` and checking that `curl localhost:2024/ok` returns 200;
  - with `PORT=2100`, checking that it listens on 2100;
  - with `ANTHROPIC_API_KEY` unset, checking that it exits non-zero naming the variable.
- [ ] 6.2 Verify the protocol and CORS end to end against the running agent:
  - a `@langchain/langgraph-sdk` client script streams a run on assistant `corgi` and ends with one new AI message (needs a real key, run locally only);
  - a run for an unknown assistant id is rejected with a 4xx;
  - `curl -H 'Origin: http://localhost:5173' -I localhost:2024/ok` includes `access-control-allow-origin: http://localhost:5173`, and an unlisted origin does not get it.

## 7. Web and root wiring

- [x] 7.1 In `apps/web/vite.config.ts`, add the `/agent` proxy (target `env.AGENT_URL ?? 'http://localhost:2024'`, `changeOrigin`, strip the `/agent` prefix), and add `AGENT_URL` to `apps/web/.env.example`. Verify that with web and agent running, `curl localhost:5173/agent/ok` returns 200, and that `npm test -w @corgi-ai/web` and `npm run build -w @corgi-ai/web` still pass.
- [x] 7.2 Update root `package.json` so `dev` runs `api`, `agent` and `web` via `concurrently`. Verify that `npm run dev` starts all three, and that `/api/v1/health` (via 5173) and `/agent/ok` (via 5173) both respond.

## 8. Docs

- [x] 8.1 Update `AGENTS.md`:
  - layout: add `apps/agent`, and mention `packages/shared` agent contract;
  - commands: three dev processes;
  - conventions:
    - agent/web types come only from `@corgi-ai/shared`;
    - `useStream` types are `{ messages: Message[] } & CorgiAgentState`;
    - graph logic goes in env-free factories that tests drive with fake models;
    - the agent env lives in `apps/agent/src/env.ts`.

  Update `README.md`: the architecture and project-structure table, the configuration table with the agent variables and `AGENT_URL`, getting started (`cp apps/agent/.env.example …`), and the roadmap. Verify with `npx prettier --check AGENTS.md README.md`, and by reading the commands as written.

## 9. Integration checks

- [ ] 9.1 Run `npm run check` and `npm run build` from the root. Verify that both exit 0 with no `ANTHROPIC_API_KEY` set, matching CI.
- [ ] 9.2 Build the API image (`docker build -f infrastructure/Dockerfile -t corgi-ai .`). Verify that `/app/node_modules` contains none of `@langchain/core`, `@langchain/langgraph`, `@langchain/anthropic` (and ideally no `react`/`react-dom`), and that `curl /api/v1/health` on a running container returns `{"status":"ok"}`.
- [x] 9.3 Run `openspec validate add-agent-app --strict` and verify that it passes.

## Workflow follow-up

- Archive the change with `/opsx:archive` after review, so `agent-server` and `agent-contract` become main specs.
