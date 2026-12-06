# Design

## Context

See `proposal.md` › Why. The state this design starts from, verified in the code at `2508d4e`:

- `apps/web` reads through two interfaces, `JobsApi` (`list`, `get`, `create`) and `CorgisApi`
  (`list`, `get`), supplied by React context and constructed only in `src/main.tsx`, which passes
  `MockJobsApi(jobsSeed, 300)` and `MockCorgisApi(corgisSeed, 300)`. Every web test renders
  through `renderApp`, which defaults to empty mocks; 20+ tests construct the mocks directly.
  Vite already proxies `/api` to `API_URL`.
- `apps/api` already serves `POST /api/v1/jobs`, `GET /api/v1/jobs` and `GET /api/v1/jobs/:id`
  with exactly the shared shapes the console parses (paging, `status` filter, newest first,
  `maxAttempts`). Errors are `{ error }` with 400/404/413/415, and an invalid UUID on a detail
  route is a 404.
- `GET /api/v1/corgis` returns a flat `CorgiListItem[]` ordered by name. Nothing consumes it: the
  agent's `CorgiStore` calls only jobs and indexing-jobs endpoints, and the web uses the mock.
  `GET /api/v1/corgis/:id` does not exist. `corgiDetailSchema.imageUrl` is an absolute `http(s)`
  URL that nothing produces; the `corgis` table has no image column.
- `CorgiService` (`services/corgi.service.ts`) and `CorgiDao` are `createX()` factories, listed
  as known drift in `corgi-architecture`. `IndexingJobService.recordResult` writes corgi, chunks,
  parsed document and job state in one `TransactionRunner.run`; the corgi `upsert` is one
  `INSERT ... ON CONFLICT DO UPDATE`, which row-locks the corgi until commit.
- `documents.corgi_id` is set only by `DocumentDao.recordParsed`, which runs only for an
  accepted result, so "documents with this `corgi_id`" are exactly the accepted documents that
  enriched the corgi.
- `apps/agent/src/indexing/process-job.ts` makes three structured calls (parse, classify,
  extract). Parse sees the raw PDF (`file` block) or image (`image` block, PNG/JPEG/GIF/WebP) and
  answers `parseOutputSchema`; the whole result is re-validated with `indexingJobResultSchema`
  before it is posted, and a failure there fails the document with `REASON.BUILD`.
- The result route already raises `bodyLimit` to 32 MB for chunk vectors.
- Baseline gate: `npm run check` exits 0 with api 93, agent 117 and web 108 tests.

## Goals / Non-Goals

**Goals:**

- One HTTP path from the console to the API for every page it already has, with the API answering
  in the shapes the console was built against.
- A corgi photo whose content is chosen by the model and whose pixels are cut by code, stored
  once per corgi and replaced by newer documents.
- Each task leaves `npm run check` green; the contract lands before its producers and consumers.

**Non-Goals:**

- No new agent node, tool or graph edge; the graph's observable behaviour in a conversation is
  unchanged (the `agent-server` spec needs no delta).
- No generic file-serving or static-asset layer in the API; one route serves one kind of file.
- No retry or cleanup job for orphaned photo files (Risks).

## Architecture

### Containers (C4 level 2)

```mermaid
C4Container
  title Container diagram - Corgi AI after connect-console-to-api

  Person(owner, "Corgi owner", "Uploads biographies, browses corgis")

  System_Boundary(corgi, "Corgi AI") {
    Container(web, "Web console", "React, Vite", "Jobs and corgis pages; HttpJobsApi, HttpCorgisApi")
    Container(api, "REST API", "Fastify, Node 26", "Jobs, indexing jobs, corgis, photos")
    Container(agent, "Agent", "LangGraph, Node 26", "Parses, classifies, extracts, crops photo")
    ContainerDb(apiDb, "corgi_api", "PostgreSQL + pgvector", "corgis.image_path, documents, chunks")
    ContainerDb(images, "Photo directory", "Local filesystem", "IMAGE_STORAGE_DIR, one JPEG per corgi")
  }

  System_Ext(claude, "Claude", "Anthropic API")
  System_Ext(voyage, "Voyage AI", "Embeddings")

  Rel(owner, web, "Uses", "HTTPS")
  Rel(web, api, "Lists, reads, creates; loads photos", "JSON, multipart, JPEG over /api/v1")
  Rel(agent, api, "Claims indexing jobs, records results with photo", "JSON/HTTP")
  Rel(api, apiDb, "Reads and writes", "SQL")
  Rel(api, images, "Writes, reads, removes photos", "fs")
  Rel(agent, claude, "Parse call returns photo location", "HTTPS")
  Rel(agent, voyage, "Embeds chunks", "HTTPS")
```

The agent never touches the photo directory or `corgi_api`; the photo travels inside the result
it already posts. The browser never learns the directory; it loads `/api/v1/corgis/:id/image`.

### Components of `apps/api` touched by this change (C4 level 3)

```mermaid
C4Component
  title Component diagram - apps/api corgi and photo path

  Container(web, "Web console", "React", "HttpCorgisApi")
  Container(agent, "Agent", "LangGraph", "CorgiStore client")

  Container_Boundary(api, "REST API") {
    Component(corgiRoutes, "corgiRoutes", "Fastify plugin", "GET /, /:id, /:id/image")
    Component(ijRoutes, "indexingJobRoutes", "Fastify plugin", "POST /:id/result")
    Component(corgiSvc, "DefaultCorgiService", "Class", "List, detail, image, upsert")
    Component(ijSvc, "IndexingJobService", "Factory (drift)", "Records results, photo replace")
    Component(corgiDao, "PgCorgiDao", "Class", "Paged search, get, image path")
    Component(docDao, "DocumentDao", "Factory (drift)", "Documents of a corgi")
    Component(store, "LocalImageStore", "Class, storage/", "Only code touching the filesystem")
  }

  ContainerDb(db, "corgi_api", "PostgreSQL", "corgis, documents")
  ContainerDb(dir, "Photo directory", "Filesystem", "IMAGE_STORAGE_DIR")

  Rel(web, corgiRoutes, "Requests", "HTTP")
  Rel(agent, ijRoutes, "Posts result", "HTTP")
  Rel(corgiRoutes, corgiSvc, "Calls")
  Rel(ijRoutes, ijSvc, "Calls")
  Rel(corgiSvc, corgiDao, "Queries")
  Rel(corgiSvc, docDao, "Queries")
  Rel(corgiSvc, store, "Reads photo")
  Rel(ijSvc, corgiSvc, "upsertProfile")
  Rel(ijSvc, corgiDao, "Sets image path, in transaction")
  Rel(ijSvc, store, "Saves, removes photo")
  Rel(corgiDao, db, "SQL")
  Rel(docDao, db, "SQL")
  Rel(store, dir, "fs")
```

### Recording an accepted result with a photo (dynamic)

```mermaid
C4Dynamic
  title Dynamic diagram - accepted result carrying a photo

  Container(agent, "Agent", "LangGraph", "processIndexingJob")
  Component(route, "indexingJobRoutes", "Fastify", "POST /:id/result")
  Component(svc, "IndexingJobService", "Service", "recordResult")
  Component(dao, "DAOs in transaction", "PgCorgiDao, DocumentDao, IndexingJobDao", "SQL")
  Component(store, "LocalImageStore", "storage/", "Filesystem")

  Rel(agent, route, "1. Result with photo {mimeType, contentBase64}", "JSON/HTTP")
  Rel(route, svc, "2. recordResult(id, result)")
  Rel(svc, dao, "3. BEGIN; lock job; upsert corgi (row lock); chunks; parsed")
  Rel(svc, store, "4. save corgiId/documentId.jpg")
  Rel(svc, dao, "5. replaceImagePath returns previous; finish job; COMMIT")
  Rel(svc, store, "6. After commit: remove previous file, errors ignored")
```

## Decisions

### D1. Shared contract (`packages/shared/src/corgi.ts`)

- `corgiPhotoSchema = z.object({ mimeType: z.literal('image/jpeg'), contentBase64:
z.base64().max(<base64 length of MAX_FILE_BYTES>).refine(<decoded size <= MAX_FILE_BYTES>) })`,
  both derived from `MAX_FILE_BYTES`, never a literal: the `max`
  (`Math.ceil(MAX_FILE_BYTES / 3) * 4`) rejects an oversize string cheaply, and the refinement
  computes the decoded size (`length / 4 * 3` minus the `=` padding) so data even one byte over
  the limit is refused, as the spec requires; a length bound alone admits up to two bytes over
  when `MAX_FILE_BYTES` is not a multiple of 3. The accepted branch of
  `indexingJobResultSchema` gains `photo: corgiPhotoSchema.optional()`. Optional rather than
  nullable so every existing producer and fixture stays valid. Export `CorgiPhoto`.
- `class CorgiImages { static path(id: string): string }` returns `/api/v1/corgis/${id}/image`.
  It has two callers (the detail schema's check and the API's corgi service), and the console
  uses the value it is given.
- `corgiDocumentSchema = z.object({ documentId, filename, mimeType, title: nullable,
documentKind: documentKindSchema.nullable(), documentDate: z.iso.date().nullable(),
submittedAt: z.iso.datetime() })`, the same field types as `jobDocumentSchema`. Export
  `CorgiDocument`.
- `corgiDetailSchema = corgiListItemSchema.extend({ imageUrl: z.string().nullable(), documents:
z.array(corgiDocumentSchema) }).refine((d) => d.imageUrl === null || d.imageUrl ===
CorgiImages.path(d.id))`. The refinement ties the path to the corgi's own id, which is what the
  `agent-contract` scenario "Corgi image URL" asks for; nothing extends `corgiDetailSchema`, so
  the refinement costs nothing.
- `corgiListResponseSchema` and `CorgiListResponse` are deleted in the task that stops using them
  (task 2.3); `indexing-jobs.test.ts` switches to `corgiPageResponseSchema`.
- **Ownership.** `packages/shared` has no implementer. Each shared edit goes to the implementer
  whose workspace must change in the same task to stay green: the photo schema to
  `corgi-api-impl` (additive), the detail schema to `corgi-web-impl` (only web constructs a
  `CorgiDetail` today, in fixtures, the seed and a test with absolute image URLs).

### D2. Migration `V002_add_corgi_image_path.sql`

`ALTER TABLE corgis ADD COLUMN image_path text;` One statement, nullable, no default, no index.
V001 is not edited, so whether a database has been deployed does not matter: every database,
dev or deployed, applies V002 by hand. The column holds the path **relative to**
`IMAGE_STORAGE_DIR` (`<corgiId>/<documentId>.jpg`), so moving the directory or mounting it at a
different path in a container does not invalidate rows. `corgiRowSchema` gains
`image_path: z.string().nullable()` and the DAO's `COLUMNS` select it.

### D3. `CorgiService` and `CorgiDao` become classes in the house layout

Task 2.1 is that conversion and nothing else: `git mv services/corgi.service.ts
services/corgi/corgi.service.ts` (and its test), `createCorgiService` → `class
DefaultCorgiService implements CorgiService`, `createCorgiDao` → `class PgCorgiDao implements
CorgiDao`, with call sites in `transaction-runner.ts` (`daosOver`), `index.ts`, `testing.ts`,
`api.ts` and `indexing-job.service.ts` updated. Behaviour, SQL and the upsert's critical comment
are unchanged. `corgi-api-route` sanctions the move when a task touches the service; the class
conversion is justified because tasks 2.3–2.6 rewrite most of both surfaces, and new methods on a
factory would extend the drift. `DocumentDao` and `IndexingJobService` stay factories: they gain
one method or a few lines each, and converting them is out of scope.

Alternative considered: move only, keep factories. Rejected because every later API task would
add methods to `createX()` object literals, the exact pattern `corgi-architecture` forbids for
new code.

### D4. Paged, searchable corgi list

`PgCorgiDao.list({ page, pageSize, q })` returns `{ items, total }`; the service adds `page` and
`pageSize`, mirroring `DefaultJobService.list`. The route validates with `corgiListQuerySchema`
and answers 400 `Invalid query` on failure, exactly like `GET /api/v1/jobs`. SQL:

```sql
WHERE ($1::text IS NULL OR strpos(lower(name), lower($1)) > 0
                        OR strpos(lower(description), lower($1)) > 0)
ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3
```

plus a `count(*)` with the same `WHERE`. `strpos` matches a literal substring, so `%`, `_` and
`\` need no escaping at all. Alternative: `ILIKE '%' || escaped || '%' ESCAPE '\'`, rejected as
more code with an escaping rule to get wrong. `lower()` is used rather than `ILIKE` semantics;
for the search texts the console sends the two agree.

### D5. Corgi detail

`CorgiService.get(id)` returns `CorgiDetail | null`: `PgCorgiDao.get(id)` (profile plus
`imagePath`) and `DocumentDao.listForCorgi(corgiId)`:

```sql
SELECT id, filename, mime_type, title, document_kind, document_date::text AS document_date,
       submitted_at
FROM documents WHERE corgi_id = $1 ORDER BY submitted_at DESC, id DESC
```

parsed through a new row schema in `db/schemas/documents.ts`. `imageUrl` is
`CorgiImages.path(id)` when `image_path` is not null. The route validates the id with
`z.uuid()` and answers 404 `Corgi not found` for an invalid or unknown id, as `GET /jobs/:id`
does. Unpaginated by decision: a corgi is enriched by a handful of documents.

### D6. Photo storage: a new `storage/` tier member

`apps/api/src/storage/image-store.ts`:

```ts
export interface StoredImage {
  mimeType: 'image/jpeg';
  content: Buffer;
}
export interface ImageStore {
  save(corgiId: string, documentId: string, photo: CorgiPhoto): Promise<string>; // relative path
  read(path: string): Promise<StoredImage | null>; // null when the file is missing
  remove(path: string): Promise<void>; // missing file is not an error
}
export class LocalImageStore implements ImageStore {
  constructor(private readonly root: string) {}
}
```

- `storage/` holds the only code that touches the filesystem, as `dao/` holds the only SQL.
  Services call it; routes, DAOs and utils do not import it. It imports no other tier. This is an
  architecture addition, documented in task 5.2.
- `save` creates `<root>/<corgiId>/` recursively and writes `<documentId>.jpg`; the file name is
  built only from the two UUIDs the service passes, and `read`/`remove` resolve the stored path
  against the root and refuse one that escapes it. That refusal is a security invariant and gets
  a critical comment.
- `IMAGE_STORAGE_DIR` is a new API env var: `z.string().min(1).default('data/images')`, resolved
  against the process working directory (`apps/api` under `npm run dev -w`). It goes in
  `.env.example`, the `corgi-conventions` env table, and the root `.gitignore` gets
  `apps/api/data/`. Alternative: required with no default. Rejected so an existing `.env` keeps
  working.
- `infrastructure/Dockerfile` sets `ENV IMAGE_STORAGE_DIR=/data/images`, creates the directory
  owned by `node` **before** `VOLUME /data/images` (a `VOLUME` declared first would discard the
  ownership change), and keeps `USER node`.
- `ApiDeps` is unchanged: the store is a collaborator of services, wired once in `src/index.ts`
  (`new LocalImageStore(env.IMAGE_STORAGE_DIR)`). `src/testing.ts` builds it over a fresh
  `mkdtemp` directory removed in `t.after`, so route tests exercise the real class with no
  database server or network. `inertDeps.corgis` gains the new service methods.

### D7. Recording and replacing the photo

Inside `recordResult`'s existing transaction, after `upsertProfile` returns the corgi id and only
when `result.photo` is present:

1. `path = await images.save(corgi.id, job.documentId, result.photo)`.
2. `previous = await tx.corgis.replaceImagePath(corgi.id, path)` returns the old `image_path`.
   The upsert already holds the corgi's row lock until commit, so a concurrent result for the
   same corgi cannot interleave between reading and writing it (critical comment).
3. The transaction commits as today. **After** `run` resolves, if `previous` is set and differs
   from `path`, `images.remove(previous)` runs with its error swallowed: the photo is already
   replaced, and a leftover file is harmless.

Ordering rationale: writing the file before the row points at it means a committed
`image_path` always has its file. Removing the old file only after commit means a rollback never
leaves the corgi pointing at a deleted file. A rollback after step 1 leaves an orphan file named
after the document; a retry of the same indexing job overwrites it when the corgi id is the same.
A write failure throws, rolls everything back, and the API answers 500, which the agent already
records as a retryable `REASON.STORE` failure, satisfying "Indexing never claims unverified
success". `already_recorded` returns before step 1, so a repeat result writes nothing.

`run` returns `{ outcome, previous }` internally; the service's public `ResultOutcome` type is
unchanged.

### D8. Serving the photo

`GET /api/v1/corgis/:id/image`: `z.uuid()` the id, `CorgiService.image(id)` returns
`StoredImage | null` (null for an unknown corgi, no `image_path`, or a missing file), the route
answers `reply.type(mimeType).header('cache-control', 'no-cache').send(content)` or 404
`{ error: 'Image not found' }`. `no-cache` (revalidate every time) is what makes a replaced photo
visible under the unchanged URL; no ETag is added. The route's error handler is the existing
`useSafeErrorHandler`, so a filesystem error never leaks a path.

### D9. Parse call locates the photo

`parseOutputSchema` gains

```ts
photo: z.object({
  page: z.number().int(),
  box: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() })
}).nullish();
```

The numbers are deliberately unconstrained: a `min(0).max(1)` would make an out-of-range box fail
the whole parse (`REASON.PARSE`), whereas the spec says such a document is accepted with no
photo. `nullish` keeps every existing fake parse answer valid. `PARSE_PROMPT` gains one bullet:
`photo` is the photograph of the dog the document is about, choosing the one that shows it most
clearly when there are several, as `page` (1-based; 1 for an image) and `box` with `x`, `y` the
top-left corner and `w`, `h` the size, each a fraction 0–1 of the page's width or height, or null
when there is no photograph of the dog. `parseDocument` returns the location beside the parsed
document; `parsedDocumentSchema` is unchanged (the photo is not part of the stored parse).

A location is **usable** only when `page` is within the document (exactly 1 for an image),
`x >= 0`, `y >= 0`, `w > 0`, `h > 0`, `x + w <= 1`, `y + h <= 1`, and the rounded pixel
rectangle is at least 1 px each way. Anything else is no photo. Fractions are used, not pixels,
because Anthropic may downscale an image before the model sees it, so pixel coordinates from the
model would not match the file.

### D10. Cropping in the agent

`apps/agent/src/indexing/photo.ts`: `class PhotoCrops { static async cut(job:
ClaimedIndexingJob, location: PhotoLocation): Promise<CorgiPhoto | null> }`, stateless, so a
static class per `corgi-architecture` rather than an injected collaborator. It is deterministic,
offline and fast, so `processIndexingJob` tests exercise it for real with fixture bytes; it is not
tested on its own.

- PDF: `getDocument({ data: new Uint8Array(buffer), verbosity: 0 })` from
  `pdfjs-dist/legacy/build/pdf.mjs`, check `numPages`, `getPage(page)`,
  `getViewport({ scale: PHOTO_RENDER_SCALE })` (2, about 144 DPI), render into
  `createCanvas(w, h)` from `@napi-rs/canvas`, `destroy()` the document in `finally`.
- Image: `loadImage(buffer)` from `@napi-rs/canvas` (PNG, JPEG, GIF first frame, WebP).
- Both: `drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh)` onto a canvas of the crop size, then
  `encode('jpeg', PHOTO_JPEG_QUALITY)` (85).
- Text and Markdown: `null` without decoding.
- Any thrown error (corrupt file, render failure) → `null`. An encoded photo whose base64 exceeds
  the contract bound → `null`, because the later `indexingJobResultSchema` check would otherwise
  fail the whole document with `REASON.BUILD`.
- Called in `buildResult` only after extraction succeeds, so rejected documents never pay for
  rendering; the photo is spread into the accepted candidate only when not null.
- `PHOTO_RENDER_SCALE` and `PHOTO_JPEG_QUALITY` live in `constants.ts` (`as const` style as the
  file uses).
- Fixtures for tests: a PNG built in-test with `createCanvas(...).encode('png')`, and a one-page
  PDF built as a literal string (catalog, pages, one page with a filled rectangle, xref) by a
  helper in `src/indexing/testing.ts`. No binary fixture files are committed.

Parse, classify and extract keep `NOSTREAM_TAG`; no new model call is added, so the streaming test
already guards the "Photo location stays out of the reply" scenario.

### D11. HTTP data sources in the console

`modules/jobs/api/http-jobs-api.ts` (`HttpJobsApi implements JobsApi`) and
`modules/corgis/api/http-corgis-api.ts` (`HttpCorgisApi implements CorgisApi`), each
`constructor(private readonly fetch: typeof globalThis.fetch)`. Their shared request-and-parse
step is one helper class in `src/lib/` (two callers, so it earns its place; `lib/` imports no
module):

- URL: `/api/v1/jobs` or `/api/v1/corgis` plus `URLSearchParams` built from the query, omitting
  `undefined` values (a blank `q` is never sent because the corgis page already clears it, and
  the API would answer 400).
- `get` on 404 returns `null`. Any other non-2xx, a network error, or a body that fails the shared
  schema throws an `Error` whose message carries only the status; the pages already show a fixed
  message, so the API's `{ error }` text never reaches the UI.
- `signal` is passed to `fetch` so `useAsync`'s abort cancels the request.
- `create`: validate `{ name, notes, hints }` with `jobSubmissionMetadataSchema` (as the mock
  does), build `FormData` with a `metadata` part (`JSON.stringify` of the parsed metadata) and one
  `file` part per file in order, `POST`, expect 201, parse `jobSubmissionResponseSchema`. No
  `Content-Type` header is set, so the browser writes the multipart boundary.
- `main.tsx` passes `window.fetch.bind(window)`: an unbound `fetch` stored on an object and
  called as a method throws "Illegal invocation" in browsers (critical comment).

Tests render pages through `renderApp` with `new HttpJobsApi(fakeFetch)` where `fakeFetch`
returns `Response` objects and records requests, covering URL and query, 404 → not found, 500 →
failure without the error text, malformed body → failure, and the multipart parts of a creation.

### D12. What happens to the mocks and seeds

`MockJobsApi` and `MockCorgisApi` stay: they are the in-memory doubles behind `renderApp` and
two dozen tests, and replacing them is not this change. `corgis-seed.ts` is used only by
`main.tsx`, so it is deleted with the swap. `jobs-seed.ts` is used by `main.tsx` and by one test,
`jobs-page.test.tsx` › "the list shows the bundled sample data with no network request", which
asserts the removed "Mock data source" requirement; that test is deleted (its behaviour is
removed, so no other test needs to cover it), which orphans `jobs-seed.ts`, so it is deleted too.
`JobStatusRules` stays (the mock uses it). The `latencyMs` constructor parameter stays because
tests pass 0. `corgi-architecture` › Web is updated to say the mocks are test doubles (task 4.4).
The other tests that exercise the mock's own behaviour (for example "MockJobsApi derives ... from
the documents") are left alone; whether to keep testing a test double is a follow-up, not this
change.

### D13. Documents on the corgi detail page

A `CorgiDocumentsTable` component in `modules/corgis/components/` renders `corgi.documents` in
the order given: filename, title, kind, date, submitted, with `—` for a null title, kind or date
(the marker the page already uses), and "No documents." when the list is empty. It lives in the
corgis module and does not import the jobs module's documents table (modules never import each
other).

### D14. Sequencing

1. Shared, additive photo schema (api-impl), then the detail contract with web fixtures
   (web-impl).
2. API: class conversion, V002, list, storage + recording, image route, detail, Dockerfile.
3. Agent: dependencies, then parse location + cropping.
4. Web: HTTP clients, the swap in `main.tsx`, the documents table.
5. Docs.

Groups 2, 3 and 4 depend only on group 1 and can run in parallel; within a group tasks are
sequential because they touch the same files.

## Third-party API findings (verified)

Context7's `pdfjs-dist` docs describe the old CommonJS layout (`require("canvas")`). The current
package was installed into a scratch directory and its shipped sources and type definitions were
read; the code was **not executed** (running it was not permitted), so the render path is
verified statically and the first agent task's tests are its first run.

- `pdfjs-dist` **6.5.438** (Apache-2.0), `engines.node >=22.13.0 || >=24` (repo is on Node 26).
  The Node entry is `pdfjs-dist/legacy/build/pdf.mjs`. Under Node, `PDFWorker` disables the real
  worker and runs a fake (main-thread) worker, defaulting `workerSrc` to `./pdf.worker.mjs` beside
  the module; nothing needs configuring and no `Worker` thread is started.
- `pdfjs-dist` lists `@napi-rs/canvas ^1.0.13` as an **optional** dependency and loads it with
  `createRequire(import.meta.url)` for its `NodeCanvasFactory` and to polyfill `DOMMatrix` and
  `Path2D`. The agent imports `@napi-rs/canvas` itself, so it must be a declared dependency of
  `apps/agent` (per `corgi-conventions`), not relied on through pdfjs.
- `RenderParameters` in v6: `canvas: HTMLCanvasElement | null` is the preferred input,
  `canvasContext` is "for backwards compatibility". The `@napi-rs/canvas` `Canvas` type is not an
  `HTMLCanvasElement`, so the call needs a type cast; that cast is a library quirk and gets one
  critical comment.
- `getDocument` accepts `{ data: Uint8Array, verbosity }`; `verbosity: 0` (errors only) keeps
  pdfjs's `warn()` output (for example about non-embedded standard fonts, which do not matter for
  cropping photos) out of the agent log. Node defaults `disableFontFace` to true.
- `@napi-rs/canvas` **1.2.1** (MIT): prebuilt Skia binaries per platform as optional dependencies
  (`-darwin-arm64`, `-linux-x64-gnu`, `-linux-x64-musl`, ...), no system libraries and no install
  script (it installed with `--ignore-scripts`). `loadImage(source)` decodes PNG, JPEG, GIF,
  WebP, AVIF and SVG. It also accepts a **string**, which it treats as a URL or file path and may
  fetch, so it must only ever be given a `Buffer` (security invariant, critical comment).
  `drawImage` has the 9-argument source-rectangle overload; `encode('jpeg', quality)` returns a
  `Promise<Buffer>`, quality 0–100 (default 92).
- `zod` 4.6.7 exports `z.base64()`.

## Risks / Trade-offs

- [npm records platform-specific optional dependencies unreliably when the lockfile is produced
  on another OS, so CI on Linux could miss `@napi-rs/canvas-linux-x64-gnu`] → task 3.1's
  verification greps `package-lock.json` for that entry, and CI's `npm ci` plus the agent tests
  would fail loudly rather than silently.
- [Rendering a PDF page runs on the agent's event loop (fake worker), briefly delaying
  conversation runs while a page renders] → one page at scale 2 per accepted document, only after
  extraction; acceptable at current volume.
- [The model's box may be imprecise or pick the wrong dog] → accepted by decision: the model
  decides, code only crops. A later document replaces a poor photo.
- [JPEG EXIF orientation: the model may see a rotated photo differently from how Skia decodes it,
  misplacing the crop] → not handled; noted for a follow-up if seen in practice.
- [Orphan files after a rollback, or when removing the old photo fails] → harmless and bounded by
  retries; no cleanup job in this change.
- [The API container's directory is not writable or not persistent] → Dockerfile creates it
  owned by `node` and declares a volume; a write failure fails the result, which the agent
  retries, rather than claiming success.
- [`GET /api/v1/corgis` changes shape (**BREAKING**)] → verified no consumer: the agent's store
  does not call it and the web used the mock.
- [Console with the API down shows only failure messages, where the mock showed sample data] →
  intended by the `web-console` delta; README documents running the API with the web app.
- [Web tests depend on jsdom's `FormData`/`File` alongside Node's `Response`] → the fake fetch
  inspects the `FormData` it is given rather than serialising it.
- [The cropping code is verified only statically before implementation] → task 3.2's tests run
  both the PDF and image paths for real.

## Migration Plan

1. Apply `apps/api/migrations/V002_add_corgi_image_path.sql` by hand to each `corgi_api`
   database: `psql "$DATABASE_URL" -f apps/api/migrations/V002_add_corgi_image_path.sql`.
2. Set `IMAGE_STORAGE_DIR` where the default does not suit (the Docker image sets
   `/data/images`) and mount a persistent volume there.
3. Deploy API and agent together or API first: the API accepts results with and without `photo`;
   an old agent simply never sends one.
4. Rollback: the column is nullable and ignored by older code; stored files can be left in place.
   No back-fill of photos for existing corgis (out of scope).
