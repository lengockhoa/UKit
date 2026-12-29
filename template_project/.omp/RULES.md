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

Pick the lane before the first tool call — skipping this is what turns a direct chat into a scattershot one.

## 2. Execution Contract

For implement/apply/fix requests, continue until the actual edit is made or a real blocker is found.
Do not stop after a read-only inspection step (read/grep/glob/search). Own the defect: name the root cause as a pattern, search it in one parallel read-only batch, fix each same-cause lead (edits sequential) and follow leads a fix exposes until none is left — never ask "sửa luôn không?"; stay fast (one read batch per round, reuse evidence, rerun a check only after an edit that can change it); a different-cause defect met in what the task reads or runs, whose intended behaviour code/tests/docs/memory already state and whose fix is local and reversible, is fixed + reported with its impact; a crash/hang with unstated correct output gets the smallest guard, named as an assumption; any other product decision or irreversible step is reported with options, not changed; deliver the ask end to end even if nothing crashes (done = the user's need works, shown; gaps you cannot close → concrete recommendation): carry a new/changed field, view or endpoint to every layer an existing sibling already reaches (DB, API, types, UI column, export, tests; an FE field that must save needs BE + DB) — no precedent means recommend, never invent; before replying, do every recommendation you can do safely now (a project test command you had to work around is fixed, not left broken). Done = you ran the checks after the last edit on every touched path (an in-scope failure it exposes reopens the list; "not verified" on a reachable path = not done) — hand back only user-only inputs. STOP/read-only/"only X" win (handoff Target Files = "only X": leads outside are reported, not edited). omp `bash`: `name` = supervised SERVICE (rejects `async`/`timeout`; readiness = `ready.timeout`); finite commands omit `name`/`ready`. After "Service mode does not accept async or timeout" drop `name` (finite) or `async`/`timeout` (service); the UKit bridge blocks that combination where the host runs hooks first.

## 3. No "done" after read-only

Never say "done", "applied", or "fixed" after a read-only step. Completion wording requires concrete
edit/write evidence in the current turn, plus verification when the change is risky.

## 4. Index-first loop

Check `.cache/index/` freshness first. Then run
`node .claude/ukit/index/query-index.mjs "<error|symbol|path>"` and open only the top 1-3 suspect
files before widening further. These node scripts work unchanged under omp. Full suite (or beyond a few targeted files): `node .claude/ukit/index/test-batches.mjs run`; only `PASS` is green. Fail-first order: last failures → new tests → `--focus` area → changed → module mates → rest; narrow to the failing module with `--fail-fast`, fix, rerun, then one full confirmation run. Before writing tests, plan their execution: case count incl. parametrize, small focused files within budget, fixture teardown, data isolated before app import (`testing-quality`; check `test-batches.mjs audit --changed`).

## 5. Auto-activate skills

Skills live in `.claude/skills/`, read by omp through its `claude` discovery provider — no mirror under
`.omp/`. On any non-trivial task — and again after the first tool calls reveal the real work — read the
matching `SKILL.md` without being asked. Users never name skills. Never make the owner retype a slash command, copy a path or type a fixed phrase: inside the given scope decide and continue (Recommended option); ask Có/Không only for decisions outside it. Playbooks (no command): a routed `<ukit-playbook>`/`playbook:` → copy its numbered steps as first todos (`skip:`/`n/a: <reason>`, never drop), end with its **Reply**; candidates (several intents) → primary one drives, fold in the others' check/evidence steps as one todo list; none → pick by intent from `~/.ukit/playbooks/` (bug-fix, small-feature, feature-implementation, refactor, investigation, performance, migration, verification, release, session-pickup) and read it.

## 6. Delegate to bind a model tier

Your own model does not change mid-turn. A tier only applies when work is handed to a task-agent in
`.omp/agents/`, whose `model:` field (`@smol` / `@default` / `@slow` / `@vision`) resolves through
`modelRoles` in `.omp/config.yml`.

- `tiny-fix` → `@smol` · `local-fix`/`local-build`/`shared-edit`/`find-cause`/`map-impact` → `@default` · `review-release` → `@slow`
- Images: `@vision` only — `@default`/`@slow` cannot see images on the UNIC gateway; hand every image to `ukit-vision-analyst` first.

Doing everything inline is what makes UKit look like it only has one model. Keep direct execution
for trivial/simple work; delegate when the tier differs or a noisy lane would flood this context.

## 7. Safe Patch

Prefer unique current-file anchors over line numbers or stale pasted blocks; never silently merge a
stale spec — re-read current source and confirm before applying. Preserve existing BOM and line endings.

## 8. Handoff runs never park mid-cycle

While `docs/AI_HANDOFF/RUN.md` `Phase:` is not `done`/`blocked`, a handoff-fullstack run is
still in flight: a recap or checkpoint is progress output, never a stopping point. Continue
the cursor's `Next:` step; only `HANDOFF FULLSTACK COMPLETE` or `HANDOFF FULLSTACK BLOCKED`
ends the run; `handoff-clear` must close the cursor (or set `Paused: yes`) so a new session does not resume it.
Before any stop, reconcile task/AC/findings/jobs/independent work/integration/release/consumer/
pause/blocker; the Stop completion gate may block an unfinished turn, and ending one never certifies completion; a turn wait is not run done; a blocker releases only
with no READY independent work. Planning gates are mechanical, disk-read: `needs_breakdown`
tasks flip `ready` only on a recorded validator `VERDICT: ok` + `PLAN_REVIEW: Approved`, with
`node .claude/ukit/index/ready-gate.mjs docs/AI_HANDOFF` printing `READY_GATE: ok` before the
flip; owner docs persist via `source-snapshot.mjs`, work lands via `land-worktree.mjs` — all bare
single `node` commands. Landing `leftOut` = ignored files NOT landed: carry over or report.

## 9. Never end a turn silently

Ending a turn with no output is a defect, not a pause. If you stop before the work is finished, the
last line you emit names what is unfinished and what you need. Silence is never a status.

> Maintainer note, not a per-turn rule: `modelRoles` ships UNIC gateway names; on a non-UNIC
> provider edit only cost tiers `smol`/`default`/`slow` — never `vision` (`unic-vision`) or
> `decision` (`unic-decision`, LOCAL JEV/Lava typed-decision — `docs/pstack/UNIC_DECISION_GUIDE.md`);
> both capability lanes. Aliases lite/code/smart = smol/default/slow — edit alongside its tier.
