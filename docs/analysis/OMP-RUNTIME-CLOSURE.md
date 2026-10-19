# OMP runtime correctness closure — 2026-10-19

Scope: captured OMP v18.10.4 lifecycle, project-local extension fixes and offline verification. No paid host calls, global model changes, release, version bump, publish or CI. The prior successful Claude Code Full Playbook PASS is not re-audited or replaced.

## Evidence boundary

- Frozen request: `tests/fixtures/omp/slugify-delegation-prompt.txt`.
- Lifecycle: `tests/fixtures/omp/observed-lifecycle.json`. Its provenance identifies verbatim session facts versus derived spawn patterns. Replaying extension callbacks is **not** live model verification.
- Available original capture: `/tmp/ukit-omp-final.lXUkhg` (ephemeral, not a portable dependency). Its parent and child ledger filenames match the frozen session IDs. Both were mislabeled `claude-code`; parent Playbook was `small-feature`, child Playbook absent. The overwritten main-model record is timestamped `2026-10-18T17:28:43.915Z`.
- Original worker transcript has 45 total message entries, **20 assistant entries**, all on `unic-smart` after the erroneous promotion; the earlier worklog's “45 assistant messages” was corrected from the actual JSONL.
- Host session ID and host-written `parentSession` prove session lineage, not agent type, dispatch correlation, worker completion or task ownership. Model-chosen task names and progress IDs prove none of those facts.

## Verification recorded in this task

All commands are local and use explicit test files; no blanket suite or nested `release:verify`.

| Gate | Result | Runner exit |
| --- | --- | --- |
| Artifact + reference integrity, initial | 26 passed, 2 failed: explicit benchmark reinclusion misclassified as leak; benchmark exclusion absent from test governance allowlist | 1 |
| Engine/OMP/routing/contract parity, 8 files | 141 passed | 0 |
| Acceptance/integration/review/journal/session ownership, 8 files | 134 passed | 0 |
| Source/receipt attribution + installed/template parity, 6 files | 148 passed | 0 |
| Delegation/identity/route/chain regressions, 6 files | 58 passed | 0 |
| Installed mirror check, initial | clean, 292 scoped targets | 0 |
| Lightweight routing/tier/default migration, 4 files | 125 passed | 0 |
| Docs contracts/registry/OMP prose, initial | 66 passed, 2 failed: new closure report missing registry classification and inbound link; both added | 1 |
| Docs contracts/registry/OMP prose, after registration/link | 68 passed | 0 |
| Masked/native exit-code receipts, hook-runner exit, task-kind source safety, 3 files | 46 passed | 0 |
| Artifact exclusion/reinclusion governance after test repair, original tree | 17 passed, 13 deliberately unselected | 0 |
| Full artifact + reference integrity after repair, original tree (01:55; before final lifecycle edits) | 36 passed, including packed Claude/Codex/OMP install lanes | 0 |
| Final owner-bound tier / exact-request routing / risk / route-task escalation callers, 4 files | 69 passed | 0 |
| Expanded lifecycle/model boundary gate, first main run | 30 passed, 1 failed: new explicit-default-limit test's setModel mock did not mutate simulated host state | 1 |
| Lifecycle/model boundary gate after correcting simulated host mutation | 31 passed, including child/no-main-write, two-main owner isolation, legacy records, resume, repeated switches and explicit-default limitation | 0 |
| Final docs budgets / registry / OMP prose, 3 files | 40 passed | 0 |
| Final acceptance / review / journal / receipts / hook runner / source-safety, 7 files | 103 passed, including preserved Claude-native PASS and stale/foreign/masked rejection | 0 |
| Final OMP agent/role/configuration and canonical registry compatibility, 5 files | 84 passed (YAML collection-key warnings emitted; no test failures) | 0 |
| Final scope deadline control + docs budgets/registry/OMP prose, 4 files | 58 passed | 0 |
| Final installed mirror check after synchronization | clean, 292 scoped targets; earlier transient check reported 4 drifted before synchronization | 0 |
| Integrated lifecycle / model boundaries / exact routing / tier readers / mirror tool, 5 files | 70 passed after final synchronization | 0 |
| Stable-source artifact / OMP bridge / worktree / decision audit / live docs, peer-run, output inspected | 188 passed; packed Claude/Codex/OMP installs and extracted `evaluation.js` import passed | 0 (peer captured native runner status) |

Final peer-measured `npm pack --dry-run`: **3,299,202 packed / 10,666,665 unpacked bytes, 728 files**, exit 0; unchanged ceilings leave 90,798 / 273,335 bytes headroom. Only the required `scripts/bench/decision-runtime-metrics.mjs` benchmark file ships. Peer audit: 12 decision points covered, exit 0. Its earlier broad gate remains historical exit 1 (5,372 passed / 2 subsequently repaired governance failures / 1 skipped); no duplicate broad run was launched.

Implementation-specific checks: ACK/inline-bypass RED control failed 3 tests (exit 1), proving that the old fold called a spawn ACK completed and let an unsupported handback suppress the delegation failure. Minimal fixes reject running/pending/queued/started async results and retain OMP negative inline evidence regardless of handback claims. Four acceptance/review/journal files then passed 57 tests (exit 0), including existing Claude-native PASS. Real-request/per-tool routing passed 23 tests (exit 0) with decision inference disabled and an owner-stamped OMP model record. Initial failures remain part of the record, not replaced by later successes.

## Scope-guard stability

The historical broad-run failure has no preserved assertion/errno, so its exact cause is **unproven**. A deterministic ambient `UKIT_HOOK_DEADLINE_MS=1` control reproduced fail-open verdicts in 13 of 17 classification tests; this establishes a deadline sensitivity, not historical attribution or a product concurrency defect. The fixture now pins that separate hook deadline to its existing 15,000ms spawn budget; no spawn timeout, assertion, retry count or production guard changed. Main verification with that hostile ambient value: 17/17 passed, exit 0, 11.71s; after adding an explicit deadline-degradation control (expected fail-open plus visible diagnostic), 18/18 passed, exit 0, 11.85s. Worker verification also reported one bounded spawn-heavy co-run: 4 files / 163 passed, exit 0, 32.40s. The advisory telemetry filter was already present before this follow-up and is not newly authored here.

## Acceptance requirements

- **Main Tier 3 / worker Tier 2:** the captured run proves main `unic-smart`, initial worker `unic-code`, then the faulty child promotion. Offline callback replay can prove corrected extension decisions only; subsequent live assistant model fields remain necessary for host-level correctness.
- **Session state:** child initialization neither promotes nor writes the main record. Main-model reads/pins require the native owner's session ID; foreign/legacy records yield unknown, never a Claude-default fallback. Switch/prompt observations refresh same-owner active models without promotion or re-arming worker pins. Resumed sessions and distinguishable explicit models are preserved. **Host limit:** a fresh explicit selection equal to the configured default is indistinguishable from implicit startup in the available OMP extension context and still takes the startup promotion path; full explicit-choice preservation is therefore not closed. Host-provided IDs key worker-owned ledgers, not inherited parent IDs.
- **Playbook and delegation:** the frozen request must select `feature-implementation`, keep the same task obligations across tool routing, and require a code-tier executor under a smart main. A child must not recursively acquire the main delegation lane. Trivial requests remain lightweight.
- **Provenance:** native child ID plus `parentSession` proves descent only. Worker-owned tool receipts are useful evidence but cannot be grafted onto the parent task by a model-chosen name. An asynchronous task acknowledgement is not a completed handback.
- **Final integration:** an attributed completed executor handback, current integrated source, and a later orchestrator-owned bare test with native exit status are required. Stale, foreign, failed or pipeline-masked evidence must not discharge the barrier; missing attribution remains UNVERIFIED. Positive delegation evidence cannot be invented to excuse inline implementation.

## Readiness boundary

Readiness is **offline fixes verified; not full OMP correctness closure**: live post-initialization worker model stability is unverified, fresh explicit-default-equal intent remains unobservable, and trustworthy executor/dispatch attribution is missing. Offline green tests cannot establish that a live OMP child remains on Tier 2 after initialization. Full acceptance must not be manufactured from a spawn acknowledgement, claimed worker success, session lineage alone, or a passing worker-local test. Integration requires current orchestrator-owned verification after integrated changes and a trustworthy handback. Unprovable attribution remains UNVERIFIED.

No further paid smoke is authorized. If requested later, one fresh disposable project and the frozen slugify request should exercise a Tier 3 main and one Tier 2 worker. Capture model changes before/after child `session_start`, subsequent assistant model fields, session headers, separate ledgers, dispatch/return events, integrated bare test exit code, and final acceptance. Expect approximately 2–5 minutes; an external timeout bounds elapsed time, not cost. The earlier 600-second run cost approximately $1.48 despite a $1 target; do not promise a hard dollar cap without a provider-enforced spending limit. Missing trusted worker correlation must remain UNVERIFIED even if model selection succeeds.

Not shipped — still missing push/release/npm, intentionally prohibited in this task.
