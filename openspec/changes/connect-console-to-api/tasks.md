# Tasks

Every verification runs from the repository root with no credentials, database server or
network. Only task 3.1's `npm install` needs the network; its verification does not.

Baseline: commit `2508d4e` with a clean working tree; `npm run check` exited 0 (agent `ℹ tests
117`, api `ℹ tests 93`, web `Tests  108 passed (108)`). The scripts under
`openspec/changes/connect-console-to-api/checks/` are part of this change; they take an optional
path to a shared `index.ts` and default to `packages/shared/src/index.ts`. Each was dry-run before
handover: against the current tree it fails only because the code it checks does not exist yet,
and against a scratch implementation of design D1 it passes. Greps for removed names list only
names no later task brings back, so every verification still passes after the tasks that follow
it.

Each task leaves `npm run check` green; run it after every task in addition to the listed
verification. D1–D14 are in `design.md`. Groups 2, 3 and 4 depend only on group 1 and may run in
parallel (D14); tasks inside a group are sequential. Required test titles are quoted so the
verification can find them; the test bodies are the implementer's.

## 1. Shared contract

- [x] 1.1 **[corgi-api-impl]** In `packages/shared/src/corgi.ts` add `corgiPhotoSchema`
      (`mimeType: z.literal('image/jpeg')`, `contentBase64: z.base64()` with a `max` derived from
      `MAX_FILE_BYTES` as `Math.ceil(MAX_FILE_BYTES / 3) * 4`, refined so the decoded size is at
      most `MAX_FILE_BYTES`) and type `CorgiPhoto`, defined
      before `indexingJobResultSchema`, and give its accepted branch
      `photo: corgiPhotoSchema.optional()` (D1). Export both from `src/index.ts`. No other
      workspace changes; no test file. Verify:

  ```bash
  npm run typecheck -w @corgi-ai/shared && npm run lint -w @corgi-ai/shared \
    && npx prettier --check packages/shared \
    && node --import tsx openspec/changes/connect-console-to-api/checks/shared-photo.ts \
    && npm run typecheck -w @corgi-ai/api && npm run typecheck -w @corgi-ai/agent \
    && npm run typecheck -w @corgi-ai/web \
    && npm test -w @corgi-ai/api && npm test -w @corgi-ai/agent
  ```

- [x] 1.2 **[corgi-web-impl]** In `packages/shared/src/corgi.ts` add `class CorgiImages`
      (static `path(id)` → `/api/v1/corgis/${id}/image`), `corgiDocumentSchema` and type
      `CorgiDocument`, and redefine `corgiDetailSchema` as `corgiListItemSchema` extended with
      `imageUrl: z.string().nullable()` and `documents: z.array(corgiDocumentSchema)`, refined
      so a non-null `imageUrl` equals `CorgiImages.path(id)` (D1); export the new names from `src/index.ts`. In
      the same task keep `apps/web` green: `documents: []` in `makeCorgi`
      (`modules/corgis/test-fixtures.ts`) and in every corgi of `modules/corgis/api/corgis-seed.ts`,
      and replace the absolute image URLs in `modules/corgis/pages/corgi-detail-page.test.tsx`
      with `CorgiImages.path(<that corgi's id>)`. No page changes. Verify:

  ```bash
  npm run typecheck -w @corgi-ai/shared && npm run lint -w @corgi-ai/shared \
    && npx prettier --check packages/shared apps/web/src \
    && node --import tsx openspec/changes/connect-console-to-api/checks/shared-photo.ts \
    && node --import tsx openspec/changes/connect-console-to-api/checks/shared-corgi-detail.ts \
    && ! grep -rn "images.example.com" apps/web/src \
    && npm run typecheck -w @corgi-ai/web && npm run lint -w @corgi-ai/web \
    && npm test -w @corgi-ai/web \
    && npm run typecheck -w @corgi-ai/api && npm run typecheck -w @corgi-ai/agent
  ```

## 2. API: corgis, photo storage and the image route

- [x] 2.1 **[corgi-api-impl]** Convert and move without behaviour change (D3): `git mv` the file
      `src/services/corgi.service.ts` to `src/services/corgi/corgi.service.ts`, and its test;
      `createCorgiService` → `class DefaultCorgiService implements CorgiService` (constructor
      `(corgis: CorgiDao)`); `createCorgiDao` → `class PgCorgiDao implements CorgiDao`
      (constructor `(db: Queryable)`), keeping its SQL and its one critical comment. Update
      `src/dao/transaction-runner.ts` (`daosOver`), `src/index.ts`, `src/testing.ts`, `src/api.ts`
      and `src/services/indexing-job/indexing-job.service.ts` imports and call sites, and the
      existing tests' construction only. Verify:

  ```bash
  test -f apps/api/src/services/corgi/corgi.service.ts \
    && test -f apps/api/src/services/corgi/corgi.service.test.ts \
    && test ! -e apps/api/src/services/corgi.service.ts \
    && test ! -e apps/api/src/services/corgi.service.test.ts \
    && grep -q "class DefaultCorgiService implements CorgiService" apps/api/src/services/corgi/corgi.service.ts \
    && grep -q "class PgCorgiDao implements CorgiDao" apps/api/src/dao/corgi.dao.ts \
    && ! grep -rnwE "createCorgiService|createCorgiDao" apps/api/src \
    && npm run typecheck -w @corgi-ai/api && npm run lint -w @corgi-ai/api \
    && npm test -w @corgi-ai/api && npx prettier --check apps/api
  ```

- [x] 2.2 **[corgi-api-impl]** Database first (D2): add
      `apps/api/migrations/V002_add_corgi_image_path.sql` containing exactly
      `ALTER TABLE corgis ADD COLUMN image_path text;`, add `image_path: z.string().nullable()` to
      `corgiRowSchema` (`src/db/schemas/corgis.ts`) and `image_path` to `PgCorgiDao`'s selected
      columns. V001 is not edited. In `README.md` › Database, after the V001 command, add the
      `psql ... -f apps/api/migrations/V002_add_corgi_image_path.sql` line, keeping "apply only
      that file" for an existing database. Verify:

  ```bash
  test "$(ls apps/api/migrations)" = "$(printf 'V001_initial_schema.sql\nV002_add_corgi_image_path.sql')" \
    && grep -qx "ALTER TABLE corgis ADD COLUMN image_path text;" apps/api/migrations/V002_add_corgi_image_path.sql \
    && git diff --quiet 2508d4e -- apps/api/migrations/V001_initial_schema.sql \
    && grep -q "image_path: z.string().nullable()" apps/api/src/db/schemas/corgis.ts \
    && grep -q "migrations/V002_add_corgi_image_path.sql" README.md \
    && npm run typecheck -w @corgi-ai/api && npm run lint -w @corgi-ai/api \
    && npm test -w @corgi-ai/api && npx prettier --check apps/api README.md
  ```

- [x] 2.3 **[corgi-api-impl]** Paged, searchable list (D4): `PgCorgiDao.list(query)` →
      `{ items, total }` with the `strpos(lower(...))` filter and
      `ORDER BY created_at DESC, id DESC`; `CorgiService.list(query)` → `CorgiPageResponse`; `GET /api/v1/corgis` validates with
      `corgiListQuerySchema` and answers 400 `Invalid query` on failure. Delete
      `corgiListResponseSchema` and `CorgiListResponse` from `packages/shared` (and its index),
      which this orphans; switch `routes/indexing-jobs.test.ts` to `corgiPageResponseSchema`.
      Update the DAO, service and route tests; the route tests include
      `'GET /api/v1/corgis lists newest first with id as the tie-break'`,
      `'GET /api/v1/corgis pages with a total'`,
      `'GET /api/v1/corgis searches name and description case-insensitively'`,
      `'GET /api/v1/corgis matches % and _ literally'` and
      `'GET /api/v1/corgis returns 400 for an invalid query'` (timestamps set explicitly, per
      `corgi-testing`). Update the `GET /api/v1/corgis` row of the `README.md` API table to name
      `page`, `pageSize` and `q`. Verify:

  ```bash
  ! grep -rnwE "corgiListResponseSchema|CorgiListResponse" packages/shared/src apps/api/src apps/agent/src apps/web/src \
    && grep -q "corgiListQuerySchema" apps/api/src/routes/corgis.ts \
    && grep -q "ORDER BY created_at DESC, id DESC" apps/api/src/dao/corgi.dao.ts \
    && grep -q "strpos" apps/api/src/dao/corgi.dao.ts \
    && ( for t in 'lists newest first with id as the tie-break' 'pages with a total' \
         'searches name and description case-insensitively' 'matches % and _ literally' \
         'returns 400 for an invalid query'; do
         grep -qF "GET /api/v1/corgis $t" apps/api/src/routes/corgis.test.ts || exit 1; done ) \
    && grep -E '^\| GET +\| `/api/v1/corgis` ' README.md | grep -q '`q`' \
    && npm run typecheck -w @corgi-ai/shared && npm run lint -w @corgi-ai/shared \
    && npm run typecheck -w @corgi-ai/api && npm run lint -w @corgi-ai/api \
    && npm test -w @corgi-ai/api && npm run typecheck -w @corgi-ai/agent \
    && npm run typecheck -w @corgi-ai/web \
    && npx prettier --check apps/api packages/shared README.md
  ```

- [x] 2.4 **[corgi-api-impl]** Store the accepted photo (D6, D7). Add `IMAGE_STORAGE_DIR`
      (`z.string().min(1).default('data/images')`) to `src/env.schema.ts` and, with a one-line
      comment, to `apps/api/.env.example`; add `apps/api/data/` to the root `.gitignore`. Add
      `src/storage/image-store.ts` (`ImageStore`, `StoredImage`, `class LocalImageStore`) with the
      path-escape refusal as a critical comment. Add `PgCorgiDao.replaceImagePath(corgiId, path)`
      returning the previous path. Give `createIndexingJobService` an `images: ImageStore` dep and
      implement D7 in `recordResult` (save inside the transaction after the upsert, replace the
      path, remove the previous file after commit with its error swallowed; the row-lock reason
      as a critical comment). Wire `new LocalImageStore(env.IMAGE_STORAGE_DIR)` in
      `src/index.ts`; in `src/testing.ts` build it over a `mkdtemp` directory removed in
      `t.after`. In `apps/api/eslint.config.ts` add `@/storage/*` and `**/storage/*` to the
      routes' and utils' restricted patterns. Tests: `corgi.dao.test.ts` covers
      `replaceImagePath`; `indexing-job.service.test.ts` (fake `ImageStore`) includes
      `'recordResult saves the photo and points the corgi at it'`,
      `'recordResult removes the previous photo only after commit'`,
      `'recordResult keeps the photo when the result has none'`,
      `'recordResult writes no photo for an already recorded job'` and
      `'recordResult rolls back when the photo cannot be saved'`. Verify:

  ```bash
  test -f apps/api/src/storage/image-store.ts \
    && grep -q "class LocalImageStore implements ImageStore" apps/api/src/storage/image-store.ts \
    && grep -q "IMAGE_STORAGE_DIR" apps/api/src/env.schema.ts \
    && grep -q "^IMAGE_STORAGE_DIR=" apps/api/.env.example \
    && grep -qx "apps/api/data/" .gitignore \
    && grep -q "@/storage/\*" apps/api/eslint.config.ts \
    && ! grep -rnE --exclude='*.test.ts' "from '(node:)?fs" apps/api/src/services apps/api/src/routes apps/api/src/dao apps/api/src/utils \
    && ! grep -rn --exclude='*.test.ts' "storage/" apps/api/src/routes apps/api/src/dao apps/api/src/utils \
    && ( for t in 'saves the photo and points the corgi at it' 'removes the previous photo only after commit' \
         'keeps the photo when the result has none' 'writes no photo for an already recorded job' \
         'rolls back when the photo cannot be saved'; do
         grep -qF "recordResult $t" apps/api/src/services/indexing-job/indexing-job.service.test.ts || exit 1; done ) \
    && grep -q "replaceImagePath" apps/api/src/dao/corgi.dao.test.ts \
    && npm run typecheck -w @corgi-ai/api && npm run lint -w @corgi-ai/api \
    && npm test -w @corgi-ai/api && npx prettier --check apps/api
  ```

- [x] 2.5 **[corgi-api-impl]** Serve the photo (D8): `CorgiService.image(id)` →
      `StoredImage | null` (the service gains the `ImageStore` constructor parameter);
      `GET /api/v1/corgis/:id/image` validates the id with `z.uuid()`, answers the bytes with the
      stored content type and `cache-control: no-cache`, or 404 `{ error }`. `inertDeps.corgis`
      gains `image`. Route tests drive a real result through
      `POST /api/v1/indexing-jobs/:id/result` and include
      `'GET /api/v1/corgis/:id/image serves the photo of an accepted result'`,
      `'GET /api/v1/corgis/:id/image serves the newer photo after a second accepted result'`,
      `'GET /api/v1/corgis/:id/image keeps the photo when a later result has none'`,
      `'GET /api/v1/corgis/:id/image returns 404 for a corgi without a photo'` and
      `'GET /api/v1/corgis/:id/image returns 404 for an unknown or invalid id'`, asserting the
      404 body leaks no filesystem path. Add the route's row to the `README.md` API table.
      Verify:

  ```bash
  grep -q "/:id/image" apps/api/src/routes/corgis.ts \
    && grep -qi "no-cache" apps/api/src/routes/corgis.ts \
    && ( for t in 'serves the photo of an accepted result' 'serves the newer photo after a second accepted result' \
         'keeps the photo when a later result has none' 'returns 404 for a corgi without a photo' \
         'returns 404 for an unknown or invalid id'; do
         grep -qF "GET /api/v1/corgis/:id/image $t" apps/api/src/routes/corgis.test.ts || exit 1; done ) \
    && grep -qE '^\| GET +\| `/api/v1/corgis/:id/image`' README.md \
    && npm run typecheck -w @corgi-ai/api && npm run lint -w @corgi-ai/api \
    && npm test -w @corgi-ai/api && npx prettier --check apps/api README.md
  ```

- [x] 2.6 **[corgi-api-impl]** Corgi detail (D5): `DocumentDao.listForCorgi(corgiId)` with a new
      row schema in `src/db/schemas/documents.ts`; `PgCorgiDao.get(id)`; `CorgiService.get(id)` →
      `CorgiDetail | null` with `imageUrl` from `CorgiImages.path` (the service gains the
      `DocumentDao` constructor parameter); `GET /api/v1/corgis/:id` with `z.uuid()` and 404
      `Corgi not found`. `inertDeps.corgis` gains `get`. Route tests include
      `'GET /api/v1/corgis/:id returns the profile with its accepted documents newest first'`,
      `'GET /api/v1/corgis/:id leaves out rejected and failed documents'`,
      `'GET /api/v1/corgis/:id gives the image path only when the corgi has a photo'` and
      `'GET /api/v1/corgis/:id returns 404 for an unknown or invalid id'`; the response is parsed
      through `corgiDetailSchema`. Add the route's row to the `README.md` API table. Verify:

  ```bash
  grep -q "listForCorgi" apps/api/src/dao/document.dao.ts \
    && grep -q "ORDER BY submitted_at DESC, id DESC" apps/api/src/dao/document.dao.ts \
    && grep -q "CorgiImages.path" apps/api/src/services/corgi/corgi.service.ts \
    && ( for t in 'returns the profile with its accepted documents newest first' \
         'leaves out rejected and failed documents' 'gives the image path only when the corgi has a photo' \
         'returns 404 for an unknown or invalid id'; do
         grep -qF "GET /api/v1/corgis/:id $t" apps/api/src/routes/corgis.test.ts || exit 1; done ) \
    && grep -q "corgiDetailSchema" apps/api/src/routes/corgis.test.ts \
    && grep -qE '^\| GET +\| `/api/v1/corgis/:id` ' README.md \
    && npm run typecheck -w @corgi-ai/api && npm run lint -w @corgi-ai/api \
    && npm test -w @corgi-ai/api && npx prettier --check apps/api README.md
  ```

- [x] 2.7 **[corgi-api-impl]** Docker image (D6): in `infrastructure/Dockerfile` add
      `ENV IMAGE_STORAGE_DIR=/data/images` and
      `RUN mkdir -p /data/images && chown node:node /data/images` before `USER node`, and `VOLUME ["/data/images"]` after that `RUN`. In
      `README.md` › Docker, show the run command with `-v corgi-images:/data/images`. Verify:

  ```bash
  F=infrastructure/Dockerfile \
    && grep -qx "ENV IMAGE_STORAGE_DIR=/data/images" "$F" \
    && m=$(grep -n "^RUN mkdir -p /data/images && chown node:node /data/images$" "$F" | cut -d: -f1) \
    && v=$(grep -n '^VOLUME \["/data/images"\]$' "$F" | cut -d: -f1) \
    && u=$(grep -n "^USER node$" "$F" | cut -d: -f1) \
    && test -n "$m" && test -n "$v" && test -n "$u" && test "$m" -lt "$v" && test "$m" -lt "$u" \
    && grep -q "corgi-images:/data/images" README.md && npx prettier --check README.md
  ```

- [x] 2.8 **[documentation]** API docs for this group. `corgi-architecture`: add `storage/` to
      the API tier table and repo layout (filesystem access only there, behind an interface,
      called by services, importing no tier; the database stores paths relative to the configured
      root), add a checklist item for it, list `V002` beside `V001` in the layout, drop the known
      drift line about `services/corgi.service.ts`, and revise "Most API DAOs and services ...
      are `createX()` factories" to name only what is still factory-based (`document` and
      `indexing-job` DAOs, the indexing-job service, the `TransactionRunner`, utils).
      `corgi-api-route`: rewrite the section 1–4 examples from `corgiListResponseSchema` to the
      paged corgi list and import `CorgiService` from `@/services/corgi/corgi.service.ts`; drop
      "The existing flat `*.service.ts` files predate this ..." (none remain); add one line to
      "Storing files" for photos (`storage/`, path column, write before commit, remove after).
      `corgi-conventions`: `IMAGE_STORAGE_DIR` in the api env row. `corgi-testing`: route tests
      get a temp-directory image store from `buildTestApp`; a storage class is covered through
      its service and routes. `AGENTS.md` › Invariants: "only DAOs touch the database" gains
      "and only `storage/` touches the filesystem". `README.md` › Configuration: an
      `IMAGE_STORAGE_DIR` row. Per `corgi-conventions`, skill text states patterns only, not this
      change's identifiers or history. Verify:

  ```bash
  ! grep -rn -i -e "corgiListResponse" -e "services/corgi.service.ts" -e "createCorgiService" \
      -e "createCorgiDao" -e "files predate this; move one" -e "Most API DAOs and services" \
      AGENTS.md README.md .agents/skills/corgi-* .claude/agents openspec/config.yaml \
    && grep -q "storage/" .agents/skills/corgi-architecture/SKILL.md \
    && grep -q "V002" .agents/skills/corgi-architecture/SKILL.md \
    && grep -q "storage/" AGENTS.md \
    && grep -q "IMAGE_STORAGE_DIR" .agents/skills/corgi-conventions/SKILL.md \
    && grep -qE '^\| `apps/api/.env` +\| `IMAGE_STORAGE_DIR`' README.md \
    && grep -q "@/services/corgi/corgi.service.ts" .agents/skills/corgi-api-route/SKILL.md \
    && npx prettier --check AGENTS.md README.md .agents/skills
  ```

## 3. Agent: locate and cut the photo

- [x] 3.1 **[corgi-agent-impl]** Add the dependencies (needs network):
      `npm install pdfjs-dist@^6.5.438 @napi-rs/canvas@^1.2.1 -w @corgi-ai/agent`. No code.
      Verify:

  ```bash
  node -e "const d=require('./apps/agent/package.json').dependencies; process.exit(d['pdfjs-dist'] && d['@napi-rs/canvas'] ? 0 : 1)" \
    && node -e "const r=require('./package.json'); const all={...r.dependencies,...r.devDependencies}; process.exit(all['pdfjs-dist'] || all['@napi-rs/canvas'] ? 1 : 0)" \
    && node -e "for (const w of ['apps/api','apps/web','packages/shared']) { const p=require('./'+w+'/package.json'); const all={...p.dependencies,...p.devDependencies}; if (all['pdfjs-dist'] || all['@napi-rs/canvas']) process.exit(1) }" \
    && grep -q '"node_modules/@napi-rs/canvas-linux-x64-gnu"' package-lock.json \
    && npm run typecheck -w @corgi-ai/agent && npm test -w @corgi-ai/agent
  ```

- [x] 3.2 **[corgi-agent-impl]** Parse locates, code cuts (D9, D10). Extend `parseOutputSchema`
      with the unconstrained, `nullish` `photo` and `PARSE_PROMPT` with its bullet; add
      `PHOTO_RENDER_SCALE` and `PHOTO_JPEG_QUALITY` to `src/constants.ts`; add
      `src/indexing/photo.ts` (`class PhotoCrops`, static `cut`) with critical comments for the
      pdfjs canvas type cast and for passing `loadImage` only a `Buffer`; call it in
      `buildResult` after extraction and spread a non-null photo into the accepted candidate.
      Add a one-page PDF builder to `src/indexing/testing.ts`; build PNG fixtures in-test with
      `@napi-rs/canvas`. `process-job.test.ts` includes
      `'an accepted PDF carries the photo cut from the page the model names'`,
      `'an accepted image carries the photo cut from the box the model gives'`,
      `'a box outside the page leaves the result without a photo'`,
      `'a page the document does not have leaves the result without a photo'`,
      `'a text document carries no photo'`, `'a rejected document is not cropped'` and
      `'an undecodable image is accepted without a photo'`; the first two decode the photo and
      check its size and a pixel's colour. Verify:

  ```bash
  test -f apps/agent/src/indexing/photo.ts \
    && grep -q "class PhotoCrops" apps/agent/src/indexing/photo.ts \
    && grep -q "pdfjs-dist/legacy/build/pdf.mjs" apps/agent/src/indexing/photo.ts \
    && grep -q "photo" apps/agent/src/prompts/indexing.ts \
    && grep -qE "PHOTO_RENDER_SCALE|PHOTO_JPEG_QUALITY" apps/agent/src/constants.ts \
    && ( for t in 'an accepted PDF carries the photo cut from the page the model names' \
         'an accepted image carries the photo cut from the box the model gives' \
         'a box outside the page leaves the result without a photo' \
         'a page the document does not have leaves the result without a photo' \
         'a text document carries no photo' 'a rejected document is not cropped' \
         'an undecodable image is accepted without a photo'; do
         grep -qF "$t" apps/agent/src/indexing/process-job.test.ts || exit 1; done ) \
    && ! grep -rnE "pdfjs-dist|@napi-rs/canvas" apps/api/src apps/web/src packages/shared/src \
    && npm run typecheck -w @corgi-ai/agent && npm run lint -w @corgi-ai/agent \
    && npm test -w @corgi-ai/agent && npx prettier --check apps/agent
  ```

- [x] 3.3 **[documentation]** Agent docs for this group. `corgi-agent-graph` › Parse step: the
      parse answer also locates a photo (page and fractional box) and the pipeline only crops,
      after extraction, through a stateless helper; an unusable location or a crop failure means
      no photo, never a failed job; the PDF renderer and canvas library and the "Buffer only"
      rule, in a line or two. `corgi-architecture` › Agent: one line that the model decides
      content and code only transforms pixels. Patterns only, no identifiers from this change
      beyond library names. Verify:

  ```bash
  grep -qi "photo" .agents/skills/corgi-agent-graph/SKILL.md \
    && grep -q "pdfjs-dist" .agents/skills/corgi-agent-graph/SKILL.md \
    && grep -qiE "photo|crop" .agents/skills/corgi-architecture/SKILL.md \
    && npx prettier --check .agents/skills
  ```

## 4. Web: HTTP data sources and the documents list

- [x] 4.1 **[corgi-web-impl]** Jobs over HTTP (D11): add the shared request-and-parse helper class
      in `src/lib/` and `src/modules/jobs/api/http-jobs-api.ts` (class
      `HttpJobsApi implements JobsApi`, constructor `(fetch: typeof globalThis.fetch)`). Not wired into `main.tsx` yet.
      Add `src/modules/jobs/pages/jobs-http.test.tsx` rendering through `renderApp` with
      `new HttpJobsApi(fakeFetch)`, including
      `'the jobs list requests page, page size and status from the API'`,
      `'the jobs list omits a status that is not set'`,
      `'a job the API does not find shows not found'`,
      `'an API error shows the failure message without its text'`,
      `'a response outside the contract shows the failure message'` and
      `'creating a job posts the metadata and the files in order'`. Verify:

  ```bash
  test -f apps/web/src/modules/jobs/api/http-jobs-api.ts \
    && grep -q "class HttpJobsApi implements JobsApi" apps/web/src/modules/jobs/api/http-jobs-api.ts \
    && ( for t in 'the jobs list requests page, page size and status from the API' \
         'the jobs list omits a status that is not set' 'a job the API does not find shows not found' \
         'an API error shows the failure message without its text' \
         'a response outside the contract shows the failure message' \
         'creating a job posts the metadata and the files in order'; do
         grep -qF "$t" apps/web/src/modules/jobs/pages/jobs-http.test.tsx || exit 1; done ) \
    && ! grep -rn "@/modules/" apps/web/src/lib \
    && npm run typecheck -w @corgi-ai/web && npm run lint -w @corgi-ai/web \
    && npm test -w @corgi-ai/web && npx prettier --check apps/web/src
  ```

- [x] 4.2 **[corgi-web-impl]** Corgis over HTTP (D11): `src/modules/corgis/api/http-corgis-api.ts`
      (`HttpCorgisApi implements CorgisApi`) over the same helper. Add
      `src/modules/corgis/pages/corgis-http.test.tsx` including
      `'the corgis list requests page, page size and search text from the API'`,
      `'the corgis list omits search text that is not set'`,
      `'a corgi the API does not find shows not found'`,
      `'an API error shows the failure message without its text'` and
      `'the corgi detail shows the photo from the path the API gives'`. Verify:

  ```bash
  test -f apps/web/src/modules/corgis/api/http-corgis-api.ts \
    && grep -q "class HttpCorgisApi implements CorgisApi" apps/web/src/modules/corgis/api/http-corgis-api.ts \
    && ( for t in 'the corgis list requests page, page size and search text from the API' \
         'the corgis list omits search text that is not set' 'a corgi the API does not find shows not found' \
         'an API error shows the failure message without its text' \
         'the corgi detail shows the photo from the path the API gives'; do
         grep -qF "$t" apps/web/src/modules/corgis/pages/corgis-http.test.tsx || exit 1; done ) \
    && npm run typecheck -w @corgi-ai/web && npm run lint -w @corgi-ai/web \
    && npm test -w @corgi-ai/web && npx prettier --check apps/web/src
  ```

- [x] 4.3 **[corgi-web-impl]** Swap the data source (D11, D12): `src/main.tsx` constructs
      `new HttpJobsApi(window.fetch.bind(window))` and `new HttpCorgisApi(window.fetch.bind(window))`
      with the "Illegal invocation" reason as a critical comment. Delete the test
      `'the list shows the bundled sample data with no network request'` from
      `jobs-page.test.tsx`, then `src/modules/jobs/api/jobs-seed.ts` and
      `src/modules/corgis/api/corgis-seed.ts`, which that orphans. The mock classes stay.
      Verify:

  ```bash
  grep -q "new HttpJobsApi(window.fetch.bind(window))" apps/web/src/main.tsx \
    && grep -q "new HttpCorgisApi(window.fetch.bind(window))" apps/web/src/main.tsx \
    && ! grep -nE "Mock(Jobs|Corgis)Api|Seed" apps/web/src/main.tsx \
    && test ! -e apps/web/src/modules/jobs/api/jobs-seed.ts \
    && test ! -e apps/web/src/modules/corgis/api/corgis-seed.ts \
    && ! grep -rnE "jobsSeed|corgisSeed|jobs-seed|corgis-seed" apps/web/src \
    && test -f apps/web/src/modules/jobs/api/mock-jobs-api.ts \
    && test -f apps/web/src/modules/corgis/api/mock-corgis-api.ts \
    && npm run typecheck -w @corgi-ai/web && npm run lint -w @corgi-ai/web \
    && npm test -w @corgi-ai/web && npm run build -w @corgi-ai/web \
    && npx prettier --check apps/web/src
  ```

- [x] 4.4 **[corgi-web-impl]** Documents on the corgi detail page (D13):
      `src/modules/corgis/components/corgi-documents-table.tsx`, rendered by
      `corgi-detail-page.tsx` below the profile card. Tests in `corgi-detail-page.test.tsx`
      include `'lists the documents in the order given with their details'`,
      `'shows empty markers for a document without title, kind or date'` and
      `'states that there are no documents'`. Verify:

  ```bash
  test -f apps/web/src/modules/corgis/components/corgi-documents-table.tsx \
    && grep -q "CorgiDocumentsTable" apps/web/src/modules/corgis/pages/corgi-detail-page.tsx \
    && ! grep -n "@/modules/jobs" apps/web/src/modules/corgis/components/corgi-documents-table.tsx \
    && ( for t in 'lists the documents in the order given with their details' \
         'shows empty markers for a document without title, kind or date' 'states that there are no documents'; do
         grep -qF "$t" apps/web/src/modules/corgis/pages/corgi-detail-page.test.tsx || exit 1; done ) \
    && npm run typecheck -w @corgi-ai/web && npm run lint -w @corgi-ai/web \
    && npm test -w @corgi-ai/web && npx prettier --check apps/web/src
  ```

- [x] 4.5 **[documentation]** Status and web docs. `AGENTS.md` › Project: replace "(all console
      data is mocked until an HTTP client is wired in)" with the console reading and creating
      through the API, and add the corgi photo cut from documents to what is built.
      `README.md` › Status mirrors it (replace "reading mock data until an HTTP client is wired
      in"); › Install and run: the console needs the API running to show data.
      `corgi-architecture` › Web: data access classes are the HTTP implementations, taking
      `fetch` through the constructor; the in-memory classes are test doubles only; revise "until
      the endpoints exist". `corgi-testing`: web data access is tested by rendering pages with
      the HTTP class over a fake `fetch`. Verify:

  ```bash
  ! grep -rn -i -e "mocked" -e "mock data" -e "until an HTTP client" -e "until the endpoints exist" \
      -e "corgis-seed" -e "jobs-seed" \
      AGENTS.md README.md .agents/skills/corgi-* .claude/agents openspec/config.yaml \
    && grep -qi "fetch" .agents/skills/corgi-architecture/SKILL.md \
    && grep -qi "fetch" .agents/skills/corgi-testing/SKILL.md \
    && grep -qi "photo" AGENTS.md && grep -qi "photo" README.md \
    && npx prettier --check AGENTS.md README.md .agents/skills
  ```

## 5. Integration

- [x] 5.1 **[planning]** Whole-change check: the gate, the web build, the contract checks and a
      sweep of the instruction surface for every removed name and path. Verify:

  ```bash
  set -o pipefail && npm run check && npm run build -w @corgi-ai/web \
    && node --import tsx openspec/changes/connect-console-to-api/checks/shared-photo.ts \
    && node --import tsx openspec/changes/connect-console-to-api/checks/shared-corgi-detail.ts \
    && ! grep -rn -i -e "corgiListResponse" -e "services/corgi.service.ts" -e "createCorgiService" \
      -e "createCorgiDao" -e "mocked" -e "mock data" -e "until an HTTP client" \
      -e "until the endpoints exist" -e "corgis-seed" -e "jobs-seed" \
      AGENTS.md README.md .agents/skills/corgi-* .claude/agents openspec/config.yaml \
    && openspec validate connect-console-to-api
  ```

## Workflow follow-up

- After review and the learner step, archive with `/opsx:archive`, which merges the deltas into
  `corgi-registry`, `document-ingestion`, `agent-contract`, `web-console` and `dev-environment`.
- Apply `V002_add_corgi_image_path.sql` by hand to every existing `corgi_api` database.
