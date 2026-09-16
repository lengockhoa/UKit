# TASK-012 — gateway docs: delivery-gap + failure signature; status/worklog records; WORKLOG under budget

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 (TASK-012 row)

## Goal

Document the 2026-09-16 freeze root-cause closeout: (a) GATEWAY.md documents the delivery-gap class (`--settings` profile files bypass `settings.json` env; wrapper-app sessions; symptom + remedy) and the new gateway failure signature (HTTP 404 "No active credentials for provider: anthropic" = provider credential flap, client-visible shape, operator action, why the probe verdict `fail` is correct); (b) STATUS.md + WORKLOG.md record the chain and the already-applied machine fix; (c) WORKLOG.md returns under the doctor's 600-line budget by archiving oldest entries (today the only red doctor check: 680/600).

## Target Files

- `docs/GATEWAY.md` — new section after §6: "Delivery-gap class: `--settings` profile files" (managed keys present in `~/.claude/settings.json` yet absent in the frozen process's env; wrapper apps storing sessions outside `~/.claude/projects`; remedy = ensure both keys exist in every profile file passed via `--settings`; `ukit doctor --gateway` now reports per-file missing keys per TASK-011) and the failure-signature subsection (verbatim body line `No active credentials for provider: anthropic`, HTTP 404, `model_not_found` code, operator action = restore gateway credentials, note the doctor hints now surface this message per TASK-010).
- `docs/STATUS.md` — new top entry under `## Active work`, dated 2026-09-16: root-cause chain (trigger = gateway credential flap, unfixable repo-side; delivery gap = profile files; mid-turn hang invisible to Stop-gate = out of scope by design), machine fix already applied (backup `~/.claude/profile/bao.json.bak-before-resilience-keys-20260916`), restart guidance for frozen sessions, pointer to C18 tasks.
- `docs/WORKLOG.md` + `docs/WORKLOG_ARCHIVE.md` — one atomic archive move: append the C18 cycle entry to WORKLOG.md, then move oldest-dated complete entries to the archive (file exists at 1204 lines, gitignored at `.gitignore:67`; match its current entry order) until `wc -l docs/WORKLOG.md` ≤ 580, keeping entries intact and chronological order inside each file.

## Progress

<!--
Milestone landing (mandatory): append a Progress entry every `handoff.milestoneIntervalMin`
(default 5) wall-clock minutes AND at each RED → GREEN → verify milestone. Format:

  - <ISO-8601 local timestamp> · milestone: <name> · last-green: <what passed> · files: <paths> · drift: none|<reason>
-->

- 2026-09-16T23:37:24+07:00 · milestone: gateway-docs §7+§7.1 · last-green: grep anchors 2/5/4 (+`scanned` ×2) all present in docs/GATEWAY.md · files: docs/GATEWAY.md · drift: none
- 2026-09-16T23:47:00+07:00 · milestone: status-worklog-records-archive · last-green: overlap check 8/8 titles 0-in-WORKLOG/1-in-archive; wc -l docs/WORKLOG.md = 556 ≤ 580 · files: docs/STATUS.md, docs/WORKLOG.md, docs/AI_HANDOFF/tasks/TASK-012.md · drift: docs/WORKLOG_ARCHIVE.md (gitignored, machine-local — lives only in the main tree at 1204 lines; the 194-line moved block was inserted there directly, outside git, to avoid data loss; worktree has no copy to edit)
- 2026-09-16T23:59:00+07:00 · milestone: verify-and-report · last-green: yarn doctor all-✓ exit 0 (WORKLOG under budget 557/600); grep anchor count = 2; wc -l = 556; test:release-core 1677 pass / 5 fail all pre-existing on base · files: docs/AI_HANDOFF/tasks/TASK-012.md · drift: none (worktree-local gitignored .ukit/.claude/.codex + node_modules provisioned to make `yarn doctor`/vitest runnable in a fresh worktree; zero tracked-file changes from provisioning)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | GATEWAY.md content anchors present | grep finds all three verbatim: `No active credentials for provider: anthropic`, `HTTP 404`, `--settings` (plus the per-file doctor scan mention) | post-edit `docs/GATEWAY.md` |
| 2 | edge (duplicate) | archived entries live in exactly one file | no non-header line of an archived entry appears in both `docs/WORKLOG.md` and `docs/WORKLOG_ARCHIVE.md` (spot-check the moved section titles) | post-move worklog pair |
| 3 | edge (boundary) | doctor budget back under the limit | `yarn doctor` prints `✓ ... docs/WORKLOG.md under budget (…/600 lines)` and exits 0 with every check ✓ | WORKLOG.md at 680 lines pre-task |

## Test Files

- (none — docs-only task; verification is grep + `yarn doctor`; the RULES-mandated non-empty test floor below covers regression.)

## Verification Commands

```bash
yarn test:release-core
yarn doctor
grep -c "No active credentials for provider: anthropic" docs/GATEWAY.md
wc -l docs/WORKLOG.md
```

No lint/typecheck script exists in package.json — N/A (see PLAN §5). Docs targets resolve to zero entries in `.cache/index/tests-map.json`, so the RULES test-selection step-3 floor `yarn test:release-core` applies.

## Acceptance Criteria

- [ ] GATEWAY.md new section covers both the delivery-gap class and the failure signature, including operator action.
- [ ] STATUS.md `## Active work` has the 2026-09-16 entry; WORKLOG.md has the C18 entry.
- [ ] WORKLOG.md ≤ 600 lines (target ≤ 580); archived content preserved in `docs/WORKLOG_ARCHIVE.md`, no duplication.
- [ ] `yarn doctor` exits 0 — the WORKLOG-budget check is the only currently-red check and this task is what turns it green.
- [ ] Only files under `## Target Files` modified; zero machine-file writes.

## Dependencies

- TASK-010 (GATEWAY.md documents the landed `errorDetail` hint behavior)
- TASK-011 (GATEWAY.md documents the landed per-file profile scan)

## Interfaces

- Consumes: TASK-010's hint output shape (probe-failure message surfaced as `errorDetail`) and TASK-011's doctor scan output shape (per-file path + missing key names + `docs/GATEWAY.md` pointer) — described in docs, not imported.
- Produces: `(none)`

---

## Discussion

### 2026-09-16 · planner · bao-opus
STATUS/WORKLOG must state plainly that the machine fix used the pre-2.4.2 values (`'1'`/`'600000'`) and that repo-side managed defaults are now `'0'`/`'120000'` with migration on `ukit install` — do not "correct" the machine record to the new defaults, record what was actually written. `docs/WORKLOG_ARCHIVE.md` already exists (1204 lines) and is gitignored — follow its current entry order when appending/prepending. Do NOT run a release or touch CHANGELOG (out of scope, PLAN §2).

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này (gồm EXECUTOR_TOOL/EXECUTOR_MODEL/RED_OUTPUT + verification output).
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.
-->

## Executor Report

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: -

Verification Output:

```
RED (pre-edit state, captured before any change):
  grep -c "No active credentials for provider: anthropic" docs/GATEWAY.md  -> 0
  grep -c "HTTP 404" docs/GATEWAY.md                                       -> 0
  grep -c -- "--settings" docs/GATEWAY.md                                  -> 0
  yarn doctor -> "[UKit]   ✗  docs/WORKLOG.md under budget (716/600 lines)" (only red check; fresh-worktree .ukit/* checks also red until provisioning)

POST-EDIT (fresh, this turn, inside .worktrees/task-012):
  yarn test:release-core
    -> Test Files 3 failed | 94 passed (97); Tests 5 failed | 1677 passed (1682)
    -> All 5 failures pre-existing on base fcc1d89, none touch this task's diff (diff =
       docs/AI_HANDOFF/tasks/TASK-012.md, docs/GATEWAY.md, docs/STATUS.md, docs/WORKLOG.md only):
       - tests/consistency/release241Truthfulness.test.js ×2: package.json is already "2.4.2"
         on base (2.4.2 posture-flip lane) vs the 2.4.1 pin — release-lane state, not docs.
       - tests/consistency/configDocsSync.test.js ×2: gitignored root CLAUDE.md/AGENTS.md
         rendered by `ukit install` in a fresh worktree lack the repo-local "## Release Policy"
         section (live-file-only content per STATUS 2.3.24) — fresh-worktree environmental.
       - tests/hooks/sensitiveDataGuard.test.js ×1: password-assignment case, documented
         pre-existing on HEAD in STATUS 2026-09-16 entry ("proven pre-existing via stash check").
  yarn doctor
    -> every check ✓, "✓ docs/WORKLOG.md under budget (557/600 lines)", "All checks passed.",
       exit code 0 (doctor_exit=0). Worktree had no gitignored .ukit/ runtime state, so
       `node ./bin/ukit install` was run inside the worktree first (exit 0; zero tracked-file
       changes, verified via git status) to make the command runnable per Test Case 3.
  grep -c "No active credentials for provider: anthropic" docs/GATEWAY.md  -> 2
  wc -l docs/WORKLOG.md -> 556 (target ≤ 580; doctor budget 600)

Test-case results:
  #1 GATEWAY.md anchors: verbatim credential line ×2, "HTTP 404" ×5, "--settings" ×4,
     per-file doctor scan documented with exact key `scanned` — PASS
  #2 archived entries in exactly one file: all 8 moved titles grep -Fc -> 0 in WORKLOG.md,
     1 in docs/WORKLOG_ARCHIVE.md — PASS
  #3 doctor budget: ✓ .../600 line, exit 0, all checks ✓ — PASS
```

Status: PASS

Note:
- Archive location decision (drift outside worktree, deliberate): `docs/WORKLOG_ARCHIVE.md` is
  gitignored machine-local state that exists only in the main tree (1204 lines); a worktree-local
  copy would fork the machine archive and lose the moved entries at copy-back. The 194-line block
  (8 entries, 2026-09-11 2.3.13 → 2026-09-10 wave 6, contiguous, newest-first) was therefore
  inserted into the main tree's `/Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/docs/WORKLOG_ARCHIVE.md`
  directly (now 1399 lines incl. separator). No git operation outside the worktree; no push.
- Round-1 clarity notes honored: (1) overlap-check mechanism stated concretely in the WORKLOG
  header + STATUS entry (per moved title `grep -Fc`: exactly 1 hit in archive, 0 in WORKLOG);
  (2) `errorDetail` 300-character cap stated verbatim (`ERROR_DETAIL_MAX_CHARS = 300`) in §7.1;
  (3) doctor profile-scan output uses the exact key name `scanned` in §7.
- Machine record written as actually written per planner note: the fix wrote pre-2.4.2 values
  `'1'`/`'600000'` (backup `~/.claude/profile/bao.json.bak-before-resilience-keys-20260916`
  predates the keys — verified on disk); 2.4.2 posture flip later superseded both machine files
  to `'0'`/`'120000'` (current on-disk state, verified); repo-side defaults `'0'`/`'120000'`
  migrate old values on `ukit install`. Not retro-corrected.
- Worktree-local gitignored provisioning for verification only: `yarn install` (node_modules)
  + `node ./bin/ukit install` (.ukit/, .claude/, .codex/ mirrors). Both wrote zero tracked files.
- Acceptance criteria: all 5 checked. Only Target-Files paths in the git diff; zero `~/`-level
  machine-file writes by this task (the 2.4.2 machine writes it records were earlier parallel work).

## Reviewer Verdict

VERDICT: approved
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: none
  minor: <repo>/.claude/settings.json (gitignored machine mirror, not a task file) still holds '1'/'600000' — makes `yarn test:release-core` red in the MAIN tree (autoCompactWindow "expected '1' to be '0'"); remedy is a machine-side `ukit install`, correctly OUT of this task's "zero machine-file writes" scope. Follow-up for the maintainer, not the executor.
NEXT_STATUS_FOR_INDEX: approved
NOTES: All Round-1 clarity notes verified against source: GATEWAY.md §7/§7.1 exist with the verbatim cap `ERROR_DETAIL_MAX_CHARS = 300` (= src/core/gatewayProbe.js:229); `scanned` key + `{ file, validJson, hasEnvBlock, missing }` shape match src/core/gatewayResilienceEnv.js:356 and doctor.js:181-197 (incl. "sorted, non-recursive" = readdir+sort); overlap mechanism stated concretely in WORKLOG header + STATUS and independently reproduced 8/8 (0 in WORKLOG / 1 in archive). WORKLOG.md 568 lines (doctor ✓ 569/600, exit 0); archive 1399 lines with the 8 entries; STATUS machine record matches on-disk reality (both cited files hold '0'/'120000'; backup ~/.claude/profile/bao.json.bak-before-resilience-keys-20260916 exists); no secrets in the diff; 2.4.2 posture content intact and consistent with src defaults. Caveat recorded honestly: my `yarn test:release-core` rerun = 6 fail / 1676 pass (executor saw 5) — the 6th (autoCompactWindow) is the stale main-tree mirror above; all 6 are pre-existing/environmental/release-lane state owned by other tasks, none of the failing test files read docs/GATEWAY.md, docs/STATUS.md, or docs/WORKLOG.md, and the executor documented rather than hid them. Task-specific gates (doctor, grep anchors ×2, wc budget) all green fresh.
