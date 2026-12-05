# Verification: requirement → test map (task 8.2)

Every scenario in this change's delta specs, the test that covers it, and its status. Built from the
`corgi-reviewer` mapping after group 11 and confirmed after group 12. Paths are relative to the
workspace (`apps/api/src`, `apps/agent/src`). The whole suite runs with no credentials, database or
network (`npm run check`: agent 129+, api 81, web 1).

Status: **Covered** — the test asserts the scenario's THEN. **Partial** — part of the THEN is
asserted; the gap is named. **Accepted** — not unit-testable here, with the reason.

## agent-server

| Scenario                                        | Test                                                                                                                                   | Status                                                        |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Defaults apply                                  | agent `env.schema.test.ts` (defaults)                                                                                                  | Covered                                                       |
| Custom port                                     | agent `env.schema.test.ts` (custom PORT)                                                                                               | Covered                                                       |
| Job polling can be disabled                     | agent `env.schema.test.ts` (polling disabled)                                                                                          | Partial — parse only; `server.ts` is not imported by tests    |
| Invalid configuration                           | agent `env.schema.test.ts` (missing keys, bad URL, interval, grace, port)                                                              | Partial — parse errors; the `exit(1)` in `env.ts` is untested |
| REMOVED: Indexing branch acknowledges           | no code asserts the old "not available yet" reply (`grep` over `apps/` and `packages/` is empty)                                       | Covered                                                       |
| Document is indexed                             | `subgraphs/indexing/indexing.test.ts` (accepted document stored, reply and result)                                                     | Covered                                                       |
| Document is rejected                            | `indexing.test.ts` (rejected document reported with its reason)                                                                        | Covered                                                       |
| Conversation refers to a document               | `indexing.test.ts` (job-id key, `job id: <uuid>` text, earlier-message id ignored, "Great job: thanks")                                | Covered                                                       |
| No document is referenced                       | `indexing.test.ts` (no document; multi-turn `MemorySaver` clears `indexingResult`); `graph.test.ts` (indexing run with no document)    | Covered                                                       |
| Job was already processed                       | `indexing.test.ts` (already-finished job); api `routes/jobs.test.ts` (recording a result twice)                                        | Covered                                                       |
| Job submitted outside a conversation            | `indexing/poller.test.ts` (pending job processed on a tick)                                                                            | Covered                                                       |
| Job submitted for a conversation is left to it  | `poller.test.ts` (young job skipped, processed after the grace period)                                                                 | Covered                                                       |
| Claim is not duplicated                         | `poller.test.ts` (refused claim is normal); api `routes/jobs.test.ts` (concurrent claims)                                              | Covered                                                       |
| Nothing awaiting processing                     | `poller.test.ts` (nothing pending)                                                                                                     | Covered                                                       |
| Processing one job does not block runs          | `indexing.test.ts` (graph run completes while a polled `processJob` is in flight)                                                      | Covered                                                       |
| REST API unreachable                            | `indexing.test.ts` (unavailable store completes the run, no claim of success)                                                          | Covered                                                       |
| Failure reply says whether retrying can help    | `indexing.test.ts` (too-long document, exhausted job, transient store failure)                                                         | Covered                                                       |
| Document content is not streamed as the reply   | `indexing.test.ts` (streaming in `messages` mode: no router/parse/classify/extract output; reply via `values`; default env)            | Covered                                                       |
| Credentials and connection details stay private | `indexing.test.ts` (failing embedder leaks nothing); `indexing/process-job.test.ts`; `indexing/embedder.test.ts` (key never in errors) | Covered                                                       |
| Agent starts before the API                     | `indexing.test.ts` (unavailable store reply)                                                                                           | Partial — startup itself is manual (design decision 13)       |
| Polling survives an unreachable API             | `poller.test.ts` (unreachable API survived; store down for every call)                                                                 | Covered                                                       |
| API comes up after the agent                    | `poller.test.ts` (work resumes once the API recovers)                                                                                  | Covered                                                       |

## agent-contract

| Scenario                                         | Test                                                                                           | Status                                                                      |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Client reads the outcome through the shared type | agent `contract.test.ts` (indexing result typed); `tsc`                                        | Covered                                                                     |
| Outcome is part of the graph's custom state      | `graph.test.ts` (top-level state holds only messages and shared fields)                        | Covered                                                                     |
| Outcome schema carries no agent runtime          | `contract.test.ts` (`packages/shared/package.json` declares no `@langchain/*`)                 | Covered                                                                     |
| API and agent agree on the recorded result       | api `routes/jobs.test.ts` (invalid result body is a 400); agent `indexing/store.test.ts`       | Covered                                                                     |
| Result shape distinguishes its outcomes          | `contract.test.ts` (accepted without chunks / parsed refused; rejected without reason refused) | Partial — objects are non-strict, so extra fields are stripped, not refused |
| Parsed document has one shape                    | `contract.test.ts` (missing Markdown, kind outside the enum)                                   | Covered                                                                     |
| Conversation names its job through the contract  | `indexing.test.ts` (`CORGI_JOB_ID_KEY` in `additional_kwargs`)                                 | Covered                                                                     |
| Frontend types the corgi list and job polling    | `tsc` over the shared exports                                                                  | Accepted — type-level until `apps/web` consumes them                        |

## document-ingestion

| Scenario                                        | Test                                                                                                                         | Status                                                                                          |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Supported document submitted                    | api `routes/documents.test.ts` (seven types stored as original bytes, both ids returned)                                     | Covered                                                                                         |
| Free-text note accompanies the document         | `routes/documents.test.ts`; `routes/jobs.test.ts` (claim carries notes); agent `process-job.test.ts`                         | Covered                                                                                         |
| Unsupported file type                           | `routes/documents.test.ts` (`.docx` 415 naming the types); `services/document.service.test.ts`                               | Covered                                                                                         |
| File too large                                  | `routes/documents.test.ts` (413, nothing stored); `services/document.service.test.ts`                                        | Covered                                                                                         |
| Documents of different formats                  | agent `process-job.test.ts` (PDF, image, plain text)                                                                         | Covered — model behaviour on a real scanned PDF is checked manually (8.3)                       |
| Document kind recorded                          | `process-job.test.ts` (PDF accepted with parsed document); api `routes/jobs.test.ts` (parsed fields stored)                  | Covered                                                                                         |
| Document with no readable content               | `process-job.test.ts` (rejected, not failed)                                                                                 | Covered                                                                                         |
| Parsing could not complete                      | `process-job.test.ts` (invalid output, truncated JSON, over-long text, stopped at output budget)                             | Covered                                                                                         |
| Submitted outside a conversation                | `poller.test.ts` with the shared `processJob`                                                                                | Covered                                                                                         |
| Submitted within a conversation                 | `indexing.test.ts` (accepted document)                                                                                       | Covered                                                                                         |
| Newly recorded job                              | `routes/documents.test.ts`; `routes/jobs.test.ts` (unfinished job)                                                           | Covered                                                                                         |
| Job underway                                    | `routes/jobs.test.ts` (claim moves pending to processing)                                                                    | Covered                                                                                         |
| Job finished                                    | `routes/jobs.test.ts` (accepted, rejected and failed jobs)                                                                   | Covered                                                                                         |
| Processing could not run                        | `routes/jobs.test.ts`; `indexing.test.ts` (store unavailable)                                                                | Covered                                                                                         |
| Accepted document                               | `routes/jobs.test.ts` (accepted result writes corgi, chunks, link)                                                           | Covered                                                                                         |
| Rejected document                               | `routes/jobs.test.ts` (rejected result writes no corgi or chunks)                                                            | Covered                                                                                         |
| Two processors claim the same job               | `routes/jobs.test.ts`; `dao/job.dao.test.ts` (concurrent claims, one winner)                                                 | Covered — PGlite is single-connection, so claims serialise; the SQL condition is what is proven |
| Claiming a job that is already underway         | `routes/jobs.test.ts` (processing, finished or unknown job refused)                                                          | Covered                                                                                         |
| Claiming a finished job                         | `routes/jobs.test.ts` (same)                                                                                                 | Covered                                                                                         |
| Processor stops without finishing               | `routes/jobs.test.ts` (expired lease reclaimed); `dao/job.dao.test.ts`                                                       | Covered                                                                                         |
| Recovered job stores its knowledge once         | `routes/jobs.test.ts` (recording a result twice; concurrent results store one corgi)                                         | Partial — no abandon → reclaim → both-post sequence                                             |
| Failed job is retried                           | `routes/jobs.test.ts` (failed job claimable again)                                                                           | Covered                                                                                         |
| Rejected job is left alone                      | `dao/job.dao.test.ts`; `routes/jobs.test.ts`                                                                                 | Covered                                                                                         |
| Repeated failure is visible                     | `routes/jobs.test.ts` (attempts and reason readable)                                                                         | Covered                                                                                         |
| Retries are bounded                             | `routes/jobs.test.ts` and `dao/job.dao.test.ts` (failed at cap; expired lease at cap → "Processing never finished.")         | Covered                                                                                         |
| New work is not starved by retries              | `routes/jobs.test.ts`; `dao/job.dao.test.ts` (pending before failed before expired lease)                                    | Covered                                                                                         |
| Polling an unfinished job                       | `routes/jobs.test.ts`                                                                                                        | Covered                                                                                         |
| Polling a finished job                          | `routes/jobs.test.ts`                                                                                                        | Covered                                                                                         |
| Unknown job                                     | `routes/jobs.test.ts` (404 for unknown or malformed id)                                                                      | Covered                                                                                         |
| Document is about a corgi                       | `process-job.test.ts` (Pembroke accepted)                                                                                    | Covered                                                                                         |
| Corgi breed is not stated                       | `process-job.test.ts` (breed left empty)                                                                                     | Covered                                                                                         |
| Document is about a dog of another breed        | `process-job.test.ts`; `routes/jobs.test.ts`                                                                                 | Covered                                                                                         |
| Document is about a corgi crossbreed            | `process-job.test.ts`                                                                                                        | Covered — fake classifier output; prompt quality is checked manually (8.3)                      |
| Document is not about a dog at all              | `process-job.test.ts` (non-dog rejected)                                                                                     | Partial — asserts `rejected`, not the wording of the reason                                     |
| Reason is readable                              | `process-job.test.ts`; `indexing.test.ts`                                                                                    | Covered                                                                                         |
| Rejection is not an error                       | `process-job.test.ts`                                                                                                        | Covered                                                                                         |
| Chunks and embeddings stored                    | `routes/jobs.test.ts` (accepted result)                                                                                      | Covered                                                                                         |
| Chunks are attributed                           | `routes/jobs.test.ts` (accepted result)                                                                                      | Covered                                                                                         |
| Embedding dimension is uniform                  | `db/schema.test.ts` (`vector(1024)`, wrong dimension refused); agent `contract.test.ts`                                      | Covered                                                                                         |
| Chunking follows structure and is deterministic | `indexing/chunk.test.ts` (same chunks, budget, headings, paragraphs before sentences)                                        | Covered                                                                                         |
| Chunk carries its section                       | `chunk.test.ts` (heading path)                                                                                               | Covered                                                                                         |
| Storage fails part-way                          | `routes/jobs.test.ts` (forced mid-transaction failure leaves nothing)                                                        | Covered                                                                                         |
| Recording a result twice                        | `routes/jobs.test.ts`                                                                                                        | Covered                                                                                         |
| Storage unavailable                             | `indexing.test.ts` (unavailable store; failing result write)                                                                 | Covered                                                                                         |
| Result already recorded by another processor    | `process-job.test.ts` (stored rejection and stored failure win; failure write returns stored acceptance); `indexing.test.ts` | Covered                                                                                         |
| Store does not answer                           | `process-job.test.ts` (real HTTP store with a hung result write); `store.test.ts`; lease tests in api                        | Covered                                                                                         |

## corgi-registry

| Scenario                                          | Test                                                                    | Status                                            |
| ------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------- |
| Corgi created from an accepted document           | api `routes/jobs.test.ts` (accepted result writes the corgi)            | Covered                                           |
| Details absent from the document                  | agent `process-job.test.ts` (breed); api `dao/corgi.dao.test.ts`        | Partial — checked only alongside a later document |
| Breed outside the two corgi breeds                | `db/schema.test.ts` (refused by the database); agent `contract.test.ts` | Covered                                           |
| Second document for a known corgi                 | `routes/jobs.test.ts` (case or spaces resolve to the same corgi)        | Covered                                           |
| Name differing only by case or surrounding spaces | `routes/jobs.test.ts` (same)                                            | Covered                                           |
| Document for a different corgi                    | `routes/jobs.test.ts` (different name creates a new corgi)              | Covered                                           |
| New document omits a known detail                 | `routes/jobs.test.ts`; `dao/corgi.dao.test.ts`                          | Covered                                           |
| New document supplies a missing detail            | `routes/jobs.test.ts`; `dao/corgi.dao.test.ts`                          | Covered                                           |
| Listing with corgis stored                        | `routes/corgis.test.ts`                                                 | Covered                                           |
| Listing with nothing stored                       | `routes/corgis.test.ts` (empty list with 200)                           | Covered                                           |
| Rejected documents leave no trace in the list     | `routes/corgis.test.ts`                                                 | Covered                                           |

## Partial and accepted items

None of these leaves a scenario's core behaviour unverified. They are recorded rather than
blocking:

- **Startup and exit paths** (`server.ts`, `env.ts` `exit(1)`): tests import the pure `parseEnv`;
  the processes are exercised by the manual run (8.3) and design decision 13.
- **Non-strict result objects**: extra fields are stripped by Zod rather than refused; the required
  fields of each outcome are enforced.
- **Reclaim then double-post**: covered piecewise (lease reclaim; idempotent repeat write;
  concurrent results), not as one sequence.
- **Reason wording for a non-dog document** and **details absent on a first document**: the
  outcome is asserted, the exact wording or the first-document-only case is not.
- **Real model behaviour** (scanned PDFs, crossbreeds, stop reasons from the live API) is outside the
  offline suite by design and is checked by 8.3.
