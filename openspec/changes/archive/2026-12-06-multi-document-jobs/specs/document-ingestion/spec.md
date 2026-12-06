## ADDED Requirements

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

## MODIFIED Requirements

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
