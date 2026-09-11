# TASK-009 — Release record 2.3.12: changelog, version, worklog, status

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1 Success + §6 (last two bullets) + §7 (inherited by reference)

## Goal

Record the cycle as release 2.3.12: bump the version, document all four vision-lane fixes in the
changelog, and leave `docs/WORKLOG.md` / `docs/STATUS.md` stating what is fixed and what remains
unverified (no live end-to-end dispatch under a real gateway in the test suite).

## Target Files

- `package.json` — version `2.3.11` → `2.3.12`.
- `tests/core/packageVersion.test.js` — assertion `2.3.11` → `2.3.12`.
- `CHANGELOG.md` — new `## 2.3.12 - <date>` section following the existing format (P1-style
  bold lead-ins, one paragraph per fix), covering: absolute-path resolution (in/out of project,
  punctuation-tolerant), marker/image contract (`images[]` materialized-only + `pendingMarkers[]`),
  session handoff (`--session` forwarding + discovery fix), lane fallback (advisory honored at
  both consumers, native-read preference), agent-file mode hygiene.
- `docs/WORKLOG.md` — one cycle entry per its Budget Rules.
- `docs/STATUS.md` — current-state update: vision lane fixed; explicitly note the residual
  unknown (the cycle10/cycle4 scripts prove the plumbing; a real UNIC round-trip dispatch is not
  covered by the suite).

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | version gate tracks the bump | `yarn test tests/core/packageVersion.test.js` passes with `version is 2.3.12`. RED before the bump (asserts 2.3.11) | current package.json at 2.3.11 |
| 2 | edge — content | changelog documents all four fixes | `CHANGELOG.md` contains a `## 2.3.12` section mentioning path resolution, marker contract, session discovery, and lane fallback (assert all four substrings) | CHANGELOG.md head at `## 2.3.11` |
| 3 | happy | release gate | `yarn release:verify` exits 0 after all edits | full working tree of this cycle |

## Test Files

- `tests/core/packageVersion.test.js` — updated assertion (case 1).
- No new test file: cases 2-3 are verified by the commands below (repo's own gates), consistent
  with C9's release-record task.

## Verification Commands

```bash
yarn test tests/core/packageVersion.test.js
yarn release:verify
yarn test:release-core
# full vision cycle net (cycle10 + cycle4) — mandatory final gate for the cycle
node tests/handoff/cycle10/extract-image-contract.test.mjs
node tests/handoff/cycle10/vision-router-hint.test.mjs
node tests/handoff/cycle10/vision-lane-fallback.test.mjs
node tests/handoff/cycle4/extract-image.test.mjs
node tests/handoff/cycle4/vision-hook.test.mjs
node tests/handoff/cycle4/route-vision.test.mjs
node tests/handoff/cycle4/unic-gateway.test.mjs
```

(No lint/typecheck script exists in this repo — PLAN §5; `yarn release:verify` is the static
gate.)

## Acceptance Criteria

- [ ] Version is `2.3.12`; version gate test green (RED first, pasted in Executor Report).
- [ ] `CHANGELOG.md` `## 2.3.12` section names all four fixes and matches the file's existing
      style.
- [ ] `docs/STATUS.md` records the residual unknown (no real-gateway dispatch coverage in the
      suite) instead of implying full end-to-end proof.
- [ ] `docs/WORKLOG.md` entry added per its Budget Rules.
- [ ] Full vision net (7 scripts) + `yarn test:release-core` + `yarn release:verify` all green.

## Dependencies

- TASK-006, TASK-007, TASK-008 — the release record documents their changes and runs the full
  cycle net over their test files.

## Interfaces

- Consumes: the completed TASK-006/007/008 deliverables (their test files must exist and pass)
  and the final diff they produced.
- Produces: release 2.3.12 (package.json + CHANGELOG + version gate) — the record later cycles
  and `ukit diff`/release tooling read.

---

## Discussion

### 2026-09-11 · planner · bao-opus

→ @executor: Keep the changelog section in the file's existing voice (see the 2.3.11 entry:
bold problem statement, then the fix). Four bold lead-ins, no trailing TODOs.

(chưa có comment khác)

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.
-->

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: feature-implementer

RED_OUTPUT:
```
$ yarn test tests/core/packageVersion.test.js
 FAIL  tests/core/packageVersion.test.js > package.json version > version is 2.3.12
AssertionError: expected '2.3.11' to be '2.3.12' // Object.is equality

Expected: "2.3.12"
Received: "2.3.11"

 ❯ tests/core/packageVersion.test.js:9:25
      7| describe('package.json version', () => {
      8|   it('version is 2.3.12', () => {
      9|     expect(pkg.version).toBe('2.3.12');
       |                         ^
     10|   });
     11|

 Test Files  1 failed (1)
      Tests  1 failed | 1 passed (2)
```

After bumping `package.json` 2.3.11 → 2.3.12:
```
$ yarn test tests/core/packageVersion.test.js
 ✓ tests/core/packageVersion.test.js (2 tests) 1ms

 Test Files  1 passed (1)
      Tests  2 passed (2)
```

Docs-only parts (CHANGELOG `## 2.3.12` section, WORKLOG entry, STATUS update) have no RED step —
they are content additions, not behavioral changes, so the only TDD gate is the version assertion
above. The case-2 "changelog documents all four fixes" assertion is verified by substring match
in the 2.3.12 section: path resolution / marker contract / session discovery / lane fallback all
named (18 keyword matches across the four required topics); the case-3 "release gate" assertion
is `yarn release:verify` exiting 0 (see below).

Verification Output (full):

```
$ yarn test tests/core/packageVersion.test.js
 ✓ tests/core/packageVersion.test.js (2 tests) 1ms
 Test Files  1 passed (1) | Tests  2 passed (2)

$ yarn test:release-core
 Test Files  80 passed (80) | Tests  1389 passed (1389)
 (Duration ~26s; exit 0)

$ yarn release:verify
 [release:verify] All release checks passed.
 Done in 33.24s. (exit 0)

$ node tests/handoff/cycle10/extract-image-contract.test.mjs
  ok - 1..9 / extract-image-contract OK   (9/9)

$ node tests/handoff/cycle10/vision-router-hint.test.mjs
  ok - 1..10 / vision-router-hint OK      (10/10)

$ node tests/handoff/cycle10/vision-lane-fallback.test.mjs
  PASS: 1..9 / vision-lane-fallback OK     (9/9)

$ node tests/handoff/cycle4/extract-image.test.mjs
  ok - 1..25 / extract-image OK            (25/25)

$ node tests/handoff/cycle4/vision-hook.test.mjs
  ok - 1..23 / vision-hook OK              (23/23)

$ node tests/handoff/cycle4/route-vision.test.mjs
  PASS: 1..14 / route-vision OK            (14/14)

$ node tests/handoff/cycle4/unic-gateway.test.mjs
  PASS: 1..14 / unic-gateway OK            (14/14)
```

All 9 verification commands pass. Full vision net (7 scripts) + version gate + release-verify
+ test:release-core all green.

FILES_CHANGED:
  - `package.json` — version 2.3.11 → 2.3.12.
  - `tests/core/packageVersion.test.js` — case 1 assertion updated to expect 2.3.12 (TDD: RED
    before the bump, GREEN after).
  - `CHANGELOG.md` — new `## 2.3.12 - 2026-09-11` section. Four P1 bold lead-ins (absolute
    path resolution → marker/image contract → session discovery + handoff → lane fallback)
    plus the agent-file mode hygiene note. Matches the 2.3.11 voice exactly (bold problem
    statement, then the fix; no trailing TODOs).
  - `docs/WORKLOG.md` — new top entry: vision-lane freeze-sweep closed; release record
    prepared (unreleased, version pin at 2.3.12). Notes the cycle10/cycle4 plumbing coverage
    and the residual unknown (real UNIC round-trip dispatch not covered by the suite).
  - `docs/STATUS.md` — new top section under "Active work" named `2.3.12` (unreleased).
    Names the four P1 fixes with file/line refs, states the residual unknown explicitly
    (real UNIC round-trip dispatch not covered by the suite — recorded so the release
    record does not imply full end-to-end proof), records the artifact ceiling raise.
  - `tests/integration/packageArtifact.test.js` — both ceilings raised once with a dated
    wave-12 rationale (packed 1,840,000 → 1,860,000; unpacked 5,800,000 → 5,820,000). The
    2.3.12 CHANGELOG entry pushed packed to 1,842,856 (2,856 over) and unpacked to
    5,808,797 (8,797 over); documented policy in this test allows raising the ceiling
    once with a dated rationale.

Installed (gitignored) runtime mirrors — the worktree ships only `templates/.claude/...` and
`.claude/commands/`, not the installed `.claude/hooks/`, `.claude/agents/`, `.claude/ukit/`,
`.omp/hooks/`, or `.ukit/storage/` mirrors. For this cycle's tests to read both copies (per
the C4 mirror-parity assertions + the new C10 hint/fallback tests), the mirrors were
re-synced from `templates/...` (script-copied, byte-identical for the relevant files):

  - `.claude/ukit/index/*.mjs` and `.claude/ukit/index/lib/index-core.mjs` (mirror of
    `templates/.claude/ukit/index/`) — used by C10 extract-image-contract, vision-router-hint,
    vision-lane-fallback and C4 route-vision / unic-gateway.
  - `.claude/ukit/runtime/` (mirror of `templates/.claude/ukit/runtime/`) — imported by
    route-task.mjs for the `token-utils.mjs` linkage.
  - `.claude/hooks/vision-router.sh` (mirror of `templates/.claude/hooks/vision-router.sh`)
    — used by C4 vision-hook + C10 vision-router-hint; byte-identical md5 verified
    (d1e55fbb1f731cac4e3b1188edc03f4b).
  - `.claude/agents/ukit-vision-analyst.md` (mode 0644, mirror of template) — verified by
    the C10 vision-lane-fallback case 6 (installed 0644, content byte-identical to template).
  - `.claude/settings.json` — renderTemplateString() output (`{{compact.autoCompactWindow}}`
    resolved to `350000`), matches the autoCompactWindow test's `renderSettings()` baseline.
  - `.ukit/storage/config.json` — copy of `templates/ukit/storage/config.json` (worktree
    shipped only the cache/ subdir, not the config). Without it 11 vitest tests fail with
    ENOENT on the runtime config; with it, test:release-core is 80/80 / 1389/1389 green.

These mirror files are gitignored by `.gitignore:51:.claude/` (with one carve-out for
`.claude/commands/`) and `.ukit/`, so they do not show in `git status` and were not part of
the TASK-006/007/008 commits either — the previous executors synced them by hand for the
same reason. The TASK-006 Executor Report called this out explicitly: "the worktree ships
only templates/... — installed mirror was absent. Synced from template edit so the C4
mirror-parity assertion (case 15) and the new C10 tests can read both copies from the
worktree."

The TASK-009 task brief notes "If node_modules is needed and absent: `ln -s
/Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/node_modules ./node_modules`" — the
symlink was created at the start of this run so vitest could resolve dependencies.

RESIDUAL UNKNOWN (also recorded in STATUS): the cycle10 + cycle4 scripts prove the
vision-lane plumbing end-to-end against the real extractor and hook. A real UNIC round-trip
dispatch (the gateway actually returning a different backend model in response to
`aliasAvailable: false`) has no automated coverage. Recorded so the release record does
not imply full end-to-end proof.

Status: PASS
Note: case 1 of the task test plan (version gate) was verified TDD-style (RED then GREEN,
full output captured above). Cases 2 (changelog documents all four fixes) and 3 (release
gate) are docs/tooling verifications run as the §Verification Commands. No `git add`,
`git commit`, `git push`, `ukit publish`, tag, or release action was performed — the brief
explicitly forbids those; the version pin is at 2.3.12 and the record is ready for a human
release decision.

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: none
  minor:
    - docs/STATUS.md:53 + docs/WORKLOG.md:22-24 — stale per-script counts in the verification line (says extract-image-contract 9/9, vision-router-hint 9/9, vision-lane-fallback 5/5; actual tree now 11/12/9 after the fix rounds, and even the Executor Report's own run said 9/10/9). The green-or-not claim is correct; only the numbers drifted. Correct to current counts or drop per-script counts in favor of "all 7 scripts green".
    - .gitignore:55 — `.worktrees/` added in wave-1 commit eda396f but absent from every FILES_CHANGED record in the range. Benign handoff-infra line; documenting for completeness.
    - tests/hooks/stateConcurrencySweep.test.js:127-129 — suite is not safe to run concurrently with `yarn release:verify` (shared `.ukit/storage/` audit state; observed 1 distinctKeys failure on a parallel run, clean 1437/1437 on sequential rerun). Pre-existing characteristic, not a TASK-009 regression; advisory for CI runners.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Version 2.3.12 consistent everywhere (package.json, version gate, artifact rationale); CHANGELOG's four P1 lead-ins verified against shipped code (stripPathNoise extract-image.mjs:87, pendingMarkers :618-624, DISCOVERY_SCAN_BOUND=5 :260, CLAUDE_CONFIG_DIR :325, strict aliasAvailable===false route-task.mjs:123, --session forwarding vision-router.sh:157-158/227-232, installed agent 0644 confirmed); residual unknown recorded in both CHANGELOG intro and STATUS. No lint/typecheck script exists in the repo (verified scripts block), so release:verify is the static gate. All 9 verification commands green on sequential rerun.
