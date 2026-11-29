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
