# dev-environment Specification

## Purpose

Lets a developer run the full Corgi AI stack locally (database, API, agent and web app) with one command, with live reload of source changes and data that persists between runs.

## Requirements

### Requirement: One command starts the stack

Running `docker compose up` from the repository root SHALL start PostgreSQL, the API, the agent and the web app. An app SHALL NOT start before the database accepts connections.

#### Scenario: Fresh start

- **WHEN** a developer with Docker installed and `apps/agent/.env` holding an Anthropic API key runs `docker compose up` on a fresh clone
- **THEN** all four services start, the web app is reachable at `http://localhost:5173`, the API at `http://localhost:3000` and the agent at `http://localhost:2024`

#### Scenario: Startup order

- **WHEN** the stack starts and the database takes several seconds to accept connections
- **THEN** the API and agent wait for it and do not exit with a connection error

### Requirement: Separate databases per app

The development database server SHALL provide one database for the API (`corgi_api`) and one for the agent (`corgi_agent`), each app SHALL be configured to use only its own, and the API database SHALL support the pgvector extension.

#### Scenario: Databases exist on first start

- **WHEN** the stack starts with an empty database volume
- **THEN** both `corgi_api` and `corgi_agent` exist, and enabling the `vector` extension in `corgi_api` succeeds

### Requirement: API migrations applied on start

When the stack starts, the API database's migrations SHALL be applied before the API serves requests.

#### Scenario: Migrations on start

- **WHEN** the stack starts against an empty database volume
- **THEN** the API's migrations are applied and the API health endpoint reports `ok`

### Requirement: Live reload

The API, agent and web app SHALL run from the developer's working copy, so a source change takes effect without rebuilding images or restarting the stack.

#### Scenario: Editing API source

- **WHEN** a developer edits a file under `apps/api/src` while the stack is running
- **THEN** the API restarts with the change, and the other services keep running

#### Scenario: Editing web source

- **WHEN** a developer edits a file under `apps/web/src` while the stack is running
- **THEN** the browser reflects the change through the web dev server's hot reload

### Requirement: Data persists across restarts

Database contents and the corgi photos the API stores SHALL persist across `docker compose down` and `docker compose up`, and SHALL be removed only when the developer explicitly deletes the volumes.

#### Scenario: Conversation survives a restart

- **WHEN** a developer creates an agent thread, runs `docker compose down`, then `docker compose up`
- **THEN** the thread and its messages are still available from the agent

#### Scenario: Corgi photo survives a restart

- **WHEN** a corgi has a photo, and the developer runs `docker compose down`, then `docker compose up`
- **THEN** the API still serves that corgi's photo

#### Scenario: Explicit reset

- **WHEN** a developer runs `docker compose down -v` and then `docker compose up`
- **THEN** the stack starts with empty databases and no stored corgi photos

### Requirement: Secrets stay out of the compose file

The compose configuration SHALL NOT contain the Anthropic API key or other third-party secrets. The agent SHALL receive them from the developer's gitignored `apps/agent/.env`.

#### Scenario: Missing API key

- **WHEN** a developer runs `docker compose up` without an Anthropic API key in `apps/agent/.env`
- **THEN** the agent exits with an error naming the missing variable, and the database, API and web app keep running

### Requirement: Web proxies to services in the stack

Inside the stack, the web dev server SHALL forward `/api` requests to the API service and `/agent` requests to the agent service.

#### Scenario: Agent health through the web app

- **WHEN** the stack is running and a client requests `http://localhost:5173/agent/ok`
- **THEN** the request is forwarded to the agent and the client receives HTTP 200

#### Scenario: API health through the web app

- **WHEN** the stack is running and a client requests `http://localhost:5173/api/v1/health`
- **THEN** the request is forwarded to the API and the client receives HTTP 200 with `{"status":"ok"}`
