# TASK-018 — Fix milestone guard: read Progress entries across ALL `## Progress` sections

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2/§3 (Cycle C13)

## Goal

`src/core/taskProgressGuard.js` slices only the FIRST `## Progress` section of a task file. Real
task files accumulate DUPLICATE `## Progress` sections because executors append report blocks after
the body (TASK-014 has three; TASK-015 has two). When the newest milestone entry lives in a later
section, the guard false-fires `stale-milestone` — probe reproduction: guard reported
"newest entry is 540 min old" for an entry 5 minutes old. Fix: collect entries across every
`## Progress` section, matching the shipped watchdog runtime twin which already scans whole
markdown. No API or violation-type changes.

## Target Files

- `src/core/taskProgressGuard.js` — collect parsed entries from every `## Progress` section (global heading scan + per-section slice + concat) before the existing max-timestamp / drift / malformed logic
- `tests/core/taskProgressGuard.test.js` — regression + edge tests (keep all current cases green)

## Progress

<!--
Milestone landing (mandatory): append a Progress entry every `handoff.milestoneIntervalMin`
(default 5) wall-clock minutes AND at each RED → GREEN → verify milestone. Format is fixed so
`src/core/taskProgressGuard.js` can audit it:

  - <ISO-8601 local timestamp> · milestone: <name> · last-green: <what passed> · files: <comma-separated paths> · drift: none|<one line why>
-->
- 2026-09-12T09:13:10+07:00 · milestone: green · last-green: taskProgressGuard test file passes 10/10 · files: src/core/taskProgressGuard.js, tests/core/taskProgressGuard.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression (bug fix) | newest entry in an APPENDED later `## Progress` section, fresh | RED on current code (false `stale-milestone`), GREEN after fix: `{ok:true, violations:[]}` | TASK-014-style fixture: `## Target Files` (1 bullet) + `## Progress` with an old entry + an appended executor-report block (real heading per _TEMPLATE.md) + a second `## Progress` with a fresh entry (now − entry < 2 × interval) |
| 2 | happy | newest = max timestamp across ALL sections | stale entries in the first section do NOT mask a fresh entry in the last → `ok:true`; and with the entries swapped (fresh first, stale last) the stale one is still evaluated, verdict from the true max | two multi-section fixtures |
| 3 | edge (staleness) | ALL sections stale | `stale-milestone` fires with age computed from the newest timestamp across all sections (not from the first section alone) | stale multi-section fixture |
| 4 | edge (malformed) | unparseable timestamp in a LATER section | `malformed-entry` violation carrying that entry's raw line, no exception | bad-timestamp fixture |
| 5 | edge (drift) | later-section entry lists a file outside `## Target Files` with `drift: none` | `undeclared-drift` still fires (target-file collection via first `## Target Files` slice untouched) | drift fixture |

## Test Files

- `tests/core/taskProgressGuard.test.js` — extend the existing suite.

## Verification Commands

```bash
yarn vitest run tests/core/taskProgressGuard.test.js
```

## Acceptance Criteria

- [ ] Test 1 fails (RED) against current source and passes (GREEN) after the fix.
- [ ] Entries from every `## Progress` section are evaluated; verdicts use the max parsed timestamp
  across all sections.
- [ ] Existing behaviors preserved: `no-progress` when the report exists but no `## Progress`;
  staleness boundary strictly-greater (`ageMs > 2 × interval`); `malformed-entry` never throws;
  `undeclared-drift` semantics unchanged; no-report shortcut (`ok:true`) unchanged.
- [ ] No signature change: `checkMilestoneProgress({ markdown, now, milestoneIntervalMin })` and
  violation `type` names stay identical.
- [ ] All pre-existing cases in `tests/core/taskProgressGuard.test.js` still pass.

## Dependencies

- (none)

## Interfaces

- Consumes: (none) — pure module.
- Produces: `checkMilestoneProgress({ markdown, now, milestoneIntervalMin }) → { ok: boolean, violations: [{ type: 'no-progress'|'stale-milestone'|'undeclared-drift'|'malformed-entry', detail: string }] }` — signature and violation types UNCHANGED (documented parser for the executor milestone protocol per `.claude/agents/feature-implementer.md`; future watchdog integration reads this shape).

---

## Discussion

### 2026-09-12 · planner · bao-opus
Audit evidence (node probe against current source): markdown with `## Progress` (old entry
2026-09-12T01:00+00:00) + an appended executor-report section (real heading per _TEMPLATE.md) +
a second `## Progress` (fresh entry 2026-09-12T09:55+00:00), now=10:00Z →
`{ok:false, violations:[{type:'stale-milestone', detail:'newest entry is 540 min old; threshold is
10 min'}]}`. Root cause: `sliceSection(markdown, PROGRESS_HEADING)` returns only the first match,
and the staleness check sees only its entries. Real files hit this: TASK-014.md has `## Progress`
at lines 114, 196, 199 — the newest entries live in the LAST one.

Validator gate note (2026-09-12, planner): current validator verdict on THIS file is
`needs_breakdown` with a single `missing-field: required section '## Test Cases' is missing or empty`
— dismissed: out of scope for this task (the section exists under the template-mandated heading
`## Test Cases (REQUIRED — TDD)`; the parser defect is TASK-017's fix, not this task's). No other
reasons fired (targets/tests/minutes ok).

→ @executor: implementation sketch — find ALL `PROGRESS_HEADING` matches (use a separate global
regex instance so the existence `.test()` stays non-global), slice from each match to the next
`\n##\s+` heading (reuse the existing end-of-section logic), run `collectProgressEntries` per slice
and concatenate. Do NOT change violation shapes, the boundary rule, or `collectTargetFiles`
(`## Target Files` is not duplicated in practice). The shipped watchdog runtime
(`templates/.claude/ukit/runtime/task-watchdog.mjs`) already `matchAll`s the whole markdown — after
this fix the two parsers agree; do not touch the watchdog.

---

<!--
Phase 3 executor append the report section BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append the verdict section BÊN DƯỚI Executor Report.
-->

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: -
RED_OUTPUT: 
```text
yarn run v1.22.22
$ /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-018/node_modules/.bin/vitest run tests/core/taskProgressGuard.test.js

 RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-018

 ❯ tests/core/taskProgressGuard.test.js (10 tests | 2 failed) 7ms
   × checkMilestoneProgress > uses the maximum timestamp across all Progress sections 3ms
     → expected false to be true // Object.is equality
   × checkMilestoneProgress > reports malformed timestamps in a later Progress section 0ms
     → expected true to be false // Object.is equality

⎯⎯⎯⎯⎯⎯⎯ Failed Tests 2 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  tests/core/taskProgressGuard.test.js > checkMilestoneProgress > uses the maximum timestamp across all Progress sections
AssertionError: expected false to be true // Object.is equality

- Expected
+ Received

- true
+ false

 ❯ tests/core/taskProgressGuard.test.js:75:75
     73| 
     74|     expect(checkMilestoneProgress({ markdown: freshFirst, now: NOW }).ok).toBe(true);
     75|     expect(checkMilestoneProgress({ markdown: staleFirst, now: NOW }).ok).toBe(true);
     |                                                                           ^

 FAIL  tests/core/taskProgressGuard.test.js > reports malformed timestamps in a later Progress section
AssertionError: expected true to be false // Object.is equality

- Expected
+ Received

- false
+ true

 ❯ tests/core/taskProgressGuard.test.js:84:23
     82|     ]);
     83|     const result = checkMilestoneProgress({ markdown: md, now: NOW });
     84|     expect(result.ok).toBe(false);
     |                       ^

 Test Files 1 failed (1 total)
 Tests 8 passed | 2 failed
```
Verification Output: 
```text
yarn run v1.22.22
$ /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-018/node_modules/.bin/vitest run tests/core/taskProgressGuard.test.js

 RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-018

 ✓ tests/core/taskProgressGuard.test.js (10 tests) 4ms

 Test Files 1 passed (1)
 Tests 10 passed (10)
 Start at 09:13:36
 Duration 255ms (transform 15ms, setup 0ms, collect 14ms, tests 4ms, environment 0ms, prepare 30ms)

Done in 0.68s
```
Status: PASS
Note: none
Any issues: none
Files changed: src/core/taskProgressGuard.js, tests/core/taskProgressGuard.test.js
Next: ready for review

## Discussion
### 2026-09-12 · executor · claude-code/bao-sonnet
Collected entries from every `## Progress` section with a separate global heading scan; retained the existing first-section target-file behavior and violation shapes.

## Progress
- 2026-09-12T10:06:20+07:00 · milestone: fix-review-findings · last-green: new all-stale multi-section fixture discriminates against first-section-only parsing; verification test passes 11/11 · files: src/core/taskProgressGuard.js, tests/core/taskProgressGuard.test.js · drift: none

## Executor Report (fix round 1)
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: -
RED_OUTPUT: Actual pre-fix run with `collectAllProgressEntries` temporarily restored to first-section-only parsing:
```text
 RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-018

 ❯ tests/core/taskProgressGuard.test.js (11 tests | 4 failed)
   × checkMilestoneProgress > checks a fresh entry in an appended later Progress section
     → expected { ok: false, violations: [ { …(2) } ] } to deeply equal { ok: true, violations: [] }
   × checkMilestoneProgress > uses the maximum timestamp across all Progress sections
     → expected false to be true // Object.is equality
   × checkMilestoneProgress > reports malformed timestamps in a later Progress section
     → expected true to be false // Object.is equality
   × checkMilestoneProgress > uses the newest timestamp across all sections when every entry is stale
     → expected [ { type: 'stale-milestone', …(1) } ] to deep equally contain { type: 'stale-milestone', …(1) }

 FAIL  tests/core/taskProgressGuard.test.js > checkMilestoneProgress > uses the newest timestamp across all sections when every entry is stale
AssertionError: expected [ { type: 'stale-milestone', …(1) } ] to deep equally contain { type: 'stale-milestone', …(1) }
- Expected: "newest entry is 25 min old; threshold is 10 min"
+ Received: "newest entry is 90 min old; threshold is 10 min"

 Test Files 1 failed (1)
 Tests 7 passed | 4 failed
```
Verification Output: Full fresh verification command output:
```text
$ yarn vitest run tests/core/taskProgressGuard.test.js

 RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-018

 ✓ tests/core/taskProgressGuard.test.js (11 tests) 3ms

 Test Files 1 passed (1)
 Tests 11 passed (11)
 Start at 10:06:01
 Duration 170ms (transform 13ms, setup 12ms, collect 3ms, tests 3ms, environment 0ms, prepare 27ms)

Done in 0.68s
```
Status: PASS
Note: none

## Reviewer Verdict (fix round 1)
VERDICT: approved
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: none
  minor: none
NEXT_STATUS_FOR_INDEX: approved
NOTES: Re-run of `yarn vitest run tests/core/taskProgressGuard.test.js` in the main tree: 11/11 pass. New §4 case-3 fixture (two sections, entries 09:00 and 10:05 vs NOW 10:30) asserts the exact stale detail "25 min old", which first-section-only parsing cannot produce (would report 90 min); executor RED_OUTPUT confirms the discriminator empirically via temporary revert. Fixture matches §4 case 3 exactly (all sections stale, max-across-sections age); no scope creep in the 7b734cc..1ba8513 TASK-018 diff.
