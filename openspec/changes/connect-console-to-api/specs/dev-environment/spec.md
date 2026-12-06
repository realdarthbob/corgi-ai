# Spec Delta

## MODIFIED Requirements

### Requirement: Data persists across restarts

Database contents and the corgi photos the API stores SHALL persist across `docker compose down` and `docker compose up`, and SHALL be removed only when the developer explicitly deletes the volumes.

#### Scenario: Conversation survives a restart

- **WHEN** a developer creates an agent thread, runs `docker compose down`, then `docker compose up`
- **THEN** the thread and its messages are still available from the agent

#### Scenario: Corgi photo survives a restart

- **WHEN** a corgi has a photo, and the developer runs `docker compose down`, then `docker compose up`
- **THEN** the API still serves that corgi's photo

#### Scenario: Explicit reset

- **WHEN** a developer runs `docker compose down -v` and then `docker compose up`
- **THEN** the stack starts with empty databases and no stored corgi photos
