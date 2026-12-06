# Learnings

Mistakes caught while building Corgi AI, and what was done about them. `corgi-learner` reads
this to spot recurring patterns and to avoid re-proposing a rejected change; the
`corgi-self-correction` skill describes how entries are added. Newest first.

Each entry records: date, change, finding (who caught it, where), root cause, and the outcome:
`applied P<n> to <file>`, `rejected: <reason>` or `logged only`.

## 2026-12-06 — connect-console-to-api

- **Duplicated constant and logic.** Verifier and reviewer: `IMAGE_TYPES` and MIME normalisation
  copied between agent files. Recurs (multi-document-jobs). Outcome: applied P1 ("Define it
  once") to `.agents/skills/corgi-conventions/SKILL.md`.
- **Guards for impossible cases.** Verifier: `Number.isInteger` after Zod (agent); `if (!row)
  throw` after a plain SELECT (api). Root cause: the RETURNING exception read as a general
  licence. Outcome: applied P2 to `.agents/skills/corgi-conventions/SKILL.md`.
- **HTTP helper built as an instance holding `fetch`.** Verifier (web). Outcome: rejected P3
  (static helpers take outside-world deps as arguments): it would complicate implementation.
- **Photo size limit bounded base64 length, not bytes; empty photo accepted.** Tester FAIL and
  reviewer; the flaw was in design D1 and its check script, amended mid-apply on the human's
  choice to match the spec. Outcome: rejected P4 (planner checks limits on the named quantity
  and their boundaries).
- **Slow apply.** Human questioned a ~24 min API implementer run: every task re-ran the full
  suite while three agents shared the machine. Outcome: applied P5 to `openspec/config.yaml`
  (full gate once per task group).
- **Response field from request input.** Reviewer: detail `imageUrl` from the request id broke
  the contract for a differently-cased UUID. Outcome: fixed in code; rejected P6 (rule in
  `corgi-api-route`).
- **Docs sweep missed `corgi-api-route` for the new `storage/` tier.** Reviewer (coordinator's
  task 2.8). Recurs. Outcome: fixed; rejected P7 (planner names every skill describing the area).
- **Skill Markdown badly wrapped.** Reviewer: Prettier ignores `.agents`/`.claude`. Outcome:
  fixed by hand; rejected P8 (formatting rule, correction to `corgi-self-correction`).
- **Undeclared `zod` import in web.** Reviewer. Already covered by `corgi-conventions`
  dependency rule. Outcome: fixed; logged only.
- **Loose exported helper instead of a static.** Verifier (review-fix round). Already covered by
  `corgi-architecture` › Class first; second occurrence. Outcome: fixed; logged only.
- **Non-critical fixture comment.** Verifier. Covered by `corgi-conventions` › Comments.
  Outcome: fixed; logged only.
- **One-offs.** Reviewer: create accepted any 2xx (D11 says 201); crop rounded offset and size
  separately (1px overrun). Outcome: fixed; logged only.
- **Unplanned `allowStaticOnly` in `apps/agent/eslint.config.ts`.** Third occurrence. Outcome:
  logged only; follow-up is a code change moving it into `packages/config/eslint.base.ts`.
- **Learner bloating skills.** Human: per-change proposals were mostly rejected (5 of 8 here)
  and covered rules kept being broken anyway. Outcome: on the human's request, narrowed
  `corgi-self-correction`, `corgi-learner.md`, `openspec/config.yaml` and `AGENTS.md`: log every
  finding each change; learner runs on request or every three logged changes; proposes only
  recurring, uncovered mistakes, at most three, each with an equal cut; prefers lint or checks.
  This entry is the first logged change since that run.

## 2026-12-06 — multi-document-jobs

- **Planner decided forks silently.** Human corrected the first plan three times: `JobBatch*`
  names beside `Job*`, chat naming one document instead of the whole job, V002 with back-fill
  when no database was deployed. Root cause: "flag rather than resolve" was buried and not part
  of the delivered plan. Outcome: applied P1 (Decisions to confirm, first in the plan) to
  `.claude/agents/corgi-planner.md`.
- **Module logic as a loose function, duplicated.** Verifier REIMPLEMENT (4.2): `problemOf` in
  `new-job-sheet.tsx` plus a copy in `MockJobsApi.create`; fixed as `JobFileRules`. Outcome:
  rejected P2: too specific; skill text stays general and short.
- **Limits spelled out instead of derived.** Verifier REIMPLEMENT twice (4.2): "10 MB", "one to
  five" in UI and error text. Outcome: applied P3 to `.agents/skills/corgi-conventions/SKILL.md`
  as one general line ("Use the constant, never a copy of its value"); human asked for a general
  rule, not a limits-specific one.
- **Critical comments dropped when code moved.** Reviewer (should-fix) `routes/jobs.ts`,
  `services/job/job.service.ts`; fixed in code. Outcome: rejected P4.
- **Coverage nearly lost deleting the documents route.** Tester restored per-type acceptance, the
  full 415 message and `text/markdown` (recurs from remove-drizzle-orm P3). Root cause: only the
  tester loads `corgi-testing`. Outcome: applied P5 to `corgi-api-impl.md`, `corgi-agent-impl.md`,
  `corgi-web-impl.md`.
- **Docs sweep missed a moved path and renamed parameters.** Reviewer: stale
  `services/job.service.ts` in `corgi-architecture-verifier.md:59`; `jobId` parameters naming
  indexing jobs (fixed in code). Outcome: rejected P6; rejected P9 (correcting the example path).
- **Prescribed doc wording contradicted the change.** Reviewer (should-fix): "mocked until the
  endpoints exist" after the endpoints were built; fixed. Outcome: rejected P7.
- **Baseline test counts swapped.** Human/orchestrator: `tasks.md` had api and agent counts
  reversed; fixed. Outcome: applied P8 to `openspec/config.yaml`.
- **Skill text too verbose and implementation-specific.** Human, reviewing these proposals and
  then the change's skill edits: docs tasks wrote method lists, reply formats, change history
  ("`multi-document-jobs` edited V001") and wrong claims (API utils called classes/factories;
  they are plain functions); proposals carried class-specific examples. Outcome: trimmed in
  `corgi-agent-graph`, `corgi-api-route`, `corgi-architecture`, `corgi-planner.md`, plus
  older change-history anecdotes in `corgi-planner.md`, `corgi-web-impl.md` and
  `corgi-conventions`; applied a
  one-line rule (patterns and conventions only) to `corgi-conventions` and
  `corgi-self-correction`.
- **Static-only class lint override copied per workspace.** Verifier gap: `packages/shared`
  repeats `apps/web`'s `no-extraneous-class` override (recurs from add-web-console-ui P10, code
  follow-up still open). Outcome: logged only; code follow-up to move it into
  `packages/config/eslint.base.ts`.
- **Logged only:** agent HTTP client tests not in the skills' test tables; a 105-column comment
  after a rename (fixed); stale task numbers in `design.md` after re-sequencing (fixed); a
  `metadata` file part silently ignored and `limits.files` counting every file part (open design
  question); Known drift calls API utils `createX()` factories though they are plain functions.

## 2026-12-05 — add-web-console-ui

- **Planned a shadcn style that no longer exists.** Orchestrator: design assumed `new-york`;
  shadcn 4.24.1 only offers presets, and the planner could not call context7 (no MCP tools in
  its `tools:` list). Human chose `radix-vega`. Outcome: applied P1 (context7 and LangChain docs
  MCP tools) to `corgi-planner.md`, `corgi-web-impl.md`, `corgi-api-impl.md`,
  `corgi-agent-impl.md`.
- **Generated config bent to pass a verify.** Orchestrator: implementer hand-edited
  `apps/web/components.json` to `"new-york"` over `radix-vega` output. Root cause: no rule for a
  verify that fails because the plan is wrong. Outcome: applied P2 to `corgi-web-impl.md`,
  `corgi-api-impl.md`, `corgi-agent-impl.md`.
- **Verify broken by a later task's file.** Orchestrator: task 2.2's path allow-list rejected
  2.3's `src/test-setup.ts` (recurs from remove-drizzle-orm P2). Outcome: applied P3 to
  `openspec/config.yaml`.
- **Unquoted globs abort under zsh.** Orchestrator: `--include=*.ts` in tasks 4.1–5.2 verifies
  failed with "no matches found". Outcome: applied P4 to `openspec/config.yaml`.
- **README Status went stale.** Reviewer (must-fix) `README.md:7`: tasks 4.4/5.4 named only
  `AGENTS.md` (recurs from remove-drizzle-orm P4). Outcome: fixed; applied P5 to
  `openspec/config.yaml`.
- **Docs written earlier in the change went stale.** Verifier REIMPLEMENT (group 4):
  `corgi-architecture` Repo layout notes from task 3.2 for `main.tsx`, `test-utils.tsx`, `app/`.
  Outcome: fixed; applied P6 to `corgi-planner.md`.
- **Search box deleted a typed space.** Reviewer (must-fix) `corgi-search.tsx`: the URL sync
  also fired on the component's own trimmed debounce write; no test typed across a debounce.
  Outcome: fixed with a regression test; applied P7 to `.agents/skills/corgi-testing/SKILL.md`.
- **Agent prompt cited the wrong test example.** Verifier note / reviewer optional:
  `corgi-web-impl.md` pointed at `App.test.tsx` (uses `data-slot`) and "stub the fetch
  boundary". Outcome: applied P8 to `corgi-web-impl.md`.
- **Vendored shadcn test quirks rediscovered per group.** Implementers groups 3–5:
  `BreadcrumbPage` has `role="link"`; sidebar has no landmark role. Outcome: applied P9 to
  `.agents/skills/corgi-testing/SKILL.md`.
- **Static-only helper classes rejected by lint.** Implementer: `no-extraneous-class` vs the
  class-first rule; `apps/web/eslint.config.ts` sets `allowStaticOnly: true`. Outcome: P10
  rejected as skill text; logged as a follow-up code change to set it in
  `packages/config` `eslint.base.ts`.
- **Piped gate hid a failing test.** Implementer (group 3, self-reported): `| tail` replaced the
  test exit code. Outcome: applied P11 to `.agents/skills/corgi-conventions/SKILL.md`.
- **Undocumented `test-fixtures.ts` and `pager.tsx`.** Verifier/reviewer. Outcome: fixed in
  `corgi-architecture` and `corgi-testing` during the change; logged only.
- **Follow-ups not acted on** (reviewer optional/nits): `clsx`/`tailwind-merge` unused after the
  `radix-vega` preset; provenance check of the `cn` package; `/jobs?page=99` renders an empty
  table; props types in `types.ts` vs component files; >500 kB chunk warning; seed `updatedAt`
  string replace; `mainItems` without `as const`. Outcome: logged only.

## 2026-12-04 — remove-drizzle-orm

- **Stale comment rule left in skills.** Reviewer (should-fix) `corgi-api-route:13,262`,
  `corgi-agent-graph:15`; verifier follow-up REIMPLEMENT `corgi-api-route:126`,
  `corgi-testing:37`, `corgi-agent-graph:303` (deleted `env.schema.test.ts`). Root cause: task
  1.2's grep covered only `AGENTS.md .claude/agents` and one phrasing. Outcome: applied P1 to
  `.claude/agents/corgi-planner.md`.
- **Task verifications that could not pass on their own task.** Implementer: 3.2's verify
  needed files 3.3 deleted; 3.3's grep matched the verifier's intended ORM probe; 4.1 named a
  non-existent `npm run check -w`; comment-only diff checks needed a baseline because the tree
  was dirty. Root cause: verifications were never dry-run. Outcome: applied P2 to
  `openspec/config.yaml`.
- **Coverage lost by trimming route tests.** Reviewer (should-fix): `recordParsed` column mapping
  and chunk content/order no longer asserted; tester passed it. Root cause: `corgi-testing` maps
  added code to tests but not removed assertions. Outcome: applied P3 to
  `.agents/skills/corgi-testing/SKILL.md`.
- **README lost its database setup.** Reviewer (should-fix): no step to create `corgi_api` and
  apply V001 once the migrate script was gone. Root cause: the docs pairing rule omitted README.
  Outcome: applied P4 to `openspec/config.yaml`.
- **Security comments kept without a named category.** Agent implementer and verifier:
  fixed-error-string comments in `process-job.ts`, `embedder.ts`. Root cause: the comment rule's
  list omitted security invariants. Outcome: applied P5 to
  `.agents/skills/corgi-conventions/SKILL.md`, plus the restated lists in `AGENTS.md`,
  `corgi-architecture-verifier.md` and `corgi-reviewer.md`.
- **Lint-required comment.** Agent implementer and verifier: `catch { // parsed stays null }` in
  `apps/agent/src/indexing/testing.ts` needed by `no-empty`. Root cause: rule silent on it.
  Outcome: applied P6 (keep it, limited to what the empty block means) to `corgi-conventions`.
- **Comment categories copied into many prompts.** Same root cause as the stale-rule finding.
  Outcome: applied P7 to `corgi-api-impl.md`, `corgi-agent-impl.md`, `corgi-web-impl.md`
  (pointer to `corgi-conventions` › Comments).
- **Planner artifacts failed `format:check`.** Implementer / orchestrator: `proposal.md`,
  `design.md`, `tasks.md` needed prettier before 6.1. Outcome: applied P8 to
  `.claude/agents/corgi-planner.md`.
- **ROLLBACK failure masked the original error.** Reviewer (should-fix)
  `apps/api/src/dao/transaction-runner.ts`. Root cause: `corgi-api-route` described ROLLBACK but
  not its failure. Outcome: fixed in code; applied P9 to `.agents/skills/corgi-api-route/SKILL.md`.
- **Design signature rejected by lint.** Implementer: design.md §1 `query<R>` failed
  `no-unnecessary-type-parameters`; design synced. Outcome: logged only.
- **Weak tester test.** Reviewer: the date test only showed `get` does not throw; replaced during
  fixes. Outcome: logged only (if it recurs: assert returned values in `corgi-testing` §2).
- **Reviewer nits not fixed** (human chose not to): `CLAIMABLE` hard-codes `$1`; `toSql`
  imported from `'pgvector'` vs docs' `pgvector/pg`; `corgi-api-route` row-schema example uses
  `z.uuid()`; unused exports `CorgiRow`, `DocumentRow`, exported `createPgliteTransactionRunner`;
  migration filename examples in skills don't match the repo. Outcome: logged only.
