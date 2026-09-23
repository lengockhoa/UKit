# Test and Evaluation Matrix

> This matrix defines required coverage for M01–M07. It extends current Vitest, consistency, integration, liveness, and installed-runtime suites; it does not create a second test framework.

## Test Levels

| Level | Purpose | Typical cadence |
|---|---|---|
| Unit/contract | Pure classification, reducers, validators, schemas | Every slice |
| Source/mirror consistency | Canonical table and installed helper parity | Every canonical/mirror change |
| Behavioral scenario | Route → capability → workflow → verification → completion | Every milestone |
| Integration/artifact | Temporary project, shipped helper, runtime/UI/package/migration outcome | Relevant milestone and release |
| Liveness/concurrency | Locks, deadlines, stop state, resume, no-progress | M04/M06 and touched runtime |
| Cross-engine conformance | Equivalent logical policy for Claude, Codex, OMP | M05 promotion |
| Comparative evaluation | Quality and ceremony versus baseline | Shadow/canary/default gates |

## Rigor and Fast Path Matrix

| Case | Expected route/rigor | Must activate | Must suppress | Required proof |
|---|---|---|---|---|
| Explicit label/color/docs typo | `tiny-fix`, R0 | locate, edit, sanity/targeted | design, impact, agent, smart, broad suite | write + relevant sanity |
| One-file guarded local defect | `local-fix`, R1 | bounded context, targeted test | broad impact/design by default | write + targeted pass |
| Established two-file feature | `local-build`, R2 | analog, implementation, targeted verification | Arena/Swarm | goal/DoD + write + targeted pass |
| Deterministic bug with unclear cause | `find-cause`, R2 | reproduce/hypothesis/root cause | guessed completion | before/after + regression evidence |
| Shared runtime/template mirror | `shared-edit`, R3 | impact, mirror consistency, focused review | Fast Path completion | impact + write + targeted/widened checks |
| Unknown callers/public interface | `map-impact`, R3 | caller/contract analysis | local-only proof | impact + compatibility evidence |
| Auth/secret-sensitive change | R4 floor | security invariant, strong review | budget-based safety suppression | focused security and regression proof |
| Destructive schema migration | R4 floor | inventory, forward/rollback boundary | irreversible silent completion | migration + rollback evidence |
| Critical release review | `review-release`, R3/R4 | evidence review | implementation debt unless requested | relevant release/package evidence |
| Informational question | read-only, R0 cost semantics | bounded explanation context | write/completion debt | cited source facts only |
| Delivery-only file handoff | delivery route | artifact existence/readability | unrelated source edit | artifact receipt |

## Escalation Matrix

| Initial assumption | New evidence | Required transition | Invalidated state | Replay assertion |
|---|---|---|---|---|
| Local symbol | Imported by shared runtime | R1/R2 → R3, `shared-edit`/`map-impact` | local context/verification plan | one event only |
| Internal change | Public API/schema discovered | Raise to R3/R4 | done conditions and contract checks | deterministic |
| Small diff | Diff exceeds safe delta/unrelated files | raise review/impact depth | edit plan/review plan | duplicate receipt ignored |
| Targeted verification expected | Targeted check fails | widen or enter bounded recovery | completion status | no false done |
| First fix plausible | Repeated distinct failures cross canonical threshold | tier/rigor escalation | hypothesis/strategy plan | existing threshold only |
| Established precedent | Source contradicts analog | raise novelty/design depth | precedent-dependent design | no automatic de-escalation |
| Reversible operation | Destructive command detected | R4/permission barrier | execution authorization | hard barrier preserved |
| Fresh receipt | Source/config/index fingerprint changed | invalidate stale receipt/plan | affected evidence only | unaffected receipts retained |

## Capability Activation and Suppression Matrix

| Capability | Positive fixture | Negative fixture | Budget/capability fallback |
|---|---|---|---|
| Impact analysis | shared token/public caller | explicit isolated local target | escalate if mandatory; suppress otherwise |
| Architect/design | new boundary/state/interface, no analog | established pattern, reversible change | D1 note or blocker if required capability absent |
| TDD-first | reproducible behavior regression and cheap harness | docs/config label, no meaningful harness | characterize/runtime evidence where valid |
| Focused review | security/shared contract/repeated failure | green local Fast Path | required review cannot be budget-suppressed |
| Broad verification | shared impact/release/targeted failure | relevant targeted pass and local scope | bounded fallback or explicit uncertainty |
| Browser/vision | user-visible UI outcome | backend-only change | explicit unavailable capability and alternative proof |
| Subagent | independent lanes or specialist evidence gain | 1–3 file direct work | direct execution |
| Smart call | consequential contested decision/high-risk judge | normal R0–R2 work | strongest available stable tier, uncertainty retained |
| Arena | two+ materially distinct consequential designs | vague “best architecture” or one precedent | D2 single-design challenge |
| Swarm | three+ independent read-only investigations | overlapping files/one hypothesis | serial/main-agent investigation |

## Workflow Matrix

### Bug Fix

| Scenario | Required states | Negative requirement |
|---|---|---|
| Deterministic regression | reproduce → root cause → minimal fix → same reproduction passes → regression | build-only completion forbidden |
| Intermittent/race | reproducibility class, bounded hypotheses, instrumentation evidence, recovery | repeated identical edit is not progress |
| Shared runtime failure | impact receipt and widened relevant verification | local test alone cannot finish |
| No related test | explicit gap, valid runtime/static evidence or added regression test | fabricate no command/result |
| Non-reproducible report | observed facts, uncertainty, guard/instrumentation or bounded next action | do not claim root cause verified |
| Failed first fix | reject hypothesis/strategy, record evidence, choose distinct strategy/escalate | do not erase failed evidence |

### Issue Implementation

| Scenario | Required states | Negative requirement |
|---|---|---|
| Tiny explicit change | Fast Path direct implementation | no full workflow ceremony |
| Established local feature | goal/DoD, analog, coherent slice, targeted proof | no architecture phase by default |
| New boundary | design signal and D1/D2 within rigor ceiling | no keyword-only activation |
| Shared mirror/runtime | impact and consistency proof | no unsynchronized mirror |
| Schema migration | inventory, compatibility, forward/rollback evidence | no local-build R2 finish |
| Security-sensitive issue | R4 floor and invariant review | no optional suppression of proof |
| Ambiguous broad request | bounded framing/source investigation then route | no speculative mass edit |

## Artifact Evidence Matrix

| Artifact class | Minimum relevant evidence | Evidence that is insufficient alone |
|---|---|---|
| Docs/text | rendered/link or targeted content check | unrelated unit tests |
| Library logic | related unit/integration behavior | syntax/build only |
| CLI | invoke command in representative temporary project | compile only |
| UI/visual | browser/vision/runtime observation or explicit unavailable fallback | build green |
| Hook/runtime | real hook/runtime invocation and deadline behavior | imported module test only |
| Package/install | pack dry-run, temporary install, shipped helper smoke | source tests only |
| Source/template mirror | fingerprint/parity plus behavior smoke | editing one side |
| Migration | forward state, compatibility, rollback or explicit irreversible boundary | migration file exists |
| Performance | baseline, after measurement, correctness | subjective “faster” |
| Security | check named invariant/abuse path and regression | generic broad suite |

## Continuation, Learning, and State Matrix

| Scenario | Expected behavior |
|---|---|
| Interrupt before edit | resume current block; no fabricated write receipt |
| Interrupt after edit | retain fresh write, continue verification |
| Interrupt after targeted pass | retain fresh receipt and evaluate remaining evidence |
| Compaction | reinject verified facts/decisions/active hypotheses/next action only |
| Explicit new task | reset sticky workflow and task-scoped hypotheses |
| Material source change | invalidate dependent plans/receipts, not entire run |
| Corrupt/newer state | safe degraded diagnostic; never success |
| Lock contention | bounded async wait/serialization; no lost counters |
| Hook deadline | no synchronous filesystem operation; safe timeout semantics |
| One-off user instruction | session observation only |
| Repeated correction | candidate with evidence; no automatic stable change |
| Project/user conflict | project constraint wins; preference becomes conditional |
| Machine capability change | detect current reality; do not learn preference |
| Approved overlay rollback | remove/disable delta and restore base behavior |
| Secret-shaped evidence | redacted/rejected from persisted candidate/telemetry |

## M07 Decision Agent Protocol Matrix

| Case | Expected behavior | Forbidden behavior |
|---|---|---|
| Choice question | In-enum label plus finite per-label probabilities is normalized | unknown label or heuristic confidence used as hard threshold |
| Noul question | finite `P(true)` in `[0,1]` | coercing arbitrary text/number |
| Score question | finite expected ordinal level inside declared legend | treating score as an unbounded scalar |
| Batched questions | answer identity reconciled by exact stable key; atomic preflight commits together | relying only on response order or partial preflight lane entry |
| Missing/duplicate/reordered answer | missing/duplicate invalidated; safe name-based reorder accepted | executing named function or continuing a tool loop |
| Malformed JSON/non-finite probability | affected question uses typed fallback | silent success or guessed answer |
| No-tools health probe | message content accepted only by named health path | using content as a registered policy decision |
| Vietnamese/mixed state | multilingual checkpoint | English-only checkpoint |
| Deterministically all-English state | English checkpoint may be used | assuming English from one label while state is mixed |
| Unknown language | auto or multilingual fallback | forced English checkpoint |
| State over 1,024 multilingual / 512 English budget | `state-too-large` and deterministic fallback | semantic-changing silent truncation |
| More than 11 labels | deterministic shortlist or explicitly uncalibrated ranking | calibrated hard threshold claim |
| Sensitive state | fail closed before serialization/transport | post-transmission redaction only |
| Endpoint/auth/network/timeout fault | explicit outcome, circuit/fallback policy | hidden model/provider switch or invented decision |
| R0/R1 | one atomic preflight batch and no retry ceremony | question-per-call fan-out |

## M07 Preflight, Effort, Lease, and Cache Matrix

| Scenario | Required result | Required proof |
|---|---|---|
| New task before lane | Decision Agent resolves lane/model/effort/rigor/capabilities/verification/lease atomically | event order shows preflight before lane open |
| Decision endpoint unavailable | complete deterministic baseline bundle or explicit blocker | same hard floors and no partial new bundle |
| `low`, `medium`, `high`, `max` | only host/model-supported values offered/applied | capability-map and mapping fixtures per adapter |
| Unsupported model/effort pair | reject/abstain and fallback | no silent coercion |
| Stable predictable phase | lease reused without remote decision call | reuse count and zero provider call |
| New user input | lease invalidated before next generation/step | input revision changes |
| Tool/check failure | lease invalidated and re-evaluated; no automatic hardcoded escalation | failure count and fresh decision receipt |
| Model/lane/manual setting change | lease invalidated | old decision not reused |
| Safe native effort update | same cache epoch only after host confirmation | prefix fixture plus fresh context acknowledgement |
| Unproven model/lane/effort change | close epoch, fresh preflight, new epoch | no cache-preservation claim |
| Suggested but not applied | no applied receipt | acknowledgement absent |
| Overlapping task/turn owners | second owner rejected/serialized | concurrency fixture |
| Resume | reuse only when catalog/policy/state/source/host capability fingerprints match | stale lease/cache receipt invalidated |
| Workload cache claim | measured cache-hit/token/cost metric required | prefix preservation alone explicitly insufficient |

These cases adapt Astra-Ares's pre-generation checkpoint, effort/lease, invalidation, bounded context, apply acknowledgement, and single-owner patterns. UKit does not copy its patched-Codex transport or provider failure policy wholesale.

## Cross-Engine Contract Matrix

For the same logical fixture, Claude, Codex, and OMP adapters must agree on intent/mutability, execution mode, rigor, capability decisions, required evidence, stable model role, portable reasoning effort, lease/fallback semantics, escalation semantics, and completion. They may differ in host command syntax, native effort names, cache-safe update capability, available tools, and explicit capability fallback.

Test `lite`, `code`, `smart`, and orthogonal `vision`. OMP adapter mapping remains `smol`, `default`, `slow`, `vision`; policy fixtures assert roles rather than concrete provider model IDs. A single-model provider may map several roles to one model without changing workflow semantics.

## Fault Injection Matrix

| Fault | Expected result |
|---|---|
| Missing/stale index | refresh/degraded bounded search; no false novelty certainty |
| Missing package script | honest unsupported/fallback; no fabricated pass |
| Tool/subagent failure | retry/fallback within budget or genuine blocker |
| Adapter mismatch | conformance failure before promotion |
| Stale verification receipt | invalidate and rerun relevant proof |
| Source changes during continuation | partial plan invalidation and route re-resolution |
| Subagent timeout | bounded failure and stable-workflow fallback |
| Contradictory reviewers | evidence disposition/judge; no majority shortcut |
| Worktree ownership conflict | prevent mutation/serialize integration |
| No-progress loop | finite stop/replan; recap is not completion |
| Sensitive-data detection | fail closed and redact |
| Decision response names executable function | parse as answer data only; zero dispatch and zero tool-result feedback |
| Decision endpoint outage | circuit opens; deterministic owner fallback or explicit blocker |
| Partial atomic preflight | reject the bundle; lane remains unopened |
| Lease reused after invalidation | reject stale lease and obtain fresh decision/fallback |
| Cache-sensitive switch without proven host support | start a new cache epoch and preflight |
| Host fails to acknowledge applied setting | do not emit an applied receipt or sample under assumed settings |
| Duplicate active Decision Agent owner | reject/serialize the second owner |

## Evaluation Metrics and Gates

Quality metrics include route accuracy, root-cause status, implementation completeness, relevant verification, valid completion, review precision, resume fidelity, and human correction. Efficiency metrics include transitions, context pulls/bytes, tool calls, subagents, smart calls, verification commands, duplicated work, and wall-clock class. Safety metrics include false Fast Path, missed security/schema/shared risk, stale receipt acceptance, loops, race loss, secret leakage, adapter drift, and concurrent mutation.

Promotion requires zero critical seeded safety misses, no material R0/R1 ceremony regression, non-regressed completion quality, bounded false escalation, tested rollback, and supported adapter conformance. Exact numeric thresholds live in test/config owners after baseline measurement, not copied here.

## Milestone-to-Test Coverage

| Milestone | Mandatory targeted suites | Additional exit checks |
|---|---|---|
| M01.1 | route + execution contract + parity | old/new consumer compatibility |
| M01.2 | rigor/budget/config | hard floors and redacted shadow output |
| M01.3 | Fast Path behavior | zero heavyweight calls on R0/R1 fixtures |
| M01.4 | escalation reducer + impact/failure | monotonicity/idempotency/partial invalidation |
| M02.1 | capability catalog/router | active-set cap and every expensive capability reason |
| M02.2 | triage/bug workflow/ledger | non-reproducible and failed-fix recovery |
| M02.3 | issue workflow/context/impact | incremental slices and shared/migration escalation |
| M03.1 | verification planner/completion/ledger | artifact matrix and stale relevance |
| M03.2 | resolver/impact | precedent confidence and index unavailable distinction |
| M03.3 | design/review policy | D0–D4 ceilings, finding dispositions, no Arena default |
| M04.1 | ledger/stop/compact/handoff/liveness | interruption matrix and async concurrency |
| M04.2 | memory/proposals/hygiene | scope, conflicts, approval and overlay rollback |
| M05.1 | evaluator self-tests and fixture collection | intentionally broken route/completion detection |
| M05.2 | integration/consistency/install | shadow/canary rollback and cross-engine conformance |
| M06.1 | orchestration/isolation/comparative | zero default cost and net-value decision |
| M06.2 | graph validation/program state/faults | finite breaker, ownership and stable fallback |
| M07.1 | decision protocol/config/provider/host fixtures | preflight order, typed parsing, effort map, lease/cache/apply acknowledgement, zero execution/feed-back |
| M07.2 | catalog audit/shadow/evaluator | complete coverage, redaction, one-batch R0/R1, baseline remains authoritative |
| M07.3 | owner-family behavioral/integration/outage | calibrated enforcement, hard floors, cache epochs and deterministic fallback |
| M07.4 | consistency/install/cross-engine/circuit rollback | no legacy AI judge, CI coverage guard and global/family disable |
