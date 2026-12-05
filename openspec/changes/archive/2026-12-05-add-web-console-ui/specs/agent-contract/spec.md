# Spec Delta

## ADDED Requirements

### Requirement: Published console read contract

The shared package SHALL export validation schemas and matching types for paged job and corgi
lists, the queries that request them, a job's source document, a job detail carrying its document
and the maximum number of attempts, and a corgi detail with an optional image URL. These SHALL be
additions that leave every existing shared schema unchanged.

#### Scenario: Paged list shape

- **WHEN** a paged job or corgi list is validated
- **THEN** it carries its items, the total number of matching items, the page number and the page size

#### Scenario: List queries

- **WHEN** a list query is validated
- **THEN** it accepts a positive page number and a bounded page size, defaulting both when absent, plus an optional job status for jobs or optional non-empty search text for corgis, and rejects any other status

#### Scenario: Job detail carries its maximum

- **WHEN** a job detail is validated
- **THEN** it carries every field of an indexing job, its single source document's metadata and a positive maximum number of attempts

#### Scenario: Corgi image URL

- **WHEN** a corgi detail is validated
- **THEN** its image URL is either absent (null) or an absolute `http` or `https` URL, and any other scheme is rejected

#### Scenario: Existing consumers are unaffected

- **WHEN** the API and the agent are type-checked after the additions
- **THEN** both pass without any change to their code
