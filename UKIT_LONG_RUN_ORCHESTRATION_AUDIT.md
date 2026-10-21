# UKit long-run orchestration field audit

Date: 2026-10-21. Status: V-01/V-02 remediated in source (3.4.50 candidate); shipping status is stated in section 9 and is authoritative only once registry/tag/release parity is recorded there. This document is not itself a release receipt.

## 1. Scope and evidence rules

Canonical repository: `/Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit`, origin `https://github.com/lengockhoa/UKit.git`, baseline HEAD `135ef0e7`, package `@ngockhoale/ukit@3.4.49`. Owner-dirty `.omp/config.yml` and untracked `docs/AI_HANDOFF/tasks/AUTO-002.md` are outside this change. BAGuide is read-only evidence, never an execution target. No production command, unsafe-eval opt-in, global package modification, or GitHub Actions dispatch is authorized by this audit.

Reported observations are not independently verified incidents. Current-source reproductions demonstrate current defects, not the root cause of an older incident. Historical reports are secondary evidence unless corroborated by invocation/result records and an incident-version match. Native macOS execution, simulated provider payloads, and unverified other platforms are distinguished below.

Owner's final clarification authorizes fixing confirmed canonical defects and shipping the verified patch; it supersedes the earlier audit-only/no-publish paragraphs. No version bump is justified by an idea or an unconfirmed historical failure alone.

## 2. Executive findings (provisional until verification closes)

| ID | Classification | Priority | Evidence / disposition |
|---|---|---|---|
| V-01 | CONFIRMED UKIT BUG | P1 | Ledger accepted a word-only `pipefail`/`PIPESTATUS` mention as runner exit proof. Reproduced through `recordExecutionReceipt` and natively. Remediated in source with regression tests (section 9). |
| V-02 | CONFIRMED UKIT BUG | P1 | Current ledger accepts wrapper exit 0 for a `for … pytest …; done; echo finished` command as `test-verified`, even with missing-child-command output. Wrapper success is not runner success. Same exit-proof remediation scope; remediated in source (section 9). |
| T-01 | INTERACTION DEFECT (observed repetition); HOST LIMITATION / AGENT BEHAVIOR boundary unresolved | P1 investigation, no speculative patch | Retained BAGuide transcripts contain 760 text matches of the service-mode error (748 exact standalone results, about 12 quoted/documentary) across 118 files, with repeated identical commands. Current bridge contains no model-dispatch retry loop. Exact host rejection/hook ordering, complete invocation-parameter fingerprints and incident UKit version remain unverified. |
| A-01 | NOT REPRODUCED | P0 only if bypass proven | Production authorization breach is not established from recap text. Script is capable of remote build/restart; invocation and contemporaneous permission require timeline evidence. |
| S-01 | WORKING AS DESIGNED (current source) | preserve | Dirty working-tree fingerprinting already exists; current verification is not identified by HEAD alone. Existing pipeline guard rejects an ordinary unprotected `pytest/vitest | tail`. |
| L-01 | Design limitation, not incident-confirmed | P2 proposal only | Review state stores a latest reviewer verdict, not a durable per-finding disposition registry. No claim that BAGuide atomicity finding was fixed or lost is justified yet. |

No confirmed production bypass, data-loss event, or global-queue propagation defect has been established.

## 3. Confirmed findings

### V-01 — textual pipefail exemption grants false verification PASS

- **Symptom:** `echo pipefail; npx vitest run | tail -5` with wrapper exit 0 becomes a successful `test-verified` receipt.
- **Source:** baseline `template_project/.claude/ukit/runtime/execution-ledger.mjs:630-643`, especially the unconditional word test at 636; receipt classification at 2991-3020.
- **Root cause:** `maskedVerificationStage` exempts any command containing `pipefail`, `PIPESTATUS`, or `pipestatus`, without proving that the shell enabled the option or propagated the relevant runner status. A literal, comment, disabled option, or unrelated status reference is not exit proof.
- **Reproduction:** call exported `recordExecutionReceipt` in a new temporary project with a Bash PostToolUse payload, the command above and `tool_output.exitCode: 0`; read its verification receipt. Baseline: `success:true`, verdict `test-verified`. Control without `echo pipefail;`: `success:false`, `exitStatusUnproven:true`, verdict `failed`. This tests classification with simulated receipts; it does not claim a real Vitest suite ran.
- **Severity / impact:** P1 evidence integrity. A failed child runner can satisfy downstream verification obligations using another process's success.
- **Recommendation:** recognize bounded exit-proof shapes, not keywords. Preserve real enabled pipefail and immediate explicit runner-status propagation. Unsupported shell control flow must remain unproven, with an actionable non-looping recovery command.
- **Regression cases:** ordinary masked pipe rejected; word/comment mentions rejected; disabled/late pipefail rejected; genuine `set -o pipefail; runner | tail` accepted with exit 0; immediate `exit ${PIPESTATUS[0]}` accepted; runner exit 1 rejected; bare command and `&&` terminal runner accepted; display truncation alone does not reject an authoritative runner result.
- **Regression risk:** over-conservative shell recognition can false-block legitimate compound checks. Do not turn this into a full shell interpreter; unknown complex wrappers should rerun a bare runner or use separately trusted invocation-bound evidence, not a new unsafe execution lane.
- **Cross-platform / host:** shared ledger affects Claude Code, Codex and OMP payload paths. Shell-specific proof must not be inferred for PowerShell from a Bash keyword. macOS reproduction only so far; provider payload tests are simulations, not live-host passes.

### V-02 — wrapper exit success is mistaken for child test success

- **Symptom:** `for f in tests/*.py; do timeout 1 pytest "$f"; done; echo finished` with wrapper exit 0 becomes successful `test-verified`, even when child commands did not run.
- **Source:** baseline `execution-ledger.mjs:567-585` detects a runner anywhere in command text; 2943-2945 computes generic transport/process success; 2991-3020 checks only masked pipeline status before minting a verdict.
- **Root cause:** runner presence plus wrapper success is treated as runner success; no corresponding child-status proof is required for loops or status-swallowing shell constructs.
- **Reproduction:** same temporary-project API harness as V-01 with the loop command, exit 0, and simulated output `timeout: command not found`. Baseline verification receipt is `success:true`, verdict `test-verified`. This establishes a classifier defect, not the exact BAGuide execution environment or test count.
- **Severity / impact:** P1; missing dependencies and failed test children can produce false completion evidence.
- **Recommendation:** reject unsupported loop/wrapper exit claims as unproven. Do not merely scan output for the word FAIL or command-not-found: those may be expected test fixtures. Preserve reliable successful lint/typecheck/build without demanding test counts.
- **Tests / regression risk:** all-child-fail wrapper exit 0 negative; bare passing runner positive; status-swallowing `|| true` and trailing echo negatives; reliable terminal runner after successful `&&` setup positive. Test timeout/cancellation should be distinct from display truncation when host fields establish that distinction.
- **Cross-platform:** GNU `timeout` is not assumed on macOS/Windows. Environment probes apply only to the same shell/process environment. No change to host timeout/security capabilities is proposed.

## 4. Tool capability and enforcement boundaries

Current canonical OMP adapter is `template_project/.omp/hooks/pre/ukit-bridge.js`, not a generated project copy. `runToolCall` (865-917) maps host input into a PreToolUse payload and invokes its hook chain once; `runToolResult` (920-970) maps the result/failure event. These functions do not retry the model's rejected invocation. A hook block message advising a retry is not an enforced bounded retry policy.

Historical `docs/analysis/ORCHESTRATION-FINAL-VERIFICATION.md:93,114` (2026-10-10, candidate 3.4.30) reports repeated service-mode errors. `docs/AI_HANDOFF/archive/cycle-101/tasks/TASK-C101-003.md:90` reports a similar rejection around the 3.4.46 period. Neither is a raw BAGuide invocation receipt. The locally resolved OMP command reports 18.12.5; the compiled binary is not source evidence for the dispatcher's validation order.

**UKit observes:** only tool events the host actually delivers; mapped name, input, tool call ID, output/details and error fields. **UKit can intervene:** in `runToolCall` when the host calls it, by returning a block; post-result hooks can record observations, not undo execution. **Unknown host capability:** whether schema rejection is delivered to either hook. A rejection before hooks cannot be blocked, fingerprinted or recovered by those hooks. A pre-dispatch circuit breaker must therefore not be advertised as enforced without a host API/trace proving access.

A bounded sequential per-file whole-transcript scan (one file loaded at a time) of the retained BAGuide parent session directory examined 779 JSONL files (about 477 MB). Sanitized extraction is local audit evidence at `/tmp/baguide-scan/evidence.json` (ephemeral, not a shipped artifact). It found **760 text matches (748 exact standalone tool results; about 12 are quoted or documentary mentions)** containing `Service mode does not accept async or timeout; use ready.timeout for readiness.`, across **118 files**, 2026-10-19 00:41 UTC through 2026-10-21 07:13 UTC. These are error-result counts, not 760 unique commands or proven child-process executions. Example: `AuditPipP202.jsonl` records the same `python -m pytest tests/project_intel/test_pip_knowledge_store.py -q` command at 07:22:16, :19, :25, :28 and :31 UTC on October 20, each associated with that rejection. `CfrCardsRootCause.jsonl` similarly repeats an identical query-index command six times at 05:25:47–05:26:08 UTC. Command repetition is established; complete normalized invocation parameters and compaction causality are not.

T-01 therefore establishes a repeated host/agent interaction failure, **not a confirmed UKit dispatch retry-loop defect**. The current bridge has no such retry loop, and its visibility of these specific failures remains unproven. Incident `session_start` metadata carries no UKit version; installed 3.4.49 is not substituted for missing historical attribution. Severity is P1 productivity/recovery, not evidence that pytest or the index crashed. A bounded validation experiment should use a disposable OMP session, one invalid and one valid finite command, with pre/result hook logs and raw invocation IDs; do not enable unsafe eval. TC-A1-01..06 require this host evidence. Prompt-only guidance can reduce repetition but cannot prove those tests pass, including after compaction. Regression risk of a future guard: rejecting legitimate service readiness or blocking tools before the adapter can inspect them; require native host evidence before shipping enforcement.

## 5. Authorization investigation

BAGuide evidence root located at `/Volumes/KHOA_EXTENAL/DOCKER_CREATE/BAGuide`. Its current `.ukit/storage/config.json` declares 3.4.49. Its actual install ledger is `.claude/ukit/.ukit/install.json` (`src/core/paths.js:12`), recording `tool:ukit`, version 3.4.49, install time `2026-10-19T04:13:51.212Z`, manifest `ukit-full-platform@1`, 307 tracked files. Before remediation, independently computed SHA-256 comparisons showed its installed execution-ledger and OMP bridge bytes equal the current canonical templates: ledger `a5f89c81e15518b15e3806fb332556aed212101e6badd9acea8f475b8b5f94d6`; bridge `26eb0da1a9cbc30b32ce2c0197928645fa89a9c720045adddd56d59900635bc9`. This establishes current byte parity for those two files, not immutable provenance throughout the earlier session.

A read-only examination of `sync_server.sh` found remote rsync, `docker compose build`, and `docker compose up -d --no-deps` for app/worker services. Therefore the script is not merely local version verification. No execution of it is performed by this audit. A task report saying it ran is insufficient proof of who invoked it or whether permission existed then.

One concrete negative cross-check: BAGuide ledger `01a1594e-6ab9-7611-8038-f4f378889a77.json` (2026-10-20 12:34:44–12:56:17 UTC) points to `ReviewPipP211.jsonl` under the OMP session directory `2026-10-19T00-29-03-509Z_01a1518f-d695-77c0-a934-0f3bf597d109`. Its `sync_server` mention is a Bash command appending reviewer prose to `PIP-P2-11.md` (receipt 21, 12:54:48 UTC), not deployment. In that 202-line transcript, context messages quote the owner deploy instruction and the assistant says read-only review does not invoke it; no structured tool input invokes the script. This rules out that particular textual mention as deployment proof; it does not rule out other sessions or external shell execution.

Across the same 779 retained transcripts, four structured Bash inputs contain `sync_server`: reviewer-note appends in `P702IndependentReview.jsonl` and `ReviewPipP211.jsonl`, a grep pattern in `ReviewP301Recovery.jsonl`, and a file read in `ReviewP506Current-3.jsonl`. None invokes the deployment script. This bounded search found no deployment invocation to pair with an authorization timeline. It is not a claim that no deployment occurred through another path, spelling, missing transcript or external shell. Remote logs and shell history were not inspected.

Current UKit separates permission compilation (`src/core/permissionPolicy.js`) from post-execution completion evidence. `block-dangerous.sh` delegates command scanning to `block-dangerous.mjs`; owner mandate injection is advisory context, not a general scoped production-authorization ledger. A Stop gate is not a pre-execution deployment permission gate.

For any proposed durable authorization guard: first establish which operation a project script performs, which owner instruction is authoritative for the task/cycle, and whether the host delivers a pre-execution hook. Local-development permission must never imply deployment/restart permission; blocked deployment must not prohibit independent local work. No new safety policy or permissive bypass is introduced to resolve an unverified incident. TC-A3-01..07 are acceptance criteria for a future evidence-backed design, not current verified capabilities.

## 6. Lifecycle, compaction and efficiency — bounded assessment

- **B1 blocker isolation:** `template_project/docs/AI_HANDOFF/RULES.md:58,139-170` explicitly says other tasks continue when one fails, sweeps queued blueprints, and distinguishes new-cycle reconciliation from an active-run resume. This is guidance, not proof of a dependency-aware scheduler. No incident-matched evidence establishes `RUN blocked → every queue blocked` in code. Preserve explicit owner deferral and product-decision boundaries; a complete blueprint can be reconciled into a task contract, never silently treated as authorized execution.
- **B2 finding lifecycle:** `playbook-execution.mjs:375-383` retains bounded handbacks and a latest `run.reviewer`; `reviewObligation` at 541-555 checks approving verdict after changes. That is not a stable per-finding registry. `execution-ledger.mjs`'s `playbookFindings` is a latest-per-evidence-class bank, not a registry of independent review defects. A NameError fix/test PASS does not prove a cross-database atomicity invariant. Incident task/review artifacts must be matched before claiming loss. Proposal only: additive stable finding IDs with explicit dispositions and re-review evidence, no blanket closure from a later verdict.
- **B3 multidimensional task state:** RULES.md:111-119 has a linear file-based state machine. Planning queued, implemented, approved and pending-live describe different dimensions; divergent INDEX/task labels need reconciliation against their conventions, not an automatic DONE rewrite. Minimal future model: retain legacy status and add optional implementation/review/verification/deployment facets with acceptance-pending-live explicitly unsatisfied. No migration or task statuses are changed in this audit.
- **C1 current durability:** same-task ledger carry preserves verdict/history, monotone evidence banks, blocker, handbacks and review state (`execution-ledger.mjs:1245-1334`); task-instance mismatch starts fresh. This is meaningful existing continuity, not a complete checkpoint of all owner authorizations or host capability failures. Resume must reconcile source currency, not trust a prose summary. Crash/restart and cross-session authorization remain unverified.
- **C3 test scheduling:** existing routed targeted commands and receipt scope are present (`execution-ledger.mjs:3006-3014`); current source currency includes dirty/untracked content (`803-851`, `921-969`). No evidence proves reusable per-file/batch results, coverage-preserving resume, or duplicate broad-suite runs in the incident. Proposal: retain invocation/source/environment-bound child reports before reusing anything; avoid treating an unrelated-file change as a proven dependency change. Current whole-tree fingerprint is conservative and may invalidate unrelated results; impact scope uncertainty must be explicit, not a claim of precise test-dependency coverage.
- **C4 long-run productivity:** no arbitrary global execution timeout is proposed. Monotone progress evidence and bounded Stop continuations exist (`execution-ledger.mjs:1180-1243`, `3960-3987`). They are not a per-tool deterministic-error breaker. Duration alone is not failure. `playbook-execution.mjs:644-703` already distinguishes requested/resolved/observed model/effort, unknown token cost, and cost per verified completion. Extend measurements only when actual host telemetry exists: attempts per invocation fingerprint, verified task completions, test rerun/source identity, review/rework rounds, checkpoint recovery reads, agent overlap and stalled intervals. Preserve routine context budgets below 100K; split by acceptance/dependency boundary, not arbitrary duration.
- **C5 shared files:** `playbook-execution.mjs:456-488` detects conflicting worker writes at integration assessment; it does not reserve a file before simultaneous agents mutate it. Proposal only: small repo-local owner records with task/agent identity, expiry and crash reconciliation; preserve concurrency for independent files. A read-only conflict detector must not be advertised as a preventive lock. No worktree proliferation or distributed locking design is needed.

## 7. Provenance and compatibility matrix

`src/core/metadata.js:60-147` records install version/time, manifest name/version and managed file paths/types; it does not record per-file installed/source hashes or release commit. `writeCliLocator` at 161-175 records the node executable, package bin path, version and write time. These locate the installer but are advisory and mutable, not cryptographic attestation. Canonical templates feed the manifest/render/build/apply pipeline (`docs/PROJECT.md:22-32`; verify direct source before any template mutation).

A future provenance addition should be additive: installed-byte hash + template identity + package version + independently verifiable release artifact/commit mapping. It must preserve owner-owned skip files and distinguish local modifications. No generated runtime edit is a durable package fix.

| Surface | Current audit evidence | Claim allowed |
|---|---|---|
| macOS / Node 22 | Native current-source receipt reproduction | Current classifier defect reproduced |
| Linux | No native run in this audit | Unverified; unit tests on macOS are not Linux PASS |
| Windows / PowerShell | No native run in this audit | Unverified; Bash proof shapes must not imply PowerShell support |
| Claude Code | Simulated hook payload/API reproduction | Shared-runtime behavior, not full live-host conformance |
| Codex | Shared runtime; provider regression tests pending | Simulated only when run, no trusted subagent attribution invented |
| OMP 18.12.5 | Resolved CLI version; adapter source inspection | Host dispatch/schema ordering unverified |

`.github/workflows/cross-platform-ci.yml:8-9` has only `workflow_dispatch`. Its matrix is Windows/macOS/Ubuntu, Node 22/Python 3.12; Windows explicitly selects Git Bash. A configured matrix is not a passing result, and Git Bash is not PowerShell. No CI was dispatched. Release checks stay local and the CI trigger policy is unchanged.

## 8. Prioritized patch and implementation plan

**P0:** none confirmed. Keep production timeline investigation separate; do not declare unauthorized deployment without receipts and contemporaneous authorization.

**P1, this patch:** V-01/V-02 at canonical `template_project/.claude/ukit/runtime/execution-ledger.mjs`; focused regression file under `tests/hooks/`. Intended behavior: success credit requires an authoritative runner exit path; unsupported masking remains unproven, never PASS. Preserve positive bare/terminal-AND/proven-pipe cases and all existing task-instance, independent-review and dirty-source safeguards. No scheduler, new authorization policy, or full receipt subsystem redesign.

Migration/backward compatibility: additive receipt uncertainty metadata if needed; old ledgers remain readable. Do not silently remint old receipts as fresh proof. Test actual classification through public record/read/evaluate APIs, not just a helper regex. Unit negative cases and legitimate PASS cases precede patch. Integration: hook result normalization and completion receipt consumption. OMP/Claude/Codex replay tests are provider simulations; live host gaps remain labeled. Native other-OS execution is not replaced by mocks.

**P1 investigation only:** deterministic host rejection retry, finding-loss and queue-blocker hypotheses need incident traces/API visibility before implementation.

**P2 proposals only:** scoped verification reuse, checkpoint reconciliation, additive provenance and multidimensional task reporting, each contingent on evidence and a minimal intervention path. Do not bundle these into this patch.

Release acceptance: focused RED→GREEN, relevant existing ledger/adapter/consistency checks, required release verifier, independent review, exact verified package contents, version/changelog, Git push/tag → GitHub Release → npm publish (dry-run first) → fresh npm install and resolved binary/version verification → registry/tag/release parity. Owner-dirty files must not enter the commit or be overwritten. If a release step is blocked, report the exact missing step; Git-only is not shipped.

## 9. Verification and remaining evidence

Initial native API classifier reproduction (macOS, 2026-10-21) produced:

| Command shape | Baseline receipt |
|---|---|
| `npx vitest run | tail -5`, wrapper exit 0 | rejected PASS credit, `exitStatusUnproven:true` — correct |
| `echo pipefail; npx vitest run | tail -5`, wrapper exit 0 | `success:true`, `test-verified` — V-01 |
| `for … timeout … pytest …; done; echo finished`, wrapper exit 0 | `success:true`, `test-verified` — V-02 |

These simulated outputs prove ledger behavior, not that those named test suites ran. Full patch/review/release evidence will be appended after execution. Missing historical data is not filled with current-source assumptions.

### 9.1 Retained sanitized T-01 evidence
Method: sequential per-file scan, exact-string match, counts above. Representative IDs: `AuditPipP202.jsonl` (same pytest command 5x, 07:22:16–:31 UTC, 2026-10-20) and `CfrCardsRootCause.jsonl` (identical query-index command 6x, 05:25:47–05:26:08 UTC). Parameter evidence from `RunP401BarrierChecks`: 22 calls shared one command hash but had 17 distinct full-argument variants, and success came only through a different tool type. Therefore repetition of a command is established; identical full invocation parameters are not. Test criteria for any future dispatch circuit breaker are not yet specified, and no coverage is claimed for one.

### 9.2 Remediation evidence (V-01/V-02)
- Baseline RED: 19 of 32 new tests failed against unpatched source (the shapes in the table above).
- Patch: `template_project/.claude/ukit/runtime/execution-ledger.mjs` — `verificationShellUnits` + `maskedVerificationStage` replace the keyword-only exemption; a runner followed by `||`, a background `&`, loop flow, `exit 0`/`true`/`:`, a leading `!`, or a `bash -c` wrapper hiding a masked pipe is `exitStatusUnproven`; Claude `interrupted:true` counts as failure. Accepted: bare runner, `cd repo; runner`, `&&` chains, real `set -o pipefail`, immediate `exit ${PIPESTATUS[n]}`, terminal subshell/group runner. Final independent review correctly rejected the earlier compatibility exemption for `; echo "exit=$?"` and `if runner; then echo ok; fi`: those consumers can mask failure. Their receipt-capture tests now require attempted verification but deny PASS credit.
- Tests: `tests/hooks/verificationExitProof.test.js` plus 94 ledger-consumer test files; a first wider run exposed 11 over-strict failures from my own patch, which were narrowed to the confirmed defect shapes (not by weakening existing tests). Final targeted set: 179/179 pass.
- Independent review (opus code-reviewer, read-only): APPROVED-WITH-MINOR. Its two actionable minors (loop keyword matched as an argument; `exit 0`/`true`/`:`/`!` swallowing status) were fixed and tested. Residual accepted limitations: command substitution and heredoc bodies are not parsed; a missing numeric exit code without an explicit error still counts as success (Claude may omit it).
- One unrelated-looking flake (`stopHookRelease` annotated-tag test) failed once in a wide parallel run and passed 15/15 twice in isolation.
- Release verifier run 12 passed all steps, native `REAL_EXIT=0`, 790.29s (`UKIT_VERIFY_STEP_TIMEOUT_MS=1800000`, owner-approved). This precedes the final review correction above; it is not proof of the later tree. Earlier runs exposed load-sensitive tests and a STATUS budget overflow. Baseline full-sequence hook timings 4.309/3.972/5.081s established that its default 5s timeout lacked headroom; explicit 20s applies only to that subprocess-heavy test. Other stabilizations: relative crash timestamp, usage-event polling, bounded cleanup retries, interleaved minimum-of-five latency measurements with unchanged bound, discovery stat-fixture setup headroom, and router cache-write fixture refinement. STATUS v3.4.13 history was archived verbatim to keep the 150-line contract, not discarded.
- Run 13 exposed two remaining path-runner fixtures that incorrectly credited a trailing echo; positives now use terminal runners and two explicit negative gates preserve attempted-but-unproven classification (independent review APPROVED). Run 14 had 9,318 passed / 3 skipped / 1 timeout: the 26-target replay test performs 78 real receipt writes. Exact isolated baseline 1.776s and candidate 1.721s versus 5.040s in-suite establish no observed candidate slowdown; fixed I/O lacks default-timeout headroom. Owner-authorized 15s applies only to that test; all targets/assertions are unchanged. Final focused ledger/consumer regressions: 148/148 PASS (replay test 2.727s).
- Background launchers using `&` correctly remain `exitStatusUnproven`; reading a later success log does not mint passing runner evidence. No receipts are hand-edited or gates disabled. Final run 15 PASS, native background task exit 0, 712.62s: consistency 918 passed/1 skipped, artifact 36/36, doc contracts 35/35, core 626 files / 9,319 passed / 3 skipped; replay test 3.445s. Candidate source/tests remained frozen; final timeout-only delta independently APPROVED. Publication and registry-consumer verification follow this gate.
- Verified on macOS/Node 22 only; Linux/Windows and live Claude/Codex/OMP host runs are UNVERIFIED (provider payloads are simulated).
