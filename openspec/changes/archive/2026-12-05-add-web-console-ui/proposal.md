# Proposal

## Why

`apps/web` is a bare scaffold (one `<h1>`), so there is no way to see how document ingestion is
going or which corgis the system knows about. The UI can be built and settled now, against mock
data that already speaks the future HTTP contract, so the backend endpoints can follow without
the frontend waiting on them.

## What Changes

- Build the Corgi AI web console in `apps/web` with shadcn/ui on Tailwind CSS v4 and React
  Router:
  - **App shell**: header (sidebar trigger and breadcrumb), shadcn sidebar with "Corgi AI"
    (opens chat), "Jobs" and "Corgis", and "Settings" pinned in the sidebar footer.
  - **Jobs list** (`/jobs`): indexing jobs, paginated, filtered by status (all, pending,
    processing, succeeded, failed), newest first, with a manual Refresh button.
  - **Job detail** (`/jobs/:id`): status, outcome, reason, linked corgi, attempts as
    `attempts / maxAttempts` with a retry hint, timestamps, and the job's source document
    metadata.
  - **Corgis list** (`/corgis`): paginated, debounced case-insensitive substring search over
    name and description, newest first, with a Refresh button.
  - **Corgi detail** (`/corgis/:id`): profile fields, with the corgi's image or a grey avatar
    fallback.
  - **Chat** (`/chat`) and **Settings** (`/settings`) placeholder pages.
  - Page, status filter and search text live in the URL query string.
- Serve every request from **mock API classes** (`MockJobsApi`, `MockCorgisApi`) behind
  `JobsApi` / `CorgisApi` interfaces, provided through React context so tests inject fakes. Mock
  responses are parsed through the shared Zod schemas.
- Add **additive** contracts to `packages/shared`: paged job and corgi list responses, job and
  corgi list query schemas, a job document schema, a job detail schema (job + document +
  `maxAttempts`) and a corgi detail schema (list item + nullable `imageUrl`). No existing schema
  changes, so `apps/api` and `apps/agent` compile unchanged.
- Restructure `apps/web/src` into `app/`, `components/{ui,layout}`, `lib/` and feature
  `modules/<name>/{api,hooks,components,pages,types.ts}`; delete `src/App.tsx` and
  `src/App.test.tsx`.
- New `@corgi-ai/web` dependencies: `react-router`, `tailwindcss`, `@tailwindcss/vite`,
  `lucide-react`, and the shadcn runtime dependencies `radix-ui` (Radix primitives),
  `class-variance-authority`, `clsx`, `tailwind-merge` and `tw-animate-css`, plus `shadcn`, `cn` and
  `@fontsource-variable/inter`, which the CLI's `radix-vega` preset requires.
- Update `AGENTS.md`, `corgi-architecture`, `corgi-conventions`, `corgi-testing`, the
  `corgi-web-impl` agent prompt and `README.md` to describe the built console.

## Out of scope

- Any change to `apps/api` or `apps/agent`, including the paged, filtered, searchable and
  detail endpoints this UI will eventually call.
- A real HTTP client for `/api/v1/*`; only mock API classes are built.
- A database column, migration or upload path for corgi images (`imageUrl` is a contract field
  only).
- Polling or auto-refresh; refreshing is manual.
- Chat functionality, agent streaming (`useStream`) or document upload.
- Settings functionality.
- Authentication and authorisation.
- Changing existing shared schemas (`indexingJobSchema`, `corgiListItemSchema`,
  `jobListResponseSchema`, `corgiListResponseSchema`).

## Capabilities

### New Capabilities

- `web-console`: the browser console for operating Corgi AI — shell and navigation, the jobs and
  corgis lists and details, the chat and settings placeholders, URL-held list state, and the
  mock data source behind interfaces.

### Modified Capabilities

- `agent-contract`: adds a requirement that the shared package publishes the paged list,
  list-query and detail contracts the console reads, additively.

## Impact

- **Code**: `apps/web` (restructured and mostly new), `packages/shared/src/corgi.ts` and
  `packages/shared/src/index.ts` (additions only).
- **Dependencies**: the `@corgi-ai/web` packages listed above; `@tailwindcss/vite` registered in
  `apps/web/vite.config.ts`; `apps/web/components.json` added for the shadcn CLI.
- **Tooling**: `apps/web/eslint.config.ts` ignores the vendored `src/components/ui/**`; Vitest
  gets a setup file for Testing Library cleanup and a `matchMedia` stub.
- **Docs**: `AGENTS.md`, `README.md`, `.agents/skills/corgi-architecture`,
  `.agents/skills/corgi-conventions`, `.agents/skills/corgi-testing`,
  `.claude/agents/corgi-web-impl.md`.
- **No impact** on `apps/api`, `apps/agent`, the database or the API Docker image.
