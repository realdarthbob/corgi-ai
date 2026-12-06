# web-console Specification

## Purpose

Gives people operating Corgi AI a browser console to follow how document ingestion is going and
to browse the corgis the system knows about, with a place reserved for chat and settings.

## Requirements

### Requirement: Application shell

Every console page SHALL render inside one shell: a header with a control that toggles the
sidebar and a breadcrumb for the current page, a sidebar, and the page content.

#### Scenario: Shell around a page

- **WHEN** a user opens any console page
- **THEN** the header shows the sidebar toggle and a breadcrumb naming the current page, and the sidebar and the page content are visible

#### Scenario: Sidebar toggle

- **WHEN** the user activates the sidebar toggle in the header
- **THEN** the sidebar collapses, and activating it again expands it

#### Scenario: Breadcrumb on a detail page

- **WHEN** the user is on a job or corgi detail page
- **THEN** the breadcrumb shows the list it belongs to ("Jobs" or "Corgis") as a link back to that list, followed by the item

### Requirement: Sidebar navigation

The sidebar SHALL offer "Corgi AI", "Jobs" and "Corgis" as main items and "Settings" in its
footer. Each SHALL navigate to its page, and the item for the current section SHALL be marked
active.

#### Scenario: Corgi AI opens chat

- **WHEN** the user selects "Corgi AI" in the sidebar
- **THEN** the chat page is shown and "Corgi AI" is marked as the active item

#### Scenario: Jobs and Corgis open their lists

- **WHEN** the user selects "Jobs" or "Corgis"
- **THEN** the jobs list or the corgis list is shown and that item is marked active

#### Scenario: Settings is pinned to the footer

- **WHEN** the sidebar is shown
- **THEN** "Settings" appears in the sidebar footer, separate from the main items, and selecting it shows the settings page

#### Scenario: Root and unknown paths

- **WHEN** the user opens `/` or a path the console does not define
- **THEN** the console shows the chat page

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

### Requirement: Manual refresh

The jobs and corgis lists SHALL each provide a Refresh control that reloads the current page with
the current filter or search. The console SHALL NOT reload lists on its own.

#### Scenario: Refresh shows new data

- **WHEN** the data behind the current page has changed and the user activates Refresh
- **THEN** the list is requested again with the same page, filter and search, and the new data is shown

#### Scenario: No automatic reload

- **WHEN** a list page stays open and the user does nothing
- **THEN** the list is not requested again

### Requirement: Loading and failure states

While a list or detail is loading the page SHALL show a loading state, and when loading fails it
SHALL show a generic failure message that does not include the underlying error text.

#### Scenario: Loading

- **WHEN** a list or detail request has not yet resolved
- **THEN** a loading state is shown

#### Scenario: Load failure

- **WHEN** the data source rejects a request
- **THEN** a failure message is shown, it does not contain the rejection's message, and Refresh (on a list) requests the data again

#### Scenario: Stale response is discarded

- **WHEN** the user changes page, filter or search before an earlier request resolves
- **THEN** the earlier response is never shown, only the response for the current state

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

### Requirement: Corgis list

The corgis page SHALL list known corgis one page at a time, newest first by creation time with
ties broken by identifier, showing each corgi's name, breed and creation time, with each corgi
linking to its detail page.

#### Scenario: Newest corgis first

- **WHEN** the user opens the corgis page
- **THEN** the first page of corgis is shown, ordered by creation time descending with identifier descending as the tie-break

#### Scenario: Paging through corgis

- **WHEN** more corgis exist than fit on one page and the user moves to the next page
- **THEN** the next page is shown with the current page number and total page count

#### Scenario: Opening a corgi

- **WHEN** the user selects a corgi in the list
- **THEN** that corgi's detail page is shown

### Requirement: Corgi search

The corgis page SHALL offer a search box that matches corgis whose name or description contains
the search text as a case-insensitive substring, with `%` and `_` matched literally. It SHALL
apply the text after the user pauses typing and return to the first page.

#### Scenario: Match on name or description

- **WHEN** the user searches for "fluff"
- **THEN** corgis whose name or description contains "fluff" in any letter case are listed, and no others

#### Scenario: Wildcard characters are literal

- **WHEN** the user searches for "%" or "\_"
- **THEN** only corgis whose name or description contains that literal character are listed

#### Scenario: Debounced search

- **WHEN** the user types several characters in quick succession
- **THEN** the list is requested once with the final text after typing pauses, not once per keystroke

#### Scenario: Search resets the page

- **WHEN** the user is on page 2 and the search text changes
- **THEN** the first page of the matching corgis is shown

#### Scenario: Clearing the search

- **WHEN** the user empties the search box
- **THEN** all corgis are listed again

#### Scenario: No match

- **WHEN** no corgi matches the search
- **THEN** the page states that no corgis match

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

### Requirement: List state in the URL

The jobs page SHALL hold its page number and status filter, and the corgis page its page number and
search text, in the URL query string, so reloading, going back and sharing a link restore the
same view. Invalid query values SHALL fall back to the defaults.

#### Scenario: Deep link

- **WHEN** a user opens `/jobs?status=failed&page=2`
- **THEN** the second page of failed jobs is shown with the "failed" filter selected

#### Scenario: Search from a link

- **WHEN** a user opens `/corgis?q=biscuit`
- **THEN** the search box contains "biscuit" and only matching corgis are listed

#### Scenario: Back navigation

- **WHEN** the user changes page or filter and then goes back in browser history
- **THEN** the previous page and filter are shown again

#### Scenario: Invalid query values

- **WHEN** the URL carries a page that is not a positive integer or a status that does not exist
- **THEN** the first page of the unfiltered list is shown

### Requirement: Chat placeholder

The console SHALL provide a chat page that is reachable from the sidebar and contains no chat
functionality yet.

#### Scenario: Chat page

- **WHEN** the user opens the chat page
- **THEN** a page headed "Corgi AI" is shown with a message that chat is not available yet, and no request is made to the agent

### Requirement: Settings placeholder

The console SHALL provide a settings page that states settings are coming soon and offers no
controls.

#### Scenario: Settings page

- **WHEN** the user opens the settings page
- **THEN** a page headed "Settings" is shown with the text "Coming soon"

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
