# Spec Delta

## Purpose

Runs Corgi AI's agentic workloads as a standalone process that serves agent graphs over the LangGraph Agent Server protocol, so clients such as the web app can start runs and stream results directly.

## ADDED Requirements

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

### Requirement: Minimal conversational graph

The agent SHALL serve a graph registered as the `corgi` assistant that takes the conversation's messages and appends one assistant reply produced by the configured Claude model.

#### Scenario: Reply to a message

- **WHEN** a run is started on the `corgi` assistant with the message "Hello"
- **THEN** the thread ends with the original human message followed by exactly one new assistant message

### Requirement: Health endpoint

The agent SHALL answer a health check request with a success status when it is ready to accept runs.

#### Scenario: Agent is healthy

- **WHEN** a client calls the agent's health endpoint while the agent is running
- **THEN** the agent responds with HTTP 200

### Requirement: Environment configuration

The agent SHALL read its port, bind host, allowed CORS origins, Anthropic API key and Claude model from environment variables, with defaults for everything except the API key. A local `.env` file SHALL be loaded when present.

#### Scenario: Defaults apply

- **WHEN** the agent starts with only the Anthropic API key set
- **THEN** it listens on port 2024, binds to 0.0.0.0, allows the origin `http://localhost:5173`, and uses the default Claude model

#### Scenario: Custom port

- **WHEN** the agent starts with `PORT=2100`
- **THEN** it listens on port 2100

#### Scenario: Invalid configuration

- **WHEN** the agent starts with a missing Anthropic API key or a non-numeric or out-of-range port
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
