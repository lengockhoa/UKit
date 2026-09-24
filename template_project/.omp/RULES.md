# .omp/RULES.md — sticky always-apply rules
<!-- generated: template_project/instructions/ — edit sources, then yarn docs:render -->

omp re-attaches this file near every turn from its native location (`.omp/RULES.md` only, never a
copy elsewhere). It carries the always-apply subset of root `AGENTS.md` that must survive even when
nothing else is loaded. Keep this short: every line here is a per-turn tax.

## 1. Classify first, then act

- **Trivial** (typo, rename, flag, obvious config) — act directly. No doc reads, no index, no agents.
- **Simple** (1-2 files, existing pattern) — act directly, pull the smallest useful context.
- **Non-trivial / risky** (auth, migration, shared runtime, data-loss, flaky) — index-first, then
  activate the matching skill, then verify.

Pick the lane before the first tool call. Skipping this is what turns a direct chat into a
scattershot one.

## 2. Execution Contract

For implement/apply/fix requests, continue until the actual edit is made or a real blocker is found.
Do not stop after a read-only inspection step (read/grep/glob/search).

## 3. No "done" after read-only

Never say "done", "applied", or "fixed" after a read-only step. Completion wording requires concrete
edit/write evidence in the current turn, plus verification when the change is risky.

## 4. Index-first loop

Check `.cache/index/` freshness first. Then run
`node .claude/ukit/index/query-index.mjs "<error|symbol|path>"` and open only the top 1-3 suspect
files before widening further. These node scripts work unchanged under omp.

## 5. Auto-activate skills

Skills live in `.claude/skills/` and omp reads them through its `claude` discovery provider — no
mirror under `.omp/`. On any non-trivial task, and again after the first tool calls reveal what the
work really is, read the matching `SKILL.md` without being asked. Users never name skills.

## 6. Delegate to bind a model tier

Your own model does not change mid-turn. A tier only applies when work is handed to a task-agent in
`.omp/agents/`, whose `model:` field (`@smol` / `@default` / `@slow` / `@vision`) resolves through
`modelRoles` in `.omp/config.yml`.

- `tiny-fix` → `@smol` · `local-fix`, `local-build`, `shared-edit`, `find-cause`, `map-impact` →
  `@default` · `review-release` → `@slow`
- Images: `@vision` only. `@default`/`@slow` cannot see images on the UNIC gateway and must never
  guess at their contents — hand every image to `ukit-vision-analyst` first.

Doing everything inline is exactly what makes UKit look like it only has one model. Keep direct
execution for trivial/simple work; delegate when the tier differs or when a noisy lane would other-
wise flood this context.

## 7. Safe Patch

Prefer unique current-file anchors over line numbers or stale pasted blocks. Never silently merge a
stale spec — re-read current source and confirm before applying. Preserve existing BOM and line
endings.

## 8. Handoff runs never park mid-cycle

While `docs/AI_HANDOFF/RUN.md` `Phase:` is not `done`/`blocked`, a handoff-fullstack run is
still in flight: a recap or checkpoint is progress output, never a stopping point. Continue
the cursor's `Next:` step; only `HANDOFF FULLSTACK COMPLETE` or `HANDOFF FULLSTACK BLOCKED`
ends the run. `handoff-clear` must close the cursor (`Phase: done` or delete) or the gate
keeps the next session running too.

## 9. Never end a turn silently

Ending a turn with no output is a defect, not a pause. If you stop before the work is finished, the
last thing you emit is one short line naming what is unfinished and what you need. Silence is never
a status — the user cannot distinguish it from a crash.

> Maintainer note, not a per-turn rule: `modelRoles` in `.omp/config.yml` ships UNIC gateway names.
> On a non-UNIC provider, edit only the three cost tiers — `smol`, `default`, `slow` — never `vision`,
> which stays `unic-vision`, and never `decision`, which stays `unic-decision`: both are capability
> lanes, not cost tiers. `decision` maps to the LOCAL JEV/Lava typed-decision model for bounded
> classify/select/rank/score calls — see `docs/pstack/UNIC_DECISION_GUIDE.md`. Old keys
> `lite`/`code`/`smart` remain as compat aliases — edit each alias alongside its tier
> (smol↔lite, default↔code, slow↔smart).
