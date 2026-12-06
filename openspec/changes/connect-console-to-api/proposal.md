# Proposal: connect-console-to-api

## Why

The web console shows jobs and corgis from an in-browser mock, so nothing a user submits through
it reaches the API and nothing the agent indexes is visible in it. The API already serves the
jobs endpoints the console was built against, but its corgi endpoints do not: the list is a flat
array ordered by name with no paging or search, there is no corgi detail, and nothing produces
the corgi image the console's detail page can show. The documents users upload are corgi
biographies that often carry a photo of the dog, so the agent can supply that image from the
document it already reads.

## What Changes

- **The console talks to the API.** `apps/web` gets HTTP implementations of `JobsApi` and
  `CorgisApi` that call `/api/v1/*` and parse every response through the shared schemas; they
  replace `MockJobsApi` and `MockCorgisApi` in `main.tsx`. A non-2xx response becomes the page's
  existing generic failure state; a 404 on a detail read becomes "not found". The mock classes
  stay as in-memory test doubles; the corgi sample seed that only `main.tsx` used is deleted.
- **BREAKING** `GET /api/v1/corgis` becomes a paged list (`page`, `pageSize`) with optional `q`
  (case-insensitive substring of name or description, `%` and `_` literal), newest first
  (creation time, then identifier, both descending), returning the shared corgi page shape
  instead of a flat array. `corgiListResponseSchema` and `CorgiListResponse` are removed from
  `packages/shared`.
- **New** `GET /api/v1/corgis/:id` returns the corgi's profile, its `imageUrl` and the accepted
  documents that enriched it (newest first, unpaginated: id, filename, MIME type, title, kind,
  date, submission time).
- **New** `GET /api/v1/corgis/:id/image` serves the corgi's stored photo, `404` when it has none.
- **BREAKING (contract)** `corgiDetailSchema.imageUrl` changes from an absolute `http(s)` URL to
  the relative path `/api/v1/corgis/<id>/image` or `null`, and the detail gains `documents`.
- **The agent cuts the corgi's photo out of the document.** The existing parse call's structured
  output gains `photo: { page, box: { x, y, w, h } } | null`, fractions of the page. The model
  decides whether the document has a photo of the dog and which one; agent code only renders the
  PDF page (or decodes the image) and crops the box. A box outside the page means no photo. An
  accepted result may carry `photo: { mimeType, contentBase64 }`.
- **The API stores the photo on its filesystem** under a new `IMAGE_STORAGE_DIR` setting and
  records its path in a new `corgis.image_path` column (migration `V002`). A later accepted
  document with a photo replaces the corgi's previous photo; one without a photo leaves it.
- **The corgi detail page lists the documents** that enriched the corgi.
- `CorgiService` and `CorgiDao` move to the house layout (`services/corgi/`, classes) because
  this change rewrites most of their surface.
- New dependencies: `pdfjs-dist` and `@napi-rs/canvas` in `apps/agent`.
- `AGENTS.md`, `README.md` and the `corgi-architecture`, `corgi-conventions`, `corgi-api-route`,
  `corgi-agent-graph` and `corgi-testing` skills are updated.

## Capabilities

### New Capabilities

None. Listing, reading and picturing corgis belong to `corgi-registry`; cutting the photo out of
a document belongs to `document-ingestion`.

### Modified Capabilities

- `corgi-registry`: the corgi list is paged, searchable and newest first; a client can read one
  corgi with the documents that enriched it; a corgi has a photo that is stored, replaced and
  served.
- `document-ingestion`: processing locates a photo of the dog in the document and cuts it out,
  and an accepted document's photo becomes its corgi's photo.
- `agent-contract`: the accepted result may carry a photo; the corgi detail carries its documents
  and a relative image path instead of an absolute URL.
- `web-console`: the mock data source is replaced by the API; the corgi detail page lists the
  corgi's documents and shows the photo the API serves.
- `dev-environment`: stored corgi photos persist across restarts of the stack like database
  contents (the compose stack itself is still unbuilt).

## Out of scope

- An MCP tool on the API that lets the agent create jobs.
- An agent node that polls a job by id with a timeout and reports the extracted corgi details.
  That is the next change; `GET /api/v1/corgis/:id` is shaped to serve it but nothing in the
  agent calls it here.
- Uploading, editing or deleting a corgi photo by hand; more than one photo per corgi; resizing
  or thumbnails.
- Downloading a document or viewing its parsed Markdown; linking a corgi's document to its job.
- Retrieval, search over chunks, question answering and the chat UI.
- Rule-based or OCR parsing: all reading of documents stays with the model's structured output.
- Re-processing already accepted documents to back-fill photos for existing corgis.
- Serving the web console in production, a public image URL setting, CDN or cache headers beyond
  what replacement needs.
- Converting the other factory-style API DAOs and services (`document`, `indexing-job`) to
  classes, or the agent's factory-style collaborators.
- The agent's Postgres thread persistence and building the dev Docker Compose stack.

## Impact

- `packages/shared`: `corgiPhotoSchema` and optional `photo` on the accepted indexing result;
  `corgiDocumentSchema`; `corgiDetailSchema` gains `documents` and a relative `imageUrl`;
  `corgiListResponseSchema` / `CorgiListResponse` removed.
- `apps/api`: `migrations/V002_add_corgi_image_path.sql`; `db/schemas/corgis.ts`;
  `dao/corgi.dao.ts` (class `PgCorgiDao`: paged search, get, image path);
  `dao/document.dao.ts` (documents of a corgi); `services/corgi/` (class `DefaultCorgiService`);
  new `storage/image-store.ts` (`LocalImageStore`); `services/indexing-job/` stores the photo;
  `routes/corgis.ts` (list, detail, image); `env.schema.ts` and `.env.example`
  (`IMAGE_STORAGE_DIR`); `infrastructure/Dockerfile` (image directory and volume).
- `apps/agent`: parse schema and prompt gain `photo`; a photo cropper in `src/indexing/`;
  `pdfjs-dist` and `@napi-rs/canvas` dependencies.
- `apps/web`: `HttpJobsApi`, `HttpCorgisApi`; `main.tsx`; corgi detail page documents list;
  `corgis-seed.ts` deleted.
- Database: apply `V002` by hand to an existing `corgi_api` database; V001 is untouched.
- Deployment: the API container needs a writable, persistent `IMAGE_STORAGE_DIR`.
