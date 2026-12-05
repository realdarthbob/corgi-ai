# agent-server Specification

## Purpose

Runs Corgi AI's agentic workloads as a standalone process that serves agent graphs over the LangGraph Agent Server protocol, so clients such as the web app can start runs and stream results directly.

## Requirements

### Requirement: Standalone agent process

The agent SHALL run as its own process, separate from the REST API, and SHALL start and stop independently of it.

#### Scenario: Agent runs without the API

- **WHEN** the agent is started while the REST API is not running
- **THEN** the agent starts successfully and serves requests

#### Scenario: API runs without the agent

- **WHEN** the REST API is started while the agent is not running
- **THEN** the API starts successfully and its existing endpoints keep working

### Requirement: Agent Server protocol

The agent SHALL expose its graphs over the LangGraph Agent Server HTTP protocol, so a standard Agent Server client can create threads, start runs and stream their output.

#### Scenario: Client streams a run

- **WHEN** an Agent Server client sends a human message to the `corgi` assistant on a new thread
- **THEN** the agent streams the run's state updates and finishes with an assistant message appended to the thread's messages

#### Scenario: Unknown assistant

- **WHEN** a client starts a run for an assistant id the agent does not serve
- **THEN** the agent rejects the request with a client error and does not start a run

### Requirement: Health endpoint

The agent SHALL answer a health check request with a success status when it is ready to accept runs.

#### Scenario: Agent is healthy

- **WHEN** a client calls the agent's health endpoint while the agent is running
- **THEN** the agent responds with HTTP 200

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

### Requirement: CORS for browser clients

The agent SHALL allow cross-origin browser requests only from the configured origins.

#### Scenario: Allowed origin

- **WHEN** a browser at a configured origin sends a request to the agent
- **THEN** the response includes CORS headers permitting that origin

#### Scenario: Disallowed origin

- **WHEN** a browser at an origin that is not configured sends a request to the agent
- **THEN** the response does not include CORS headers permitting that origin

### Requirement: Web dev proxy to the agent

In development, the web app's dev server SHALL forward requests under `/agent` to the agent, with the `/agent` prefix removed. The target is configurable.

#### Scenario: Proxied health check

- **WHEN** both the web dev server and the agent are running with default settings and a client requests `/agent/ok` from the web dev server
- **THEN** the request is forwarded to the agent's health endpoint and the client receives HTTP 200

### Requirement: API no longer ships agent dependencies

The REST API's production image SHALL NOT contain the LangChain or LangGraph packages.

#### Scenario: API image contents

- **WHEN** the API production image is built
- **THEN** its installed packages do not include `@langchain/core`, `@langchain/langgraph` or `@langchain/anthropic`

### Requirement: Tests run without credentials

The agent's automated tests SHALL run and pass without a real Anthropic API key or network access to Anthropic.

#### Scenario: CI without a key

- **WHEN** the agent's test suite runs in an environment with no Anthropic API key
- **THEN** all tests pass

### Requirement: Durable conversation state

The agent SHALL store threads and their checkpoints in its PostgreSQL database, so a thread's state and history survive an agent restart.

#### Scenario: Thread survives a restart

- **WHEN** a client runs the `corgi` assistant on a thread, the agent is restarted, and the client then reads that thread's state
- **THEN** the agent returns the thread with every message from before the restart

#### Scenario: Continuing a thread after a restart

- **WHEN** a client sends a new message on a thread created before an agent restart
- **THEN** the run sees the earlier messages, and the thread ends with the earlier messages followed by the new human message and one new assistant message

#### Scenario: Deleted thread

- **WHEN** a client deletes a thread and then reads it
- **THEN** the agent responds with a not-found client error, and the thread's checkpoints are no longer stored

### Requirement: Storage prepared on startup

On startup the agent SHALL create any missing storage tables in its database without changing existing data, and SHALL exit with a non-zero status and a readable error if the database is unreachable.

#### Scenario: First start on an empty database

- **WHEN** the agent starts against an empty database
- **THEN** it creates its storage tables and serves requests

#### Scenario: Restart on an existing database

- **WHEN** the agent restarts against a database that already holds threads
- **THEN** it serves requests and the existing threads are unchanged

#### Scenario: Database unreachable at startup

- **WHEN** the agent starts while its database is unreachable
- **THEN** it exits with a non-zero status and an error message saying the database could not be reached, without printing credentials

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
