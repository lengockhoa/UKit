# TASK-015 — executor milestone protocol: ## Progress, milestone commits, drift rule, resume

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (Milestone protocol), §4, §5, §7

## Goal

Make long executor runs land work to disk continuously: the task template gains `- Size:` + `## Progress`,
the feature-implementer contract gains a milestone cadence (append a timestamped Progress entry AND make
a milestone commit on its worktree branch every ~`handoff.milestoneIntervalMin` (default 5) wall-clock OR
at each RED→GREEN→verify milestone), entries re-state changed files with a one-line drift excuse when
they leave `## Target Files`, and a respawned executor resumes from the last green milestone. A small
pure guard module turns Progress hygiene into checkable data.

## Target Files

Committed truth:

- `templates/docs/AI_HANDOFF/tasks/_TEMPLATE.md` — add `- Size: S|M|L` header field (runtime budgets key off it; default M when missing) and a `## Progress` section between Interfaces and Discussion with the fixed entry format:
  `- <ISO-8601 local timestamp, e.g. 2026-09-12T10:30+07:00> · milestone: <name> · last-green: <what passed, e.g. tests/core/x.test.js 6/6> · files: <comma-separated paths> · drift: none|<one line why>`
- `docs/AI_HANDOFF/tasks/_TEMPLATE.md` — byte-identical active copy of the above.
- `templates/.claude/agents/feature-implementer.md` — Handoff-mode workflow gains "Milestone landing (mandatory)": the cadence rule, the Progress entry format, the milestone-commit-on-worktree-branch rule, the scope-drift one-liner rule, the respawn rule ("read `## Progress`, continue from the last green milestone — do not restart or re-plan"), and the explicit reassurance that copy-back diffs `git diff` against base so milestone commits change nothing about copy-back. Do NOT restate `5` minutes as a number — reference `handoff.milestoneIntervalMin`. Do NOT touch frontmatter.
- `templates/.omp/agents/feature-implementer.md` — port the same body change (frontmatter stays `model: "@code"`, lowercase tools with `ast_edit`).
- `templates/.claude/commands/ukit/handoff-fullstack.md` — 3b's absolute "DO NOT run: git add, git commit, git push" line becomes scoped: milestone commits INSIDE your own worktree are required by the milestone protocol; never commit outside your worktree, never push.
- `src/core/taskProgressGuard.js` — (new) pure checker. Export `checkMilestoneProgress({ markdown, now = Date.now(), milestoneIntervalMin = 5 })` → `{ ok: boolean, violations: Array<{ type: 'no-progress'|'stale-milestone'|'undeclared-drift'|'malformed-entry', detail: string }> }`. Rules: a task carrying an Executor Report must have ≥1 `## Progress` entry; the newest entry (max timestamp, not last line) must be within `2 × milestoneIntervalMin` of `now`; every `files:` path must appear under `## Target Files` unless the entry's `drift:` field carries a reason; entries with unparseable timestamps are `malformed-entry`.

Active mirrors (byte-identical, MAIN tree only):

- `.claude/agents/feature-implementer.md`, `.omp/agents/feature-implementer.md`, `.claude/commands/ukit/handoff-fullstack.md`.

Note: `templates/.claude/commands/ukit/handoff-fullstack.md` and the active `.claude/commands/ukit/handoff-fullstack.md` are BOTH committed (the only committed active `.claude` file) — edit both, keep byte-identical. 6 logical file units total (PLAN §2 counting).

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | well-formed Progress history passes | `checkMilestoneProgress` returns `{ ok: true, violations: [] }` | task md: Target Files with `src/a.js`, `src/b.js`; two ascending ISO entries, newest ~1 min before `now`, files ⊆ Target Files, `drift: none` |
| 2 | edge structural | Executor Report without Progress section | violation `no-progress` naming the missing section | md with `## Executor Report`, no `## Progress` |
| 3 | edge boundary | staleness threshold is exactly 2× interval | newest entry exactly `2 × 5 = 10` min old → `ok`; 11 min old → `stale-milestone` (strictly-beyond fails) | same fixture, `now` param moved |
| 4 | edge drift | out-of-target file needs a drift reason | entry listing `src/c.js` (not in Target Files) with `drift: none` → `undeclared-drift`; same entry with `drift: reviewer asked for helper extraction` → `ok` | otherwise-valid fixture, two variants |
| 5 | edge malformed | unparseable Progress timestamp | entry `- not-a-date · milestone: x · ...` → violation `malformed-entry`, no exception thrown | fixture with one garbage entry among valid ones |
| 6 | edge ordering | newest = max timestamp, not last line | entries written newest-first → still `ok` / stale computed from the max, and no crash | reversed-order fixture |
| 7 | ship contract | protocol text landed everywhere it must | `templates/docs/AI_HANDOFF/tasks/_TEMPLATE.md` AND `docs/AI_HANDOFF/tasks/_TEMPLATE.md` both contain `## Progress` and `- Size:`; `templates/.claude/agents/feature-implementer.md` AND `templates/.omp/agents/feature-implementer.md` both contain `handoff.milestoneIntervalMin`, a milestone-commit clause, a "copy-back ... unaffected"-style clause, and a resume-from-last-green clause; `templates/.claude/commands/ukit/handoff-fullstack.md` contains the scoped commit rule and NO LONGER contains the exact string `DO NOT run: git add, git commit, git push`; template↔active copies are byte-identical (read via `readFileSync().equals()`) | reads committed templates + active copies (byte test needs actives — mark this assertion to skip silently when the active path does not exist, so the suite stays worktree-safe) |

## Test Files

- `tests/core/taskProgressGuard.test.js` — (new) cases 1-6; fixed `now` injected so nothing sleeps; style of `tests/core/diffPlan.test.js`.
- `tests/handoff/cycle12/milestoneProtocol.test.mjs` — (new) case 7; source-grep contract style of `tests/handoff/cycle7/test-selection-policy.test.mjs`; reads committed `templates/` paths (worktree-safe), active-copy byte checks guarded by `existsSync`.

## Verification Commands

```bash
yarn vitest run tests/core/taskProgressGuard.test.js tests/handoff/cycle12/milestoneProtocol.test.mjs
```

Main tree, after copy-back (active-mirror byte parity + omp parity; ENOENT inside worktrees is environmental):

```bash
yarn vitest run tests/consistency/configDocsSync.test.js tests/consistency/ompAgentParity.test.js tests/consistency/ompCommandParity.test.js
```

No lint/typecheck script exists in this repo (PLAN §5) — nothing to add.

## Acceptance Criteria

- [ ] All 7 test cases pass via the command above (cases 1-6 RED before `taskProgressGuard.js` exists).
- [ ] Both `_TEMPLATE.md` copies byte-identical, carrying `- Size:` + `## Progress` + the documented entry format.
- [ ] feature-implementer updated in all 4 copies (templates + actives, claude + omp); frontmatter untouched; parity suite green in main tree.
- [ ] `handoff-fullstack.md` (both committed copies) carries the scoped commit rule; no absolute do-not-commit line remains.
- [ ] No numeric cadence value restated in any `.md` edit (stale-number guard stays green in main tree).
- [ ] Existing C12 task files (TASK-014/015/016) still parse — the template change must not break the current cycle's own task files.
- [ ] CHANGELOG/version: N/A this cycle (PLAN §2).
- [ ] Reviewer verdict appended; reviewer model differs from EXECUTOR_MODEL.

## Dependencies

- (none)

## Interfaces

- Consumes: (none).
- Produces: `checkMilestoneProgress({ markdown, now?, milestoneIntervalMin? })` → `{ ok, violations }` from `src/core/taskProgressGuard.js`; the `- Size: S|M|L` task-header field and the `## Progress` entry format (ISO timestamp first token after `- `), which TASK-016's watchdog consumes by convention — TASK-016 deliberately re-implements a minimal parser instead of importing this module (shipped runtime twins cannot import `src/`; PLAN §3).

---

## Discussion

### 2026-09-12 · planner · bao-opus
Coupling decision per the C12 brief: Progress-hygiene checking lives HERE as its own tiny module, not
as an extension of TASK-014's validator, and the watchdog (TASK-016) keeps its own ~15-line parser —
three-way file disjointness in one wave beats DRY across waves. Drift between the two parsers is
bounded by the fixed entry format documented in the template; if the format ever changes, both the
guard and the watchdog tests fail on their own fixtures. The executor should ALSO update the three
live C12 task files' headers with `- Size:` when touching the template? — NO: out of scope, the
watchdog defaults to M when the field is missing; retrofitting current task files would touch files
owned by other tasks in this wave.

(chưa có comment khác)

---

<!-- Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này. -->
<!-- Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report. -->
