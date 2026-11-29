# api-database Specification

## Purpose

Gives the REST API its own PostgreSQL database, with configuration, versioned schema migrations and health reporting, so later features such as documents and embeddings can store data durably.

## Requirements

### Requirement: Database configuration

The API SHALL read the connection string for its database from the `DATABASE_URL` environment variable. The variable is required and SHALL be a PostgreSQL URL.

#### Scenario: Database URL provided

- **WHEN** the API starts with `DATABASE_URL` set to a valid PostgreSQL URL
- **THEN** it starts and uses that database

#### Scenario: Database URL missing or invalid

- **WHEN** the API starts with `DATABASE_URL` unset or set to a value that is not a PostgreSQL URL
- **THEN** it exits with a non-zero status and an error message naming `DATABASE_URL`, without serving requests

### Requirement: Start without a reachable database

The API SHALL start and serve requests even when its configured database is unreachable, and SHALL use the database once it becomes reachable, without a restart.

#### Scenario: Database comes up after the API

- **WHEN** the API is started while its database is down, and the database is started afterwards
- **THEN** the API keeps serving requests throughout, and its health endpoint reports healthy once the database is reachable

### Requirement: Health reflects database reachability

The API health endpoint SHALL respond with HTTP 200 and status `ok` when the database answers a query, and with HTTP 503 and status `error` when it does not.

#### Scenario: Database reachable

- **WHEN** a client calls `GET /api/v1/health` while the database is reachable
- **THEN** the API responds with HTTP 200 and `{"status":"ok"}`

#### Scenario: Database unreachable

- **WHEN** a client calls `GET /api/v1/health` while the database is unreachable
- **THEN** the API responds with HTTP 503 and `{"status":"error"}`, and the response does not include connection details or credentials

### Requirement: Versioned schema migrations

The API SHALL manage its database schema through versioned migration files committed to the repository, applied by a single command that is safe to run repeatedly.

#### Scenario: Migrating an empty database

- **WHEN** the migrate command runs against an empty database
- **THEN** every migration is applied and recorded, and the command exits 0

#### Scenario: Migrating an up-to-date database

- **WHEN** the migrate command runs against a database that already has every migration applied
- **THEN** no schema change is made and the command exits 0

### Requirement: Vector extension available

After migrations are applied, the API database SHALL have the pgvector extension enabled, so later changes can store embeddings without extra setup.

#### Scenario: Extension enabled

- **WHEN** migrations have been applied to the API database
- **THEN** the `vector` extension is installed in that database

### Requirement: API tests run without a database server

The API's automated tests SHALL run and pass without a running PostgreSQL server or network access.

#### Scenario: Tests in a clean environment

- **WHEN** the API test suite runs with no PostgreSQL server available and no `DATABASE_URL` set
- **THEN** all tests pass
