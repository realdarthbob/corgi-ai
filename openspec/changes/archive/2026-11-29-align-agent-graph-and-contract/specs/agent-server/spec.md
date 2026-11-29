# Spec Delta

## REMOVED Requirements

### Requirement: Minimal conversational graph

**Reason**: The graph it describes no longer exists. It specified a single Claude node appending
one reply, which was replaced by an intent router dispatching to an indexing branch and a search
branch. The requirement has been false since that refactor, and its scenario could not pass: no
branch produces a Claude-written reply.

**Migration**: Replaced by the intent-routing requirements added below, which describe the graph
the agent actually serves. No client change is needed — the assistant id, the Agent Server
protocol and the thread message shape are unchanged. Clients that relied on a run appending
exactly one message must instead expect at least one assistant message.

## ADDED Requirements

### Requirement: Request intent routing

The agent SHALL classify each request into one of the intents published by the shared contract
and route the run to the branch that handles that intent, so it cannot route to an intent its
clients do not know.

#### Scenario: Indexing request is routed to the indexing branch

- **WHEN** a run is started on the `corgi` assistant with a message asking to save or update
  information about a dog
- **THEN** the run is handled by the indexing branch

#### Scenario: Search request is routed to the search branch

- **WHEN** a run is started on the `corgi` assistant with a message asking about information
  that is already stored
- **THEN** the run is handled by the search branch

#### Scenario: Chosen intent is readable from thread state

- **WHEN** a client reads the state of a thread whose run has completed
- **THEN** the state reports the intent the agent chose for that run

### Requirement: Routing decisions stay out of the conversation

The agent SHALL NOT append its routing decision to the conversation. The chosen intent is
internal state, readable from the thread's state, and SHALL NOT appear as an assistant message.

#### Scenario: No bookkeeping message in the thread

- **WHEN** a run completes on any branch
- **THEN** no message in the thread states which intent was chosen

### Requirement: Every run ends with a reply to the user

The agent SHALL end every run with at least one assistant message addressed to the user,
whichever branch handled it, so a client never receives a completed run with nothing to show.

#### Scenario: Indexing run produces a reply

- **WHEN** a run routed to the indexing branch completes
- **THEN** the thread ends with an assistant message addressed to the user

#### Scenario: Search run produces a reply

- **WHEN** a run routed to the search branch completes
- **THEN** the thread ends with an assistant message addressed to the user

#### Scenario: Unroutable request still produces a reply

- **WHEN** a run completes for a request the agent could not route to any branch
- **THEN** the thread ends with an assistant message telling the user the request was not
  understood, and the run does not fail

### Requirement: Indexing branch acknowledges the request

The indexing branch SHALL receive the conversation that triggered it and SHALL reply that the
request was understood. Parsing, embedding and storing documents are not yet available, and the
branch SHALL say so rather than implying the information was saved.

#### Scenario: Indexing request is acknowledged honestly

- **WHEN** a run is routed to the indexing branch
- **THEN** the reply states that the request was understood and that storing documents is not
  available yet

### Requirement: Search branch reports that search is unavailable

The search branch SHALL answer by telling the user that search is not available yet, and SHALL
complete the run successfully rather than failing it.

#### Scenario: Search request gets an honest answer

- **WHEN** a run is routed to the search branch
- **THEN** the reply states that search is not implemented yet, and the run completes
  successfully

### Requirement: Graph is testable without credentials

The agent's graph SHALL be constructible with a caller-supplied chat model, without reading
environment configuration or creating a provider client, so its routing and branch behavior can
be tested with no API key and no network.

#### Scenario: Graph built with a test model

- **WHEN** the graph is constructed with a test chat model in an environment with no
  `ANTHROPIC_API_KEY`
- **THEN** construction succeeds and runs can be executed against it

#### Scenario: Configuration is read only by the running server

- **WHEN** the agent's graph construction code is loaded in an environment with no
  `ANTHROPIC_API_KEY`
- **THEN** loading it does not read the environment and does not terminate the process
