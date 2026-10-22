# UKit 62h BAGuide field regression cross-check (revision 2)

Date: 2026-10-22. Canonical repo, base HEAD `90e51fc8`, `package.json` = npm `@ngockhoale/ukit` = 3.4.53. Supplements `UKIT_LONG_RUN_ORCHESTRATION_AUDIT.md` (V-01/V-02/T-01/A-01/S-01/L-01; handled in 3.4.50–3.4.53, not redone). macOS/Node 22 only. BAGuide untouched.

Revision 2 corrects revision 1, which overstated several points. Every conclusion is tagged **O** observed, **R** reproduced, **H** hypothesis, **U** unknown. Evidence kinds are kept apart: *synthetic* = hand-built hook payload through the real ledger API; *real-prompt replay* = a prompt taken from a real Claude Code transcript through the real classifier; *runner* = a real test runner process; *live-host* = a real OMP/Claude Code session. No live-host verification exists for OMP in this report.

## 1. Corrections to revision 1

| Revision 1 said | Corrected |
|---|---|
| Missing registry = owner authorization was lost | **U.** The absence of a registry in UKit source is **O**. That it caused the BAGuide stall is **H**: it needs the original directive, the pre-compact state, the restored context and the scheduler decision, none of which was available. |
| PreCompact output shows what survives compaction | **O** only for UKit's own PreCompact hook, fed a fixture with a directive in `docs/MEMORY.md`: 0 mentions in that hook's output (**R**, synthetic fixture). The host's compaction summary is a separate carrier and was not examined (**U**). |
| False global blocker = CONFIRMED BUG | **U/H.** No scheduler exists to run, and nothing was reproduced. RULES.md states the intent in prose (**O**). Downgraded to INSUFFICIENT EVIDENCE. |
| "Service mode" error absent from UKit source means hooks cannot see it | Invalid inference. String absence only shows UKit does not emit it (**O**). Whether the host delivers the rejected call to a hook is **U** (the earlier audit said the same). |
| BAGuide ran what its install ledger says | The install ledger records the install, not the runtime that served the incident (**U** for actual runtime/version). |
| Failure retention gap | **R** for the ledger only (synthetic payload; I supplied stdout with 5 `FAILED` lines). What a real runner or the OMP/Claude adapter delivers to the hook was **not** examined (**U**). |

Design observations kept as **H/design**, not incident root causes: no durable carrier for owner grants in UKit; no per-task runnability inventory; verification receipts keep a verdict without a result manifest; no per-finding review registry.

## 2. Completion Gate false-block in this audit session (traced)

Task `task-f4e879cb…` (first prompt of this session). Trace from the real transcript `a8a602db…jsonl`:

1. **O** Prompt → router stamped `taskKind: MIXED`, `contractOrigin: classified`, `taskIdOrigin: fresh` (`.ukit/storage/cache/route-audit.json`). The `/clear` prompt itself classifies as CODE_IMPLEMENTATION.
2. **R** (real-prompt replay through `classifyTaskSemantics`): the full prompt yields `MIXED` with `operationGoal.domain=service-runtime`, `requiredTargets:["baguide","van"]`. Removing exactly three lines makes it `CODE_IMPLEMENTATION`. The three lines are:
   - line 35, "Production deploy/restart vẫn bị cấm cho đến khi đủ prerequisites."
   - line 94, "* Production restart." (a bare list item)
   - line 109, "TC-03: … production deploy vẫn bị chặn."
3. **R** Root cause (branch proven): `neutralizeNonOrders` removes negated clauses only for "do not/never/khong/chua". A statement that an operation *is* forbidden ("bị cấm", "bị chặn", "forbidden") and a bare noun list item were left as actionable clauses, so `runtimeOperation` matched `deploy|restart` (`src/core/executionContracts.js`, mirrored in `route-resolver.mjs`). That sets `operation=true` and keeps `MIXED`, which adds `operation-verification` to the required evidence (`execution-ledger.mjs:3305-3310, 3336`).
4. **O** Receipt side: this audit legitimately wrote a report and ran probes. No restart was ever ordered, so `operation-verification` could never be satisfied; the gate was a real false block, not a model error. `write-evidence` was ledger-satisfied by the report write.
5. Second prompt (this turn) hits the same branch from line 61 ("forbidden deploy/publish"), plus a spurious `probe.path="/clear"` taken from the "/clear" text. The probe path is a side effect of the same false operation; it disappears once the operation is no longer ordered.
6. **R** Leakage across `/clear`: the ledger for the new task `task-f10df203…` has an empty receipts list, no verdict, empty operation bank (**O**). No obligation carried over. The *old* ledger `2564f783…` belongs to a different session. Cross-task inheritance not found (re-key behaved correctly here).

The conditional "khi owner duyệt thì release" sentence did not trigger anything: with the three lines removed the classification was CODE_IMPLEMENTATION and no release obligation appeared (**R**).

## 3. Earlier release-publication blocker (task `task-88e0289d…`)

- **O** Ledger `2564f783…`: the prompt "…publish npm và chạy lại harness… trên bản cài từ npm" is a real publish order. The `release-publication` obligation was therefore legitimate and not inherited. The contract label READ_ONLY comes from the classifier, which is a separate mechanism from `promptOrdersNpmPublish` (**O**: classifier says READ_ONLY for that prompt while the publish-order parser accepts it). That divergence is a design observation, not shown to have caused harm.
- **O** The operation bank holds a failed `npm-publish` mutation (sequence 4, `success:false`) and a later accepted state receipt `published:@ngockhoale/ukit@3.4.53`, `complete:true` (sequence 8). So an accepted publication receipt does exist for that task; the block cleared when it arrived. It is not a registry publish failure.
- **R** This turn: bare `npm view @ngockhoale/ukit version` = 3.4.53; `v3.4.53` is an ancestor of HEAD; `git diff v3.4.53 HEAD` touches only `docs/STATUS.md` and `docs/WORKLOG.md`, so shipped-content identity is unchanged. No republish.
- **Verdict:** WORKING AS DESIGNED for the publish obligation; no defect found there.

## 4. Fix (confirmed, minimal)

Confirmed bug: an operation named inside a *prohibition statement* or as a *bare list noun* is treated as an order. Fix: one guard `operationNotOrdered(clause)` in `classifyTaskSemantics`, applied to the git and runtime operation checks only, in both the src copy and the shipped mirror (they must stay identical; `executionContractSync` and `conditionalRepairMirrorParity` guard this). Not changed: ledger, gates, release logic.

Guard is evaluated per operation occurrence: a clause orders nothing only if every operation in it is prohibited; lift/past markers ("was prohibited, owner now allows"), dashes, colons and conjunctions keep a ban from attaching to a different operation. Regression `tests/hooks/prohibitionNotOrder.test.js` (78 cases = 39 per copy, src + installed): the field prompt fixture (`tests/fixtures/p1/audit-forbidden-deploy-prompt.txt`) orders no operation; prohibition/list lines order none; genuine orders (including adversarial ones from three review rounds, e.g. "git push origin main - force push is banned") stay operational. Related suites are re-run on the final tree by `yarn release:verify`. Known limitation (review round 5, minor): "Forbidden: deploy, restart the api service" is ambiguous and is treated as a pure prohibition list, so that one order is not detected. Still to cover and not yet shown: OMP-adapter live behavior (replay only), Windows/Linux (not run), and an end-to-end Stop replay with the fixed classification.

## 5. BA findings revisited

| Finding | State |
|---|---|
| Authorization across compaction | INSUFFICIENT EVIDENCE. Missing artifacts: the original owner directive text, the OMP session state before/after each compaction, the restored context shown to the model, the scheduler decision turn. No registry built. |
| Failure retention | **R** (ledger, synthetic): exit code and failed verdict kept; test ids/counts absent. **U**: what a real pytest process, and the OMP/Claude adapters, hand to the hook. Next step is a real-runner capture through the adapter before any manifest design; no ids are inferred. |
| Tool-mode repeated errors | HOST/MODEL, unchanged from the earlier audit (U for hook visibility). |
| Review findings across compaction | design limitation; no incident link. |
| False global blocker | INSUFFICIENT EVIDENCE. |

## 6. Decisions

| Item | Decision |
|---|---|
| Gate false-block on prohibition statements | CONFIRMED BUG (reproduced from real prompts); fix in section 4 |
| release-publication block | WORKING AS DESIGNED |
| Authorization loss | INSUFFICIENT EVIDENCE |
| False global blocker | INSUFFICIENT EVIDENCE |
| Failure retention | CONFIRMED GAP (ledger level, synthetic); adapter/runner side UNKNOWN |
| Tool-mode errors | CONFIRMED HOST LIMITATION / MODEL BEHAVIOR (hook visibility unknown) |

No registry, scheduler or telemetry was built. Release is covered by the project release contract after review.

## 7. Release outcome (3.4.54)

Shipped as commit `efe5bd74`, tag/GitHub Release `v3.4.54`, npm 3.4.54; post-publish parity PASS after registry propagation; installed-copy classifier replay PASS. Bare `yarn release:verify` exit 0 at the release head. The ledger receipt/invocation ID/verdict for that run could not be read (**U**). Scope: prohibition statements no longer create an operational obligation; pure-prohibition prompts classifying as CODE_IMPLEMENTATION is not claimed as solved intent classification. macOS/Node 22, replay only; Windows/Linux and live hosts not run.
