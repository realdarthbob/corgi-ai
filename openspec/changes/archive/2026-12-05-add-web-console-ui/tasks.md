# Tasks

Every verification below runs from the repository root with no credentials, database or network.
Installing packages and running the shadcn CLI (tasks 2.1 and 2.2) need the network; their
verifications do not. The working tree was not clean when this change was planned (uncommitted
edits under `.claude/agents/`, `openspec/config.yaml`, `openspec/specs/api-database/` and an
archived change), so checks compare paths that were clean at the baseline (`apps/`, `packages/`,
root `package.json`) rather than the whole `git diff`. Baseline: `npm run check` exited 0 with 71
API/agent tests and 1 web test passing.

Each task leaves `npm run check` green. Run it after every task in addition to the listed
verification.

## 1. Shared contracts

- [x] 1.1 **[corgi-web-impl]** Add the console read contracts to `packages/shared/src/corgi.ts`
      and export them, with their types, from `packages/shared/src/index.ts`, exactly as in
      design D1: `jobListQuerySchema`, `corgiListQuerySchema`, `jobPageResponseSchema`,
      `corgiPageResponseSchema` (both built from a non-exported `pageMetaSchema`),
      `jobDocumentSchema`, `jobDetailSchema`, `corgiDetailSchema`, and `JobListQuery`,
      `CorgiListQuery`, `JobPageResponse`, `CorgiPageResponse`, `JobDocument`, `JobDetail`,
      `CorgiDetail`. Additions only: no existing line in `corgi.ts` or `index.ts` changes. No test
      file (schemas are covered through the web pages). Verify:

  ```bash
  npm run typecheck -w @corgi-ai/shared && npm run lint -w @corgi-ai/shared \
    && npm run typecheck -w @corgi-ai/api && npm run typecheck -w @corgi-ai/agent \
    && npx prettier --check packages/shared \
    && test -z "$(git diff -U0 HEAD -- packages/shared/src | grep '^-[^-]')" \
    && (cd packages/shared && node -e "import('./src/index.ts').then((m) => { const names = ['jobListQuerySchema', 'corgiListQuerySchema', 'jobPageResponseSchema', 'corgiPageResponseSchema', 'jobDocumentSchema', 'jobDetailSchema', 'corgiDetailSchema']; const missing = names.filter((n) => !m[n]); if (missing.length) { console.error('missing', missing); process.exit(1); } if (m.corgiDetailSchema.shape.imageUrl.safeParse('javascript:alert(1)').success) { console.error('imageUrl accepts javascript:'); process.exit(1); } if (m.jobListQuerySchema.parse({}).page !== 1) { console.error('page default'); process.exit(1); } console.log('ok'); })")
  ```

## 2. Web tooling: Tailwind, shadcn/ui, test setup

- [x] 2.1 **[corgi-web-impl]** Install the dependencies into the web workspace only:
      `npm install react-router lucide-react radix-ui class-variance-authority clsx tailwind-merge -w @corgi-ai/web`
      and `npm install -D tailwindcss @tailwindcss/vite tw-animate-css -w @corgi-ai/web`. Add
      `tailwindcss()` from `@tailwindcss/vite` to `plugins` in `apps/web/vite.config.ts`, create
      `apps/web/src/index.css` beginning with the Tailwind import, and import it once from
      `apps/web/src/main.tsx`. `App.tsx` and `App.test.tsx` stay as they are. Verify:

  ```bash
  node -e "const p = require('./apps/web/package.json'); const all = { ...p.dependencies, ...p.devDependencies }; const need = ['react-router', 'lucide-react', 'radix-ui', 'class-variance-authority', 'clsx', 'tailwind-merge', 'tailwindcss', '@tailwindcss/vite', 'tw-animate-css']; const miss = need.filter((n) => !all[n]); if (miss.length) { console.error('missing', miss); process.exit(1); }" \
    && git diff --quiet HEAD -- package.json \
    && grep -q "tailwindcss()" apps/web/vite.config.ts \
    && grep -q "@import .tailwindcss.;" apps/web/src/index.css \
    && grep -q "index.css" apps/web/src/main.tsx \
    && npm run typecheck -w @corgi-ai/web && npm run lint -w @corgi-ai/web \
    && npm test -w @corgi-ai/web && npm run build -w @corgi-ai/web \
    && npx prettier --check apps/web
  ```

- [x] 2.2 **[corgi-web-impl]** From `apps/web`, run `npx shadcn@4.24.1 init` choosing **Radix**,
      preset `radix-vega` (style `new-york` no longer exists), base colour `neutral`, CSS variables on; then make `components.json` match
      design D6 (notably `aliases.hooks` = `@/components/ui/hooks`, `tailwind.config` empty). If
      `init` demands `baseUrl` in `tsconfig.json`, do not add it: write `components.json` by hand
      instead. Then `npx shadcn@4.24.1 add sidebar breadcrumb table badge toggle-group avatar card`.
      Add `globalIgnores(['src/components/ui/**'])` to `apps/web/eslint.config.ts`. Run
      `npx prettier --write apps/web`. If a generated file fails `tsc`, apply the smallest type fix
      and list it in the report (design D6 risk). Confirm the unverified items in design › Verified
      APIs (does `use-mobile` call `matchMedia`; does `sidebar.tsx` use `Math.random()`) and report
      the answers. Verify:

  ```bash
  test -f apps/web/components.json \
    && node -e "const c = require('./apps/web/components.json'); if (c.aliases.hooks !== '@/components/ui/hooks' || c.tailwind.config !== '' || c.style !== 'radix-vega') { console.error(c); process.exit(1); }" \
    && for f in sidebar breadcrumb table badge toggle-group avatar card button; do test -f apps/web/src/components/ui/$f.tsx || { echo "missing $f"; exit 1; }; done \
    && test -f apps/web/src/lib/utils.ts && test ! -e apps/web/src/hooks \
    && grep -q "src/components/ui" apps/web/eslint.config.ts \
    && git diff --quiet HEAD -- apps/web/tsconfig.json package.json \
    && test -z "$(git status --porcelain -uall -- apps/web | grep -v -E 'apps/web/(components\.json|package\.json|eslint\.config\.ts|vite\.config\.ts|src/main\.tsx|src/index\.css|src/lib/|src/components/ui/)')" \
    && npm run typecheck -w @corgi-ai/web && npm run lint -w @corgi-ai/web \
    && npm test -w @corgi-ai/web && npm run build -w @corgi-ai/web \
    && npx prettier --check apps/web
  ```

- [x] 2.3 **[corgi-web-impl]** Add `apps/web/src/test-setup.ts` (`afterEach(cleanup)` and a
      `window.matchMedia` stub, design D7) and register it as `test.setupFiles` in
      `apps/web/vite.config.ts`. Verify:

  ```bash
  test -f apps/web/src/test-setup.ts \
    && grep -q "matchMedia" apps/web/src/test-setup.ts && grep -q "cleanup" apps/web/src/test-setup.ts \
    && grep -q "setupFiles" apps/web/vite.config.ts \
    && npm run typecheck -w @corgi-ai/web && npm run lint -w @corgi-ai/web \
    && npm test -w @corgi-ai/web && npx prettier --check apps/web
  ```

- [x] 2.4 **Documentation.** `.agents/skills/corgi-conventions/SKILL.md`: under Comments and
      Imports, state that `apps/web/src/components/ui/**` is vendored shadcn output, regenerated
      with the CLI, excluded from lint and exempt from the comment and import-extension rules, and
      never hand-edited beyond a recorded type fix. `README.md`: add Tailwind CSS v4, shadcn/ui and
      React Router to the Frontend row of the tech stack table, and document adding a component
      with `cd apps/web && npx shadcn@4.24.1 add <component>`. Verify:

  ```bash
  grep -q "components/ui" .agents/skills/corgi-conventions/SKILL.md \
    && grep -q "shadcn@4.24.1 add" README.md \
    && grep -q -i "tailwind" README.md && grep -q -i "react router" README.md \
    && npx prettier --check README.md
  ```

## 3. App shell, chat and settings

- [x] 3.1 **[corgi-web-impl]** Build the shell per design D5 and the layout in design ›
      Architecture: `src/app/App.tsx` (`BrowserRouter` + `AppRoutes`), `src/app/routes.tsx`
      (layout route with `chat`, `settings`, and `index`/`*` redirecting to `/chat`),
      `src/components/layout/{app-layout,app-sidebar,app-header}.tsx` (SidebarProvider, sidebar
      items "Corgi AI" → `/chat`, "Jobs" → `/jobs`, "Corgis" → `/corgis`, "Settings" in
      `SidebarFooter`; header with `SidebarTrigger` and breadcrumb),
      `src/modules/chat/pages/chat-page.tsx` (heading "Corgi AI", "not available yet" text),
      `src/modules/settings/pages/settings-page.tsx` (heading "Settings", "Coming soon"), and
      `src/test-utils.tsx` (`renderApp(path)` with `MemoryRouter`). Point `main.tsx` at
      `@/app/App.tsx`; delete `src/App.tsx` and `src/App.test.tsx`. Tests:
      `src/app/App.test.tsx` (root and unknown path show chat; "Corgi AI" and "Settings" navigate
      and are marked active; Settings sits in the footer; sidebar toggle collapses and expands;
      breadcrumb names the page) and `src/modules/settings/pages/settings-page.test.tsx` ("Coming
      soon"). The `/jobs` and `/corgis` routes arrive in groups 4 and 5. Spec: Application shell,
      Sidebar navigation, Chat placeholder, Settings placeholder. Verify:

  ```bash
  test ! -e apps/web/src/App.tsx && test ! -e apps/web/src/App.test.tsx \
    && test -f apps/web/src/app/App.test.tsx \
    && test -f apps/web/src/modules/settings/pages/settings-page.test.tsx \
    && grep -q "@/app/App.tsx" apps/web/src/main.tsx \
    && npm run typecheck -w @corgi-ai/web && npm run lint -w @corgi-ai/web \
    && npm test -w @corgi-ai/web && npm run build -w @corgi-ai/web \
    && npx prettier --check apps/web
  ```

- [x] 3.2 **Documentation.** `AGENTS.md` status: replace "a bare React app" with "the web console
      shell" (sidebar, header, chat and settings placeholders). `README.md` status: replace "the
      web app is a bare scaffold" with a sentence on the console shell. `corgi-architecture` ›
      Repo layout: expand `apps/web` into `app/`, `components/{ui,layout}`, `lib/`,
      `modules/<name>/{api,hooks,components,pages,types.ts}`, `test-setup.ts`, `test-utils.tsx`.
      `corgi-testing`: web tests render pages through `renderApp` in `src/test-utils.tsx`;
      `src/test-setup.ts` provides cleanup and the `matchMedia` stub.
      `.claude/agents/corgi-web-impl.md`: replace "It is currently a bare scaffold — `App.tsx`
      renders a single heading —" with the console description, and point "the way `App.test.tsx`
      does" at `src/app/App.test.tsx`. Verify (the sweep must print nothing):

  ```bash
  ! grep -rn -i -e "bare React app" -e "bare scaffold" -e "renders a single heading" \
      -e "src/App.tsx" -e "src/App.test.tsx" \
      AGENTS.md README.md .agents/skills/corgi-* .claude/agents openspec/config.yaml \
    && grep -q "web console shell" AGENTS.md \
    && grep -q "modules/" .agents/skills/corgi-architecture/SKILL.md \
    && grep -q "test-utils" .agents/skills/corgi-testing/SKILL.md \
    && npx prettier --check AGENTS.md README.md
  ```

## 4. Jobs module

- [x] 4.1 **[corgi-web-impl]** Jobs data layer per design D2: `src/modules/jobs/types.ts`
      (`JobStatusFilter`, `RetryHint`), `api/jobs-api.ts` (`JobsApi` interface), `api/mock-jobs-api.ts`
      (`MockJobsApi implements JobsApi`, constructor `(seed: JobDetail[], latencyMs: number)`,
      filter by status, sort `createdAt` desc then `id` desc, page, parse through
      `jobPageResponseSchema` / `jobDetailSchema`, `get` → `null` when unknown), `api/jobs-seed.ts`
      (deterministic seed per D2), `api/jobs-api-context.ts` (`JobsApiContext`, `useJobsApi`), and
      `src/lib/paging.ts` (`class Paging` with static `slice` and `pageCount`). No page uses it
      yet, so no test in this task; 4.2 and 4.3 cover it. Verify:

  ```bash
  for f in types.ts api/jobs-api.ts api/mock-jobs-api.ts api/jobs-seed.ts api/jobs-api-context.ts; do test -f apps/web/src/modules/jobs/$f || { echo "missing $f"; exit 1; }; done \
    && grep -q "class MockJobsApi implements JobsApi" apps/web/src/modules/jobs/api/mock-jobs-api.ts \
    && grep -q "class Paging" apps/web/src/lib/paging.ts \
    && ! grep -rn "fetch(" apps/web/src --include=*.ts --include=*.tsx \
    && npm run typecheck -w @corgi-ai/web && npm run lint -w @corgi-ai/web \
    && npm test -w @corgi-ai/web && npx prettier --check apps/web
  ```

- [x] 4.2 **[corgi-web-impl]** Jobs list: `src/lib/use-async.ts` (design D3),
      `src/components/pager.tsx`, `modules/jobs/hooks/use-job-list.ts`,
      `modules/jobs/components/{job-status-badge,job-status-filter,jobs-table}.tsx`,
      `modules/jobs/pages/jobs-page.tsx` with Refresh, URL state per D4, and the `/jobs` route.
      `App` takes `jobsApi` and provides `JobsApiContext`; `main.tsx` constructs
      `new MockJobsApi(jobsSeed, 300)`; `renderApp` accepts a `jobsApi`. Tests in
      `modules/jobs/pages/jobs-page.test.tsx`: ordering with a `createdAt` tie; next/previous
      paging with "Page X of Y"; each status filter; filter change resets to page 1; deep link
      `/jobs?status=failed&page=2`; invalid `page`/`status` fall back; Refresh re-requests with
      the same query and shows new data; no second request without Refresh; loading state; failure
      message without the error text; stale response discarded; empty state; malformed seed shows
      the failure message; selecting a job navigates to its detail route. Add "Jobs" navigation to
      `src/app/App.test.tsx`. Spec: Jobs list, Jobs status filter, Manual refresh, Loading and
      failure states, List state in the URL, Mock data source. Verify:

  ```bash
  test -f apps/web/src/modules/jobs/pages/jobs-page.test.tsx && test -f apps/web/src/lib/use-async.ts \
    && grep -q "MockJobsApi" apps/web/src/main.tsx \
    && ! grep -rn "fetch(" apps/web/src --include=*.ts --include=*.tsx \
    && ! grep -rn "@/modules/corgis" apps/web/src/modules/jobs \
    && test -z "$(git status --porcelain -- apps/api apps/agent)" \
    && npm run typecheck -w @corgi-ai/web && npm run lint -w @corgi-ai/web \
    && npm test -w @corgi-ai/web && npm run build -w @corgi-ai/web \
    && npx prettier --check apps/web
  ```

- [x] 4.3 **[corgi-web-impl]** Job detail: `modules/jobs/hooks/use-job-detail.ts`,
      `modules/jobs/components/{job-retry-hint,job-document-card}.tsx`,
      `modules/jobs/pages/job-detail-page.tsx` and the `/jobs/:id` route, with the breadcrumb
      "Jobs" linking back. Attempts render as `attempts / maxAttempts` from the response. Tests in
      `modules/jobs/pages/job-detail-page.test.tsx`: job fields with empty markers; corgi link
      present and absent; every document field with empty markers; "2 / 3"; "Will retry";
      "Retries exhausted" at and above the maximum; no hint for pending, processing, succeeded;
      unknown id shows not found; breadcrumb links to `/jobs`. Spec: Job detail, Job attempts and
      retry hint, Application shell (breadcrumb on a detail page). Verify:

  ```bash
  test -f apps/web/src/modules/jobs/pages/job-detail-page.test.tsx \
    && ! grep -rn -E "maxAttempts *[:=] *[0-9]|JOB_MAX_ATTEMPTS" apps/web/src --include=*.tsx --exclude=*.test.tsx \
    && test -z "$(git status --porcelain -- apps/api apps/agent)" \
    && npm run typecheck -w @corgi-ai/web && npm run lint -w @corgi-ai/web \
    && npm test -w @corgi-ai/web && npm run build -w @corgi-ai/web \
    && npx prettier --check apps/web
  ```

- [x] 4.4 **Documentation.** `corgi-architecture` › Web: each feature is a
      `modules/<name>/` folder owning its `api/`, `hooks/`, `components/`, `pages/` and `types.ts`;
      modules never import each other; data access is an interface (`JobsApi`) with a class
      implementation (`MockJobsApi` until the endpoints exist) supplied through a React context
      and constructed only in `main.tsx`; contracts come from `packages/shared`, UI-only types
      from the module's `types.ts`; data loads through `lib/use-async.ts`; `components/ui/` is
      vendored. Add "the Jobs list and detail" to the AGENTS.md status after "the web console
      shell", noting the screens read mock data. Verify:

  ```bash
  grep -q "JobsApi" .agents/skills/corgi-architecture/SKILL.md \
    && grep -q "types.ts" .agents/skills/corgi-architecture/SKILL.md \
    && grep -q "use-async" .agents/skills/corgi-architecture/SKILL.md \
    && grep -q "Jobs list and detail" AGENTS.md \
    && npx prettier --check AGENTS.md
  ```

## 5. Corgis module

- [x] 5.1 **[corgi-web-impl]** Corgis data layer per design D2: `src/modules/corgis/types.ts`,
      `api/corgis-api.ts` (`CorgisApi`), `api/mock-corgis-api.ts` (class
      `MockCorgisApi` implementing `CorgisApi`, constructor
      `(seed: CorgiDetail[], latencyMs: number)`, case-insensitive substring match of
      `q` over name or description with `%`/`_` literal, sort `createdAt` desc then `id` desc,
      page with `Paging`, parse through `corgiPageResponseSchema` / `corgiDetailSchema`),
      `api/corgis-seed.ts` (ids matching the jobs seed's `corgiId`s, one `https` `imageUrl`),
      `api/corgis-api-context.ts`. Verify:

  ```bash
  for f in types.ts api/corgis-api.ts api/mock-corgis-api.ts api/corgis-seed.ts api/corgis-api-context.ts; do test -f apps/web/src/modules/corgis/$f || { echo "missing $f"; exit 1; }; done \
    && grep -q "class MockCorgisApi implements CorgisApi" apps/web/src/modules/corgis/api/mock-corgis-api.ts \
    && ! grep -rn "@/modules/jobs" apps/web/src/modules/corgis \
    && npm run typecheck -w @corgi-ai/web && npm run lint -w @corgi-ai/web \
    && npm test -w @corgi-ai/web && npx prettier --check apps/web
  ```

- [x] 5.2 **[corgi-web-impl]** Corgis list: `modules/corgis/hooks/use-corgi-list.ts`,
      `modules/corgis/components/{corgi-search,corgis-table}.tsx` (300 ms debounce per D4),
      `modules/corgis/pages/corgis-page.tsx` with Refresh and the `/corgis` route. `App` takes
      `corgisApi`; `main.tsx` constructs `new MockCorgisApi(corgisSeed, 300)`; `renderApp` accepts
      a `corgisApi`. Tests in `modules/corgis/pages/corgis-page.test.tsx`: ordering with a tie;
      paging; search matches name and description in any case and nothing else; `%` and `_` match
      literally; rapid typing produces one request with the final text; search resets to page 1;
      clearing lists all; no-match message; deep link `/corgis?q=biscuit` fills the box; Refresh
      re-requests; failure message without error text; selecting a corgi navigates to its detail
      route. Add "Corgis" navigation to `src/app/App.test.tsx`. Spec: Corgis list, Corgi search,
      Manual refresh, Loading and failure states, List state in the URL. Verify:

  ```bash
  test -f apps/web/src/modules/corgis/pages/corgis-page.test.tsx \
    && grep -q "MockCorgisApi" apps/web/src/main.tsx \
    && ! grep -rn "fetch(" apps/web/src --include=*.ts --include=*.tsx \
    && test -z "$(git status --porcelain -- apps/api apps/agent)" \
    && npm run typecheck -w @corgi-ai/web && npm run lint -w @corgi-ai/web \
    && npm test -w @corgi-ai/web && npm run build -w @corgi-ai/web \
    && npx prettier --check apps/web
  ```

- [x] 5.3 **[corgi-web-impl]** Corgi detail: `modules/corgis/hooks/use-corgi-detail.ts`,
      `modules/corgis/components/corgi-avatar.tsx` (shadcn `Avatar`; `AvatarImage` with the
      corgi's name as `alt` when `imageUrl` is set, grey `AvatarFallback` otherwise),
      `modules/corgis/pages/corgi-detail-page.tsx` and the `/corgis/:id` route, breadcrumb
      "Corgis" linking back. Tests in `modules/corgis/pages/corgi-detail-page.test.tsx`: profile
      fields with empty markers; image shown with the name as accessible text (stub `window.Image`
      per design D7); fallback and no `img` when `imageUrl` is null; unknown id shows not found;
      a job detail's corgi link opens this page. Spec: Corgi detail. Verify:

  ```bash
  test -f apps/web/src/modules/corgis/pages/corgi-detail-page.test.tsx \
    && test -f apps/web/src/modules/corgis/components/corgi-avatar.tsx \
    && test -z "$(git status --porcelain -- apps/api apps/agent)" \
    && npm run typecheck -w @corgi-ai/web && npm run lint -w @corgi-ai/web \
    && npm test -w @corgi-ai/web && npm run build -w @corgi-ai/web \
    && npx prettier --check apps/web
  ```

- [x] 5.4 **Documentation.** AGENTS.md status: add "the Corgis list and detail" beside the jobs
      screens, still noting all console data is mocked until the endpoints exist, and keep
      retrieval/search, the chat UI, agent thread persistence and the dev Compose stack under
      "Not built". In `corgi-architecture` › Web, add `CorgisApi` next to `JobsApi` as the second
      example. Verify:

  ```bash
  grep -q "Corgis list and detail" AGENTS.md \
    && grep -q "CorgisApi" .agents/skills/corgi-architecture/SKILL.md \
    && grep -q "chat UI" AGENTS.md \
    && npx prettier --check AGENTS.md
  ```

## 6. Integration

- [x] 6.1 **Verification (corgi-web-impl runs it).** Full gate, web build, untouched backends,
      instruction-surface sweep and the change itself. Verify:

  ```bash
  npm run check && npm run build -w @corgi-ai/web \
    && test -z "$(git status --porcelain -- apps/api apps/agent)" \
    && ! grep -rn -i -e "bare React app" -e "bare scaffold" -e "renders a single heading" \
      -e "src/App.tsx" -e "src/App.test.tsx" \
      AGENTS.md README.md .agents/skills/corgi-* .claude/agents openspec/config.yaml \
    && openspec validate add-web-console-ui --strict
  ```

## Workflow follow-up

- Run the apply loop from `openspec/config.yaml`: architecture verifier, tester, reviewer, then
  learner, per task group.
- At archive, the `web-console` delta becomes `openspec/specs/web-console/spec.md` and the
  `agent-contract` requirement is appended to its spec; check that `AGENTS.md` and the skills
  describe the console as built.
