# document-ingestion Specification

## Purpose

Turns a document a user submits about their dog into durable, searchable knowledge: it is parsed,
judged to be genuinely about a corgi or not, and on acceptance chunked, embedded and stored, while
anything that is not about a corgi is rejected with a reason the user can read. Submission and
processing are separate, so a document can be submitted with or without a conversation.

## Requirements

### Requirement: Document submission

The system SHALL accept documents only as a job: an optional name, optional free-text notes that
apply to every document in it, and between one and five documents of a supported type, each with
an optional free-text hint. It SHALL store the job and each original file, record one indexing job
per document awaiting processing, and return the job's identifier with the identifiers of its
documents in submission order. Submission SHALL NOT depend on reading any document's content; that
happens during processing.

#### Scenario: Supported document submitted

- **WHEN** a client submits a job of one to five files, each a PDF, a PNG, JPEG, GIF or WebP
  image, or a plain-text or Markdown document within the size limit
- **THEN** the system stores the job and every original file, records one indexing job awaiting
  processing per document, and responds with the job's identifier and its documents' identifiers
  in submission order

#### Scenario: A single file is a job of one document

- **WHEN** a client submits exactly one file
- **THEN** the system creates a job containing that one document, the same as for several

#### Scenario: Free-text note accompanies the document

- **WHEN** a client submits a job with notes and a hint for some of its documents
- **THEN** the notes are stored with the job and each hint with its own document, and processing
  of each document is given the job's notes together with that document's hint

#### Scenario: Hint pairs with its file by position

- **WHEN** a client submits three files and hints for the first and third
- **THEN** the first and third documents carry their hints and the second carries none

#### Scenario: Unsupported file type

- **WHEN** a client submits a job in which one file is of a type outside the supported set, such
  as a word-processor document
- **THEN** the system rejects the whole submission with a client error that names that file and
  the supported types, and stores nothing

#### Scenario: File too large

- **WHEN** a client submits a job in which one file is larger than the size limit
- **THEN** the system rejects the whole submission with a client error that names that file, and
  stores nothing

#### Scenario: Optional fields left empty

- **WHEN** a client submits a job with no name, no notes and no hints, or with any of them blank
- **THEN** the job is created, and each blank or missing value is stored as not set

### Requirement: Every document is parsed into one structure

During processing, every supported document SHALL be read by the AI model and converted into the
same structure — the document's content as Markdown, with its title, kind and date where the
document states them — whatever format it was submitted in. Every later step SHALL work from that
structure rather than from the file.

#### Scenario: Documents of different formats

- **WHEN** a PDF with a text layer, a scanned PDF, a photo of a paper record and a plain-text file
  describing the same corgi are each processed
- **THEN** each is converted into the same structure, and each can be accepted and indexed

#### Scenario: Document kind recorded

- **WHEN** a document is parsed
- **THEN** its kind is recorded as one of vet record, vaccination, pedigree, feeding plan, training
  note or other, and its title and date are recorded when the document states them

#### Scenario: Document with no readable content

- **WHEN** processing runs for a supported file in which nothing readable is found, such as a blank
  page or an illegible photo
- **THEN** the job finishes successfully with a rejected outcome and a reason saying no readable
  content was found, and it is not reported as a failure

#### Scenario: Parsing could not complete

- **WHEN** the model cannot parse a document, or the document is too long to convert in full
- **THEN** the job reports failure with a reason that says whether the document was too long or
  could not be read, and no partial document is stored

### Requirement: Submission works with or without a conversation

A job SHALL be submittable both as part of a conversation and on its own, through the same
submission, and its documents SHALL be processed by the same pipeline with the same outcomes
either way.

#### Scenario: Submitted outside a conversation

- **WHEN** a client submits a job without any conversation
- **THEN** each of its documents is processed and reaches the same outcome it would have reached
  had it been submitted through a conversation

#### Scenario: Submitted within a conversation

- **WHEN** a job is submitted and a conversation then asks for it to be stored, naming the job
- **THEN** the same processing runs for every document of that job, and the conversation reports
  each document's outcome to the user

### Requirement: Indexing job lifecycle

An indexing job SHALL report whether processing has not started, is underway, or has finished, and
a finished job SHALL report whether processing succeeded or failed. These SHALL be the only states
a client has to interpret.

#### Scenario: Newly recorded job

- **WHEN** a job has just been recorded for a submitted document
- **THEN** it reports that processing has not started

#### Scenario: Job underway

- **WHEN** processing of a job has begun and not yet finished
- **THEN** the job reports that processing is underway

#### Scenario: Job finished

- **WHEN** processing of a job completes, whether the document was stored or rejected
- **THEN** the job reports success

#### Scenario: Processing could not run

- **WHEN** processing of a job cannot complete because a dependency it needs is unavailable or
  errors
- **THEN** the job reports failure together with a reason

### Requirement: Outcome is distinct from success

A job that finished successfully SHALL separately report its outcome — the document was accepted
and stored, or rejected as not about a corgi — so that a business decision is not confused with a
processing failure.

#### Scenario: Accepted document

- **WHEN** a job finishes having stored the document's knowledge
- **THEN** it reports success with an accepted outcome and the identifier of the corgi it was
  stored against

#### Scenario: Rejected document

- **WHEN** a job finishes having determined the document is not about a corgi
- **THEN** it reports success with a rejected outcome and the reason, and it is not reported as a
  failure

### Requirement: A job is processed once

A job awaiting processing SHALL be claimable exactly once, so that two processors cannot index the
same document concurrently or store its knowledge twice.

#### Scenario: Two processors claim the same job

- **WHEN** two processors attempt to claim the same job awaiting processing
- **THEN** exactly one claim succeeds, the other is refused, and the document is processed once

#### Scenario: Claiming a job that is already underway

- **WHEN** a processor attempts to claim a job whose processing is already underway
- **THEN** the claim is refused

#### Scenario: Claiming a finished job

- **WHEN** a processor attempts to claim a job that has already finished
- **THEN** the claim is refused and the stored outcome is unchanged

### Requirement: Abandoned processing is recovered

A job whose processing stopped without finishing SHALL become claimable again, so that a processor
crashing mid-document does not strand it.

#### Scenario: Processor stops without finishing

- **WHEN** a job's processing has been underway beyond the time a processor is granted, with no
  result recorded
- **THEN** the job becomes claimable again and is processed on a later attempt

#### Scenario: Recovered job stores its knowledge once

- **WHEN** a job that was abandoned is claimed again and finishes
- **THEN** the document's knowledge is stored once, with no duplicate corgi and no duplicate chunks

### Requirement: Failures are retryable, rejections are not

A job that failed SHALL be eligible to be attempted again, up to a configured maximum number of
attempts, and a job that finished with a rejected outcome SHALL NOT be reprocessed automatically.
Jobs awaiting their first attempt SHALL be offered for processing before failed jobs awaiting a
retry.

#### Scenario: Failed job is retried

- **WHEN** a job has failed because a dependency was unavailable, and that dependency recovers
- **THEN** the job is attempted again without the document being resubmitted

#### Scenario: Rejected job is left alone

- **WHEN** a job has finished with a rejected outcome
- **THEN** it is not attempted again, and the user must submit a different document to change the
  result

#### Scenario: Repeated failure is visible

- **WHEN** a job has been attempted more than once
- **THEN** the number of attempts and the most recent reason are readable from the job

#### Scenario: Retries are bounded

- **WHEN** a job has been attempted as many times as the configured maximum, whether its last
  attempt failed or its processor stopped without finishing
- **THEN** it is no longer offered for processing, it is left failed with its attempts and most
  recent reason readable, and no further model calls are made for it

#### Scenario: New work is not starved by retries

- **WHEN** failed jobs awaiting a retry and newly submitted jobs are both waiting
- **THEN** the newly submitted jobs are offered for processing first

### Requirement: Clients can follow a job's progress

A client that submitted a job SHALL be able to list jobs and read one job's derived status, its
counts of succeeded and total documents, and each document's processing state and, once
finished, outcome, without taking part in a conversation.

#### Scenario: Polling an unfinished job

- **WHEN** a client reads a job some of whose documents have not finished
- **THEN** the response reports the job as `processing`, how many of its documents succeeded out
  of how many, and for each document its current state and no outcome until it finishes

#### Scenario: Polling a finished job

- **WHEN** a client reads a job containing a document that has finished
- **THEN** that document reports success or failure, the accepted or rejected outcome, the corgi
  identifier on acceptance, the reason on rejection or failure, and its attempts against the
  maximum

#### Scenario: What processing was given

- **WHEN** a client reads a job
- **THEN** the response includes the job's name and notes and each document's filename and hint

#### Scenario: Listing jobs

- **WHEN** a client lists jobs
- **THEN** it receives one page of jobs, newest first by creation time with ties broken by
  identifier, each with its name, derived status, counts and creation time, plus the total number
  of matching jobs

#### Scenario: Filtering jobs by status

- **WHEN** a client lists jobs with a status of `processing`, `succeeded`, `partially_completed`
  or `failed`
- **THEN** only jobs whose derived status equals it are listed and counted, and any other status
  value is a client error

#### Scenario: Unknown job

- **WHEN** a client reads a job identifier that does not exist
- **THEN** the system responds with a not-found client error

### Requirement: Corgi validation gates indexing

The system SHALL judge whether a submitted document is about a corgi before storing any knowledge
from it, and SHALL store it only when that judgement is affirmative. A corgi is a Pembroke Welsh
Corgi or a Cardigan Welsh Corgi; no other breed qualifies.

#### Scenario: Document is about a corgi

- **WHEN** processing runs for a document whose content identifies its subject as a Pembroke or
  Cardigan Welsh Corgi
- **THEN** the document is indexed, that breed is recorded, and the job's outcome is accepted

#### Scenario: Corgi breed is not stated

- **WHEN** processing runs for a document that identifies its subject as a corgi without saying
  which of the two breeds, or that states no breed at all
- **THEN** the document is accepted and indexed, and the corgi's breed is left empty rather than
  guessed

#### Scenario: Document is about a dog of another breed

- **WHEN** processing runs for a document whose subject is a dog of a breed that is not a corgi
- **THEN** no corgi is created or updated, no chunks or embeddings are stored, and the job's outcome
  is rejected

#### Scenario: Document is about a corgi crossbreed

- **WHEN** processing runs for a document whose subject is a corgi crossbreed and which identifies
  the corgi breed in its parentage
- **THEN** the document is accepted and indexed with that corgi breed recorded

#### Scenario: Document is not about a dog at all

- **WHEN** processing runs for a document that is not about a dog, such as an unrelated invoice
- **THEN** the job's outcome is rejected and the reason says it is not a corgi document

### Requirement: Rejection explains itself

A rejected document SHALL carry a human-readable reason for the rejection, and the reason SHALL be
available to the user who submitted it.

#### Scenario: Reason is readable

- **WHEN** a document is rejected
- **THEN** the stored reason states why in plain language, and the user receives that reason rather
  than a bare failure

#### Scenario: Rejection is not an error

- **WHEN** a document is rejected
- **THEN** processing completes successfully and reports the rejection as its outcome, rather than
  failing

### Requirement: Accepted documents are embedded for retrieval

An accepted document's parsed content SHALL be divided into chunks and each chunk stored with a
vector embedding, so later retrieval can find the passages relevant to a question. Chunk
boundaries SHALL be decided by a deterministic rule that follows the document's structure and
bounds each chunk's size in tokens, not by an AI model.

#### Scenario: Chunks and embeddings stored

- **WHEN** a document is accepted
- **THEN** its text is stored as one or more chunks, each with an embedding vector and its position
  in the document

#### Scenario: Chunks are attributed

- **WHEN** a chunk is stored
- **THEN** it records both the document it came from and the corgi it is about

#### Scenario: Embedding dimension is uniform

- **WHEN** chunks from any document are stored
- **THEN** every embedding has the same dimension, so they are comparable to one another

#### Scenario: Chunking follows structure and is deterministic

- **WHEN** the same parsed document is chunked twice
- **THEN** both runs produce the same chunks, each within the token budget, split at headings
  before paragraphs and at paragraphs before sentences

#### Scenario: Chunk carries its section

- **WHEN** a chunk is cut from inside a section of the document
- **THEN** the text that is embedded for it includes the headings of the section it came from

### Requirement: A job's result is stored atomically

The corgi record, the document's chunks and the job's finished state SHALL be stored as a single
unit, so a failure part-way through leaves no partial knowledge.

#### Scenario: Storage fails part-way

- **WHEN** storing a job's accepted result fails before completing
- **THEN** no corgi, chunk or state change from that attempt is visible, and the job is claimable
  again

#### Scenario: Recording a result twice

- **WHEN** a result is recorded again for a job that has already finished
- **THEN** the stored result is unchanged and no duplicate corgi or duplicate chunks are created

### Requirement: Indexing never claims unverified success

The system SHALL NOT report a document as stored unless its corgi record and chunks were durably
stored.

#### Scenario: Storage unavailable

- **WHEN** processing runs while the store cannot be reached
- **THEN** the job reports failure with a reason, nothing is reported as accepted, and the user is
  told the document could not be stored

#### Scenario: Result already recorded by another processor

- **WHEN** a processor records a result for a job whose result another processor already recorded
- **THEN** the processor reports the outcome that is stored, not the one it computed, so a stored
  rejection is never reported as an acceptance and a stored acceptance is never reported as
  nothing saved

#### Scenario: Store does not answer

- **WHEN** the store accepts a connection but does not respond
- **THEN** the request gives up after a bounded time, the processor reports that the document could
  not be stored rather than waiting indefinitely, and the job becomes claimable again once its
  lease expires

### Requirement: Submission is validated as a whole

The system SHALL reject a job submission entirely, with a client error and without storing any
job, document or indexing job, when it has no file, more than five files, any file of an
unsupported type or over the size limit, or a name, notes or hint longer than allowed. An error
caused by particular files SHALL name each of them.

#### Scenario: Several bad files

- **WHEN** a client submits a job in which two files are invalid for different reasons
- **THEN** the error names both files and the problem with each, and nothing is stored

#### Scenario: Too many files

- **WHEN** a client submits a job with six files
- **THEN** the system rejects it with a client error stating the limit of five files, and stores
  nothing

#### Scenario: No file

- **WHEN** a client submits a job with no file
- **THEN** the system rejects it with a client error, and stores nothing

#### Scenario: Overlong text

- **WHEN** a client submits a job whose name, notes or any hint is longer than its limit
- **THEN** the system rejects it with a client error, and stores nothing

#### Scenario: More hints than files

- **WHEN** a client submits more hints than files
- **THEN** the system rejects it with a client error, and stores nothing

### Requirement: Job status is derived from its documents

A job's status SHALL be computed from its documents' indexing jobs each time it is read, never
stored: `processing` while any document is not finished or has failed with attempts remaining;
otherwise `succeeded` when every document succeeded, `failed` when every document failed, and
`partially_completed` when some succeeded and some failed.

#### Scenario: Work remains

- **WHEN** a job has a document awaiting processing or underway, or a failed document with
  attempts remaining
- **THEN** the job's status is `processing`

#### Scenario: Every document succeeded

- **WHEN** every document in a job finished successfully, whether accepted or rejected
- **THEN** the job's status is `succeeded`

#### Scenario: Some documents failed for good

- **WHEN** every document in a job is finished, at least one succeeded, and at least one failed
  with no attempts remaining
- **THEN** the job's status is `partially_completed`

#### Scenario: Every document failed for good

- **WHEN** every document in a job failed with no attempts remaining
- **THEN** the job's status is `failed`

#### Scenario: Status follows processing

- **WHEN** the last remaining document of a `processing` job finishes
- **THEN** the next read of the job reports the status that follows from its documents, with no
  separate update having been made to the job

### Requirement: The dog's photo is cut from the document

While parsing a PDF or image document, the AI model SHALL decide whether the document contains a
photograph of the dog it is about and, if so, where it is: the page and a box given as fractions
of that page. Processing SHALL cut exactly that box out of the page and attach it to an accepted
result as the dog's photo. No code SHALL search for or guess a photo the model did not locate.

#### Scenario: Biography with a photo

- **WHEN** an accepted PDF biography has a photograph of its corgi on its second page
- **THEN** the model names page 2 and the photograph's box, and the accepted result carries the
  region of page 2 inside that box as the corgi's photo

#### Scenario: Photo of the dog in an image document

- **WHEN** an accepted PNG or JPEG document shows the corgi in part of the image
- **THEN** the accepted result carries the region of the image inside the box the model gave

#### Scenario: Document without a photo

- **WHEN** the model finds no photograph of the dog in a document
- **THEN** the accepted result carries no photo, and the document is accepted as it would be
  otherwise

#### Scenario: Location outside the page

- **WHEN** the model names a page the document does not have, or a box that is empty or extends
  beyond the page
- **THEN** the result carries no photo, nothing is cropped in its place, and the document is
  accepted as it would be otherwise

#### Scenario: Photo cannot be cut out

- **WHEN** the page cannot be rendered or the image cannot be decoded
- **THEN** the result carries no photo, and the document is accepted as it would be otherwise

#### Scenario: Text documents have no photo

- **WHEN** a plain-text or Markdown document is processed
- **THEN** its result carries no photo, whatever location the model gives

#### Scenario: Rejected document

- **WHEN** a document with a photograph is rejected as not about a corgi
- **THEN** no photo is cut out or stored for it

#### Scenario: Photo location stays out of the reply

- **WHEN** a conversation run parses a document with a photo
- **THEN** neither the photo's location nor its image data is streamed to the client as an
  assistant message
