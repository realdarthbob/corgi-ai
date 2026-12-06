## ADDED Requirements

### Requirement: Job creation

The jobs page SHALL offer a "New job" control that opens a form with an optional name, optional
notes, a file picker accepting one to five files, an optional hint per file and a control to
remove each file. Submitting it SHALL create the job and open its detail page.

#### Scenario: Opening the form

- **WHEN** the user activates "New job" on the jobs page
- **THEN** a form opens with empty name and notes fields, no files and a disabled submit control

#### Scenario: Adding files with hints

- **WHEN** the user adds two supported files and types a hint for the second
- **THEN** both files are listed by name, each with its own hint field, and the second file's
  hint holds the typed text

#### Scenario: Removing a file

- **WHEN** the user removes one of the listed files
- **THEN** it and its hint disappear from the form and the remaining files keep their hints

#### Scenario: Invalid file flagged inline

- **WHEN** the user adds a file of an unsupported type or larger than the size limit
- **THEN** that file's row states the problem, and the submit control is disabled while any
  listed file is invalid

#### Scenario: File limit

- **WHEN** five files are listed
- **THEN** the form does not accept a sixth file and states the limit of five

#### Scenario: Successful creation

- **WHEN** the user submits a valid form
- **THEN** the job is created with the entered name, notes, files and hints, the form closes,
  and the new job's detail page is shown with its documents awaiting processing

#### Scenario: Creation fails

- **WHEN** the data source rejects the creation
- **THEN** the form stays open with everything the user entered, and a generic failure message
  is shown that does not contain the rejection's message

## MODIFIED Requirements

### Requirement: Jobs list

The jobs page SHALL list jobs one page at a time, newest first by creation time with ties broken
by identifier, showing for each job its name (or "Untitled" when it has none), derived status,
succeeded documents out of total as "x/N", and creation time, with each job linking to its
detail page.

#### Scenario: Newest jobs first

- **WHEN** the user opens the jobs page
- **THEN** the first page of jobs is shown, ordered by creation time descending, and jobs created at the same instant are ordered by identifier descending

#### Scenario: Row contents

- **WHEN** a job named "Biscuit records" with 2 of its 3 documents succeeded is listed
- **THEN** its row shows "Biscuit records", its derived status, "2/3" and its creation time

#### Scenario: Job without a name

- **WHEN** a job has no name
- **THEN** its row shows "Untitled" as the link to its detail page

#### Scenario: Paging through jobs

- **WHEN** more jobs exist than fit on one page and the user moves to the next page
- **THEN** the next page of jobs is shown, along with the current page number and the total page count, and the control to go back becomes available

#### Scenario: Empty list

- **WHEN** no job matches
- **THEN** the page states that there are no jobs instead of showing an empty table

#### Scenario: Opening a job

- **WHEN** the user selects a job in the list
- **THEN** that job's detail page is shown

### Requirement: Jobs status filter

The jobs page SHALL let the user filter the list by derived status — all, processing, succeeded,
partially completed or failed — and SHALL return to the first page whenever the filter changes.

#### Scenario: Filtering by status

- **WHEN** the user selects the "failed" filter
- **THEN** only failed jobs are listed, and the total page count reflects only failed jobs

#### Scenario: Filtering partially completed jobs

- **WHEN** the user selects the "partially completed" filter
- **THEN** only jobs whose derived status is partially completed are listed

#### Scenario: Filter resets the page

- **WHEN** the user is on page 3 and selects a different status filter
- **THEN** the first page of the filtered list is shown

#### Scenario: Clearing the filter

- **WHEN** the user selects "all"
- **THEN** jobs of every status are listed

### Requirement: Job detail

The job detail page SHALL show a header with the job's name, notes, derived status, "x/N" count,
and creation and update times, and a table with one row per document showing its filename,
processing status, outcome, linked corgi, attempts, hint and reason.

#### Scenario: Job fields

- **WHEN** the user opens a job's detail page
- **THEN** its name, notes, derived status, succeeded-of-total count, creation time and update time are shown, with "Untitled" for a missing name and an explicit empty marker for missing notes

#### Scenario: Source document

- **WHEN** the job has three documents
- **THEN** the table has three rows in submission order, each with the document's filename, status, outcome, hint and reason, and an explicit empty marker for an outcome, hint or reason that is not set

#### Scenario: Linked corgi

- **WHEN** a document has a corgi identifier
- **THEN** its row shows it as a link to that corgi's detail page, and when it has none, an empty marker is shown instead of a link

#### Scenario: Unknown job

- **WHEN** the user opens the detail page of a job that does not exist
- **THEN** the page states that the job was not found

### Requirement: Job attempts and retry hint

Each document row on the job detail page SHALL show attempts as "attempts / maximum attempts",
taking the maximum from the job data rather than a value fixed in the console, and SHALL show a
retry hint for failed documents only.

#### Scenario: Attempts against the maximum

- **WHEN** a document has made 2 attempts and the job data gives a maximum of 3
- **THEN** that document's attempts are shown as "2 / 3"

#### Scenario: Failed job that will retry

- **WHEN** a document has failed and its attempts are fewer than the maximum
- **THEN** its row shows "Will retry"

#### Scenario: Failed job with retries exhausted

- **WHEN** a document has failed and its attempts are equal to or greater than the maximum
- **THEN** its row shows "Retries exhausted"

#### Scenario: No hint for other states

- **WHEN** a document is pending, processing or succeeded
- **THEN** its row shows no retry hint

### Requirement: Mock data source

Until the backend endpoints are wired in, the console SHALL serve every list, detail and job
creation request from in-browser data that it validates against the shared contract, SHALL keep
jobs created in the session so later list and detail requests include them, and SHALL make no
network request for that data.

#### Scenario: Data without a backend

- **WHEN** the console runs with no API server reachable
- **THEN** the jobs and corgis lists and details still show sample data

#### Scenario: Sample data follows the contract

- **WHEN** sample data that does not match the shared contract is served
- **THEN** the request fails and the page shows its failure message rather than the malformed data

#### Scenario: Created job is kept

- **WHEN** the user creates a job and then returns to the jobs list
- **THEN** the new job is listed first with status processing and "0/N", and its detail shows every document awaiting processing with no attempts

#### Scenario: Replaceable data source

- **WHEN** the console is rendered with a different data source implementing the same interface
- **THEN** every page reads from that source, with no change to the pages
