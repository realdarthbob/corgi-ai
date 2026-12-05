# agent-contract Specification

## Purpose

Defines the shared contract between the agent and its clients (the assistant id and the shape of the graph's custom state), so that the agent and the web app agree on it without either importing the other.

## Requirements

### Requirement: Published assistant id

The shared package SHALL export the id of the Corgi assistant (`corgi`), and the agent SHALL register its graph under exactly that id.

#### Scenario: Client uses the shared id

- **WHEN** a client starts a run using the assistant id exported by the shared package
- **THEN** the agent accepts the run for its Corgi graph

### Requirement: Shared custom state schema

The shared package SHALL export a validation schema and a matching type for the Corgi graph's custom state, meaning every state field other than the conversation messages. The agent SHALL build its graph state from that schema.

#### Scenario: Agent state matches the contract

- **WHEN** the agent's graph state and the shared schema are compared
- **THEN** every custom state field of the graph is defined by the shared schema, with the same name and type

#### Scenario: Contract change is caught by the type checker

- **WHEN** a custom field is removed from the shared schema while the agent or web still uses it
- **THEN** type checking of the affected workspace fails

#### Scenario: Undeclared state field is caught by an automated check

- **WHEN** a custom field is added to the agent's graph state without being added to the shared schema
- **THEN** an automated check fails and names the undeclared field

#### Scenario: Subgraph state is not part of the contract

- **WHEN** a subgraph defines state of its own that no client reads
- **THEN** that state is not required to appear in the shared schema, and it is not a field of the top-level graph's state

### Requirement: Contract has no agent-runtime dependency

The shared contract SHALL be importable by browser and server code without pulling in LangChain or LangGraph packages, and the web app SHALL take agent types only from the shared package, never from the agent app.

#### Scenario: Shared package dependencies

- **WHEN** the shared package's declared dependencies are inspected
- **THEN** they do not include any `@langchain/*` package

#### Scenario: Web does not import the agent

- **WHEN** the web app's source is searched for imports of the agent workspace
- **THEN** none are found

### Requirement: Published indexing outcome

The shared package SHALL export a validation schema and a matching type for the outcome of an
indexing run, covering the job it belongs to, whether processing succeeded or failed, whether the
document was accepted or rejected, the resulting corgi identifier and the reason, so a client can
act on the outcome without importing the agent.

#### Scenario: Client reads the outcome through the shared type

- **WHEN** a client types the agent's state using the shared schemas
- **THEN** the indexing outcome is typed, including its accepted, rejected and failed forms, and
  carries the job identifier

#### Scenario: Outcome is part of the graph's custom state

- **WHEN** the agent's graph state is compared with the shared schema
- **THEN** the indexing outcome field is present in both, satisfying the existing requirement that
  every custom field of the top-level state be declared by the shared package

#### Scenario: Outcome schema carries no agent runtime

- **WHEN** the shared package's dependencies are inspected after the indexing outcome is added
- **THEN** they still include no `@langchain/*` package, so browser code can import the outcome type

### Requirement: Published job and ingestion contract

The shared package SHALL export validation schemas and matching types for a corgi as clients see
it, for the document submission response, for an indexing job's state and outcome, for a claimed
job carrying the original file, for the unified parsed-document structure, and for the terminal
result a processor records against a job, so the three workspaces agree on those shapes without
importing one another.

#### Scenario: API and agent agree on the recorded result

- **WHEN** the agent records a job's terminal result and the REST API validates one
- **THEN** both use the same shared schema, and a result that does not satisfy it is refused by the
  API with a client error

#### Scenario: Result shape distinguishes its outcomes

- **WHEN** a terminal result is constructed
- **THEN** the schema admits exactly the accepted, rejected and failed forms, each carrying only
  the fields that outcome defines, so an accepted result cannot omit its parsed document, its
  corgi or its chunks

#### Scenario: Parsed document has one shape

- **WHEN** the agent produces a parsed document and the API stores one
- **THEN** both use the same shared schema, and a parsed document missing its Markdown content or
  carrying a document kind outside the defined set is refused

#### Scenario: Conversation names its job through the contract

- **WHEN** a client asks the agent to store a submitted document
- **THEN** it can attach the job identifier under a message field name exported by the shared
  package, so web and agent agree on it without importing each other

#### Scenario: Frontend types the corgi list and job polling

- **WHEN** a client consumes the corgi list or reads an indexing job
- **THEN** it can type the response from the shared schemas without importing the API or the agent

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
