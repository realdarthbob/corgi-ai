# Design

## Context

See `proposal.md` for why. The constraints that shape the approach:

- `apps/web` today is `src/App.tsx` (one `<h1>`), `src/App.test.tsx`, `src/main.tsx`,
  `vite.config.ts` (React plugin, `@` alias, `/api` and `/agent` proxies, Vitest in jsdom) and an
  ESLint config that adds `eslint-plugin-react-hooks@7.1.1` (recommended) and
  `eslint-plugin-react-refresh` (`vite` preset) to the repo's `strictTypeChecked` base.
- `corgi-architecture` › Web: components and hooks are functions, API clients are **classes
  behind interfaces**, every response is parsed through the shared Zod schema. Apps never import
  each other; shared types come from `@corgi-ai/shared`.
- The API has no paged, filtered, searchable or detail endpoints, and the `corgis` table has no
  image column. The UI is built against mock data shaped as the future contract.
- Retry semantics exist server-side: `JOB_MAX_ATTEMPTS` (default 3) in
  `apps/api/src/env.schema.ts`; `apps/api/src/dao/job.dao.ts` reclaims `failed` jobs with
  `attempts < max` and expired leases. The UI must take the maximum from the response.
- The gate (`npm run check`) runs with no network, so tests inject fakes and never fetch.

## Goals / Non-Goals

**Goals:**

- A modular web layout where each feature owns its API, types, hooks, components and pages.
- Data access behind interfaces, so swapping mocks for an HTTP client later touches only the
  composition root (`main.tsx`) and the new client classes.
- Every behaviour in `specs/web-console/spec.md` covered by a Testing Library test.

**Non-Goals:**

- No global state library, query cache or request mocking library (no Redux, TanStack Query or
  MSW). A single `useAsync` hook is enough for read-only screens with manual refresh.
- No responsive or visual design beyond shadcn defaults; no dark-mode toggle.
- No server-side or framework-mode routing.

## Architecture

### Containers (C4 level 2)

```mermaid
C4Container
  title Container diagram - Corgi AI after add-web-console-ui

  Person(operator, "Operator", "Follows ingestion, browses corgis")

  System_Boundary(corgi, "Corgi AI") {
    Container(web, "Web console", "React 19, Vite 8, shadcn/ui", "Shell, jobs, corgis, chat and settings pages")
    Container(api, "API", "Fastify", "Documents, jobs, corgis")
    Container(agent, "Agent", "LangGraph", "Intent router, indexing")
    ContainerDb(apiDb, "corgi_api", "PostgreSQL + pgvector", "Corgis, documents, jobs, chunks")
  }

  Container_Ext(shared, "@corgi-ai/shared", "Zod", "Contract package, imported at build time")

  Rel(operator, web, "Uses", "HTTPS")
  Rel(web, shared, "Parses mock responses with")
  Rel(agent, api, "Claims jobs, records results", "HTTP /api/v1/jobs/*")
  Rel(api, apiDb, "Reads and writes", "SQL")

  UpdateLayoutConfig($c4ShapeInRow="3", $c4BoundaryInRow="1")
```

In this change the web console makes **no** request to the API or the agent: there is no arrow
from `web` to `api` or `agent`. The existing `/api` and `/agent` Vite proxies stay untouched for
the later HTTP client and chat work. `@corgi-ai/shared` is a library, not a deployable; it is
drawn external only to show the dependency.

### Components of `apps/web` (C4 level 3)

```mermaid
C4Component
  title Component diagram - apps/web

  Container_Ext(shared, "@corgi-ai/shared", "Zod", "Job and corgi schemas")

  Container_Boundary(web, "apps/web") {
    Component(main, "main.tsx", "Entrypoint", "Constructs MockJobsApi and MockCorgisApi")
    Component(app, "app/", "React Router", "App, AppRoutes, BrowserRouter")
    Component(layout, "components/layout/", "shadcn Sidebar", "AppLayout, AppSidebar, AppHeader")
    Component(ui, "components/ui/", "shadcn (vendored)", "Generated primitives")
    Component(lib, "lib/", "TypeScript", "useAsync, Paging, cn")
    Component(jobs, "modules/jobs/", "Feature module", "JobsApi, MockJobsApi, hooks, pages")
    Component(corgis, "modules/corgis/", "Feature module", "CorgisApi, MockCorgisApi, hooks, pages")
    Component(chat, "modules/chat/", "Feature module", "Chat placeholder page")
    Component(settings, "modules/settings/", "Feature module", "Settings placeholder page")
  }

  Rel(main, app, "Renders with API instances")
  Rel(app, layout, "Renders pages inside")
  Rel(app, jobs, "Routes /jobs, /jobs/:id to")
  Rel(app, corgis, "Routes /corgis, /corgis/:id to")
  Rel(app, chat, "Routes /chat to")
  Rel(app, settings, "Routes /settings to")
  Rel(jobs, lib, "Loads data with")
  Rel(corgis, lib, "Loads data with")
  Rel(jobs, shared, "Parses responses with")
  Rel(corgis, shared, "Parses responses with")
  Rel(layout, ui, "Composes")

  UpdateLayoutConfig($c4ShapeInRow="3", $c4BoundaryInRow="1")
```

Dependency direction: `main → app → modules, components/layout → components/ui, lib`.
Modules never import each other (job detail links to a corgi by path string, not by importing
`modules/corgis`), and nothing in `lib/` or `components/` imports a module.

### Target layout

```
apps/web/
  components.json                 shadcn CLI config (aliases below)
  src/
    main.tsx                      entrypoint: imports index.css, constructs mocks, renders App
    index.css                     Tailwind v4 + shadcn theme variables
    test-setup.ts                 Vitest setup: Testing Library cleanup, matchMedia stub
    test-utils.tsx                renderApp(path, apis) for tests: MemoryRouter + contexts + AppRoutes
    app/
      App.tsx                     App({ jobsApi, corgisApi }): BrowserRouter + contexts + AppRoutes
      routes.tsx                  AppRoutes: the <Routes> tree inside AppLayout
      App.test.tsx                shell and navigation behaviour
    components/
      ui/                         shadcn-generated, vendored (incl. ui/hooks/use-mobile.ts)
      layout/                     app-layout.tsx, app-sidebar.tsx, app-header.tsx
      pager.tsx                   previous/next + "Page X of Y", shared by both lists
    lib/
      utils.ts                    shadcn cn()
      use-async.ts                useAsync
      paging.ts                   class Paging (static helpers)
    modules/
      jobs/
        types.ts                  JobStatusFilter, RetryHint
        api/                      jobs-api.ts (interface), mock-jobs-api.ts, jobs-seed.ts,
                                  jobs-api-context.ts (context + useJobsApi)
        hooks/                    use-job-list.ts, use-job-detail.ts
        components/               job-status-badge.tsx, job-status-filter.tsx, jobs-table.tsx,
                                  job-retry-hint.tsx, job-document-card.tsx
        pages/                    jobs-page.tsx (+ test), job-detail-page.tsx (+ test)
      corgis/
        types.ts                  view-only types
        api/                      corgis-api.ts, mock-corgis-api.ts, corgis-seed.ts,
                                  corgis-api-context.ts
        hooks/                    use-corgi-list.ts, use-corgi-detail.ts
        components/               corgi-search.tsx, corgis-table.tsx, corgi-avatar.tsx
        pages/                    corgis-page.tsx (+ test), corgi-detail-page.tsx (+ test)
      chat/pages/                 chat-page.tsx
      settings/pages/             settings-page.tsx (+ test)
```

File names are a guide for the implementer; the folders, the interfaces, the class-versus-function
split and the dependency direction are the decisions.

## Decisions

### D1. Contracts in `packages/shared`, additive only

New in `packages/shared/src/corgi.ts`, exported from `src/index.ts`:

| Export                                          | Shape                                                                                                                                                                                            |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `jobListQuerySchema` / `JobListQuery`           | `{ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20), status: jobStatusSchema.optional() }`                                         |
| `corgiListQuerySchema` / `CorgiListQuery`       | same `page`/`pageSize`, plus `q: z.string().trim().min(1).optional()`                                                                                                                            |
| `jobPageResponseSchema` / `JobPageResponse`     | `{ items: z.array(indexingJobSchema), total, page, pageSize }`                                                                                                                                   |
| `corgiPageResponseSchema` / `CorgiPageResponse` | `{ items: z.array(corgiListItemSchema), total, page, pageSize }`                                                                                                                                 |
| `jobDocumentSchema` / `JobDocument`             | `{ filename, mimeType, byteSize: int ≥ 0, title: nullable, documentKind: documentKindSchema.nullable(), documentDate: z.iso.date().nullable(), notes: nullable, submittedAt: z.iso.datetime() }` |
| `jobDetailSchema` / `JobDetail`                 | `indexingJobSchema.extend({ document: jobDocumentSchema, maxAttempts: z.number().int().positive() })`                                                                                            |
| `corgiDetailSchema` / `CorgiDetail`             | `corgiListItemSchema.extend({ imageUrl: z.url({ protocol: /^https?$/ }).nullable() })`                                                                                                           |

- The paged shape is a module-private `pageMetaSchema` (`total`, `page`, `pageSize`) extended
  with `items` twice, rather than an exported generic schema function: a loose exported function
  breaks the class-first rule for helpers, and two concrete schemas give precise named types.
- `jobDocumentSchema` omits the document id: the job already carries `documentId`, and
  `document_id` is one-to-one with the job.
- `z.coerce` in the query schemas lets the future route parse a querystring and the web parse
  `URLSearchParams` with the same schema. Verified with zod 4.6.7 (the installed version):
  `{}` parses to `{ page: 1, … }`, `{ page: '2' }` to `page: 2`, `{ page: 'abc' }` fails.
- `imageUrl` is restricted to `http`/`https` because `z.url()` alone accepts
  `javascript:alert(1)`. Verified with zod 4.6.7: `z.url({ protocol: /^https?$/ })` rejects
  `javascript:…` and relative `/corgis/a.png`, accepts `https://…`. The seed data therefore uses
  absolute URLs or `null`.
- Names were checked against `packages/shared/src/index.ts`: none of the new names exists.
  Existing schemas are not edited, so `apps/api` and `apps/agent` type-check unchanged.
- Jobs list items stay `indexingJobSchema` (no filename). Adding the filename to list rows would
  need a new list-item schema; the detail page shows it instead.

**Alternative:** keep the contracts in `apps/web`. Rejected: they describe the future HTTP
contract the API will serve, and `corgi-architecture` puts shared contracts in `packages/shared`.
UI-only types (`JobStatusFilter = JobStatus | 'all'`, `RetryHint = 'will-retry' |
'retries-exhausted'`, view props) live in each module's `types.ts`.

### D2. Data access: interface + mock class + React context per module

```ts
interface JobsApi {
  list(query: JobListQuery, signal: AbortSignal): Promise<JobPageResponse>;
  get(id: string, signal: AbortSignal): Promise<JobDetail | null>;
}
interface CorgisApi {
  list(query: CorgiListQuery, signal: AbortSignal): Promise<CorgiPageResponse>;
  get(id: string, signal: AbortSignal): Promise<CorgiDetail | null>;
}
```

- `MockJobsApi implements JobsApi` / `MockCorgisApi implements CorgisApi`, constructed with
  `(seed, latencyMs)`. They filter, sort (`createdAt` desc, then `id` desc), page via `Paging`,
  wait `latencyMs`, and **parse the response through the shared schema** before returning, so a
  malformed seed rejects (spec: "Sample data follows the contract"). `get` returns `null` for an
  unknown id; the page renders "not found".
- The signal is part of the interface for the future HTTP client (it will pass it to `fetch`).
  The mocks may ignore it; the hook's stale guard does not depend on them honouring it.
- Corgi search mirrors `name ILIKE '%' || escape(q) || '%' OR description ILIKE …`: the mock
  lower-cases both sides and uses `includes`, which treats `%` and `_` literally — exactly what
  an escaped `ILIKE` does. The future API must escape `\`, `%` and `_` before building the
  pattern; this is recorded so that endpoint matches the spec.
- Each module exports a context and a hook from `api/<name>-api-context.ts`:
  `JobsApiContext = createContext<JobsApi | null>(null)` and `useJobsApi()`, which throws when no
  provider is present. React 19 renders a context directly as its provider (`<JobsApiContext
value={…}>`), so no provider component is needed, and keeping the file free of components
  satisfies `react-refresh/only-export-components` (configured as `error`).
- **Wiring happens once**, in `main.tsx`: `new MockJobsApi(jobsSeed, 300)` and
  `new MockCorgisApi(corgisSeed, 300)` are passed to `App`. Tests never render `App`; they use
  `renderApp(path, { jobsApi, corgisApi })` from `src/test-utils.tsx`, which wraps `AppRoutes`
  in a `MemoryRouter` and both contexts.
- Seeds are fixed, deterministic data (literal ISO timestamps, never `Date.now()`), large enough
  to page (about 45 jobs and 25 corgis at page size 20), with every status, a job at
  `attempts < maxAttempts` and one at `attempts = maxAttempts`, at least two rows sharing a
  `createdAt`, and one corgi with an `https` `imageUrl`. Job `corgiId`s are literal ids that also
  appear in the corgi seed, so the modules do not import each other.

**Alternatives:** MSW intercepting `fetch` (rejected by the user; adds a dependency and a service
worker), or one app-wide `ApiContext` holding every client (rejected: modules would import from
`app/`, reversing the dependency direction).

### D3. `useAsync` in `lib/`

```ts
function useAsync<T>(
  load: (signal: AbortSignal) => Promise<T>,
  key: string
): { data: T | undefined; error: unknown; loading: boolean; reload: () => void };
```

- `key` is a string the caller derives from its inputs (for example `JSON.stringify(query)` or the
  id). Effect dependencies are `[key, version]`; `reload()` bumps `version` from the event
  handler. A string key replaces a caller-supplied deps array, which `react-hooks/exhaustive-deps`
  cannot check.
- `load` is wrapped with `useEffectEvent` (stable in React 19.2+; the workspace pins
  `react@^19.3.1`) so the effect always calls the latest closure without listing it.
- Each run creates an `AbortController`, aborts it in the effect cleanup, and applies the result
  only if `!signal.aborted`. That is the stale-response guard.
- **State is set only in the promise callbacks, never synchronously in the effect body.**
  `eslint-plugin-react-hooks@7.1.1`'s recommended preset enables
  `react-hooks/set-state-in-effect` as an `error` (verified by loading the installed plugin's
  config). So the hook stores `{ key, version, data, error }` and derives
  `loading = stored.key !== key || stored.version !== version` during render instead of calling
  `setLoading(true)` in the effect.
- Pages render the loading state while `loading`, a generic message on `error` (never
  `String(error)`), and the data otherwise.

**Alternative:** TanStack Query. Rejected by the user; the screens are read-only with manual
refresh, which this covers in about 40 lines.

### D4. URL-held list state

- `JobsPage` reads `useSearchParams()`, builds `{ page, status }` from the params (omitting
  absent keys) and parses it with `jobListQuerySchema.safeParse`. On failure it uses
  `jobListQuerySchema.parse({})`, so an invalid value shows the unfiltered first page (spec:
  "Invalid query values"). `pageSize` is never read from the URL; the schema default (20) applies.
  `CorgisPage` does the same with `{ page, q }`.
- Changing the filter or search writes the new value and **deletes `page`**, which resets to
  page 1. "all" deletes `status`; an empty search deletes `q`. Each change is one
  `setSearchParams` call, because react-router does not queue functional updates within a tick
  (documented caveat, see Verified APIs).
- `lib/paging.ts` holds `class Paging` with static `slice(items, page, pageSize)` (used by both
  mocks) and `pageCount(total, pageSize)` (used by `Pager`). Two callers each, so the helper is
  earned; as a stateless helper it is a class with static methods per `corgi-architecture`.
  `@typescript-eslint/no-extraneous-class` rejects a static-only class, so
  `apps/web/eslint.config.ts` sets it to `['error', { allowStaticOnly: true }]`. Only the web config
  changes; the base config moves only when another workspace needs a static-only class.
- Search debounce lives in `CorgiSearch`: the input keeps local state, and an effect starts a
  300 ms timer whose callback calls `setSearchParams` when the trimmed value differs from the URL's
  `q`. State is set only in the timer callback, which `set-state-in-effect` allows. Loading the
  page from a link initialises the input from `q`; keeping the input in sync on back navigation
  must use a lint-clean pattern (for example re-keying the input on the URL `q` only when it
  changes from outside, or React's "adjust state when a prop changes" pattern), not a
  `setState` in an effect.

### D5. Routing: React Router 8, declarative mode

`BrowserRouter` in `App`, `<Routes>` in `AppRoutes`, one layout route rendering `AppLayout` with
`<Outlet />`, children `chat`, `jobs`, `jobs/:id`, `corgis`, `corgis/:id`, `settings`, and
`index` plus `*` rendering `<Navigate to="/chat" replace />`. Pages fetch through `useAsync`, so
data-mode loaders and actions add nothing here. Tests use `MemoryRouter` with `initialEntries`.

**Alternative:** data mode (`createBrowserRouter` + `RouterProvider`, `createMemoryRouter` in
tests). Rejected: loaders would duplicate what `useAsync` and the context-injected APIs already
do, and the declarative tree is less code.

### D6. shadcn/ui on Tailwind v4, vendored under `components/ui/`

- Tailwind v4 via `@tailwindcss/vite` added to `plugins` in `vite.config.ts`, and `src/index.css`
  starting with `@import "tailwindcss";` (plus the theme the shadcn CLI writes), imported once from
  `main.tsx`. Tailwind v4 needs no `tailwind.config.*`; `components.json` leaves
  `tailwind.config` empty.
- `components.json`: style `radix-vega`, `tsx: true`, `rsc: false`, `tailwind.css:
"src/index.css"`, `baseColor: "neutral"`, `cssVariables: true`, aliases `components:
"@/components"`, `ui: "@/components/ui"`, `utils: "@/lib/utils"`, `lib: "@/lib"`,
  **`hooks: "@/components/ui/hooks"`** so the generated `use-mobile` hook lands inside the vendored
  folder rather than creating a top-level `src/hooks/`. Run the CLI with a pinned version
  (`npx shadcn@4.24.1 …`) from `apps/web`.
- **shadcn 4.24.1 has no `new-york` style.** `init` asks for a preset instead; the components were
  generated with `init -t vite -b radix -p vega --no-monorepo`, which writes `"style":
"radix-vega"`, and `components.json` keeps that value so later `shadcn add` calls fetch matching
  components. The preset adds three runtime dependencies to `@corgi-ai/web`: `shadcn` (`index.css`
  imports `shadcn/tailwind.css`), `@fontsource-variable/inter` (imported by `index.css`) and `cn`
  (the generated files import `cn` from the `cn` package, and `src/lib/utils.ts` re-exports it).
  Chosen by the user over regenerating with an older CLI or hand-editing the vendored imports.
  As a result `clsx` and `tailwind-merge`, installed in task 2.1 for the classic `cn`, are not
  imported by any file; they are kept because task 2.1 lists them and can be dropped later.
- The CLI first wrote `aliases.hooks` as `@/hooks`; after changing it, `use-mobile.ts` was moved to
  `src/components/ui/hooks/` and its import in `sidebar.tsx` updated, which is the path the CLI
  writes with the final alias. No vendored type fixes were needed.
- Components added: `sidebar` (brings its own dependencies such as `button`, `separator`, `sheet`,
  `tooltip`, `input`, `skeleton`), `breadcrumb`, `table`, `badge`, `toggle-group`, `avatar`,
  `card`.
- **Vendored code is excluded from lint.** `apps/web/eslint.config.ts` adds
  `globalIgnores(['src/components/ui/**'])`. Generated shadcn files break rules this repo enforces
  as errors: `sidebar.tsx` exports `useSidebar` beside components
  (`react-refresh/only-export-components`) and calls `Math.random()` for skeleton widths
  (`react-hooks/purity`); `button.tsx` exports `buttonVariants`. They stay type-checked and
  Prettier-formatted, are regenerated rather than hand-edited, and are exempt from the
  comment and import-extension conventions. `src/lib/utils.ts` (`cn`) stays linted.
- Status filter uses `ToggleGroup` (type `single`): its items are buttons that respond to a
  `click` event, so `fireEvent.click` drives it in tests. A Radix `Select` needs pointer-event and
  `scrollIntoView` shims in jsdom.
- Sidebar items use `SidebarMenuButton asChild isActive` wrapping a React Router `NavLink`/`Link`.

**Alternative:** hand-fix each generated file to pass lint. Rejected: every `shadcn add` or
update would reintroduce the violations and the diff would mix vendored and owned code.

### D7. Tests

- Vitest + Testing Library, `*.test.tsx` beside the page they cover, querying by role and
  accessible name. Pages are rendered through `renderApp` so routing, URL state and the shell
  are exercised as a user sees them.
- `src/test-setup.ts`, registered as `test.setupFiles` in `vite.config.ts`, calls
  `afterEach(cleanup)` (Vitest runs without globals, so Testing Library's auto-cleanup does not
  register) and stubs `window.matchMedia`, which jsdom lacks and the generated `use-mobile` hook
  calls.
- Fakes: `new MockJobsApi(seed, 0)` with a test-specific seed covers search, filter and paging
  logic through the page; a hand-written object implementing `JobsApi` with `vi.fn` covers
  refresh, failure and stale-response cases.
- No `@testing-library/user-event`: `fireEvent` and `findBy*` suffice for these controls, and the
  dependency was not requested. Debounce tests use real timers and `findBy*` (default 1000 ms
  timeout > 300 ms debounce), or `vi.useFakeTimers()` with `vi.advanceTimersByTime`.
- Radix `Avatar` renders `AvatarImage` only after a `window.Image` it creates fires `load`, which
  never happens in jsdom. The "corgi with an image" test stubs `window.Image` (`vi.stubGlobal`)
  with a class that fires `load` once `src` is set. The fallback test needs no stub.
- No tests for schemas, seeds, constants, `Paging` or `useAsync` on their own; they are covered
  through the pages, per `corgi-architecture` › What gets tested.

## Verified APIs

The `context7` MCP tools were not available to the planning agent, so these were checked against
the official docs (fetched directly), the npm registry and the installed packages on 2026-12-05.
The implementer should re-check anything marked unverified against context7 (`/shadcn-ui/ui`,
React Router) before relying on it.

| Finding                                                                                                                                                                                                                                                                                      | Source                                               |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Latest versions: `react-router` 8.5.3 (peer `react >=19.2.7`), `tailwindcss` / `@tailwindcss/vite` 4.3.5 (peer `vite ^5.2–^8`), `lucide-react` 1.88.0, `shadcn` CLI 4.24.1, `radix-ui` 1.8.2, `class-variance-authority` 0.7.1, `clsx` 2.1.1, `tailwind-merge` 3.7.3, `tw-animate-css` 1.4.0 | `npm view`                                           |
| shadcn Vite setup: install `tailwindcss @tailwindcss/vite`, `src/index.css` = `@import "tailwindcss";`, add `tailwindcss()` to Vite plugins, `@/*` path alias, then `shadcn@latest init` and `shadcn@latest add <component>`                                                                 | ui.shadcn.com/docs/installation/vite                 |
| `components.json`: for Tailwind v4 leave `tailwind.config` blank; `new-york` is the current style (`default` deprecated); base colours include `neutral`. **Superseded:** CLI 4.24.1 offers presets (`radix-vega`) instead, see D6                                                           | ui.shadcn.com/docs/components-json                   |
| shadcn docs now have Base UI, React Aria and Radix variants. The Radix Sidebar uses `asChild` on `SidebarMenuButton` (`<SidebarMenuButton asChild isActive><a …/></SidebarMenuButton>`); the default docs page shows the Base UI `render` prop instead. Choose **Radix** at `init`           | ui.shadcn.com/docs/components/radix/sidebar          |
| React Router 8: `BrowserRouter`, `createBrowserRouter`, `RouterProvider` and `Outlet` import from `"react-router"`; three modes (declarative, data, framework)                                                                                                                               | reactrouter.com/start/modes                          |
| `useSearchParams()` returns `[URLSearchParams, setter]`; the setter accepts a string, object, tuples, `URLSearchParams` or a callback; callback updates are **not queued** within one tick; `searchParams` is a stable, mutable reference                                                    | reactrouter.com/api/hooks/useSearchParams            |
| `eslint-plugin-react-hooks@7.1.1` recommended: `set-state-in-effect`, `purity`, `refs`, `immutability`, `static-components` are `error`; `exhaustive-deps` is `warn`. `react-refresh` vite preset: `only-export-components` `error` with `allowConstantExport`                               | loaded the installed plugins' configs with `node -e` |
| zod 4.6.7: `z.url({ protocol: /^https?$/ })` rejects `javascript:` and relative URLs; `z.coerce.number().default(1)` handles absent and string input                                                                                                                                         | ran against the installed zod                        |
| Confirmed in task 2.2: `use-mobile` calls `window.matchMedia('(max-width: 767px)')`; `sidebar.tsx` uses `Math.random()` for skeleton widths; `init` accepts `tsconfig.json` without `baseUrl`; the generated files type-check under `exactOptionalPropertyTypes` unchanged                   | ran the CLI and `tsc` in task 2.2                    |

## Risks / Trade-offs

- [The shadcn CLI rewrites files or wants `baseUrl` in `tsconfig.json` (deprecated in TypeScript
  6)] → Run it from a clean `apps/web`, review every file it touched, and keep only
  `components.json`, `src/index.css`, `src/lib/utils.ts`, `src/components/ui/**` and the
  `package.json` dependency additions. Do not add `baseUrl`; if `init` refuses, write
  `components.json` by hand from D6 and use only `shadcn add`.
- [Generated components fail `tsc` under `exactOptionalPropertyTypes` /
  `noUncheckedIndexedAccess`] → Make the smallest type fix in the vendored file and record it in
  the task report and here, so a regeneration re-applies it.
- [The CLI installs dependencies with its own `npm install` from `apps/web`] → Install the named
  dependencies first with `npm install <pkg> -w @corgi-ai/web`; afterwards confirm the root
  `package.json` gained nothing and `package-lock.json` changed only for `@corgi-ai/web`.
- [jsdom gaps: `matchMedia`, image loading] → Stubbed in `test-setup.ts` and the avatar test (D7).
- [Mock search semantics drift from the real endpoint] → The spec fixes the semantics
  (case-insensitive substring over name or description, wildcards literal) and D2 records the
  escaping the endpoint needs.
- [Jobs list rows show ids, not filenames] → Accepted to keep the contract additive; the detail
  page shows the document.
- [Vendored code exempt from lint and comment rules] → Contained to `src/components/ui/**` and
  documented in `corgi-conventions` and `corgi-architecture`, so the exemption cannot spread.

## Migration Plan

Frontend-only and additive. No data migration, no API change, no deployment step beyond the web
build. Rollback is reverting the change. When the backend endpoints land, a later change adds
`HttpJobsApi` / `HttpCorgisApi` implementing the same interfaces and swaps them in `main.tsx`.

## Open Questions

- Mock latency (300 ms) and page size (20) are tuning values that can change without affecting
  the spec or tasks.
