# Single 2-vs-4 CLI-worker pilot — completed 2026-10-22

Exactly one sequential pair ran under the approved pilot-only relaxations, using fresh independent fixture trees and real Claude Code CLI2.1.292 processes. Background task `bolhz6x6e` closed with native exit0. Exit0 means the experiment runner completed; it does **not** mean both arms passed acceptance. No arm/pair retry or extra generation probe occurred.

## Actual results

| Metric | Cap2 | Cap4 |
|---|---:|---:|
| Acceptance state | **COMPLETE** | **INCOMPLETE** |
| Actual peak active children | 2 | 4 |
| Verified tasks | 4/4 | 2/4 |
| Whole-workflow wall-clock | 24m19.260s | 17m29.348s |
| Input, host-reported non-cache assumption | 201,298 | 243,530 |
| Output | 50,228 | 45,912 |
| Input+output | 251,526 | 289,442 |
| Cache-read | 259,520 | 366,912 |
| Cache-write | 0 (explicit) | 0 (explicit) |
| Usage coverage | 12/12 final CLI sessions | 12/12 final CLI sessions |
| Observed overshoot: non-cache/read/write | 0 / 0 / 0 | 0 / 0 / 0 |
| Fix / re-review reserve consumed | 1 / 1 | 1 / 1 |
| Harness automatic retries / whole-arm retries | 0 / 0 | 0 / 0 |
| Process/usage errors | 0 | 0 |
| Error-marked tool results | 66 | 74 |
| Observed successful out-of-scope writes/conflicts | 0 | 0 |
| Integrated tests | 91 passed, exit0 | 107 passed, 3 failed, exit1 |
| Frozen acceptance hashes | unchanged | unchanged |
| Final main decision | ARM_ACCEPTED | ARM_INCOMPLETE |

All roles (initial/final main, implementation, review, fix/re-review) are included. Main is separately supervised outside the child cap. Each arm used12 sessions:2 main +4 implementation +4 review +1 fix +1 rereview. No exposed native subagent/command-execution/MCP tools; actual inventories were Read or Read/Edit/Write and final subagent spawned counts zero. Tool errors include malformed/nonexistent paths, denied outside-cwd reads and invalid edits; they are distinct from process failures and included in workflow wall/usage. Raw error-marked results remain in streams; no hidden retry count is invented.

## Quality outcome and rework

Cap2 consumed its one fix reserve on F1 and ended with four current source-hash approvals, unchanged frozen tests, all reviewer-added tests passing and successful final-main acceptance.

Cap4 also consumed its one reserve on F1, but latest review still required changes. Three integrated failures remained:

- F1: U+0345 combining accent was casefolded before mark removal, so `slugify("aͅb")` returned `a-b`, not `ab`.
- F2: positive infinity accepted for rate and capacity; two reviewer-added parameter tests failed.

F3/F4 alone had current approval + passing scoped tests. The harness correctly counted2 verified tasks and denied arm acceptance. No extra fix, frozen-test edit or lowered quality floor was used to rescue cap4.

Reviewer-added tests and detailed edge semantics differ by independent context (91 vs110 tests); the common frozen floor is identical, but this is not identical generated-test coverage or statistical quality evidence.

## Preliminary comparison

Cap4 ended **28.1% earlier**, but it delivered only2 verified tasks and failed the quality floor. Therefore this is **not a 28.1% accepted-work speedup** and does not meet the quality-preserving ≥20% preliminary criterion. Observed verified-task rate: cap2 about0.164/min versus cap4 about0.114/min. Cap4 used about15.1% more non-cache input+output and41.4% more cache-read despite ending earlier.

**Do not enable per-project four workers based on this pair.** Keep defaults and BAGuide unchanged. This is a small independent-task fixture with one sample per cap, sequential order and no counterbalancing; it does not establish causality, native OMP scheduler throughput, BAGuide throughput or a general optimal worker count. No further arm is authorized by this result.

## Usage and isolation limits

Final-result-only host aggregate is delayed until each CLI session settles. Thresholds were600k input+output /4M cache-read /200k cache-write per arm; none was reached. Running-session consumption, opaque provider attempts and remote tail remain UNKNOWN. Observed overshoot zero is not proof of a hard cap or cancellation/refund. No billing parity or complete hidden-attempt coverage claim.

Per-request full input remains UNKNOWN; <100k was the approved context-design/post-check target, not pre-send admission. Input/cache disjointness follows emitted schema, not a proven UNIC billing contract. Final usage was counted once; message/modelUsage counters were never added.

Both arms requested main/review `opus`→init`unic-opus`, implementation/fix `sonnet`→init`unic-sonnet`, `--effort high`. Assistant model strings are observations, not backend identity proof. Corrected init reports `per_turn_effort_active:false`; effective server effort and backend identity UNKNOWN. Two built-in plugins remain listed. Fresh config and restricted file tools are not zero-plugin or general sandbox proof.

## Evidence and preparation

- Execution cursor/evidence root: [CHECKPOINT.json](CHECKPOINT.json). External `pair-started.json` is the exclusive claim; never restart.
- External `results-arm{2,4}/`: result.json, timeline.jsonl, per-session stream and stderr. `pair-result.json`, `metrics-derived.json`, `execution-hashes-before-pair.json`, `cli-control-evidence.json` preserve reproducibility.
- Fixture v3.4.64 archive SHA256 `6f4b9c2b6e888005f1440e045fe821f5bc6a765c3d032ea27f4597a1d2d4e594`; spec SHA256 `4261134da6ea27bb275bd17a3559bb045552eacf2c13b2347789f72da81f8849`.
- [Model/config correction](model-config.md), [integration verification](integration-verification.md), [measurement boundaries](measurement-notes.md), [old task gate evidence](gate-obligation.md).
- Separately metered successful probes:7244 input +55 output, cache-read/write0; earlier failed probe remote usage UNKNOWN. Development/coordinator/helper usage is outside arms and not known as complete billing cost.

The pair ran against the frozen UKit3.4.64 fixture. Experiment/docs support is not installed runtime. Separately, the original gate prompt confirmed a narrow classifier bug: Vietnamese “đối chiếu” (compare) mistaken for “đổi” (change). That repair, not a generic goal-only adapter, shipped as v3.4.65: commit5a0a1d6d/tag/GitHub/npm parity and fresh registry consumer replay PASS (five classifier copies + Stop reconciliation). See CHECKPOINT.json. Original rotated live task seal remains unavailable and is not fabricated. No global/BAGuide/OMP-binary/owner-file changes.
