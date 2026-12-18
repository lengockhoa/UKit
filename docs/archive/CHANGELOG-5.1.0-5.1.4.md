# CHANGELOG 5.1.0 – 5.1.4 (archived)

## 5.1.4 - 2026-12-07

### Tests
- Dogfood wave 2 of the `testing-quality` improve-suite workflow: 12 of the slowest test files converted (shared golden fixtures, one-time `npm pack`, concurrent async spawns, in-process bulk cases with real-boundary spawn samples kept, shortened lock budgets). Isolated medians: guidanceSupplementBinding 182→84 s, historicalSemanticMetamorphic 47→17 s, routerDeadlineMarker 40→10 s, nativePublicationRouting 38→14 s, packageArtifact 48.6→19.1 s, interjectionTaskContinuity 26→17 s, playbookJournalReplay 22→6 s, sensitiveDataGuard 23→5 s, autoPermissionHooks 20→13 s, hookProcessTree 19→9 s, sessionPressureState 18.8→2.6 s, createOwnerGitPublish 19.9→14.5 s. Case counts unchanged (954), every conversion mutation-checked; no test deleted, skipped or loosened.

### Hooks
- `reset-compact-pressure.sh` honours `UKIT_PRESSURE_LOCK_WAIT_MS` (positive integer, can only shorten the wait: clamped to the 5000 ms default) so the fail-closed lock branch is testable without a real 5 s wait.

## 5.1.3 - 2026-12-07

### Tests
- Fail-first ordering: tests that failed on the last run, `--focus`/`UKIT_TEST_FOCUS` areas, changed tests and their directory mates run first (release core batch 1 and shipped `test-batches.mjs`); order only, every file still runs once. New `test-batches --fail-fast` stops after the first failing batch (verdict FAIL, unrun files listed). Fixed the vitest sequencer ignoring the planned in-batch order for priority files.
- New tests are ranked right after last-run failures. The fail-first order and dev loop (new tests → failing module → rerun → full confirmation run) are now a shipped rule in every installed project (CLAUDE.md, AGENTS.md, omp RULES) and in the `testing-quality` skill.

## 5.1.2 - 2026-12-07

### UVE
- Native impact scopes dynamic/unresolved-edge uncertainty to the owning tests instead of forcing the whole suite, and generated paths are excluded from impact nodes. The evidence-driven gate (`test-batches uve gate --evaluate`) and a 24-mutation shadow harness are in; the recorded gate is still CLOSED (shadow v2 was run before the scoping fix) and release verification always runs the full suite regardless of the gate.
- Fixture-affinity batch grouping and gated persistent worker reuse (`--persistent-workers`, `--fixture-affinity`): measured, both OFF by default.
- Machine-aware cross-process worker admission (`uve-resources`) behind `uve.resourceCoordinator`: OFF by default; the contention experiment measured no gain.
- Add-only runtime coverage seeds module (`uve-coverage.mjs`) with tests; it is not wired into `buildPlan` (no wiring instruction was recorded).
- Python and Rust import edges in the index, with uncertain-edge preservation (`lib/polyglot-imports.mjs`, now installed by the manifest).
- `post-edit-verify` selects tests through the verification-plan UVE planner (opt-in: `--json`/API callers only, so the hook never spends its 3 s deadline on it); trust-boundary tests and threat model; unsafe evidence keys and symlinked state dirs are refused.
- GPU: design doc and a measured wgpu closure spike only (`native/spikes/ukit-accel`, docs). No GPU code ships.

### Release verification
- Per-requirement trace ledger; flaky/failure policy for core batches (infra vs test failure, one logged infra re-run).

### Testing skill
- `testing-quality`: strict hard rules, single budget table, resource-based sizes, improve-suite workflow, review checklist, and the portable `test-speed-audit.mjs` helper.
- One size system: `test-batches` honors the `// @test-size small|medium|large` header (config category, then header, then path fallback); the audit no longer scans template-literal fixture text as executed code. Defects found while dogfooding are logged in `docs/plans/SKILL-DEFECTS.md`.
- Split rule now requires repointing every live reference to a split file's old path (heavy-first run order, impact test maps, inventories, allowlists); `tests/scripts/testPathReferences.test.js` checks the heavy list.
- Vietnamese final report sections are now "Đã làm / Đã kiểm chứng / Cần làm thêm" (owner request: the label "Còn dở" was unclear).
- Wave-1 test conversions (no case removed, no timeout raised): skillRouterHook in-process corpus run (103 s → about 33 s serial), handoffProvenance shared template and no 10.5 s sleeps (62 s → 16 s), releaseCompletionEvidence shared git fixture (46 s → 29 s), interjectionTaskContinuity snapshot restore, installPipeline golden-install clones; oversized hook files split by behaviour to their declared size budget.

### Fixes
- Impact lock reclaim is atomic in both engines (rename to a unique tombstone, re-verify the same dead owner, then delete; otherwise hand the lock back and retry). Regression tests simulate two reclaimers.
- Native `ps -o lstart=` start-token read has a 2 s deadline (matches the JS twin); a timeout means no token, so the lock is not reclaimed.
- Output-compression hook test no longer raises `UKIT_HOOK_STAGE_MS`; it feeds stdin from a file so staging is deterministic under load.
- Prebuilds: only `darwin-arm64` was rebuilt for the lock/timeout change; the other 7 targets still carry the 5.1.1 binary and need a `native-prebuilds` CI rebuild (they lack the atomic reclaim and ps timeout; the JS twin has the reclaim fix).

## 5.1.1 - 2026-12-07

### Release verification speed
- `release:verify` runs cheap gates first (test-design audit, new dead-code check, render, docs, skill audit) so cheap failures surface in seconds; 14 phases.
- `--collect-all` / `UKIT_VERIFY_COLLECT_ALL=1` runs every phase and reports all failures in one pass; PASS still requires every phase to exit 0.
- Core batches are planned by recorded per-file duration with last-failed and changed-since-tag files first; content hashes come from the Rust `hash` op (JS fallback); coverage union is asserted. Batch planning itself is still JS (no native scheduler op yet); no full-suite speedup is claimed.
- Hook stdin staging bound raised in the output-compression hook test to remove a load flake.

### UVE recovery
- Impact owner lock records `{pid, host, token}`; a lock whose owner is provably dead on the same host (or whose pid was reused) is reclaimed immediately in both the JS twin and the native kernel (dead-owner recovery 10.0 s -> 145 ms native). Unknown, live and foreign-host owners keep the 10 s timeout; the macOS start token is read under `LC_ALL=C TZ=UTC` so engines with different locale/TZ agree. Windows has no pid-reuse token (native keeps the timeout; the JS twin reclaims only a provably dead pid). All 8 prebuilds rebuilt.
- New recovery benchmark `scripts/bench/uve-recovery.mjs` (kill-all, cache delete, checkpoint corruption, concurrent recovery, dead-owner lock) with raw artifacts in `docs/release/uve-evidence/`.

### Mission
- `closureCheck` reports `status: 'stopped'` for a stopped goal or standing owner STOP.
- Normalization `mapping[]` entries carry `srcSpan` offsets into the original source.
- Approximate requirement spans use stemmed tokens; unprovable spans keep `span-unknown`.

## 5.1.0 - 2026-12-07

- Mission journals: `rechunkOversizedSegments` splits pre-cap oversized segments (events/journal/graph-archive) on line boundaries, byte-exact and order-preserving; later segments are renumbered contiguously, swap is crash-safe (fsynced temp chunks + intent marker, roll-forward on next call). Runs stat-only on `mission restore` and via new `ukit mission maintain`.
- UVE wiring (one selection path): `buildPlan` now takes "unaffected" proof only from the native `impact` op (protocol v2, `plan.authority` = `native-impact` | `conservative-fallback`, producer version recorded); native unavailable/uncertain/JS twin -> every closure-unaffected test is `required` (reason `native-unavailable` | `uncertain`), the JS closure survives only as an advisory `jsHint`. New `planWithUve` is the single entry used by `test-batches --changed` and `verification-plan.mjs` (its separate related/impact test selection is replaced by the uve plan; output contract unchanged, `uve:<authority>` reason added). Required tests ordered by `uve-rank` (reorder only); semantic add-only lane (`uve.add-test.v1`, now registered; `uve.semantic.enabled` default false) records `semantic: skipped|unavailable|applied`; `recordEvidence` re-hashes at record time and refuses evidence for inputs edited mid-run; native checkpoint committed only after a clean PASS.
- UVE safety: with the gate closed, `selectExecution` now runs the full set (required + cached + unaffected), so `test-batches --changed` can no longer PASS on an empty run list; a test linked to a changed file via text reference, dynamic/unresolved import or tests-map is never `cached` (the evidence key hashes only the import closure) and is `required` with a reason. An empty test inventory (nothing discovered) is `INCOMPLETE`, never PASS; an empty run list passes only when the gate is open and every test is cached or proven unaffected. `verification-plan` keeps cached direct dependents in its related tests (after the required ones).
- Playbook lane fallback: defect/symptom wording ("always produces an empty file", "returns 500", "không lưu được") now routes to bug-fix on the local-fix lane; standing-policy early return no longer swallows it.
- UVE coordinator (`uve-slots.mjs`): lease records with pid + process start-time ownership checks, fair cross-project admission (FIFO + bounded priority boost + aging), memory-pressure admission (macOS vm_stat, Linux cgroup v2/v1; Linux/Windows unverified), per-batch RSS telemetry, exclusive resource leases, queued-cancel, queued/exec/contention metrics, and `scripts/uve/bench-coordinator.mjs`.
- UVE M3 (experimental, add-only): `uve-semantic.mjs` deterministic trigger + validated semantic test suggestions via the existing decision contract (fabricated ids rejected, remove ignored, security tests kept, unavailable -> deterministic), hypothesis cache with model id + context digest, hidden-dependency eval fixture/script; not production-ready until independent eval.
- UVE worker protocol v1 (`uve-worker-protocol.mjs`, `uve-worker-hygiene.mjs`): control frames on a dedicated channel, receipt binding to action/attempt/snapshot/candidate/executed scope, crash or partial result is infra-failure never PASS, two-phase cancel ack (`cancel-received`, `tree-cleaned`), explicit-only retry, leak detector, process-tree kill (Windows path unit-tested by injection only), recycle policy; per-adapter `adapterManifest()`; `isolationPolicy()` diagnostics in test-batches plan/run output. Bench on 20 real tests: reuse 1.39x faster, no order dependence observed, but default stays fresh-process batching (`docs/release/uve-isolation.md`).
- Native kernel (UVE K1-K4): protocol v2 (envelope with requestId/candidateId, status vocabulary, typed errors, bounded input, NDJSON progress, cancel) alongside unchanged v1; new `impact` op (reverse-dependency closure, content-identity checkpoint with generation CAS, owner lock, reader leases and GC, uncertainty-first plan, native-only `provenUnaffected`); conservative JS twin `index/lib/impact.mjs`; `scripts/native/bench-impact.mjs`; decisions in `docs/design/UVE-KERNEL-DECISIONS.md`; darwin/linux/windows prebuilds rebuilt (non-darwin execution unverified).
