# SPEC — C97 module 1: hook path scope and chain failure provenance

## 1. Problem and context
Canonical base: main at f0d4c08f03aadb79b09ac62ef0838446357bf6dd, version 3.4.22. `checkStaleSpec` calls the project-only resolver on absolute external host plan paths; its thrown error can terminate the hook chain. The runner's `skippedFailClosed` emission names unrun gates but drops the triggering step's diagnostic. Both are candidates, not confirmed bugs until executor RED. The previously denied external plan write must not be repeated; use disposable test fixtures only.

## 2. Goals
Deliver two independently reviewed, source-grounded repairs if reproducible, preserving fail-closed decisions. Record actual evidence, including rejected/duplicate candidates. The overall audit seeks >=15 distinct real bugs, never fabricated counts; this module alone does not promise 15 or completion of shipping.

## 3. Non-goals
No Stop/intent, model-guard, Windows protection, copy-back, vision/router, agent-parity or release implementation in module 1. No changes to C96 or existing exploration worktrees. No relaxation of host permission settings or safety predicates.

## 4. User journeys
Host proposes external absolute Edit/Write → stale-spec returns a scoped skip without reading/writing that target → remaining gates retain ownership. Internal risky Edit with missing anchor → existing stale-spec refusal. Chain infrastructure failure → skipped gates remain blocked and the triggering step is visible; actual permission decision retains priority.

## 5. Functional requirements
- FR-001 (TASK-C97-001): Given an absolute file path outside projectRoot, when `checkStaleSpec({ projectRoot = process.cwd(), payload = {} } = {})` executes, then return `{status:'skipped', reason:'outside-project'}` without probing or reading that file. This is NOT permission to write; other gates must still run. Existing internal safe-patch checks remain unchanged. Relative `../` escape and project-root-as-file return a structured blocked result with `code:'invalid-project-target'`, not an unhandled crash; CLI exits 2 and emits its existing systemMessage contract in enforcing mode only. Preserve existing advisory behavior for both `safePatch.advisoryOnly:true` config and `UKIT_SAFE_PATCH_ADVISORY=1` environment override (each tested independently): the checker still returns the structured blocked result, but CLI converts its message prefix to ADVISORY, writes the existing advisory continuation diagnostic, and exits 0 without a blocking systemMessage. Empty file path retains `{status:'skipped',reason:'no-file'}`; disabled config retains disabled. Do not change the shared `resolveProjectFile(projectRoot, filePath)` contract or follow symlinks to expand authority.
- FR-002 (TASK-C97-002): Given a non-verdict failure before a later fail-closed gate, when runner `--emit-verdict` handles `skippedFailClosed`, then exit 2, name unrun gates and identify the triggering result's step and `failureKind`. For an actual attempted child, label it as the attempted step. If budget is spent before a child starts, the runner already appends a synthetic result with that child's `scriptName`, `failureKind:'budget-exhausted'`, `elapsedMs:0` and `killed:true`: label that step explicitly as unattempted (budget exhausted before launch), not a crashed or attempted child. This includes budget exhaustion before the first child; provenance must never contain undefined and no later gate may execute. Include its existing non-overflow stderr diagnostic once, bounded to 4096 UTF-8 bytes with an explicit truncation marker; do not expose discarded overflow captures, payloads, or environment values. Use the runner's already-captured stderr, not new raw input logging. With otherwise empty stdout emit exactly one JSON `{systemMessage:<generic chain failure including step/kind and skipped gates>}` without raw stderr; do not concatenate a second document onto prior output. An actual decision or real exit-2 block retains existing priority, original reason and short-circuit behavior.
- FR-003 (both tasks): Record candidate disposition and actual baseline/fix/reviewer evidence separately for each root cause; test the template and active twins for byte parity. Benchmark identical fixture inputs before/after with five samples each: elapsed milliseconds, stdout/stderr UTF-8 byte counts, median, max, Node/OS/base SHA. No claimed token savings. A median increase >10% AND >20ms requires explanation and reviewer acceptance, not safety degradation.

## 6. Fullstack scope
### Backend
`template_project/.claude/ukit/index/stale-spec-check.mjs` + `.claude/ukit/index/stale-spec-check.mjs`; `template_project/.claude/ukit/runtime/hook-chain-runner.mjs` + `.claude/ukit/runtime/hook-chain-runner.mjs`.
### Database / schema / migrations
N/A — no persisted runtime schema change.
### API contract
Local hook JSON only; §8.
### Frontend UI and state
N/A — no UI; hook user-visible error is systemMessage.
### Integration
Claude chain CLI plus Claude/Codex/omp-shaped tool payload fixtures; native live-host availability must be reported honestly. Installed-project tests use isolated temporary directories, never the denied real host path.
### Security and permissions
External skip means outside this project-only check, not general allow. Internal strict checks and skipped-gate exit 2 remain enforced. No config/permission changes.
### Performance
Matched measurement contract FR-003; no invented savings.
### Observability / logging
Task-owned evidence JSON files under `docs/AI_HANDOFF/benchmark/`; ledger contract §7.
### Deployment and rollback
Future release module must ship all approved accumulated patches. Restore paired files together via ordinary reviewed revert if required; never force-clean pre-existing worktrees.

## 7. Data model
`docs/AI_HANDOFF/benchmark/C97-evidence.json` (new) is a planner-created evidence ledger, initially candidate-only. Each task owns its separate JSON evidence file (new): `C97-001-evidence.json`, `C97-002-evidence.json`. Required fields: `candidateId`, `disposition` (candidate|confirmed|rejected|duplicate|external_blocker), `rootCause`, `baseSha`, `fixture`, `expected`, `actual`, `red`/`green`/`review` objects with command, exitCode, logPath and excerpt, `measurements` with before/after samples and byte counts. Absent evidence is null, never guessed. Orchestrator alone merges task results into ledger at wave landing; parallel executors never edit shared ledger/state files.

## 8. API contract
Inputs retain existing `tool_name`/`tool`/`name` and `tool_input.file_path`/`file_path`; no new exported API. FR-001 outcomes specified in §5. Runner bridge mode retains `{results,elapsedMs,budgetMs,budgetExhausted,skippedFailClosed}` and captured results untouched; only emit-verdict diagnostics change. Test Claude standard input, omp-style `tool` fallback and Codex-shaped normalized `name` fallback; unsupported native hosts are not live-smoke claims.

## 9. UI behavior
N/A — CLI hook only. Empty path skips; invalid project-relative target returns a blocked checker result with recoverable structured reason (CLI exit 2 enforcing, exit 0 with ADVISORY in advisoryOnly mode); missing internal anchor retains existing reason; chain failure remains exit 2 with visible provenance.

## 10. Edge cases
No file path; external missing file without reads; relative traversal; project root target; internal stale/ambiguous anchor; real exit-2 decision; no attempted step due to budget; overflow capture; multi-byte diagnostic truncation; prior stdout must not become concatenated JSON.

## 11. Test matrix
| Area | Cases | Test file |
|---|---|---|
| Scope | External existing/missing absolute; internal unique anchor; empty; traversal/root enforcing and config/env advisory; internal stale refusal; host shapes; parity | tests/index/c97ExternalSpecPaths.test.js (new) |
| Wrapper integration | Temporary installed-shape project; external fixture reaches sentinel later gate without authorizing target write | tests/hooks/c97ExternalSpecChain.test.js (new) |
| Runner | Exit-1 provenance; synthetic scheduled-but-unexecuted budget-exhausted result; empty stdout JSON; real block priority; overflow non-disclosure; Unicode bound; bridge unchanged; parity | tests/hooks/c97ChainFailureDiagnostics.test.js (new) |
Existing regression commands are in task files and PLAN §5; follow neighbouring Vitest imports and subprocess fixtures.

## 12. Acceptance criteria
- [ ] FR-001 → TASK-C97-001: actual failing-before and passing-after tests, all scoped errors concrete, internal strict behavior preserved.
- [ ] FR-002 → TASK-C97-002: fail-closed exit 2 plus cause provenance, no invalid stdout or overflow disclosure.
- [ ] FR-003 → both tasks: evidence files, matched measurements, mirror cmp, different-model reviewer rerun.
- [ ] No 15-bug claim from these two candidate repairs; next modules retained and planned before execution.

## 13. Migration / upgrade steps
No data migration. Future release: normal UKit install/update distributes template twins; temporary installed-project smoke confirms those copies execute. Publish is mandatory for a version bump but belongs to queued release module; planner performs none.

## 14. Open questions and chosen defaults
| Question | Chosen default | Rationale |
|---|---|---|
| Multiple subsystems? | HIGH; 6 modules; module 1 fully planned, modules 2–6 queued | Avoid mega-spec; foundation failure diagnostics aids later reproductions |
| Absolute outside project? | Scoped skip only, no target read, other gates unchanged | Project-only stale-spec has no authority there |
| Relative escape/root target? | Structured invalid-project-target block | Do not weaken resolver containment |
| Quota? | Goal >=15 across audit; actual distinct count only | Rejected/duplicate findings do not count |
| Native host unavailable? | Fixture evidence labelled as fixture; live test explicitly unavailable | No fabricated integration evidence |
| Model identity? | unic-opus, the exact supplied session model ID | Do not invent a provider version suffix |
| Log handling? | Per-task files; orchestrator merges ledger after landing | Avoid same-wave collisions |

## 15. Review checklist
- [ ] FR-001..003 map to tasks and concrete tests.
- [ ] RED proves baseline behavior before product changes; rejected candidates not counted.
- [ ] Remaining modules and legacy queue explicitly retained.
- [ ] Template/active twins byte-identical; gates not weakened.
- [ ] Canonical main artifacts only; safe base-relative landing includes committed/staged/deleted/renamed changes.

## Wave-repair addendum — FR-004 (TASK-C97-003)
Actual C97 module1 wave log reports render-vars scanning nested `.claude/worktrees/agent-a11c687bbf06ead1c/CHANGELOG.md` and raw docs literals (lines 820–830); final summary 4 failed files/5 failed tests includes separate STATUS budget and repeated downstream checks, not five distinct runtime bugs.

FR-004: Given a current root with derived rendered directories and isolated checkout subtrees `.claude/worktrees/<agent>/` or `.worktrees/<task>/`, when `runDocContractChecks({ rootDir, scope = 'repo', now } = {})` enumerates render-vars targets, then exclude those exact path-component subtrees before descent; their raw CHANGELOG/docs placeholders must not fail the current checkout. A disposable derived root fixture covers `.worktrees` even though normal current registry may not enumerate it. Sibling checkouts outside root already remain outside scope; verify isolation without inventing a sibling defect. Do not exclude all `.claude`, ordinary `worktrees-not-isolated` directories, root CLAUDE.md/AGENTS.md, or real active derived artifacts: an unresolved variable in any real rendered target must still fail with its path in detail. Preserve report shapes/check IDs/severity and all unrelated walker consumers; prefer render-only pruning. No literal allowlist, registry weakening, deleting worktrees, or changing STATUS.

Targets: `src/core/docContracts.js`, existing `tests/consistency/docContracts.test.js`, new task-owned `docs/AI_HANDOFF/benchmark/C97-003-evidence.json`. No schema/API migration or mirror is involved. Fixture/empty/error contract retains existing never-throws report behavior. Matrix: clean real artifact happy path; nested Claude raw literals regression; alternative .worktrees boundary; active unresolved variable negative security test; lookalike directory/sibling isolation; root instruction negative test. All expected results are in TASK-C97-003. Verification: `yarn test tests/consistency/docContracts.test.js tests/core/agentRuntime/contract.test.js tests/consistency/docRegistry.test.js`; no lint/typecheck scripts exist. Actual disposable RED precedes minimal fix/GREEN and independent reviewer rerun; matched latency/output-byte evidence follows §7/FR-003 format. STATUS maintenance is separate and not counted. Coordinator reruns the full wave net once only after prior suite completes and reviewed repair lands. Acceptance: all six cases pass, active validation remains effective, unrelated walkers unchanged, worktrees preserved, evidence reviewed. This is an additive wave repair, not module2 expansion.
