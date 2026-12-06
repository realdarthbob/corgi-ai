---
name: corgi-self-correction
description: Use after a corgi-ai change has been implemented, verified, tested and reviewed, to learn from what went wrong - collect the mistakes the verifier, tester, reviewer and human caught, find which skill or agent prompt should have prevented each, and propose skill and agent updates (or a new skill for a recurring pattern) for human approval. Nothing is changed without the human's explicit yes.
---

# Learning from a finished change

Every finding the loop produced is evidence that some instruction was missing, unclear or
ignored. This skill turns that evidence into **proposed** edits to the skills under
`.agents/skills/` and the agents under `.claude/agents/`. A human approves every edit before it
is made, because a wrong rule in a skill is read as instruction by every agent afterwards.

`corgi-learner` runs steps 1–4 and returns proposals; it cannot edit files. The session that
dispatched it runs steps 5–6.

Skill and agent text states patterns and conventions in a line or two; never a change's file
names, identifiers, behaviour or history, which live in the code, specs and `.agents/learnings.md`.

## 1. Collect the evidence

From this change only:

- `corgi-architecture-verifier` `REIMPLEMENT` findings, and how many rounds it took to `MATCHES`.
- `corgi-tester` `FAIL` findings and any test it had to write because the implementer didn't.
- `corgi-reviewer` findings, blocking and should-fix.
- Corrections the human made during the change: rejected approaches, "don't do X", rework.
- The final diff, to see which mistakes were fixed and how.

Then read `.agents/learnings.md` for earlier lessons, including rejected proposals.

## 2. Find the root cause of each mistake

For each finding, ask which instruction would have prevented it, then classify it:

| Cause                                                  | Lesson goes to                                                  |
| ------------------------------------------------------ | --------------------------------------------------------------- |
| A rule exists and is clear, but the agent didn't follow it | The agent prompt: make the rule more prominent there; don't repeat the skill |
| A rule exists but is ambiguous or buried               | That skill: rewrite the rule, don't add a second one            |
| A rule is missing                                      | The skill that owns that area (see below)                       |
| A skill or prompt is wrong or stale                    | Correct it in place                                             |
| A one-off slip with no pattern behind it               | `.agents/learnings.md` only; no skill change                    |

Ownership: where code goes and how layers connect → `corgi-architecture`; code style, comments,
config, dependencies → `corgi-conventions`; endpoints → `corgi-api-route`; graphs →
`corgi-agent-graph`; tests → `corgi-testing`; an agent's role, order or hand-offs → that agent in
`.claude/agents/`; the loop itself → `AGENTS.md` and `openspec/config.yaml`.

## 3. Decide what deserves a change

Propose a skill or agent edit only when at least one holds:

- the same mistake appears **twice or more** — in this change, or here and in `.agents/learnings.md`;
- it cost a full rework round (a `REIMPLEMENT`, a `FAIL` or a blocking review finding);
- the human corrected it explicitly.

Propose a **new skill** only when the lesson is a repeatable procedure that recurs across
changes and fits no existing skill's scope. Otherwise extend the owning skill: a new skill is
another thing every agent has to know to load.

Never propose re-adding something listed as rejected in `.agents/learnings.md` unless there is new
evidence, and say what the new evidence is.

## 4. Write each proposal

One proposal per edit, small enough to judge on its own:

````
### P1 — corgi-conventions › Imports
Evidence: reviewer (blocking) apps/agent/src/indexing/poller.ts:3 relative import;
          same finding in add-indexing-pipeline (learnings.md, 2026-11-29)
Root cause: rule exists but sits under a heading agents skip when "only adding a file"
Kind: clarify | add | correct | remove | new skill | agent prompt
File: .agents/skills/corgi-conventions/SKILL.md
Replace:
```
<exact current text, or "none" for an addition, with the line it goes after>
```
With:
```
<exact proposed text>
```
Why this prevents it: <one sentence>
````

Keep proposals surgical: change the rule that failed, not the whole section. No new comment
rules that contradict `corgi-conventions`, no rule that `corgi-architecture` would contradict.
End with the list of one-off observations that go to the log without a skill change.

## 5. Human in the loop

The dispatching session puts every proposal to the human — with `AskUserQuestion` where
available, one question per proposal, showing the evidence and the exact edit:

- **Approve** — apply it as written.
- **Approve with edits** — apply the human's version.
- **Reject** — apply nothing, and record the reason.

No answer means rejected. Never batch proposals into one yes/no, and never apply one because it
"seems obviously right".

## 6. Apply what was approved, and record everything

- Edit the canonical file under `.agents/skills/`, never through `.claude/skills/` or
  `.cursor/skills/`. A new skill is created there and symlinked into both:
  `ln -s ../../.agents/skills/<name> .claude/skills/<name>` (and `.cursor/skills/<name>`), then
  added to the skills table in `AGENTS.md`.
- Never hand-edit the `openspec-*` skills; they are generated by `openspec update`.
- Append one entry per finding to `.agents/learnings.md`: date, change, finding, root cause, and
  the outcome — `applied P<n>`, `rejected: <reason>` or `logged only`.
- Run `npm run format:check`; skills and agents are Prettier-checked Markdown.
- Report which proposals were applied, edited, or rejected.
