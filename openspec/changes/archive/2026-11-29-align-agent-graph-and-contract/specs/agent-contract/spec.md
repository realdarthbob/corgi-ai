# Spec Delta

## MODIFIED Requirements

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
