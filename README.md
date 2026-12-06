# Corgi AI

Agentic AI for a Corgi Management System.

Upload documents about your corgis — vet records, vaccination history, pedigree papers, feeding plans, training notes — and ask questions in plain language through a chat interface. An AI agent reads the documents, finds the relevant passages, and answers with references to where the information came from.

> **Status:** early development. Submission of multi-document jobs and indexing work end to end: the API stores a job of up to five uploaded files with one indexing job per document, and the agent has Claude parse each file (PDF, scanned PDF, image, text or Markdown) into one structure, classifies it (Pembroke or Cardigan Welsh Corgi, or rejected), extracts the corgi's profile, chunks the Markdown with a recursive token splitter, embeds the chunks with Voyage AI and records the result in the API's pgvector database. Search, question answering and the chat UI are planned and not yet implemented; the web app is a console with the Jobs list, detail and New job form for multi-document jobs and the Corgis list and detail (reading and creating through the API, including the corgi photo the agent cuts from a document) and placeholder chat and settings pages.

## What it will do

- **Document upload** — submit corgi-related documents (PDF, text, Markdown and similar formats) through the API.
- **Ingestion** — documents are parsed, split into chunks, and indexed for retrieval.
- **Retrieval-augmented answers** — ask things like _"When is Biscuit's next rabies booster due?"_ or _"Which of my corgis are on a grain-free diet?"_ and get answers grounded in your uploaded documents.
- **Agentic workflow** — a LangGraph agent decides which documents and tools to use, can combine information across multiple documents, and says so when the documents don't contain an answer.
- **Source citations** — every answer points back to the document(s) it was based on.
- **Chat interface** — a web UI to upload documents and talk to the agent.

## Architecture

```
            +-------+
            |  web  |  React + Vite
            +---+---+
   /api/v1/* |   \  Agent Server protocol (LangGraph useStream)
             v    \
        +-------+  +---------+
        |  api  |<-|  agent  | --> Claude (parse, classify, extract)
        +---+---+  +---------+ --> Voyage AI (embeddings)
            |      LangGraph Agent Server
            v      + indexing job poller
        Postgres
        (corgi_api: corgis, jobs, documents, indexing jobs, pgvector chunks)
```

The API and the agent run as separate processes and deploy independently. The web app talks to both directly. The agent calls the API over HTTP to claim indexing jobs and record their results; the API never calls the agent, so each starts and serves while the other is down. The apps share their contracts (assistant id, state schema, job, indexing job and result schemas, submission limits) through `packages/shared`.

Indexing has two triggers and one pipeline. A chat run reads the **job** named in the user's latest message (in the `CORGI_JOB_ID_KEY` message field from `packages/shared`, or as `job id: <uuid>` in the text) and processes its documents' indexing jobs in order, one at a time, while the user watches, replying with one line per document. A job submitted with no conversation is picked up by the agent's background poller, which processes indexing jobs: it lists pending ones every `INDEXING_POLL_INTERVAL_MS` and processes one at a time, skipping indexing jobs younger than `INDEXING_POLL_GRACE_MS` so a conversation can claim its own first. Claims are atomic, so an indexing job is never processed by both at once.

## Tech stack

| Area        | Choice                                                                                                                                                                             |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime     | Node.js 26, TypeScript (run via `tsx`)                                                                                                                                             |
| HTTP server | [Fastify](https://fastify.dev/)                                                                                                                                                    |
| Frontend    | [React](https://react.dev/), [Vite](https://vite.dev/), [Tailwind CSS v4](https://tailwindcss.com/), [shadcn/ui](https://ui.shadcn.com/), [React Router](https://reactrouter.com/) |
| Agent / LLM | [LangChain](https://js.langchain.com/), [LangGraph](https://langchain-ai.github.io/langgraphjs/) Agent Server, Anthropic Claude                                                    |
| Validation  | [Zod](https://zod.dev/)                                                                                                                                                            |
| Tooling     | ESLint, Prettier, Husky, lint-staged                                                                                                                                               |
| Testing     | Node.js built-in test runner (API, agent), Vitest + Testing Library (web)                                                                                                          |
| Deployment  | Docker, GitHub Actions                                                                                                                                                             |
| Monorepo    | npm workspaces                                                                                                                                                                     |

## Getting started

### Prerequisites

- Node.js 26 (`nvm use` picks it up from `.nvmrc`)
- npm

### Database

The API needs PostgreSQL with the [pgvector](https://github.com/pgvector/pgvector) extension and a `corgi_api` database. Its schema lives in plain SQL files in `apps/api/migrations/`, named `V<NNN>_<description>.sql`. Nothing applies them automatically: apply each one by hand, in version order. On an empty database:

```bash
createdb corgi_api
psql "postgres://corgi:corgi@localhost:5432/corgi_api" -f apps/api/migrations/V001_initial_schema.sql
psql "postgres://corgi:corgi@localhost:5432/corgi_api" -f apps/api/migrations/V002_add_corgi_image_path.sql
```

When a new migration lands, apply only that file. A database created before `V001` existed, or from an earlier version of `V001_initial_schema.sql` (it was edited in place when jobs became batches of documents), has a different schema history: drop and recreate it, then apply `V001_initial_schema.sql`.

### Install and run

```bash
npm install
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env
cp apps/agent/.env.example apps/agent/.env   # then set ANTHROPIC_API_KEY and VOYAGE_API_KEY
npm run dev
```

This starts the API on `http://localhost:3000`, the agent on `http://localhost:2024` and the web app on `http://localhost:5173`. In development the web app proxies `/api` requests to the API and `/agent` requests to the agent. Use `npm start` to run only the API. The web app shows data only while the API is running; with the API down its pages show a failure message.

The agent needs `ANTHROPIC_API_KEY`, `VOYAGE_API_KEY` and `DATABASE_URL` to start. Without them, the agent exits with an error and the API and web app keep running.

### Configuration

Each app reads its own `.env` file. The `.env` files are gitignored; the committed `.env.example` files list every variable and its default. Without a `.env`, the defaults below are used.

| File              | Variable                    | Default                 | Description                                                                                                  |
| ----------------- | --------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------ |
| `apps/api/.env`   | `PORT`                      | `3000`                  | API port                                                                                                     |
| `apps/api/.env`   | `HOST`                      | `0.0.0.0`               | API bind address                                                                                             |
| `apps/api/.env`   | `DATABASE_URL`              | (required)              | `postgres://` URL of the API's `corgi_api` database, with every migration applied                            |
| `apps/api/.env`   | `JOB_LEASE_SECONDS`         | `900`                   | How long a claimed indexing job stays locked before it can be claimed again                                  |
| `apps/api/.env`   | `JOB_MAX_ATTEMPTS`          | `3`                     | How many times an indexing job is attempted before a failed one is no longer retried                         |
| `apps/api/.env`   | `IMAGE_STORAGE_DIR`         | `data/images`           | Directory where corgi photos are stored, relative to the API's working directory; created when first needed  |
| `apps/web/.env`   | `WEB_PORT`                  | `5173`                  | Port for the web dev and preview servers                                                                     |
| `apps/web/.env`   | `API_URL`                   | `http://localhost:3000` | Where the web dev server sends `/api` requests; must match the API `PORT`                                    |
| `apps/web/.env`   | `AGENT_URL`                 | `http://localhost:2024` | Where the web dev server sends `/agent` requests; must match the agent `PORT`                                |
| `apps/agent/.env` | `PORT`                      | `2024`                  | Agent port                                                                                                   |
| `apps/agent/.env` | `HOST`                      | `0.0.0.0`               | Agent bind address                                                                                           |
| `apps/agent/.env` | `CORS_ORIGINS`              | `http://localhost:5173` | Comma-separated browser origins allowed to call the agent directly                                           |
| `apps/agent/.env` | `ANTHROPIC_API_KEY`         | (required)              | Anthropic API key                                                                                            |
| `apps/agent/.env` | `ANTHROPIC_MODEL`           | `claude-opus-5-5`       | Claude model id                                                                                              |
| `apps/agent/.env` | `VOYAGE_API_KEY`            | (required)              | Voyage AI key for embeddings (`voyage-4`, 1024 dimensions); Claude has no embeddings endpoint                |
| `apps/agent/.env` | `DATABASE_URL`              | (required)              | `postgres://` URL of the agent's own `corgi_agent` database (validated; thread persistence is not wired yet) |
| `apps/agent/.env` | `API_URL`                   | `http://localhost:3000` | Where the agent calls the API to read jobs, claim indexing jobs and record results                           |
| `apps/agent/.env` | `INDEXING_POLL_ENABLED`     | `true`                  | Run the background poller that indexes directly uploaded documents                                           |
| `apps/agent/.env` | `INDEXING_POLL_INTERVAL_MS` | `5000`                  | How often the poller checks for pending indexing jobs                                                        |
| `apps/agent/.env` | `INDEXING_POLL_GRACE_MS`    | `60000`                 | How long the poller leaves a new indexing job for the conversation that submitted its job                    |

If you change the API or agent `PORT`, update `API_URL` or `AGENT_URL` to match.

```bash
curl http://localhost:3000/api/v1/health
# {"status":"ok"}
curl http://localhost:2024/ok
# {"ok":true}
```

The agent serves the standard LangGraph Agent Server API, so you can also inspect it in [LangGraph Studio](https://docs.langchain.com/oss/javascript/langgraph/studio) by pointing Studio at `http://localhost:2024`. Threads are kept in memory and in `apps/agent/.langgraph_api/` for development only.

### Docker

The image contains the API only. There is no agent image yet.

```bash
docker build -f infrastructure/Dockerfile -t corgi-ai .
docker run -p 3000:3000 -v corgi-images:/data/images corgi-ai
# or on another port: docker run -e PORT=8080 -p 8080:8080 -v corgi-images:/data/images corgi-ai
```

## Project structure

This is an npm workspaces monorepo. Each workspace has its own `package.json`, TypeScript config, ESLint config and scripts.

| Workspace         | Package            | Description                                 |
| ----------------- | ------------------ | ------------------------------------------- |
| `apps/api`        | `@corgi-ai/api`    | Fastify REST API                            |
| `apps/agent`      | `@corgi-ai/agent`  | LangGraph Agent Server with the Corgi graph |
| `apps/web`        | `@corgi-ai/web`    | React + Vite web app                        |
| `packages/shared` | `@corgi-ai/shared` | Zod schemas and types shared by the apps    |
| `packages/config` | `@corgi-ai/config` | Shared TypeScript and ESLint configuration  |

## Development

Run from the repo root to cover all workspaces:

| Command             | Description                                    |
| ------------------- | ---------------------------------------------- |
| `npm run dev`       | Start the API, agent and web app in watch mode |
| `npm start`         | Start the API                                  |
| `npm test`          | Run tests                                      |
| `npm run typecheck` | Type-check with `tsc`                          |
| `npm run lint`      | Lint with ESLint                               |
| `npm run build`     | Build the web app                              |
| `npm run format`    | Format with Prettier                           |
| `npm run check`     | Typecheck, lint, format check and tests        |

To run a script in one workspace, use `npm run <script> -w @corgi-ai/<name>` or run it from inside that workspace's folder.

The web app's UI primitives are vendored shadcn/ui components in `apps/web/src/components/ui/`. Add one with `cd apps/web && npx shadcn@4.24.1 add <component>`; regenerate rather than hand-edit them.

A pre-commit hook runs lint-staged and the type checker. CI runs `typecheck`, `lint`, `format:check`, `test` and `build` on every push and pull request, then builds the Docker image.

### Releasing

```bash
npm run release:patch   # or release:minor / release:major
```

This bumps the version, creates a `vX.Y.Z` tag and pushes it; the release workflow then verifies and publishes a GitHub release.

## API

| Method | Path                                   | Description                                                                                             |
| ------ | -------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| GET    | `/`                                    | Server running check                                                                                    |
| GET    | `/api/v1/health`                       | Health check                                                                                            |
| POST   | `/api/v1/jobs`                         | Submit a job (multipart `metadata` + 1–5 `file` parts); returns `{ jobId, documentIds }`                |
| GET    | `/api/v1/jobs`                         | List jobs newest first (`page`, `pageSize` 1–100, default 20; optional derived `status`)                |
| GET    | `/api/v1/jobs/:id`                     | The job with its derived status, notes and documents (hint and per-document processing state)           |
| GET    | `/api/v1/indexing-jobs?status=pending` | List claimable indexing jobs (`limit` 1–100, default 20)                                                |
| GET    | `/api/v1/indexing-jobs/:id`            | Indexing job state and, once finished, its outcome, corgi id and reason                                 |
| POST   | `/api/v1/indexing-jobs/:id/claim`      | Claim an indexing job for processing; returns it with the document text, or `409` if not claimable      |
| POST   | `/api/v1/indexing-jobs/:id/result`     | Record the indexing job's terminal result (accepted, rejected or failed) in one transaction; idempotent |
| GET    | `/api/v1/corgis`                       | List corgis newest first (`page`, `pageSize` 1–100, default 20; `q` searches name, description)         |
| GET    | `/api/v1/corgis/:id`                   | The corgi's profile, its photo path (`imageUrl`) and the accepted documents that describe it            |
| GET    | `/api/v1/corgis/:id/image`             | The corgi's photo as `image/jpeg` (`cache-control: no-cache`), or `404` if it has none                  |

### Submit, then process

Submitting a job and indexing it are separate steps. `POST /api/v1/jobs` takes `multipart/form-data` with an optional `metadata` part, JSON `{ "name"?, "notes"?, "hints"?: (string | null)[] }`, and one to five `file` parts in order; `hints[i]` belongs to the i-th file and the notes are shared by every document. It checks only each file's type (PDF, PNG, JPEG, GIF, WebP, plain text or Markdown; anything else, `.docx` included, is unsupported) and size (up to 10 MB). A submission is accepted or rejected whole: any unsupported file makes it a 415 and otherwise any oversized file a 413, both naming every bad file; no file, more than five files, invalid `metadata`, overlong text or more hints than files is a 400. Nothing is stored for a rejected submission. An accepted one stores the job, its original files and a `pending` indexing job per document in one transaction and returns `{ jobId, documentIds }` (document ids in submission order) with a 201 straight away. The API does not read the files' content. The real length limit is set during parsing: Claude transcribes the whole document into at most 16,000 output tokens of Markdown (about 12,000 words), and a longer document fails with "The document is too long to index." rather than being cut short. It does not call the agent, so the API accepts documents while the agent is down.

The agent then processes each document's indexing job: it claims it (`pending → processing`, exactly one claimant wins), has Claude parse the file into Markdown plus its title, kind and date, classifies the document, extracts the corgi profile, splits the Markdown into chunks of about 512 tokens (headings, then paragraphs, then sentences; no AI decides the boundaries), embeds them with Voyage, and posts the result back. The API writes the parsed document, the corgi, its chunks and the indexing job's final state in one transaction. A file with nothing readable in it is a `succeeded` indexing job with a `rejected` outcome. An indexing job reports two separate things: `status` says whether the pipeline ran (`pending`, `processing`, `succeeded`, `failed`) and `outcome` says what it decided (`accepted`, `rejected`). A document that is not about a Pembroke or Cardigan Welsh Corgi is a `succeeded` indexing job with a `rejected` outcome and a reason. A `failed` indexing job is retried until it has been attempted `JOB_MAX_ATTEMPTS` times, after which it stays `failed` with its attempts and last reason readable; new indexing jobs are always processed before retries. An indexing job whose processing lease (`JOB_LEASE_SECONDS`) has expired can also be claimed again. A job's own status is derived on read from its documents' indexing jobs: `processing` while any document is unfinished, then `succeeded` (all succeeded), `failed` (all failed for good) or `partially_completed` (some of each). Poll `GET /api/v1/jobs/:id` until it is no longer `processing`.

Question-answering endpoints will be added here as they are built.

## Roadmap

- [x] Fastify server, health endpoint, tooling, Docker, CI/CD
- [x] Monorepo with API, web app and shared packages
- [x] Agent server (LangGraph Agent Server) with an intent-routing graph
- [x] Multi-document job submission and indexing job lifecycle
- [x] Document parsing, corgi classification, chunking and embeddings into pgvector
- [x] Corgi profiles linking documents to individual dogs
- [ ] LangGraph retrieval agent backed by Claude
- [ ] Question-answering endpoint with source citations
- [ ] Chat interface in the web app

## License

ISC
