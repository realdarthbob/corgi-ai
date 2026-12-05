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

The jobs page SHALL list indexing jobs one page at a time, newest first by creation time with ties
broken by identifier, showing for each job its identifier, status, outcome, attempts and
creation time, with each job linking to its detail page.

#### Scenario: Newest jobs first

- **WHEN** the user opens the jobs page
- **THEN** the first page of jobs is shown, ordered by creation time descending, and jobs created at the same instant are ordered by identifier descending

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

The jobs page SHALL let the user filter the list by status — all, pending, processing, succeeded
or failed — and SHALL return to the first page whenever the filter changes.

#### Scenario: Filtering by status

- **WHEN** the user selects the "failed" filter
- **THEN** only failed jobs are listed, and the total page count reflects only failed jobs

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

The job detail page SHALL show a job's status, outcome, reason, linked corgi, attempts, creation
and update times, and the metadata of the job's single source document.

#### Scenario: Job fields

- **WHEN** the user opens a job's detail page
- **THEN** its status, outcome, reason, creation time and update time are shown, with an explicit empty marker for an outcome or reason that is not set

#### Scenario: Linked corgi

- **WHEN** the job has a corgi identifier
- **THEN** it is shown as a link to that corgi's detail page, and when it has none, an empty marker is shown instead of a link

#### Scenario: Source document

- **WHEN** the job detail is shown
- **THEN** the document's filename, MIME type, size, title, kind, date, notes and submission time are shown, with an empty marker for any that are not set

#### Scenario: Unknown job

- **WHEN** the user opens the detail page of a job that does not exist
- **THEN** the page states that the job was not found

### Requirement: Job attempts and retry hint

The job detail page SHALL show attempts as "attempts / maximum attempts", taking the maximum from
the job data rather than a value fixed in the console, and SHALL show a retry hint for failed
jobs only.

#### Scenario: Attempts against the maximum

- **WHEN** a job has made 2 attempts and its data gives a maximum of 3
- **THEN** attempts are shown as "2 / 3"

#### Scenario: Failed job that will retry

- **WHEN** a job has failed and its attempts are fewer than the maximum
- **THEN** the page shows "Will retry"

#### Scenario: Failed job with retries exhausted

- **WHEN** a job has failed and its attempts are equal to or greater than the maximum
- **THEN** the page shows "Retries exhausted"

#### Scenario: No hint for other states

- **WHEN** a job is pending, processing or succeeded
- **THEN** no retry hint is shown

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
creation and update times, and SHALL show its image when it has one and a grey avatar fallback
otherwise.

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

### Requirement: Mock data source

Until the backend endpoints exist, the console SHALL serve every list and detail request from
in-browser sample data that it validates against the shared contract, and SHALL make no network
request for that data.

#### Scenario: Data without a backend

- **WHEN** the console runs with no API server reachable
- **THEN** the jobs and corgis lists and details still show sample data

#### Scenario: Sample data follows the contract

- **WHEN** sample data that does not match the shared contract is served
- **THEN** the request fails and the page shows its failure message rather than the malformed data

#### Scenario: Replaceable data source

- **WHEN** the console is rendered with a different data source implementing the same interface
- **THEN** every page reads from that source, with no change to the pages
