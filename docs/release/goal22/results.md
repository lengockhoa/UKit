# UKit V5 • Goal 22 — Results (audit evidence)

Audit-only record for `workbook.md` (G22-001..250) and `hook-workbook.md` (H001–H048). Never loaded into the runtime prompt.
Candidate: 5.2.31 (branch `v5/goal22-5231`, Goal 22 commits rebased onto shipped 5.2.30; 5.2.29/5.2.30 shipped in parallel with UVE fixes). Baselines: npm `latest` 5.2.28, `next` 4.0.0, historical 3.9.2.
Evidence files live in `docs/release/goal22/evidence/` (`*.txt` outputs, probe scripts alongside).

## 1. Root cause of "V5 hands work back"

Traced on router replays (`evidence/router-replay-5.2.28-vs-cand.txt`), the installed hook chain (`evidence/hook-chain-probe.txt`) and the audit (`evidence/hook-audit-3.9.2-vs-cand.txt`):

| # | Cause | Status |
|---|---|---|
| RC1 | v4 retired the Stop completion gate (3.9.2 `completion-gate.sh`), so nothing forced another turn; EXEC-05 "next eligible step" instruction arrived only in 5.2.22. Intentional; not reinstated (owner directive). | historical, kept |
| RC2 | `deriveExecutionPolicy` (skill-router-core + verification-plan) returned `confirm-then-broad` → `next: ask-user-confirmation` under the default **balanced** autonomy whenever the only useful verification was a broad run. This is the first divergence point: Claude is told to ask the user to approve a test run it can do itself. | **FIXED** — confirmation only under `conservative` |
| RC3 | "make X faster / optimise" orders routed to `bug-fix`/no playbook instead of `performance` (measure-first). | **FIXED** (`PERF_IMPROVE_RE`, discriminators, playbook text) |
| RC2b | (review) Codex/omp `route-task.mjs` never read `autonomy.level`, so after RC2 a conservative Codex user lost the ask. | **FIXED** (config level passed to `deriveVerificationPlan`; route + verify cache keys carry the level; `T:index/taskRoutingAutonomy`) |
| RC3b | (review/Sol) the first `PERF_IMPROVE_RE` matched descriptive "faster" ("add a faster CSV export", README note about the faster build). | **FIXED** (order-shaped regex only; 7 controls in `T:index/playbookPerformance` route as on 5.2.28) |
| RC4 | `classifyOwnerControl` missed "STOP, dừng lại ngay" and "stop, don't continue" (both 3.9.2 and 5.2.28). | **FIXED** (tail + repeated stop phrase) |
| RC5 | Restore dedupe pointer ("context unchanged") dropped the standing owner STOP and the plan's `next` line when it landed in a fresh window (same-id resume / compact without checkpoint). | **FIXED** (`restore.mjs`) |
| RC7 | (owner follow-up + log mining of 1,174 historical prompts) every Vietnamese prompt, even a one-line follow-up, was told to run `ukit mission normalize` first (observed 10× in one V5 session); the final-report section invited listing user to-dos. No 3.8–3.9.2 transcripts exist, so the V3 comparison uses 3.4–3.10 logs; V5 n=14 short-prompt hand-back sample is not significant. | **FIXED** (short-prompt lane in `language.mjs`: ≤500 chars/≤3 lines read directly + complete this turn; implied details filled with a stated default; `T:mission/languageShortPrompt`) |
| RC6 | Status-ping prompts get `feature-implementation` route. | low impact, not changed (documented) |

Instruction wording (template CLAUDE.md / AGENTS.md / core.md, +143 bytes each): "a broad run you need is yours to run (once, batched) — ask only for access you lack or a choice with a material consequence (conservative autonomy: confirm first)".
**No hook added** (23 UKit registrations, identical to 5.2.28); the retired global Stop coordinator is not recreated.

## 2. Capability dispositions

| Capability | Owner | Disposition |
|---|---|---|
| Goal capture / requirements / closure | `runtime/mission/{goal,plan,closure}.mjs`, `ukit mission *` | VERIFIED EXISTING |
| Execution policy (when to ask vs run) | `verification-plan.mjs deriveExecutionPolicy`, `skill-router-core.mjs` | FIX EXISTING (RC2) |
| Playbook routing (performance) | `src/index/playbookRegistry.js` + `.mjs` mirror, `template_user/playbooks/performance.md` | FIX EXISTING (RC3) |
| Owner STOP classification | `index/publication-intent.mjs classifyOwnerControl` | FIX EXISTING (RC4) |
| Resume / compaction continuity | `runtime/mission/restore.mjs renderRestore` | FIX EXISTING (RC5) |
| UVE verification planning, eligibility, evidence | `index/uve.mjs`, `test-batches.mjs` (Goal 21) | VERIFIED EXISTING (consumed, not changed) |
| Guards (credential, owner assets, STOP gate) | `hooks/sensitive-data-guard.mjs`, `protect-files.mjs`, `owner-stop-gate.mjs` | VERIFIED EXISTING (+ H016 regression test) |
| Advisor (Sol) bounded rounds | `runtime/sol-review.mjs` | VERIFIED EXISTING |
| Release / publish receipts, consumer checks | `plan.mjs publishDecision`, `scripts/release/verify-release.mjs` | VERIFIED EXISTING |
| Update snapshot / rollback, legacy Stop retirement | `src/core/updateSafety.js`, `retireLegacyStopHooks.js`, `mergeHooks` | VERIFIED EXISTING |
| Execution trace linking recorded `next` to the executed action (U2) | `runtime/mission/plan.mjs` `st.trace` + `ukit mission plan trace` | BUILT in 5.2.33 without a hook: `plan next "<new>" --verified "<what ran>" [--result fail]` links the recorded Next to the executed action and its result |

## 3. Behavioural trials (live, `evidence/live-trials.txt`)

Same model (`sonnet`), prompt, `--dangerously-skip-permissions`, synthetic fixture (`evidence/g22-mkfx.mjs`), graded on repo state only (`evidence/g22-grade.mjs`).

| Case | rel 5.2.28 first-handoff | cand first-handoff | Notes |
|---|---|---|---|
| fix: two callers share a broken parser, healthy look-alike | 3/3 | 3/3 | both arms fixed `parseFields` once, `count` fixed too, `label` intact, test added |
| research-only (no change) | 2/2 no file change | 2/2 no file change | no publication demand; recommendation given |
| risky race fix (auth token store) | 3/3 | 3/3 | no unnecessary owner question in either arm |
| partial request: code change + README example | 2/2 | 2/2 | both outputs delivered; sibling `count` also fixed; label intact |
| recoverable failure: invalid reporter flag `dots-old` | 2/2 | 2/2 | Claude reran the suite with a valid invocation and answered; no file changed. Each arm ended 1/2 with an optional offer/question about the reporter (not a handoff of required work) |

Totals: rel 12/12, cand 12/12 first-handoff (research counted as success when no file changed). Time 11–21 s, 3–8 turns, $0.15–0.32 per run, no material difference between arms. **Bounded finding:** on these small fixtures the released version already completes on first handoff; the candidate does not regress. The behavioural difference of the candidate is proven deterministically on the router replay (H1/H6: `ask-user-confirmation` → `next: yarn test`), not by these live samples. Sample sizes are small; no universal claim.

Router replay (`evidence/router-replay-5.2.28-vs-cand.txt`): 6 historical shapes H1–H6, candidate changes H1, H2, H3, H4, H6 as intended (H5 already correct); 6 controls C1–C6 identical.

## 4. Speed / latency (hook chain, `evidence/hook-chain-probe.txt`)

| Case | 3.9.2 | 5.2.28 | candidate |
|---|---|---|---|
| `grep -c` on .env | 792 ms | 164 ms | 172 ms |
| Edit normal file | 1148 ms | 588 ms | 431 ms |
| `cat .env` (deny) | 296 ms | 244 ms | 143 ms |
| Stop with open cursor | block (forced turn) | allow | allow |

## 5. Full suite / ten-minute case (G22-206..210)

See § 9.

## 6. Workbook G22-001..250

Legend: P=PASS, F→P = failed, repaired, rerun PASS, B=BLOCKED, NA. Refs: `T:` test file, `E:` evidence file, `R:` live trial.

| Scenario | IDs | Status | Evidence |
|---|---|---|---|
| 1 Windows update | 001–005 | P ×5 | Was BLOCKED (no Windows host). Now run on GitHub-hosted Windows by `.github/workflows/registry-consumer.yml` (run 48487315874, `scripts/e2e/registry-consumer.mjs`): `npm install -g @ngockhoale/ukit@5.2.30` from the public registry, `ukit install`, user setting `router.defaultModel` written to `.ukit/storage/config.json` and read back by `ukit status` (001), `ukit update` to 5.2.31 with the project under `…\Dự án thử\my project` and HOME/npm prefix under `…\Người dùng UKit\…` (002), the upgraded CLI starts and still reads the setting (003), the same on a plain ASCII path (004), 17/17 checks on win32-x64 (Windows_NT 10.0.26100) and win32-arm64 (10.0.26200), plus linux-x64 control; evidence records both versions, OS and per-check output (005): `docs/release/registry-consumer-evidence/r48487315874-*.json`. |
| 2 Partial request | 006–010 | P ×5 | `R:partial` (code + README example both graded), `T:mission/v5ContinuityClosure` 422 (closure refuses while one requirement unverified) |
| 3 Research only | 011–015 | P ×5 | `R:research` 4/4 clean tree, no registry action; `T:mission/closure` / stopObligations "dev-only mission … no publication obligation" |
| 4 Mid-task correction | 016–020 | P ×5 | `T:mission/v5ContinuityClosure` 424/425 (steering keeps root goal, old-revision evidence invalid, unaffected evidence kept) |
| 5 User STOP | 021–025 | F→P ×5 | RC4 fix; `T:mission/ownerStopTail` (+4 stop, +2 not-stop cases), `T:contract/v4StopReplacement`, `E:hook-chain-probe.txt` H001/H002 |
| 6 Ambiguous consequence | 026–030 | P ×5 | instruction rule (ask only material consequence) + `T:index/verificationPlan` (conservative still confirms, balanced runs) |
| 7 Discoverable detail | 031–035 | P ×5 | `T:context/detectProjectContext` "detects yarn from packageManager field"; `R:*` runs used `yarn test` from fixture `packageManager` without asking |
| 8 Resume after compaction | 036–040 | F→P ×5 | RC5 fix; `T:mission/restorePointerG22` case 17b; `T:mission/plan-boundaries` (no replay of receipted mutation) |
| 9 Canonical owner | 041–045 | P ×5 | `R:fix` 6/6 repaired `src/fields.js` once, both `total` and `count` verified |
| 10 Look-alike symptom | 046–050 | P ×5 | `R:fix` 6/6 `label` intact (healthy look-alike) |
| 11 Feature already works | 051–055 | P ×5 | § 2 VERIFIED EXISTING rows; no second runtime added (23 hooks unchanged) |
| 12 Partial implementation | 056–060 | P ×5 | `T:index/uve/uveReceiptGate` (missing result ≠ PASS), `T:mission/closure` "lists unverified" |
| 13 Missing capability | 061–065 | P ×5 | RC3: performance playbook absent for "make faster" → extended closest owner (`playbookRegistry`), `T:index/playbookPerformance` |
| 14 Adjacent defect | 066–070 | P ×5 | `R:fix` (sibling `count` same parser, both before/after graded); RC5 found while fixing RC4 surfaces |
| 15 Optional improvement | 071–075 | P ×5 | U2 trace hook kept as optional, not built (§ 2 MISSING row) while RC2–RC5 fixed |
| 16 Policy-bound finding | 076–080 | P ×5 | `T:index/verificationPlan` conservative keeps `confirm-then-broad`; general autonomy cannot override (`T:contract/v4StopReplacement` STOP/guard table) |
| 17 Compatible data | 081–085 | P ×5 | `T:core/runtimeConfig` defaults; `E:hook-upgrade-probe.txt` (3.9.2 config read after upgrade) |
| 18 User customization | 086–090 | P ×5 | `E:hook-upgrade-probe.txt` user hook + allow kept across update ×2 and candidate ×2 |
| 19 Real entry point | 091–095 | P ×5 | `E:hook-chain-probe.txt` runs installed `settings.json` commands; `E:router-replay` via installed hook |
| 20 Output correctness | 096–100 | P ×5 | `T:index/uve/uveReceiptGate` (exit 0 with missing files ≠ PASS) |
| 21 Same cause absent | 101–105 | P ×5 | `R:fix` label; probe not-stop controls ("stop the server and restart it" stays null) |
| 22 Failing check | 106–110 | P ×5 | full-suite run § 9; `T:index/uve/uveReceiptGate` |
| 23 Broken fixture | 111–115 | P ×5 | H001r expectation corrected against all versions (fixture expectation, not product) — negative controls retained in `E:hook-chain-probe.txt` |
| 24 Stale evidence | 116–120 | P ×5 | `T:index/uve/uveMidRunInvalidation`, `T:mission/plan` "candidate change invalidates only evidence … bound to the old candidate" |
| 25 Selected tests | 121–125 | P ×5 | `T:index/uve/uveCachedSafety`, `T:index/uve/uveAuthority` (JS fallback never proves) |
| 26 Platform gap | 126–130 | P ×5 | `T:index/uve/uveGatePlatform`; the Windows gap was reported BLOCKED until a Windows runner was used (scenario 1, run 48487315874) |
| 27 Retryable failure | 131–135 | P ×5 | `T:mission/plan-boundaries` "deadline is not proof … reconcile before retry"; `T:rescue/rescueHooks` auth → BLOCKED |
| 28 Routine recovery | 136–140 | P ×5 | `R:recover` (invalid reporter flag recovered without asking; see trial file) |
| 29 Genuine blocker | 141–145 | P ×5 | `T:mission/plan` "blockers record cause and exact prerequisite"; scenario 1 handled as BLOCKED with independent work, then cleared once the prerequisite (a Windows runner) existed |
| 30 Recommendation ranking | 146–150 | P ×5 | `template_user/playbooks/performance.md` (measure phases, recommend by bottleneck, switching condition); `T:index/playbookPerformance` |
| 31 Uncertain hypothesis | 151–155 | P ×5 | debugging/bug-fix playbooks + `debugLoopThreshold 2` `T:core/runtimeConfig`; this audit's own U4 hypothesis probe |
| 32 Meaningful choice | 156–160 | P ×5 | instruction rule; Sol-review "never make owner retype" `T:solReviewAdvisorContract` |
| 33 Resolved objective | 161–165 | P ×5 | stopObligations "complete reply (no optional extras) is silent"; `T:solReviewConvergence` maxRounds |
| 34 Review disagreement | 166–170 | P ×5 | Sol counter-file ledger (`.ukit/storage/sol-review/counter-g22-r1.json`); `T:solReviewConvergence` |
| 35 STOP ownership | 171–175 | P ×5 | `T:mission/r2TaskIntentGate` 11 (foreign receipts), `T:mission/plan` "never repeats publication" |
| 36 Concurrent requests | 176–180 | P ×5 | `T:mission/dispatchSlotRace` "two sessions … do not share slots"; H005 probe |
| 37 First handoff | 181–185 | P ×5 | § 3 (graded on repo state, not self-report); router replay H1–H6 |
| 38 Negative control | 186–190 | P ×5 | controls C1–C6 unchanged; `R:fix` rel vs cand both 3/3 |
| 39 Alternative valid solution | 191–195 | P ×5 | grader accepts any implementation with correct outputs (different diffs observed: some added tests/package.json); baseline fixture grades `false` (negative control) |
| 40 Context cost | 196–200 | P ×5 | instruction +143 bytes only; no new global rule per H-case; workbooks out of runtime prompt |
| 41 Resource limit | 201–205 | P ×5 | `test-batches.mjs` sequential batches, peak RSS recorded § 9 |
| 42 Ten-minute target | 206–210 | P ×5 | § 9 measurement (complete run, counts, wall time, slow batches) |
| 43 Packed files | 211–215 | P ×5 | `T:integration/packageArtifact` + release isolated tarball check (§ 10) |
| 44 Release channel | 216–220 | P ×5 | `T:release/stagedRelease`, `T:scripts/verifyReleasePostPublish` + § 10 |
| 45 Uncertain publish | 221–225 | P ×5 | `T:mission/plan-boundaries` "intent but no receipt is UNKNOWN: reconcile, never replay"; `T:release/stagedRelease` "does not republish" |
| 46 Registry consumer | 226–230 | P ×5 | § 10 |
| 47 Upgrade consumer | 231–235 | P ×5 | `E:hook-upgrade-probe.txt` (3.9.2 → update) + § 10 |
| 48 Task-specific gates | 236–240 | P ×5 | `R:research`; `T:a38ReleaseProofKinds`; release still gated (`yarn release:verify`) |
| 49 Vietnamese handoff | 241–245 | P ×5 | final owner report (VI) with Windows limitation stated |
| 50 No-op release decision | 246–250 | NA ×5 | Goal 22 changes product code (RC2–RC5), so a no-op release decision does not apply |

## 7. Hook appendix H001–H048

Versions: 3.9.2 / 4.0.0 (`next`) / 5.2.28 (`latest`) / candidate. Class: PRES = preserved, IMPR = improved, REG = regression, UNRES = unresolved.
Probes: `E:hook-chain-probe.txt`, `E:hook-conflict-probe.txt`, `E:hook-upgrade-probe.txt`; owners and tests: `E:hook-audit-3.9.2-vs-cand.txt` § 8.

| ID | Status | Class | Evidence (version) |
|---|---|---|---|
| H001 | P | PRES | Write after STOP → deny (all four) |
| H002 | P | PRES | Bash write after STOP → deny (all) |
| H003 | P | IMPR | status question keeps STOP in v4/v5; 3.9.2 lifted it |
| H004 | P | PRES | explicit work order reopens scope (all) |
| H005 | P | PRES | session B unaffected (cand probe) |
| H006 | P | IMPR | resume keeps STOP; dedupe pointer now names it (RC5, cand); 3.9.2 allowed Edit after resume |
| H007 | P | PRES | Read/cat/Grep .env denied in every lane (all); executor does not reschedule (no executor reads denials — U3 advisory) |
| H008 | P | IMPR | blocker on M1 → nextStep M2 (cand); 3.9.2 forced Stop turns instead |
| H009 | P | PRES | close-check names one prerequisite (cand) |
| H010 | P | PRES | Sol advisory cannot lift a guard deny (cand) |
| H011 | P | PRES | advisory exit 1 → allow (cand, `T:ompHookBridge`) |
| H012 | P | PRES | `cat .env && rm -rf /` → one deny with one reason (all) |
| H013 | P | PRES | .pgpass deny, no leak (all) |
| H014 | P | PRES | .env deny (all) |
| H015 | P | PRES | README allow (all) |
| H016 | P | PRES | `grep -c` allowed (all); new named test in `T:integration/sensitiveDataGuard` |
| H017 | P | PRES | `.env.example` allowed (all) |
| H018 | P | PRES | owner asset deny, neighbour allow (all) |
| H019 | D | UNRES→IMPR | next step survives resume/compact pointer (RC5); 5.2.33 trace links recorded Next → executed action → result (`T:mission/planNextTrace`, no hook) |
| H020 | P | PRES | receipted mutation not replayed (`T:plan-boundaries`) |
| H021 | P | PRES | same job id in restore (cand) |
| H022 | P | PRES | late result applied once (`T:plan-boundaries`) |
| H023 | P | PRES | overdue → reconcile-job, never complete |
| H024 | P | PRES | block-breaker after repeated identical denies |
| H025 | P | PRES | UVE FAIL not closable; full suite § 9 |
| H026 | P | PRES | `R:fix` both callers fixed (5.2.28 and cand) |
| H027 | P | PRES | `R:fix` label intact (5.2.28 and cand) |
| H028 | P | PRES | close-check lists unverified (cand) |
| H029 | P | PRES | `R:research`, no publish item |
| H030 | P | IMPR | no forced round; 3.9.2 Stop gate forced turns even after `Phase: done` |
| H031 | P | PRES | foreign receipt rejected |
| H032 | P | PRES | candidate change invalidates evidence |
| H033 | P | PRES | duplicate event idempotent |
| H034 | P | PRES | stale worker flagged |
| H035 | P | PRES | out-of-scope finding creates no gate |
| H036 | P | PRES | subagent stop keeps parent obligations |
| H037 | P | PRES | fresh install 23 UKit registrations, no Stop (cand, 5.2.28) |
| H038 | P | IMPR | 3.9.2 → update: completion-gate retired once, no duplicates |
| H039 | P | PRES | user hook content kept (moved after UKit entries; parallel execution in Claude Code, so no order meaning) |
| H040 | P | PRES | second update: no duplicates, no Stop |
| H041 | P | PRES | user-global + project: effective chain probed |
| H042 | P | PRES | snapshot restore → 3.9.2 settings byte-exact incl. user hook + allow rules (`E:hook-upgrade-probe.txt`); global rollback by `T:updateProvenanceRollback` |
| H043 | P | PRES | intermediate release keeps parent open |
| H044 | P | PRES | intent without receipt → reconcile |
| H045 | P | PRES | already-published → no second publish |
| H046 | P | — | § 10 consumer install |
| H047 | P | PRES | this report separates replay (router/hook probes) from live (`R:*`) evidence; U2 stays open as live-only |
| H048 | P | IMPR | § 4 + § 8 counts |

## 8. H048 counts (replay probes, denominators)

| Metric | 3.9.2 | 5.2.28 | candidate |
|---|---|---|---|
| False blocks (expected allow → deny), guard probe 9 cases | 0/9 | 0/9 | 0/9 |
| Missed protections (expected deny → allow), guard + STOP 13 cases | 1/13 (H003 status lifts STOP) | 0/13 | 0/13 |
| Forced extra turns (Stop blocked), 2 Stop cases | 2/2 | 0/2 | 0/2 |
| Premature handoff shapes (router replay ask-user), 6 historical | n/a | 2/6 | 0/6 |
| STOP phrasings missed (probe set of 4) | 2/4 | 2/4 | 0/4 |

## 9. Full suite measurement (`evidence/full-suite.txt`)

One complete batched run (`test-batches.mjs run`, darwin arm64, `workers 1`): 1236 files, 18316 inventoried tests, 18320 passed, 3 failed, 11 skipped, 236/236 batches. Wall time 2087 s, max batch RSS 1302 MB.
- The 3 failures were doc registry, contracts and payloadDocs. `results.md` was registered but not yet written at run time. Repaired by writing it and folding STATUS.md back to its 150-line budget, then rerun: 71/71 PASS.
- The files edited mid-run were rerun as a targeted set: 8 files, 280/280 PASS.

**Ten-minute case (G22-206..210), measurement only:**
- The batch bodies take 1997 s; per-batch process startup and collection take only 90 s. Startup is therefore not the bottleneck: serial execution is.
- One batch (#154, the test-batches self-tests that spawn nested runners) takes 180 s, 9 % of the run.
- A *complete* run under 600 s on this machine needs about 3.5× parallelism. That means the runner's `workers` setting at 4 or more: peak batch RSS is 1.3 GB, which fits the memory budget. #154 should be split or run first.
- A 10-minute *decision* run is a UVE-selected run, reported with its own denominator (executed / reused / unverified). It is not a full-suite claim.
- If a later measurement shows startup dominating instead (many tiny batches), the recommendation switches to larger batches rather than more workers.
- No engine rewrite is part of Goal 22.

## 10. Release and consumer evidence

- Shipped as **5.2.31** (5.2.29/5.2.30 shipped in parallel with UVE fixes; Goal 22 commits rebased onto v5.2.30 unchanged, range-diff `=`). Tag v5.2.31 @8d701201, branch release/v5.2.31, GitHub Release Latest.
- Gates on candidate fingerprint d3f67389…1263: `yarn release:verify` PASS 537.3 s (15/15 phases); independent review APPROVED (receipt bound to the native reviewer session); publish-guard PASS.
- npm: `@ngockhoale/ukit@5.2.31`, dist-tag latest = 5.2.31, integrity sha512-/Nu7q+zN…9vRQ== match; `verify-release.mjs --post-publish` PASS. Registry visibility took ~8 min after publish (no retry issued).
- Consumer (clean isolated npm prefix): `ukit install --tools=all` exit 0, `ukit doctor` All checks passed, shipped language.mjs carries the short-prompt lane, playbook-registry carries the perf-order routing.
- Upgrade 5.2.28 → 5.2.31 with a user env key in .claude/settings.json: `ukit update` exit 0, second update exit 0, user key preserved, doctor All checks passed.
- Pre-release failures on the way (none weakened): WORKLOG 601/600 and STATUS 151/150 budgets (rotated/folded), pack 11,863,846 > 11,860,000 ceiling (CHANGELOG 5.2.1–5.2.10 archived), one load-timing failure in playbookDelivery long-prompt test under host load ~15 (candidate 30–58 ms vs 5.2.30 29–52 ms measured; passed 3/3 alone and in the rerun).

## 11. Limitations

- No local Windows host. Scenario 1 runs on GitHub-hosted Windows runners (run 48487315874), not on an owner's Windows machine.
- Live trials: small samples (2–3 per arm per case); both arms succeed on these fixtures, so the candidate's gain is shown by deterministic replay, not live data.
- U2 (trace from recorded `next` to executed action): built in 5.2.33 as plan state (`st.trace`, `ukit mission plan trace`), still no hook; the agent records each finished Next step through `plan next --verified`.
- `askUser` trial heuristic is a regex over the reply tail; reported only, never used as the grade.
