# Spec Delta

## MODIFIED Requirements

### Requirement: Clients can list the corgis

The system SHALL expose the stored corgis to clients as a paged list, newest first by creation
time with ties broken by identifier, optionally narrowed by search text, without requiring the AI
agent, so a frontend can show every known corgi and its details.

#### Scenario: Listing with corgis stored

- **WHEN** a client requests the corgi list while corgis are stored
- **THEN** the response contains one page of stored corgis, each with its identifier, name and
  recorded details, together with the total number of matching corgis, the page number and the
  page size

#### Scenario: Listing with nothing stored

- **WHEN** a client requests the corgi list while no corgis are stored
- **THEN** the response is an empty page with a total of zero and reports success, rather than an
  error

#### Scenario: Rejected documents leave no trace in the list

- **WHEN** a client requests the corgi list after a document was rejected as not about a corgi
- **THEN** no corgi from that document appears in the list

#### Scenario: Newest corgis first

- **WHEN** a client lists corgis created at different times, two of them at the same instant
- **THEN** they are ordered by creation time descending, and the two created at the same instant
  by identifier descending

#### Scenario: Paging

- **WHEN** a client requests page 2 with a page size of 10 while 25 corgis are stored
- **THEN** the response holds the 11th to 20th corgis in list order and a total of 25

#### Scenario: Search on name or description

- **WHEN** a client lists corgis with search text "fluff"
- **THEN** only corgis whose name or description contains "fluff" in any letter case are listed
  and counted

#### Scenario: Wildcard characters are literal

- **WHEN** a client lists corgis with search text "%" or "\_"
- **THEN** only corgis whose name or description contains that literal character are listed

#### Scenario: Invalid list query

- **WHEN** a client lists corgis with a page that is not a positive integer, a page size outside
  the allowed range, or blank search text
- **THEN** the system responds with a client error and lists nothing

## ADDED Requirements

### Requirement: Clients can read one corgi

The system SHALL let a client read one corgi by identifier: its profile, the location of its
photo when it has one, and the accepted documents that enriched it, newest first by submission
time with ties broken by identifier, without requiring the AI agent.

#### Scenario: Corgi with documents

- **WHEN** a client reads a corgi that two accepted documents enriched
- **THEN** the response carries the corgi's identifier, name, breed, date of birth, description,
  creation and update times, and both documents, newest first, each with its identifier,
  filename, MIME type, parsed title, kind and date, and submission time

#### Scenario: Only accepted documents are listed

- **WHEN** a document naming the corgi was rejected or failed processing
- **THEN** it does not appear among the corgi's documents

#### Scenario: Every enriching document is listed

- **WHEN** a client reads a corgi that many accepted documents enriched
- **THEN** all of them are listed in one response, not a page of them

#### Scenario: Unknown corgi

- **WHEN** a client reads a corgi identifier that does not exist, or one that is not a valid
  identifier
- **THEN** the system responds with a not-found client error

### Requirement: Corgi photo

A corgi SHALL have at most one photo, taken from an accepted document about it. A later accepted
document that supplies a photo SHALL replace the corgi's photo; one that supplies none SHALL leave
it unchanged.

#### Scenario: First photo

- **WHEN** a document is accepted for a corgi that has no photo, and the document supplies one
- **THEN** that photo becomes the corgi's photo

#### Scenario: Newer photo replaces the old one

- **WHEN** a document is accepted for a corgi that already has a photo, and the document supplies
  another
- **THEN** the corgi's photo is the new one, and the old one is no longer served

#### Scenario: Document without a photo

- **WHEN** a document is accepted for a corgi that has a photo, and the document supplies none
- **THEN** the corgi keeps its photo

#### Scenario: Recording a result twice

- **WHEN** a result carrying a photo is recorded again for an indexing job that already finished
- **THEN** the corgi's photo is unchanged

#### Scenario: Storing the photo fails

- **WHEN** the photo of an accepted result cannot be stored
- **THEN** none of that result is stored, as for any other storage failure, and the indexing job
  can be attempted again

### Requirement: Clients can fetch a corgi's photo

The system SHALL serve a corgi's photo at a path derived from the corgi's identifier, and a corgi
read SHALL give that path, relative to the API's origin, when the corgi has a photo and nothing
when it has none.

#### Scenario: Corgi with a photo

- **WHEN** a client reads a corgi that has a photo and then requests the path the read gave
- **THEN** it receives the photo's bytes with the photo's image content type

#### Scenario: Corgi without a photo

- **WHEN** a client reads a corgi that has no photo
- **THEN** the read gives no photo path, and requesting the corgi's photo path responds with a
  not-found client error

#### Scenario: Unknown corgi's photo

- **WHEN** a client requests the photo of a corgi that does not exist
- **THEN** the system responds with a not-found client error

#### Scenario: Replaced photo is not served from a cache

- **WHEN** a corgi's photo is replaced and a client requests the same photo path again
- **THEN** the response tells the client to revalidate rather than reuse a cached copy, so the
  new photo is shown

### Requirement: Photo storage location is configured

The API SHALL store corgi photos in a directory named by its configuration, with a default when
none is set, and SHALL create the directory when it first stores a photo.

#### Scenario: Default location

- **WHEN** the API starts with no photo directory configured and stores a photo
- **THEN** the photo is written under the default directory, which is created if missing

#### Scenario: Configured location

- **WHEN** the API starts with a photo directory configured and stores a photo
- **THEN** the photo is written under that directory

#### Scenario: Photos survive a restart

- **WHEN** the API is restarted with the same photo directory
- **THEN** every corgi's photo is still served
