# Spec Delta

## MODIFIED Requirements

### Requirement: Published job and ingestion contract

The shared package SHALL export validation schemas and matching types for a corgi as clients see
it, for the job submission's metadata and response, for an indexing job's state and outcome, for
a claimed indexing job carrying the original file, for the unified parsed-document structure, and
for the terminal result a processor records against an indexing job, so the three workspaces
agree on those shapes without importing one another.

#### Scenario: API and agent agree on the recorded result

- **WHEN** the agent records an indexing job's terminal result and the REST API validates one
- **THEN** both use the same shared schema, and a result that does not satisfy it is refused by the
  API with a client error

#### Scenario: Result shape distinguishes its outcomes

- **WHEN** a terminal result is constructed
- **THEN** the schema admits exactly the accepted, rejected and failed forms, each carrying only
  the fields that outcome defines, so an accepted result cannot omit its parsed document, its
  corgi or its chunks

#### Scenario: Accepted result may carry a photo

- **WHEN** an accepted result is validated
- **THEN** it may carry a photo made of the JPEG MIME type and base64 image data no larger than
  the per-file size limit, and a photo with any other MIME type, data that is not base64 or data
  over that limit is refused; a rejected or failed result carries no photo

#### Scenario: Parsed document has one shape

- **WHEN** the agent produces a parsed document and the API stores one
- **THEN** both use the same shared schema, and a parsed document missing its Markdown content or
  carrying a document kind outside the defined set is refused

#### Scenario: Conversation names its job through the contract

- **WHEN** a client asks the agent to store a submitted job
- **THEN** it can attach the job identifier under a message field name exported by the shared
  package, so web and agent agree on it without importing each other

#### Scenario: Frontend types the corgi list and job polling

- **WHEN** a client consumes the corgi list or reads a job or an indexing job
- **THEN** it can type the response from the shared schemas without importing the API or the agent

#### Scenario: Submission metadata is validated once

- **WHEN** the console builds a job submission and the API receives one
- **THEN** both validate the name, notes and hints with the same shared schema, which trims each
  value, treats a blank one as not set and refuses one over its length limit

#### Scenario: Submission response lists the documents

- **WHEN** a job submission response is validated
- **THEN** it carries the job identifier and between one and five document identifiers in
  submission order

### Requirement: Published job read contract

The shared package SHALL export validation schemas and matching types for paged job and corgi
lists, the queries that request them, a job with its derived status and document counts, a job
detail carrying its documents with their processing state and the maximum number of attempts,
and a corgi detail with an optional image path and the documents that enriched the corgi.

#### Scenario: Paged list shape

- **WHEN** a paged job or corgi list is validated
- **THEN** it carries its items, the total number of matching items, the page number and the page size

#### Scenario: List queries

- **WHEN** a list query is validated
- **THEN** it accepts a positive page number and a bounded page size, defaulting both when absent, plus an optional derived job status (`processing`, `succeeded`, `partially_completed` or `failed`) for jobs or optional non-empty search text for corgis, and rejects any other status

#### Scenario: Job carries its counts

- **WHEN** a job in a list is validated
- **THEN** it carries its identifier, name or null, notes or null, derived status, number of documents, number of succeeded documents, and creation and update times

#### Scenario: Job detail carries its documents and maximum

- **WHEN** a job detail is validated
- **THEN** it carries every field of a listed job, a positive maximum number of attempts, and one to five documents each with its identifier, indexing-job identifier, file metadata, hint, parsed title, kind and date, and its indexing job's status, outcome, reason, corgi identifier and attempts

#### Scenario: Job and indexing-job statuses are distinct

- **WHEN** a job's status and one of its documents' statuses are validated
- **THEN** the job's status admits only `processing`, `succeeded`, `partially_completed` and `failed`, and the document's admits only `pending`, `processing`, `succeeded` and `failed`

#### Scenario: Corgi image URL

- **WHEN** a corgi detail is validated
- **THEN** its image URL is either absent (null) or the path `/api/v1/corgis/<id>/image`, relative to the API's origin, and an absolute URL or any other path is rejected

#### Scenario: Corgi detail carries its documents

- **WHEN** a corgi detail is validated
- **THEN** it carries every field of a listed corgi and a list, possibly empty, of documents each with its identifier, filename, MIME type, parsed title or null, kind or null, date or null, and submission time
