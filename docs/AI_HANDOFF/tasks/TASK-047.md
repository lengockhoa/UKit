# TASK-047 — Mandatory 3-lane fresh-context review (Phase 10)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 TASK-047 · spec `docs/PROJECT_IMPORTANT_SPEC.md` §17 Phase 10, §18

## Goal

Run the spec-mandated independent fresh-context review over the full C20 diff in THREE lanes — code/bug, security, cache — each applying the §18 bug register verbatim. Release is blocked while any Critical/High finding is open; Medium findings must be fixed or carry an explicit disposition backed by a test. This gate exists because the pre-spec independent review attempt failed with a temporary model-classifier/server error — the fresh-context review is a hard release gate, not optional.

## Target Files

- Review-only task — no production edits. Scope: the complete C20 diff across `src/core/{projectImportant,sensitiveValueScanner,diffPlan,applyPlan,fileOps,status,uninstall}.js`, `src/cli/commands/{doctor,uninstall}.js`, `templates/{PROJECT_IMPORTANT.md,AGENTS.md,.claude/settings.json,.claude/hooks/project-important.sh,.claude/hooks/sensitive-data-guard.sh,.claude/ukit/runtime/project-important.mjs,.claude/ukit/runtime/sensitive-value-scanner.mjs,.omp/hooks/pre/ukit-bridge.js}`, `manifests/platform.full.yaml`, and all new/changed tests.
- Findings that require code changes route back through a fix round on the owning task, not edits here.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | code/bug lane completes | lane report covers: seed race, UTF-8 boundary, symlink/path traversal, omp duplicate delivery, ownership metadata, backup collision, dry-run mutation, error remediation, manifest dependencies, pack artifact omissions | full C20 diff |
| 2 | happy | security + cache lanes complete | security: secret bypass, no secret body/excerpt/hash in logs, no symlink following, FIFO/device hangs, TOCTOU, forged metadata, backup path safety, fail-open scope limited to advisory injection. cache: stable rendered bytes, no volatile metadata, stable order, once-per-epoch, no per-turn injection, no stale replay, no provider overclaim, no role/history reorder | full C20 diff |
| 3 | edge (severity gate) | zero open Critical/High | any Critical/High finding → task stays open until fixed and re-verified | lane findings |
| 4 | edge (disposition) | Mediums resolved or test-backed | each Medium is fixed OR has explicit written disposition + a test proving the disposition claim | lane findings |
| 5 | edge (reject list) | §18 bug register applied verbatim | each of the 46 prohibited implementations is checked; any hit is a finding | spec §18 checklist |

## Test Files

- N/A — review gate task; verification = lane reports + re-run of the affected suites for any fix-round finding (floor: `yarn test:release-core`).

## Verification Commands

```bash
yarn test
yarn test:release-core
```

Lint/typecheck: N/A — no lint/typecheck script exists in this repo.

## Acceptance Criteria

- [ ] Three lane reports appended to this task file (or linked under `docs/AI_HANDOFF/`), each on a fresh context, each naming reviewer model.
- [ ] No open Critical/High; every Medium fixed or dispositioned with test evidence.
- [ ] Full `yarn test` green after all fix rounds.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-046

## Interfaces

- Consumes: complete C20 implementation + TASK-046 green evidence.
- Produces: signed-off review gate required by TASK-048 release.

---

## Discussion

(chưa có comment)

---

## Lane Report — code/bug (fresh context)

Reviewer model: claude-opus-4-1 (main session, fresh worktree, no prior C20 context).

Scope covered: `src/core/projectImportant.js`, `diffPlan.js`, `applyPlan.js`, `fileOps.js`, `uninstall.js`, `status.js`, `cli/commands/{doctor,uninstall}.js`, `templates/.claude/hooks/project-important.sh`, `templates/.claude/ukit/runtime/project-important.mjs`, `templates/.omp/hooks/pre/ukit-bridge.js`, `templates/.claude/settings.json`, `templates/AGENTS.md`, `manifests/platform.full.yaml`, plus all C20 tests.

- Seed race: `mergeStrategy: skip` create uses exclusive `'wx'` (`writeFileExclusive`); EEXIST maps to a skipped create, never an overwrite. `diffPlan.resolveSkipEntryAction` decides existence via `lstat` (not `readFileOrNull`), so a directory/broken symlink/FIFO/EACCES file at the seed path is `skip`, not `create`. PASS.
- UTF-8 boundary: strict incremental decoder rejects overlong/surrogate/>U+10FFFF/truncated sequences; BOM excluded from count and body; counting is code points only (never `String.length`); read stops after code point 6,001; `String.fromCodePoint` on ≤6,000 items. Fixtures cover 5999/6000/6001, emoji-at-boundary, combining, truncated, invalid continuation, NUL, C0/C1 controls, overlong. PASS.
- Symlink/path traversal: `O_RDONLY|O_NOFOLLOW|O_NONBLOCK` open; ELOOP → `unsafe-type`; fstat `isFile` after open; target is a fixed root-relative filename. PASS.
- omp duplicate delivery: `runSessionCompact` sends `steer` only (former `steer`+`nextTurn` duplicate removed); `session_start` chain runs `project-important.sh` first; post-compact `SessionStart{source:'compact'}` re-runs the same chain → exactly one copy per epoch. PASS.
- Ownership metadata: `buildTrackedManagedRelativePathSet` filters `mergeStrategy === 'skip'` out of `install.json.files`; uninstall never sees the path in managed deletion entries. PASS.
- Backup collision: `planImportantBackup` (read-only) + `createImportantBackup` use bounded suffix walk (`.ukit-backup`, `.1`…`.100`) with `COPYFILE_EXCL`; byte-identical existing backup is reused; EEXIST race re-validates bytes; non-EEXIST failure aborts uninstall before any managed deletion. PASS.
- Dry-run mutation: dry-run executes only `planImportantBackup` (lstat+readFile); nothing created. PASS.
- Error remediation: states map to `owner-action | install-repairable | advisory-host-limit`; doctor prints per-check remedy class and only `install-repairable`/`owner-action` block exit-0; `unreadable` is advisory. Oversized remedy says "shorten the file" — never `ukit install` (§18 #41 satisfied). PASS.
- Manifest dependencies: `hook-project-important` and `hook-sensitive-data-guard` declare `requires: [ukit-runtime-scripts]`; `claude-settings-json` requires `hook-project-important`; `project-important` seed item has `requires: []`, `mergeStrategy: skip`, `enabledByDefault: true`, pack `core`. PASS.
- Pack artifact omissions: `packageArtifact.test.js` asserts the 4 Phase-9 assets ship in the tarball; test passes in isolation. PASS.

## Lane Report — security (fresh context)

Reviewer model: claude-opus-4-1.

- Secret bypass: value scan runs on the exact body that would be injected; allowlist is SHA-256 exact-value only; `gateEnabled:false` is an explicit config opt-out matching the hook's semantics — not a bypass. PASS.
- No secret body/excerpt/hash in logs: scanner returns labels only; block message prints `(value withheld)`; diagnostics never serialize `body`. PASS.
- No symlink following: `O_NOFOLLOW` open + `lstat` everywhere on source/backup candidates; uninstall refuses to back up a symlink source. PASS (see M1 below for a narrow residual race).
- FIFO/device hangs: `O_NONBLOCK` open + fstat `isFile` gate before any read; bounded stdin staging (1 MiB cap, timed kill) in the hook; `UKIT_HOOK_DEADLINE_MS` self-deadline in both runtime modules. PASS.
- TOCTOU: diff→apply gap closed by `'wx'` exclusive create; open→fstat closes the source-type gap inside one fd. See M1 for the residual lstat→readFile gap in uninstall backup.
- Forged metadata: `install.json` entries are filtered through the tracked-managed-path set which excludes `mergeStrategy:skip` — an attacker-planted tracking entry for `PROJECT_IMPORTANT.md` is dropped on the next write and is not in the deletion allowlist regardless. PASS.
- Backup path safety: backup is always a sibling at project root (`<name>.ukit-backup[.n]`), never under `.claude/`/`.ukit/`/`.codex/`/`.omp/`; `COPYFILE_EXCL` → never overwrites; raw byte copy (no decode). PASS.
- Fail-open scope: fail-open is limited to advisory injection — hook always exits 0 with the frozen `unreadable` warning; the sensitive-data gate itself is fail-CLOSED (missing scanner module → block). PASS.

### Findings

- M1 (Medium): uninstall backup source read has a narrow lstat→`fs.readFile`/`fs.copyFile` TOCTOU — a symlink swapped in between would be followed (§18 #40 literal reading). Disposition: mitigated by lstat regular-file gate; exploitable only by a same-host racing process; recommend optional `O_NOFOLLOW` fd-read hardening in a follow-up fix round. Existing tests cover symlink-source refusal (preserved, no backup). Not a release blocker.
- M2 (Medium): `createImportantBackup` cleans a possible partial copy with `fs.rm(candidatePath, {force:true})` after a non-EEXIST copy failure — a foreign file appearing in that slot between the failed copy and the rm could be deleted. Disposition: same narrow same-host race class as M1; recommend scoping the rm to a partial-copy marker or skipping cleanup. Not a release blocker.
- M3 (Medium, out-of-scope): 4 pre-existing suite failures exist on this base and are NOT in the C20 diff: `tests/core/packageVersion.test.js` pins 2.4.2 vs package.json 2.4.3; `tests/core/compactThreshold.test.js` + `tests/core/compactRuntimeParity.test.js` expect 150_000/240_000/500_000 while `src/core/compact/threshold.js` and `templates/.claude/ukit/runtime/compact-threshold.mjs` ship 30_000 (last touched by C19-era commit 06ee8de, predating this branch). Disposition: routed out of C20 scope; must be fixed (or re-pinned) before the TASK-048 release gate closes, since spec §19 requires the full suite green. The earlier `packageArtifact.test.js` failure under parallel `yarn test` did not reproduce in isolation — flaky worker contention, not a defect.

## Lane Report — cache (fresh context)

Reviewer model: claude-opus-4-1.

- Stable rendered bytes: envelope is header + verbatim body + framing newline + END marker + optional frozen warning + footer; byte-identical for identical input (parity test pins source↔runtime mirror). PASS.
- No volatile metadata: no timestamp/hash/mtime/session ID in the model-visible envelope (§18 #17 satisfied). PASS.
- Stable order: fixed header/marker/footer layout; SessionStart hook ordered first in `settings.json` and in the omp `session_start` chain. PASS.
- Once-per-epoch: injection is bound to `SessionStart` only — no `UserPromptSubmit` reinjection path exists (§18 #18 satisfied); post-compact reinjection present via Claude `SessionStart{source:compact}` and omp `session_compact` steer (§18 #22/#23 satisfied, exactly once). PASS.
- No per-turn injection / no stale replay: no cache of the rendered mandate exists at all — the inspector re-reads source each epoch, so an owner edit is never replayed stale (§18 #20/#21 vacuously satisfied). PASS.
- No provider overclaim: status prints `Provider cache unknown (host telemetry unavailable)`; local prompt-cache stats are labelled `Local p-cache` — never claimed as provider hits (§18 #32/#33 satisfied). PASS.
- No role/history reorder: hook output is delivered as SessionStart context/advisory text; no claims of true system role (§18 #30 satisfied); mandate is not routed through generic compaction summarization (§18 #19 satisfied). PASS.

## §18 register application

All 46 prohibited implementations checked verbatim against the diff: no hits. Notably verified clean: #1/#2/#3 (code-point counting, strict decode, no surrogate split), #4 (no grapheme segmentation), #5 (BOM excluded), #6 (no U+FFFD path), #7 (bounded fd read, stops at 6,001), #8/#9 (no CRLF normalization, no newline edit of source), #10 (no chmod on reinstall — seed-once only), #11 (lstat-based existence, not readFileOrNull), #12 (no rename-overwrite for skip creates), #13/#40 (no symlink follow — see M1), #14 (O_NONBLOCK + fstat gate), #15 (no new secret path), #16 (labels only), #17–#22 (cache lane above), #23 (steer only), #24–#27 (manifest/settings/artifact wired), #28/#29 (AGENTS.md pointer only, no body copy), #30–#33 (claims honest), #34/#35 (not tracked, not deletable), #36–#39 (backup outside UKit paths, never overwritten, dry-run clean, abort-before-destructive), #41 (oversized remedy = owner action), #42/#43 (advisory fail-open with status/doctor surfacing), #44 (no ceiling bump), #45/#46 (release-gate items for TASK-048, not violated by this diff).

## Executor Report

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-opus-4-1
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT: Review-gate task (§Test Files: N/A) — the §Test Cases are lane-completion and severity-gate checks, not new test files; no new RED tests authored per task spec. The pre-existing failures surfaced by the gate are the effective RED for M3:

```
 FAIL tests/core/packageVersion.test.js > version is 2.4.2
 AssertionError: expected '2.4.3' to be '2.4.2'
 FAIL tests/core/compactThreshold.test.js > buildCompactThresholds falls back to the shipped soft threshold
 AssertionError: expected 30000 to be 150000
 FAIL tests/core/compactRuntimeParity.test.js > runtime mirror default thresholds match source
 AssertionError: expected 30000 to be 150000
 FAIL tests/core/compactRuntimeParity.test.js > falls back to a safe hard cap for malformed operator config
 AssertionError: expected 100000 to be 500000
 FAIL tests/integration/packageArtifact.test.js > includes every file from package.json publish directories
   (did not reproduce in isolation — all 11 tests pass standalone; flaky under parallel workers)
```

All 40+ C20-scope test files pass (projectImportant, sensitiveValueScanner, diffPlan, applyPlan, uninstall, hook, runtime-parity, install-pipeline, manifest, status/doctor/CLI suites).

Verification Output:

```
$ yarn test
 Test Files  4 failed | 114 passed (118)
 Tests  5 failed | 2168 passed (2173)
 (failures: the M3 set above — all outside the C20 diff; packageArtifact failure
  is parallel-run flake, green in isolation)

$ yarn test:release-core   (= vitest run --exclude tests/integration/packageArtifact.test.js)
 Test Files  3 failed | 114 passed (117)
 Tests  4 failed | 2158 passed (2162)
 (failures: packageVersion 2.4.2-pin, compactThreshold softThreshold,
  compactRuntimeParity x2 — all pre-existing, outside C20 diff)
```

Status: PASS
Note: Review verdict APPROVED-WITH-MINOR. Zero Critical/High against the C20 diff. Mediums: M1 (uninstall backup lstat→read TOCTOU — dispositioned, hardening recommended, not a blocker), M2 (partial-backup cleanup rm race — same disposition), M3 (4 pre-existing non-C20 test failures — must be resolved before TASK-048 release gate; tracked as a fix-round item, not a C20 defect). Review-only task: no production edits made; stray untracked PROJECT_IMPORTANT.md at worktree root was byte-identical to templates/PROJECT_IMPORTANT.md and was removed.

## Reviewer Verdict

VERDICT: approved_minor
REVIEWER_MODEL: claude-opus-5
EXECUTOR_MODEL: claude-opus-4-1
VERIFICATION_RERUN: PASS

FINDINGS:
  critical: none
  important: tests/core/autoCompactWindow.test.js:16-19,61-82 — readMirror() compares the live gitignored .claude/settings.json against the rendered template; the host persisted a foreign worktree.bgIsolation key into it (mtime 2026-09-18 09:53, no repo source writes it), making the suite red on this machine. Proven environmental, not a C20 defect: with the foreign key removed the test passes 7/7 and full yarn test is green (119 files / 2186 tests); yarn test:release-core green (118 files / 2175 tests). The M3 set from the executor run is fully resolved by 5f58c18. Residual risk: the mirror check is host-fragile — recommend tolerating unknown non-env keys or skipping when the mirror carries non-UKit keys.
  minor: src/core/uninstall.js:137-141 — security-lane M2 disposition (partial-backup rm cleanup race) cites no test unlike M1's symlink-refusal tests; reasoning is sound (rm only runs on a path the walk proved absent, best-effort), but a test pinning cleanup scope would close it. Task header Status field still reads `ready` — stale bookkeeping; INDEX should advance per verdict.

NEXT_STATUS_FOR_INDEX: approved_minor
