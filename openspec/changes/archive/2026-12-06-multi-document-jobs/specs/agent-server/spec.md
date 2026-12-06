## RENAMED Requirements

- FROM: `### Requirement: Indexing branch processes the submitted document's job`
- TO: `### Requirement: Indexing branch processes the submitted job`

## MODIFIED Requirements

### Requirement: Indexing branch processes the submitted job

The indexing branch SHALL receive the conversation that triggered it, read the job that
conversation names, process the indexing job of each of its documents one at a time in submission
order, and reply with one line per document. It SHALL NOT imply that information was saved when
it was not.

#### Scenario: Document is indexed

- **WHEN** a run is routed to the indexing branch naming a job whose documents are about a corgi
- **THEN** each document's indexing job is processed, its knowledge is stored, and the reply has a
  line per document, by filename, stating that its information was stored

#### Scenario: Document is rejected

- **WHEN** a run is routed to the indexing branch naming a job one of whose documents is not
  about a corgi
- **THEN** nothing is stored for that document, its line states that it was rejected and why, and
  the job's other documents are still processed

#### Scenario: Conversation refers to a document

- **WHEN** the latest user message in a conversation carries a job identifier, in the message
  field named by the shared contract or as an explicit `job id: <uuid>` in its text
- **THEN** that job's documents are the ones processed; identifiers in earlier messages are not
  used

#### Scenario: No document is referenced

- **WHEN** a run is routed to the indexing branch with no job identifier in the latest user
  message
- **THEN** the reply asks the user to submit the documents, nothing is stored, no indexing
  outcome is reported, and the run completes successfully

#### Scenario: Job was already processed

- **WHEN** a run is routed to the indexing branch naming a job some of whose documents have
  already finished
- **THEN** their lines report the outcome already recorded, no second corgi or duplicate chunks
  are created, and a document whose recorded failure still has attempts left is tried once more

#### Scenario: Documents are processed in order, one at a time

- **WHEN** a run names a job with three documents
- **THEN** the second document's processing starts only after the first's has finished, and the
  reply's lines follow submission order

#### Scenario: One document failing does not stop the rest

- **WHEN** the second of three documents fails to be indexed
- **THEN** the first and third are still processed, and the second's line says it could not be
  stored and whether trying again can help

#### Scenario: Document held by background processing

- **WHEN** a document of the named job is being processed by the agent's background processing
  at the time of the run
- **THEN** its line says it is still being processed, and the run does not wait for it

#### Scenario: Unknown job

- **WHEN** the named job does not exist
- **THEN** the reply says the submission could not be found and nothing was stored, and the run
  completes successfully

#### Scenario: Outcomes reported in the state

- **WHEN** an indexing run finishes
- **THEN** the graph's state holds one indexing outcome per document that was processed or found
  finished, each with the job and indexing-job identifiers, replacing any outcomes of an earlier
  run

#### Scenario: Processing sees the job's shared notes

- **WHEN** a document whose job has notes and which has its own hint is processed, from a
  conversation or in the background
- **THEN** the model is given both the job's notes and the document's hint alongside the
  document's content

### Requirement: Agent processes jobs nobody is handling

The agent SHALL claim and process indexing jobs that are awaiting processing without a conversation
driving them, so a document submitted outside the chat is indexed.

#### Scenario: Job submitted outside a conversation

- **WHEN** a job is submitted with no conversation, leaving each of its documents' indexing jobs
  awaiting processing
- **THEN** the agent claims each of those indexing jobs and processes it to a finished state

#### Scenario: Job submitted for a conversation is left to it

- **WHEN** an indexing job has been awaiting processing for less than the configured grace period
- **THEN** the agent's background processing does not claim it, so the conversation that submitted
  its job can

#### Scenario: Claim is not duplicated

- **WHEN** the agent attempts to claim an indexing job that a conversation's run has already
  claimed
- **THEN** the claim is refused and the agent moves on, so the document is processed once

#### Scenario: Nothing awaiting processing

- **WHEN** the agent looks for work and no indexing job is awaiting processing
- **THEN** it does nothing and keeps serving runs

#### Scenario: Processing one job does not block runs

- **WHEN** the agent is processing a claimed indexing job
- **THEN** it continues to accept and serve conversation runs

### Requirement: Indexing failures do not fail the run

When indexing cannot complete — because the REST API is unreachable, or the embedding provider or
the store fails — the agent SHALL complete the run, record the affected indexing jobs as failed
where it holds them, and tell the user which documents it could not store.

#### Scenario: REST API unreachable

- **WHEN** a run is routed to the indexing branch while the REST API cannot be reached
- **THEN** the run completes successfully, the reply says the documents could not be stored, and
  the reply does not claim anything was saved

#### Scenario: Job cannot be read

- **WHEN** the named job cannot be read because the REST API is unreachable or answers with an
  error
- **THEN** the run completes successfully, no document is processed, no indexing outcome is
  reported, and the reply says nothing was stored and to try again later

#### Scenario: Failure reply says whether retrying can help

- **WHEN** a document could not be indexed for a reason that will not change on retry, such as
  being too long, or because its indexing job has used all its attempts
- **THEN** that document's line states that reason and does not tell the user to try again later

#### Scenario: Document content is not streamed as the reply

- **WHEN** a conversation run parses, classifies or extracts a document
- **THEN** the model output of those steps is not streamed to the client as assistant messages;
  only the final reply is

#### Scenario: Credentials and connection details stay private

- **WHEN** indexing fails for any reason
- **THEN** the reply to the user contains no API keys, connection strings or internal error traces
