## MODIFIED Requirements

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
