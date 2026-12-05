# Spec Delta

## MODIFIED Requirements

### Requirement: Environment configuration

The agent SHALL read its port, bind host, allowed CORS origins, database URL, Anthropic API key, Claude model, REST API base URL, embedding provider key and job-polling settings from environment variables, with defaults for everything except the database URL, the Anthropic API key and the embedding provider key. A local `.env` file SHALL be loaded when present.

#### Scenario: Defaults apply

- **WHEN** the agent starts with only the database URL, the Anthropic API key and the embedding provider key set
- **THEN** it listens on port 2024, binds to 0.0.0.0, allows the origin `http://localhost:5173`, uses the default Claude model, addresses the REST API at its default base URL, and polls for indexing jobs at its default interval

#### Scenario: Custom port

- **WHEN** the agent starts with `PORT=2100`
- **THEN** it listens on port 2100

#### Scenario: Job polling can be disabled

- **WHEN** the agent starts with job polling disabled
- **THEN** it serves runs normally and claims no jobs of its own, so a test or a second instance can run without a background worker

#### Scenario: Invalid configuration

- **WHEN** the agent starts with a missing Anthropic API key, a missing embedding provider key, a missing or non-PostgreSQL database URL, a REST API base URL that is not a URL, a non-positive polling interval, or a non-numeric or out-of-range port
- **THEN** it exits with a non-zero status and an error message naming the invalid variable, without serving requests

## REMOVED Requirements

### Requirement: Indexing branch acknowledges the request

**Reason**: The indexing branch now processes a real indexing job — parsing, validating, embedding
and storing the document — so a requirement that it must say storing documents is unavailable would
make the implemented behavior non-conforming. Replaced by the indexing requirements added below and
by the `document-ingestion` capability.

**Migration**: Clients that treated the indexing branch's reply as a fixed "not available yet"
acknowledgement must instead read the outcome from the run's `indexingResult` state, which reports
the job, whether processing succeeded, and the accepted or rejected outcome. No stored data needs
migrating, as the branch previously stored nothing.

## ADDED Requirements

### Requirement: Indexing branch processes the submitted document's job

The indexing branch SHALL receive the conversation that triggered it, process the indexing job for
the document that conversation refers to, and reply with the outcome. It SHALL NOT imply that
information was saved when it was not.

#### Scenario: Document is indexed

- **WHEN** a run is routed to the indexing branch referring to a submitted document about a corgi
- **THEN** the document's job is processed, its knowledge is stored, and the reply states that the
  information was stored

#### Scenario: Document is rejected

- **WHEN** a run is routed to the indexing branch referring to a document that is not about a corgi
- **THEN** nothing is stored, and the reply states that the document was rejected and why

#### Scenario: Conversation refers to a document

- **WHEN** the latest user message in a conversation carries a submitted document's job identifier,
  in the message field named by the shared contract or as an explicit job identifier in its text
- **THEN** that job is the one processed; job identifiers in earlier messages are not used

#### Scenario: No document is referenced

- **WHEN** a run is routed to the indexing branch with no job identifier in the latest user message
- **THEN** the reply asks the user to submit the document, nothing is stored, no indexing outcome
  is reported, and the run completes successfully

#### Scenario: Job was already processed

- **WHEN** a run is routed to the indexing branch referring to a document whose job has already
  finished
- **THEN** the reply reports the outcome already recorded, and no second corgi or duplicate chunks
  are created

### Requirement: Agent processes jobs nobody is handling

The agent SHALL claim and process indexing jobs that are awaiting processing without a conversation
driving them, so a document submitted outside the chat is indexed.

#### Scenario: Job submitted outside a conversation

- **WHEN** a document is submitted with no conversation, leaving its job awaiting processing
- **THEN** the agent claims that job and processes it to a finished state

#### Scenario: Job submitted for a conversation is left to it

- **WHEN** a job has been awaiting processing for less than the configured grace period
- **THEN** the agent's background processing does not claim it, so the conversation that submitted
  it can

#### Scenario: Claim is not duplicated

- **WHEN** the agent attempts to claim a job that a conversation's run has already claimed
- **THEN** the claim is refused and the agent moves on, so the document is processed once

#### Scenario: Nothing awaiting processing

- **WHEN** the agent looks for work and no job is awaiting processing
- **THEN** it does nothing and keeps serving runs

#### Scenario: Processing one job does not block runs

- **WHEN** the agent is processing a claimed job
- **THEN** it continues to accept and serve conversation runs

### Requirement: Indexing failures do not fail the run

When indexing cannot complete — because the REST API is unreachable, or the embedding provider or
the store fails — the agent SHALL complete the run, record the job as failed, and tell the user it
could not store the document.

#### Scenario: REST API unreachable

- **WHEN** a run is routed to the indexing branch while the REST API cannot be reached
- **THEN** the run completes successfully, the reply says the document could not be stored, and the
  reply does not claim it was saved

#### Scenario: Failure reply says whether retrying can help

- **WHEN** a document could not be indexed for a reason that will not change on retry, such as
  being too long, or because its job has used all its attempts
- **THEN** the reply states that reason and does not tell the user to try again later

#### Scenario: Document content is not streamed as the reply

- **WHEN** a conversation run parses, classifies or extracts a document
- **THEN** the model output of those steps is not streamed to the client as assistant messages;
  only the final reply is

#### Scenario: Credentials and connection details stay private

- **WHEN** indexing fails for any reason
- **THEN** the reply to the user contains no API keys, connection strings or internal error traces

### Requirement: Agent still starts without the REST API

The agent SHALL start and serve runs when the REST API is unreachable, SHALL keep retrying for work
rather than exiting, and SHALL index successfully once the API becomes reachable, without a restart.

#### Scenario: Agent starts before the API

- **WHEN** the agent is started while the REST API is not running
- **THEN** it starts and serves runs, and indexing requests report that the document could not be
  stored

#### Scenario: Polling survives an unreachable API

- **WHEN** the agent looks for work while the REST API is unreachable
- **THEN** it records the failure, does not exit, and looks again later

#### Scenario: API comes up after the agent

- **WHEN** the REST API is started after the agent, and a job is awaiting processing
- **THEN** the job is processed without restarting the agent
