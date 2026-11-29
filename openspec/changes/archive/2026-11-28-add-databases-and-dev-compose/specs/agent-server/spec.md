# Spec Delta

## MODIFIED Requirements

### Requirement: Environment configuration

The agent SHALL read its port, bind host, allowed CORS origins, database URL, Anthropic API key and Claude model from environment variables, with defaults for everything except the database URL and the API key. A local `.env` file SHALL be loaded when present.

#### Scenario: Defaults apply

- **WHEN** the agent starts with only the database URL and the Anthropic API key set
- **THEN** it listens on port 2024, binds to 0.0.0.0, allows the origin `http://localhost:5173`, and uses the default Claude model

#### Scenario: Custom port

- **WHEN** the agent starts with `PORT=2100`
- **THEN** it listens on port 2100

#### Scenario: Invalid configuration

- **WHEN** the agent starts with a missing Anthropic API key, a missing or non-PostgreSQL database URL, or a non-numeric or out-of-range port
- **THEN** it exits with a non-zero status and an error message naming the invalid variable, without serving requests

## ADDED Requirements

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
