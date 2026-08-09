# UKit 2.0.0 Sign-off

Date: 2026-08-10
Status: signoff pass complete — 2 findings deferred to v2.0.1
Release owner lane: Superpowers Upgrade regression safety
Release name: **Superpowers Upgrade**

## Release decision

UKit **v2.0.0** is approved to ship, on condition that v2.0.1 (Task 17) carries the two fixes this signoff pass found in the new Project Pattern Learning CLI surface (see "What failed" below). Nothing found is a regression against v1.6.8 behavior — both findings are gaps in code that is entirely new in this release.

## What was verified

### Step 1 — Full automated regression

| Suite | Result |
|---|---|
| `yarn test` | **810/810 passed**, 56/56 files, 0 skipped |
| `yarn test:artifact` | **6/6 passed** (packaging/install integration, confirms every new file — `skill-quality/*`, `project-learning/*`, modified skills/agents — actually installs via the real pipeline) |
| `yarn test:release-core` | **804/804 passed**, 55/55 files |

### Step 2 — Dogfood checklist (scratch project, never this repo directly)

- `ukit install` into two throwaway `/tmp` directories: no errors; `skill-quality` (4 files) and `project-learning` (1 file) both confirmed present under `.claude/skills/` post-install.
- `ukit doctor` (default): output shape unchanged from the pre-plan baseline — same check list, same format; the only differing line (`docs/WORKLOG.md` line-budget pass/fail) is natural per-project state, not a new check leaking into default output.
- `ukit doctor --skills`: renders cleanly, no crash. 21 skills still over the 500-word budget — expected, since Task 13's own success criterion was "total trending down," not a per-skill hard cap (confirmed: 31,227 → 25,765 raw words, see Step 3).
- `ukit memory list --pending` / `approve` / `reject` / `hygiene`: all run without crashing. Seeding a real pattern candidate and approving it end-to-end (same project) worked correctly — candidate moved from pending to `project.conventions`. **Two real gaps found here**, see "What failed" below.
- **executing-plans** (Preflight checklist + Blocker Classifier): live-triggered continuously for the entire 17-task execution of this plan, including a real blocker classification (the `packageArtifact.test.js` size-threshold failure was classified and escalated to the human via `AskUserQuestion` rather than guessed at) — the strongest possible regression evidence, since it is the actual mechanism that executed this whole release, not a toy run.
- **handoff-planner**: live-triggered twice via real subagent runs against scratch projects.
  - Normal-sized request ("add a CSV export button"): Scope Check correctly did **not** fire (single subsystem); `PLAN.md` + 4 task files written; `PLANNER_MODEL` footer present; common case unchanged.
  - Oversized multi-subsystem request ("CRM + AI chatbot + billing + analytics + mobile app"): Scope Check correctly **did** fire, produced the decomposition table (`Scope complexity: HIGH`, 5 detected systems, recommended per-module planning), and correctly wrote **no** `PLAN.md`/task files — this is the regression-sensitive case per the plan, and it passed.
- **code-reviewer**: live-triggered in `spec` mode via a real subagent run against `docs/plans/2026-08-09-ukit-v2.0-superpowers-upgrade-plan.md`. `REVIEW_TARGET_TYPE=spec` dispatch worked correctly (skipped model-isolation check, verification re-run, and task-file append — all code-mode-only steps), produced the exact 5-category output format (Completeness/Consistency/Clarity/Scope/YAGNI). Along the way it found one genuinely live, currently-relevant gap (see "What failed"/"Fixed inline" below); its other findings are prose critique of the plan document itself, which is now fully executed and historical, so not actionable.
  `code` mode (default) was verified via diff instead of a live run: `git diff 379f714 -- templates/.claude/agents/code-reviewer.md` shows the entire Code Review body (Inputs/Review order/Severity ladder/Output/Model isolation check/Rules) is byte-identical to pre-v2.0.0 — only re-nested one heading level under the new `REVIEW_TARGET_TYPE` dispatch. This confirms Task 6 was purely additive branching, per the plan's own "no task narrows existing documented behavior" constraint.
- `templates/CLAUDE.md`: installs and renders with **zero** unresolved `{{...}}` placeholders in the scratch project; the new "Skill Quality (maintainer-only)" section (Task 8) is present.
- Re-triggered every skill trimmed in Task 13 Step 1 (17 skills: `pptx`, `sql-optimization-patterns`, `canvas-design`, `file-organizer`, `systematic-debugging`, `docs-manager`, `test-driven-development`, `duraone`, `docx`, `testing-anti-patterns`, `pdf-processing-pro`, `pdf`, `root-cause-tracing`, `debugging-toolkit`, `subagent-driven-development`, `verification-before-completion`, `sharing-skills`) via a structural integrity check: every companion-file link in each trimmed `SKILL.md` resolves to a real, non-trivial file (smallest is 652 bytes, none are stub-sized). No broken pointers, confirming the trim relocated content rather than silently dropping it.

### Step 3 — Baseline comparison

| Metric | Pre-plan baseline | v2.0.0 | Delta |
|---|---|---|---|
| Tests passing | 785 (53 files) | 810 (56 files) | **+25 tests, +3 files** — all net-additive (`skillProfile.test.js`, `auditSkill.test.js`, `patternCandidates.test.js`), no existing test weakened |
| Skill word count (`wc -w templates/.claude/skills/*/SKILL.md`) | **31,227** | **25,765** | **-17.5%** (independently confirmed against the captured baseline file, not just asserted) |
| Skill count | 35 (`SKILL.md` files) | 37 | +2 (`skill-quality`, `project-learning`) |
| `ukit doctor` default output shape | baseline captured | unchanged | ✓ no new checks leaked into default output |

## What failed

Two gaps found in the new Project Pattern Learning CLI (`ukit memory`), both new-in-2.0.0 surface, not regressions:

1. **`approve`/`reject` are single-project-scoped, but `list --pending` is cross-project.** `list --pending` scans every project file under the shared `.ukit/storage/memory/projects/` directory (supports monorepos with multiple detected project names sharing one runtime), but `approve <id>`/`reject <id>` only resolve candidates against the *currently detected* project (`detectProjectContext(projectRoot).project.name`), with no `--project` override flag (unlike `hygiene`, which has one). A candidate belonging to a sibling project in the same monorepo shows up in `list --pending` but fails `approve`/`reject` with a confusing "Pattern candidate not found" — the id is real, it's just scoped to the wrong project.
2. **Approved conventions are invisible in `ukit memory list`.** `resolvePatternCandidate()` moves an approved candidate's text into `memory.conventions`, but `summarizeProjectMemory()` (used by `ukit memory list`, no flag) only reports `decisions.length` and `techStack` — it never counts or surfaces `conventions`. After a successful approval there is no CLI-visible confirmation beyond the one-line `[UKit] Approved <id>.` message; a user has to read the raw `.ukit/storage/memory/projects/<id>.json` to see the result.

Deferred to Task 17 — file: `src/cli/commands/memory.js` (`approve`/`reject` project-id resolution) and `src/core/memory/store.js` (`summarizeProjectMemory`).

## What got fixed inline (this signoff pass)

- **Missing self-hosted mirror**: `.claude/skills/skill-quality/` did not exist in this repo, even though a real `ukit install` genuinely ships `skill-quality` to every target project's `.claude/skills/` (confirmed in the scratch dogfood test) — found by the live code-reviewer spec-mode run, which flagged that this repo's own Global Constraint ("every task that touches a `templates/...` file must also confirm the mirrored `.claude/...` copy is regenerated") was violated for this one skill. Fixed by copying the 4 files from `templates/.claude/skills/skill-quality/` to `.claude/skills/skill-quality/`; confirmed byte-identical via `diff -rq`. (This is a local, gitignored dev-mirror file, not a git-tracked change.)
- **Pre-existing gitignore gap** (found during Task 15's commit, documented in `docs/WORKLOG.md`): `templates/.gitignore`'s bare `.claude/` rule was silently excluding new files under `templates/.claude/skills/**` from `git add -A`. Force-added this plan's own 6 new files (`skill-quality/*`, `project-learning/SKILL.md`, and 4 Task-13 companion files) into the v2.0.0 commit; older, unrelated untracked companion files were left alone and flagged separately for a maintainer decision, since they predate this plan.

## Dead-code deletion log (from Task 13 Step 2, carried forward)

Investigated `src/` and `scripts/` (71 files) for zero-call-site candidates, per the plan's two-condition gate (zero call sites + `yarn test` stays green). Deleted 3 trivial barrel `index.js` re-export files with zero importers anywhere in the repo: `src/core/router/index.js`, `src/core/validation/index.js`, `src/core/memory/index.js`. Did **not** delete `src/core/router/{router,advisor}.js` or `src/core/validation/{validator,confidence}.js` — `git log` confirms these shipped in v1.1.0 (2026-04-21), predating this plan; they implement the documented 3-Tier Model Routing / Adaptive Autonomy validation behavior but are only imported by their own dedicated test files. Flagged for a separate maintainer decision (wire in vs. remove), not silently deleted.

## What remains intentionally unchanged

- the CLI binary name (`ukit`) and the single human-facing command (`ukit install`)
- the owned npm scope (`@ngockhoale/ukit`)
- pattern-learning's human-approval-required, project-local-only scope
- every modified skill/agent's documented behavior for its pre-existing (non-new) triggers

## Verification evidence

```bash
yarn test            # 810/810 passed, 56 files
yarn test:artifact    # 6/6 passed
yarn test:release-core # 804/804 passed, 55 files
```

## Final statement

**Sign-off outcome:** UKit `2.0.0` is approved to ship. No regressions found against v1.6.8 behavior across full automated regression, dogfooded install/doctor/memory flows, and live-triggered skill/agent checks (including the two most regression-sensitive cases: handoff-planner's Scope Explosion Detector on an oversized request, and code-reviewer's new spec-review branch). Two new-in-2.0.0 gaps in the Project Pattern Learning CLI, and one missing self-hosted skill mirror, were found; the mirror is fixed in this pass, and the two CLI gaps are deferred to v2.0.1 (Task 17) per the plan's own signoff-gate process.
