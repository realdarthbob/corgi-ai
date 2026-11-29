# Spec Delta

## Purpose

Defines the shared contract between the agent and its clients (the assistant id and the shape of the graph's custom state), so that the agent and the web app agree on it without either importing the other.

## ADDED Requirements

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

### Requirement: Contract has no agent-runtime dependency

The shared contract SHALL be importable by browser and server code without pulling in LangChain or LangGraph packages, and the web app SHALL take agent types only from the shared package, never from the agent app.

#### Scenario: Shared package dependencies

- **WHEN** the shared package's declared dependencies are inspected
- **THEN** they do not include any `@langchain/*` package

#### Scenario: Web does not import the agent

- **WHEN** the web app's source is searched for imports of the agent workspace
- **THEN** none are found
