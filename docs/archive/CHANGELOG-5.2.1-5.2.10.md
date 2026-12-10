# CHANGELOG 5.2.1 – 5.2.10 (archived)

## 5.2.10 - 2026-12-08

### UVE gate: linux-x64-gnu opened on GitHub-hosted evidence
- First `uve-shadow.yml` run (48042358987, `ci/uve-shadow` @7c2f7211, rules hash c9cd04ff…, shipped prebuilds): the 4 `ubuntu-latest` shards cover all 24 mutations on linux-x64-gnu — universe 553, 25 baseline failures excluded, 14 detected, **0 confirmed misses**, 0 unconfirmed outside-selection failures. Raw: `docs/release/uve-evidence/shadow-ci-linux-x64-gnu-shard{1..4}.json`. `gate.json` now OPEN for darwin-arm64, linux-arm64-gnu and linux-x64-gnu. win32-x64 / win32-arm64 were still running when this release was cut and stay closed; darwin-x64 has no runner in the matrix and stays closed.

### Owner STOP
- A sentence after a stop that is only a resume word ("stop. ok continue", "dừng lại. ok tiếp tục đi", optionally + đi/nhé/please/now) is no longer read as STOP. Anything more after the resume word keeps the STOP ("dừng lại. tiếp tục sau", "stop. resume tomorrow", "stop. proceed only after I review"), as do a resume word asked as a question ("stop. continue? no", "dừng lại. tiếp tục?") and "stop. I will do it myself" / "stop. Thanks".

## 5.2.9 - 2026-12-08

### Owner STOP with a reinforcing tail (all engines)
- `classifyOwnerControl` now recognises a leading stop phrase followed only by reinforcing tokens ("dừng lại, không làm gì nữa", "dừng hết lại", "thôi dừng lại, chờ tôi", "stop, do nothing more", "stop now and wait"). A tail carrying any other word (a new task, a target) stays a normal prompt. Tests: `tests/mission/ownerStopTail.test.js`.
- The follow-up-task check after a stop sentence ("Sau đó …", "Và …") used an ASCII `\b`, which never matches after an accented letter, so "dừng lại. Sau đó chạy test" was read as STOP. It now uses a Unicode letter boundary.

### Mission requirements
- omp `@file` attachment wrapper lines (`<file name=...>`, `</file>`) are no longer journaled as requirements; the file content is kept.

### Evidence
- First live omp run (omp 18.20.0, UKit 5.2.8 from npm): context injection, mission capture, owner STOP blocking and the dangerous-command guard all observed live; the two fixes above came from it. `docs/release/uve-evidence/omp-live-2026-12-08.json`.

## 5.2.8 - 2026-12-08

### Selection gate is per platform (`uve.mjs`, shipped)
- Shadow evidence now records the platform it ran on (`prebuildKey()`), and `test-batches.mjs uve gate --evaluate` judges each platform separately. `gate.json` lists `platforms.<key>.open`; the gate opens only for the platform UKit is running on, so darwin evidence no longer opens the gate on Linux or Windows. Evidence without a platform never opens it, and a confirmed miss on any platform closes it everywhere. An older `gate.json` without `platforms` reads as closed until re-evaluated. Tests: `tests/index/uve/uveGatePlatform.test.js`.

### Shadow harness (`scripts/bench/uve-shadow.mjs`, repo-only)
- The harness no longer counts its own `node_modules` symlink as a changed file (on Linux it forced every plan to the full suite). Runs on Windows: junction link, vitest started through node.
- New manual workflow `.github/workflows/uve-shadow.yml`: the harness on 5 runners × 4 shards, uploads per-platform evidence. Not run yet.

### Evidence
- Shadow v5 (snapshot db3cb49f, 24 mutations each): darwin-arm64 and linux-arm64-gnu (container, non-root, shipped prebuild) — 14 detected, 0 confirmed misses, recall 1, mean selection 0.8182. Gate OPEN for darwin-arm64 and linux-arm64-gnu; closed elsewhere. `docs/release/uve.md`, `docs/release/uve-evidence/`.

## 5.2.7 - 2026-12-08

### Resource coordinator no longer starves small machines (`uve-slots.mjs`, shipped)
- In a memory-limited container (2.5 GB cgroup) every coordinated test run waited the full 600 s and failed: an unseen project is estimated at 2048 MB + 512 MB reserve, more than the container ever had free, and admission refused it although no other UKit run was active (pre-fix raw output: `docs/release/evidence/uve-coordinator-contention-cgroup-prefix-2026-12-08.txt`, 12 failures, makespan ~600 s). The memory check now only throttles while another UKit lease is held; with none held the next job starts. Critical OS memory pressure still blocks. Regression test in `tests/index/uveSlots.test.js`.
- Measured after the fix in the same container (4 projects, 3 reps): coordinated makespan 31.5 s vs 39.9 s uncontrolled, peak RSS sum 782 MB vs 2341 MB, minimum free memory 2085 MB vs 1344 MB (uncontrolled worst 147 MB), 0 failures in both. `docs/release/uve-coordinator.md`, `docs/release/evidence/uve-coordinator-contention-cgroup-2026-12-08.json`.

### Linux native prebuild lookup (`uve.mjs`, shipped)
- `repoPrebuiltBin` looked up `prebuilds/linux-<arch>/`, a key that does not exist (Linux prebuild keys carry the libc: `linux-<arch>-gnu|musl`), so on Linux the shadow harness and the gate's native probe never found the shipped binary. New `prebuildKey()` matches `prebuilds/manifest.json`; `tests/index/uve/uvePrebuiltKey.test.js` checks all 8 targets.

### Evidence
- Cross-platform CI run 48008619444 on 5.2.6: all 5 runners pass; both Windows runners executed the native impact/protocol-v2 suites (326 tests, 304 passed, 22 skipped; was 54 skipped). `docs/release/uve-evidence/ci-cross-platform-2026-12-08-v526.json`.

## 5.2.6 - 2026-12-08

### Native kernel tests run on Windows
- The UVE `impact` / protocol-v2 native suites (impact parity, checkpoint, recovery, scoped uncertainty, adoption parity, protocol v2, real-op bridge) no longer skip on win32: they resolve and run the shipped win32 prebuild. Windows execution is unverified until the next cross-platform CI run (the 5.2.5 run 48000084688 predates this change). Only cases that drive fake `/bin/sh` binaries keep a narrow win32 skip with its reason.
- Cross-platform CI now runs `tests/index/uve/uveNativeReal.test.js` and requires three impact/protocol-v2 tests to pass on every runner OS, so a future win32 skip fails CI.

## 5.2.5 - 2026-12-08

### Release playbook (shipped)
- `playbooks/release.md` now orders the two quality gates: independent review → fix → re-review until APPROVED, then `yarn release:verify` last on the same commit. A review finding forces a re-verify, a verify run never forces a re-review; any code change after verify reruns both. Installed projects get it through `ukit update`.

## 5.2.4 - 2026-12-08

### Faster tests for installed projects (`test-batches.mjs`, shipped)
- Lane-balanced batch packing when `workers` > 1: each file goes to the least-loaded worker lane and a batch closes when that lane is full, so lanes finish together. Simulated on seeded duration sets (300-1000 files, 4-8 workers) the time lost to batch tails dropped from about 25% to 9-17% over an ideal queue. The serial (`workers` = 1) plan, memory budget and one fresh process per batch are unchanged.
- vitest/jest batches get `NODE_COMPILE_CACHE` under `.ukit/storage/cache/node-compile` (Node >= 22.1 reuses compiled bytecode; older Node ignores it). Measured start-up on a 1-file vitest project: median 692 ms vs 899 ms. A user-set `NODE_COMPILE_CACHE` is never overridden; `UKIT_NODE_COMPILE_CACHE=0` turns it off. Tests: `tests/scripts/testBatchesSpeedups.test.js`.
- Not changed by default: worker count stays 1 unless set (`--workers`, `workers` config or the opt-in resource coordinator), because file-level parallelism can expose fixtures that share ports or temp dirs.

### Release pipeline (repo-only)
- Core suite lanes pull chunks from one shared queue (longest first, fail-first tier order kept, every file exactly once) instead of fixed batches, so no lane idles while another still has work.
- The publish guard no longer requires the independent review to finish after `release:verify`: the review runs first and `release:verify` is the last test before publish. Both stay bound to the exact candidate fingerprint, so a review of different bytes still never passes.
- A lane stops claiming new chunks after ~70% of the per-step deadline (the last lane never does), so a serial or load-throttled run cannot push one lane past the deadline; `release:verify` refuses PASS unless every chunk has a pass marker. The queue directory is only given to the core lanes. Phases are labelled `Core test suite (lane i/5)`.
- The adaptive heavy-phase cap discounts its own running phases with a decaying estimate that mirrors the 1-minute load average, and held phases are re-checked every ~3 s instead of ~10 s. Tests: `tests/release/coreQueue.test.js`, `tests/release/releaseDagOwnLoad.test.js`.

### Tests
- `tests/hooks/p0OmpAcceptance.test.js` raises the router hook deadline for its own run: on an overloaded host the 3 s hook watchdog could fire before the route was published and the test read the previous route. Routing semantics are unchanged; the production deadline stays 3 s.
- `tests/index/laneParity.test.js` sets a 20 s hook deadline on its hook spawns (p0OmpAcceptance uses 60 s) (it hit the 3 s watchdog under load in a release run). A suite-wide default was tried and rejected: hang-recovery hook tests rely on the 3 s default firing.

## 5.2.3 - 2026-12-08

### Fixes
- npm artifact: Python bytecode (`__pycache__/`, `*.pyc`) is excluded from the package. On CI the Python gate tests ran before the artifact check and their bytecode was packed, pushing the unpacked size over budget on every platform (cross-platform CI run 47977602638). Regression test: `tests/integration/packPycacheExclusion.test.js`.
- Windows: the protocol v2 bridge fake-binary tests are skipped on win32 like the existing nativeHash/nativeGrep fake-binary suites. Their stand-in binaries are POSIX `sh` scripts that Windows cannot spawn (`spawn-failed`), so these were test-environment failures, not bridge defects.

### Verification
- First manual cross-platform CI run on 5.2.2 (Windows x64 + arm64, macOS, Linux x64 + arm64): HOME isolation, documentation registry, hooks and user-layer safety stages passed on all five hosts; the two failures above are fixed here.

## 5.2.2 - 2026-12-08

### Fixes
- Worktree scope (V5-15): when a task is bound to one worktree, an Edit/Write into a sibling worktree is now denied by the installed hook chain (exit 2 with a deny reason). Before, the refusal was swallowed as an advisory backup error and the write went through. The direct `pre-edit-backup` CLI keeps exit 1. The deny applies only to targets inside a sibling linked worktree of the same repository; paths outside every worktree (e.g. `~/.claude/plans`) keep the advisory backup error (`tests/hooks/safePatchWorktreeDeny.test.js`).
- `review-verdict.mjs` (shipped): `truncate` no longer splits a UTF-16 surrogate pair (guard ported from the removed src copy).

### Lean code (requirement 798)
- 9 more modules with no production or repo-script caller removed (`taskProgressGuard`, `reviewPolicy` shim, `impactContext`, `reviewVerdict`, `sessionBoot`, `schema/compatibility`, `support/renderer`, `codeintel/manifest`, `classifyHang`); their tests now target the shipped `.mjs` copies. `scorecard`, `replay`, `perturbation` kept (used by `scripts/bench/data-foundation.mjs`). Audit: `docs/release/v5-lean-audit.md`.

### Acceptance and evidence
- End-to-end journeys for V5-03/04/05/06/07/13/15/16/17/18/19/20 through the real `bin/ukit` and installed hooks (`tests/e2e/journeys/v5AcceptanceA.test.js`, `v5AcceptanceB.test.js`).
- Linux: the four linux prebuilds (arm64/x64, gnu/musl) pass `tests/native` (160/160 each) in local Docker containers (x64 emulated); cgroup CPU/memory limits are read correctly in a constrained container. Not GitHub-hosted runners; Windows not executed.
- Coordinator: the N=2 queue gap is fixed and measured (queued 23–193 ms, was ~10 s; makespan within noise of uncontrolled).

### Tests
- Test helper children that never exit on their own (hang workers, lock holders) now exit when the spawning test process dies, so a killed vitest run leaves no orphan node processes (verified on macOS and in Linux containers).

## 5.2.1 - 2026-12-08

### UVE
- Impact selection (JS and native, same rule): a test file that imports `child_process` or `worker_threads` (including `node:` forms) is required whenever any code file changes, because the code it runs in a child process is invisible to the import graph. Reason shown: "starts a child process (...)". Mean selection on the shadow corpus rose from 0.7716 to 0.8145.
- Gate: the native-impact authority criterion applies only to non-forced comparisons; a comparison counts as forced only when it selected the whole universe. Misses must still be 0.
- Shadow harness: a failure outside the selection counts as a miss only if it reproduces alone under the mutation and passes 3/3 on baseline (`scripts/bench/uve-shadow-confirm.mjs`); otherwise it is recorded as `unconfirmedOutside`.
- Shadow v4 (`docs/release/uve-evidence/shadow-2026-12-08-v4.json`, darwin-arm64): 24 comparisons, 0 confirmed misses, recall 1.0 (v3: 0.9924). The UVE gate is open on darwin-arm64; Windows and Linux are not claimed. `gate.json` records no platform, so the open record is also read on other platforms; it is evidence for darwin-arm64 only.

### Native
- All 8 prebuilds rebuilt locally from current sources with the CI flags so installed users get the spawn rule. darwin-arm64 and darwin-x64 handshakes executed; linux and win32 binaries built, not executed.

### Tests and release
- Test runs keep their temp files in a run-scoped `ukit-test-run-*` dir (TMPDIR/TMP/TEMP redirected in globalSetup) and remove it at the end; the isolated handoff lane does the same.
- `release:verify` runs a temp-dir preflight: when TMPDIR holds over 20,000 entries it prunes UKit fixtures older than 2 h (120 s budget; release runs, test venvs and Claude dirs protected) and warns about orphaned processes. Long-lived UKit dirs (`ukit-npm-cache`, `ukit-uve-shadow-wt`, `ukit-stall-captures`) are protected too. Opt out with `UKIT_VERIFY_NO_TMP_PREFLIGHT=1`.
- The provisioned test Python venv is a persistent cache and still resolves from the real tmpdir (`UKIT_REAL_TMPDIR`, recorded by globalSetup before the redirect).
