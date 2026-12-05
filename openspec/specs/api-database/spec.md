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

The API SHALL define its database schema in versioned plain-SQL migration files committed to the repository, numbered consecutively from 1. The database owner SHALL apply them by hand, in version order. The API SHALL NOT apply, track or change its schema itself. A committed migration SHALL NOT be edited; a correction SHALL be a new migration with the next number.

#### Scenario: Migrating an empty database

- **WHEN** the database owner applies every committed migration, in version order, to an empty database
- **THEN** each file applies without error and the database holds the complete schema the API expects

#### Scenario: Migrating an up-to-date database

- **WHEN** the database owner adds a new migration to a database that already has every earlier migration applied, by applying only the new file
- **THEN** only that file's changes are made, and every existing table keeps its data

#### Scenario: Migration files are ordered and named by version

- **WHEN** the committed migrations are listed
- **THEN** each is named `V<NNN>_<description>.sql` with a three-digit, zero-padded version, and the versions run consecutively from `V001` with no gaps or duplicates

#### Scenario: The API leaves the schema to the database owner

- **WHEN** the API starts against a database
- **THEN** it runs no migration and records nothing about applied migrations in that database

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
