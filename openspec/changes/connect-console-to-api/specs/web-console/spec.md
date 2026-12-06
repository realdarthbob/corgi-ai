# Spec Delta

## MODIFIED Requirements

### Requirement: Corgi detail

The corgi detail page SHALL show the corgi's name, breed, date of birth, description, and
creation and update times, SHALL show its image when it has one and a grey avatar fallback
otherwise, and SHALL list the documents that enriched the corgi.

#### Scenario: Profile fields

- **WHEN** the user opens a corgi's detail page
- **THEN** its name, breed, date of birth, description, creation time and update time are shown, with an empty marker for a breed or date of birth that is not set

#### Scenario: Corgi with an image

- **WHEN** the corgi has an image URL and the image loads
- **THEN** the image is shown with the corgi's name as its accessible text

#### Scenario: Corgi without an image

- **WHEN** the corgi has no image URL, or the image fails to load
- **THEN** a grey avatar fallback is shown and no image element is rendered

#### Scenario: Unknown corgi

- **WHEN** the user opens the detail page of a corgi that does not exist
- **THEN** the page states that the corgi was not found

#### Scenario: Documents of the corgi

- **WHEN** the user opens the detail page of a corgi that two documents enriched
- **THEN** a documents list shows both in the order the data source gives them, each with its
  filename, title, kind, date and submission time, and an explicit empty marker for a title, kind
  or date that is not set

#### Scenario: Corgi without documents

- **WHEN** the corgi has no documents
- **THEN** the page states that there are no documents instead of showing an empty list

## ADDED Requirements

### Requirement: API data source

The console SHALL read jobs and corgis from, and create jobs through, the REST API under
`/api/v1`, SHALL validate every response it shows against the shared contract, and SHALL keep its
pages unaware of where the data comes from.

#### Scenario: Lists and details come from the API

- **WHEN** the user opens the jobs list, a job, the corgis list or a corgi
- **THEN** the console requests it from the API, passing the page, page size, status filter or
  search text the page holds and omitting a filter or search that is not set, and shows what the
  API returns

#### Scenario: Job creation goes to the API

- **WHEN** the user submits the New job form
- **THEN** the console sends the files in order with the name, notes and per-file hints to the
  API, and opens the detail page of the job the API created

#### Scenario: Not found

- **WHEN** the API answers a job or corgi read with not found
- **THEN** the detail page states that the job or corgi was not found, not that loading failed

#### Scenario: API error

- **WHEN** the API answers with any other error status, or cannot be reached
- **THEN** the page shows its generic failure message, which does not contain the API's error
  text, and on the New job form everything the user entered is kept

#### Scenario: Response outside the contract

- **WHEN** the API returns a body that does not match the shared contract
- **THEN** the request fails and the page shows its failure message rather than the malformed data

#### Scenario: Leaving a page cancels its request

- **WHEN** the user changes page, filter or search, or leaves the page, while a request is
  outstanding
- **THEN** that request is cancelled and its response is never shown

#### Scenario: Replaceable data source

- **WHEN** the console is rendered with a different data source implementing the same interface
- **THEN** every page reads from that source, with no change to the pages

## REMOVED Requirements

### Requirement: Mock data source

**Reason**: The API now serves every list, detail and creation the console needs, so in-browser
sample data no longer stands in for it.

**Migration**: The console reads from the API (requirement "API data source"). Run the API (and
the agent, to process created jobs) beside the web dev server; with the API down the console
shows its failure messages. The in-memory data source classes remain only as test doubles.
