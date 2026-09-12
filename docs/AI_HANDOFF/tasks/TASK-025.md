# TASK-025 — Release record 2.3.20 (version, CHANGELOG, WORKLOG, STATUS, publish dry-run, registry-parity step)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 (release), §6 (acceptance), §5 (commands)

## Goal

Cut the 2.3.20 release record: sync every version pin, write the CHANGELOG entry framed as
completing the silent-stop release class **on top of the already-published 2.3.19** (published
to npm 2026-09-13, carrying the C14 valve removal; 2.3.20 adds the C15 class-wide fixes),
refresh WORKLOG + STATUS, add the Release Policy's registry-parity check to
`verify-release.mjs` behind an opt-in `--post-publish` flag, and prove the artifact ships with
`npm publish --dry-run` + `yarn release:verify`. Real publish is executed by the orchestrator at
R5 AFTER review approval — mandated by the repo-only Release Policy (never ask) but never run by
this task (implementers work in pre-approval worktrees).

## Target Files

- `package.json` — `version` 2.3.19 → 2.3.20.
- `tests/core/packageVersion.test.js` — pin `2.3.20` (existing test) + new consistency case
  asserting `.ukit/storage/config.json` `version === pkg.version` (skip with an explicit log if
  the file is absent in a pristine checkout — never a silent pass).
- `.ukit/storage/config.json` — sync stale `"version": "2.3.18"` → `"2.3.20"` (untracked local
  runtime state; `templates/ukit/storage/config.json` uses the `{{ukit.version}}` placeholder —
  do NOT edit it).
- `CHANGELOG.md` — 2.3.20 entry at top, dated 2026-09-13: (a) closes the silent-stop class —
  no-else default path, invisible blocker, empty evidence, malformed-stdin crash, fail-open
  wrappers, omp reentrant valve (PLAN §1 paths); (b) distribution note: **completes the
  silent-stop release class on top of the already-published 2.3.19** (published to npm
  2026-09-13, registry verified, carrying the C14 valve removal) — npm is the
  distribution channel, `ukit update` pulls from npm. Do NOT describe the Release Policy as
  user-facing (it is repo/maintainer workflow, REPO-ONLY by design).
- `docs/WORKLOG.md` — C15 entry (follow the file's Budget Rules).
- `docs/STATUS.md` — current state: C15 fixes in-repo at 2.3.20, awaiting R5 publish (mandatory,
  Release Policy) + user `ukit update` on the other Mac; clear stale wording.
- `scripts/release/verify-release.mjs` — add an opt-in `--post-publish` mode: existing local
  steps stay the default untouched; with the flag, assert
  `npm view @ngockhoale/ukit version` === `package.json` version (exit 1 on mismatch, printing
  both). This encodes the Release Policy invariant "npm and git always hold the same latest
  version"; only the orchestrator can run it meaningfully (pre-publish the registry is behind).

No other file may change. Explicitly out of scope (orchestrator-owned, already persisted):
root `CLAUDE.md`, root `AGENTS.md`, `docs/PROJECT.md`, `templates/CLAUDE.md`,
`templates/AGENTS.md`.

## Progress

<!--
Append: <ISO-8601 local> · milestone: <name> · last-green: <suite N/N> · files: <paths> · drift: none|<reason>
-->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `version is 2.3.20` | `pkg.version === '2.3.20'` (existing test updated) | package.json after bump |
| 2 | edge-consistency | `runtime config version tracks the package version` | `.ukit/storage/config.json` parsed `version` equals `pkg.version`; file absent → `ctx.skip()` with a logged reason, not a silent pass | repo's own `.ukit/storage/config.json` at 2.3.20 |
| 3 | edge-shape | `version is valid semver and starts with 2.` | regex `/^\d+\.\d+\.\d+$/` + startsWith('2.') (existing test stays green) | same |

The `--post-publish` flag itself is not unit-testable offline (live registry); its acceptance is
the R5 orchestrator run recorded in PLAN §6 (stated in Discussion, not faked by a test).

## Test Files

- `tests/core/packageVersion.test.js` — all three cases.

## Verification Commands

```bash
yarn vitest run tests/core/packageVersion.test.js
npm publish --dry-run
yarn release:verify
```

`release:verify` (scripts/release/verify-release.mjs) is fully local in its default mode:
artifact smoke, `test:release-core`, `npm pack --dry-run` — the closing release gate, all
pre-publish safe. It is also this task's non-empty test-selection floor (RULES step 3: the
new `scripts/` target has no `tests-map.json` entry), satisfied inherently because
`release:verify` runs `test:release-core`. No lint/typecheck script exists in this repo (checked
package.json `scripts`) — N/A.
**Forbidden here:** real `npm publish`. Orchestrator-only at R5:
`npm publish && node scripts/release/verify-release.mjs --post-publish` (expect exit 0, i.e.
`npm view @ngockhoale/ukit version` === `2.3.20`).

## Acceptance Criteria

- [ ] `package.json` = `2.3.20`; `tests/core/packageVersion.test.js` green including the new consistency case (RED first: it fails against 2.3.18 config / 2.3.19 package before the bump).
- [ ] `.ukit/storage/config.json` version = `2.3.20`; template config untouched (placeholder intact).
- [ ] CHANGELOG 2.3.20 entry present (silent-stop class completed on top of published 2.3.19; policy not described as user-facing); WORKLOG + STATUS updated.
- [ ] `npm publish --dry-run` exits 0; `yarn release:verify` prints "All release checks passed."; default (flagless) verify-release behavior unchanged.
- [ ] `--post-publish` mode exists in `verify-release.mjs` and exits 1 with both versions printed on mismatch (logic inspectable; live check runs at R5).
- [ ] Diff contains no code changes outside `verify-release.mjs` (release record + its parity check only).
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-022 (the gate fix being released must land first)
- TASK-023 (wrapper fix being released must land first)
- TASK-024 (omp fix being released must land first)

## Interfaces

- Consumes: TASK-022 + TASK-023 + TASK-024 landed behavior (for accurate CHANGELOG wording): CLI
  `--evaluate-stop` never-silent contract; wrapper `systemMessage` on missing/failing runtime;
  omp reentrant stop bounded by the ledger cap.
- Produces: `pkg.version === '2.3.20'` — the version the orchestrator publishes at R5 and that
  `node scripts/release/verify-release.mjs --post-publish` must certify
  (`npm view @ngockhoale/ukit version` === `package.json` — PLAN §6 last item). The
  `--post-publish` mode of `verify-release.mjs` is a new opt-in CLI surface; default mode and
  exit codes unchanged.

---

## Discussion

### 2026-09-13 · planner · bao-opus
Task-budget validator: `VERDICT: needs_breakdown` — `target-file-count: 7 target files exceeds
maxTargetFiles=3`. **Dismissal (documented per validator's advisory contract):** a release
record IS a multi-small-file deliverable — version pin, config sync, three doc files, and the
parity check are one atomic unit, and splitting them across tasks would risk version drift
between pieces (package.json bumped in one task, CHANGELOG reviewed in another). Precedent: C13
TASK-019 and C14 TASK-021 ran the same 5-file shape through the full implement→review cycle and
were approved. Kept as one S task; the reviewer should verify the pieces are consistent with
each other (same version everywhere, CHANGELOG matches landed behavior).

Wave 2 by design: bumping the version before the fixes land would pin a release that does not
contain them. `docs/STATUS.md` wording should make the R5 boundary explicit so the next session
does not re-publish or assume the fix is live on user machines before the orchestrator's
publish. CHANGELOG/STATUS must NOT present the Release Policy as user-facing — it is repo-only
maintainer workflow (templates deliberately clean).

(chưa có comment khác)

---

<!-- Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này. Phase 4 reviewer append `## Reviewer Verdict` bên dưới. -->

## Executor Report

STATUS: PASS
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: -
SUMMARY: Cut the 2.3.20 release record — package.json + runtime config bumped to 2.3.20, packageVersion test now pins 2.3.20 and asserts runtime-config parity, CHANGELOG/WORKLOG/STATUS updated, and `verify-release.mjs` gained an opt-in `--post-publish` registry-parity check (default mode unchanged). `npm publish --dry-run` and `yarn release:verify` both exit 0; no real publish run.
TEST_PLAN_FOLLOWED: task §4 Test Cases + §Verification Commands
FILES_CHANGED:
  - package.json: version 2.3.19 → 2.3.20
  - tests/core/packageVersion.test.js: pin 2.3.20; new edge-consistency case (`runtime config version tracks the package version`; skips with a logged reason if the config is absent)
  - .ukit/storage/config.json: version 2.3.18 → 2.3.20 (untracked/gitignored runtime state; template placeholder untouched)
  - CHANGELOG.md: new `## 2.3.20 - 2026-09-13` entry (silent-stop class completed on top of published 2.3.19; policy not described as user-facing)
  - docs/WORKLOG.md: C15/2.3.20 entry at top
  - docs/STATUS.md: Active work now C15/2.3.20 with explicit R5 boundary; stale 2.3.2 config note cleared
  - scripts/release/verify-release.mjs: opt-in `--post-publish` registry-parity mode; default flagless steps/exit codes untouched
TESTS_ADDED:
  - tests/core/packageVersion.test.js: `runtime config version tracks the package version` (edge-consistency; ctx.skip with logged reason when config absent)
VERIFICATION:
  command: `yarn vitest run tests/core/packageVersion.test.js`
  result: 3 pass / 0 fail (exit 0)
  output_excerpt: |
    Test Files  1 passed (1)
         Tests  3 passed (3)
  command: `npm publish --dry-run`
  result: exit 0 — `+ @ngockhoale/ukit@2.3.20` (433 files, 1.9 MB packed)
  output_excerpt: |
    npm notice Publishing to https://registry.npmjs.org/ with tag latest and public access (dry-run)
    + @ngockhoale/ukit@2.3.20
  command: `yarn release:verify`
  result: exit 0 — artifact smoke + core suite (85 files / 1475 tests) + npm pack dry-run all pass
  output_excerpt: |
    [release:verify] All release checks passed.
    Done in 33.62s.
RED_OUTPUT: |
  Ran before the bump (main-tree vitest binary, worktree cwd) — `yarn vitest run tests/core/packageVersion.test.js`:
     FAIL  tests/core/packageVersion.test.js > package.json version > version is 2.3.20
     AssertionError: expected '2.3.19' to be '2.3.20'
     FAIL  tests/core/packageVersion.test.js > package.json version > runtime config version tracks the package version
     AssertionError: expected '2.3.18' to be '2.3.19'
     Tests  2 failed | 1 passed (3)
  (RED confirmed: package pin 2.3.19 and stale runtime config 2.3.18 both fail; GREEN after the bump.)
ISSUES: A fresh worktree lacks the gitignored live dev mirrors (`.claude/`, `.omp/`, `settings.json`) and its own `node_modules`; the byte-parity tests ENOENT until those are present, and the artifact smoke needs a resolvable `yaml`. I copied the main-tree live mirrors into the worktree and pointed `node_modules` at the main tree (both gitignored — no diff impact) so `release:verify` could run; the tracked diff stays exactly the 7 declared files. `--post-publish` pre-publish correctly exits 1 (registry 2.3.19 vs package 2.3.20), printing both versions — its live pass is deferred to R5.
HANDOFF_TO_REVIEWER: yes — release record ready for the Phase 4 reviewer; the R5 orchestrator publish remains gated on review approval.
NEXT: Reviewer re-runs the three §Verification Commands fresh; after approval the orchestrator runs R5 `npm publish && node scripts/release/verify-release.mjs --post-publish` (expect exit 0), then the user runs `ukit update` on the EPortal Mac.

## Reviewer Verdict

REVIEWER_MODEL: bao-opus
VERDICT: APPROVED
ISOLATION: executor bao-sonnet vs reviewer bao-opus — ok
VERIFY: 3 commands, all pass — `yarn vitest run tests/core/packageVersion.test.js` 3/3 (exit 0); `npm publish --dry-run` `+ @ngockhoale/ukit@2.3.20` 433 files (exit 0); `yarn release:verify` "[release:verify] All release checks passed." (exit 0, 33.8s). Bonus: `node scripts/release/verify-release.mjs --post-publish` exits 1 pre-publish printing both versions (registry 2.3.19 !== package 2.3.20) — fail-closed as specified; registry still at 2.3.19 confirms R5 has not run.
FINDINGS: none — pkg/runtime-config/template-placeholder all consistent (2.3.20 / 2.3.20 / `{{ukit.version}}` intact); CHANGELOG 2.3.20 claims match landed source (ledger crash counter at execution-ledger.mjs:91,952; wrapper systemMessages completion-gate.sh:10,18 / record-execution.sh:10,18; omp valve deletion removes the non-blocking `return undefined` reentrant release); RED_OUTPUT genuine vitest AssertionErrors against pre-bump state; no real publish anywhere in the diff.
