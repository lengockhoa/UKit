# Completion contract P0 and semantic decision assessment

## Status (2026-10-18)

IMPLEMENTED: classifier negation/quoted-text corrections, Vietnamese status lookup corrections, gate diagnostics, release recovery instructions, and support for an unmasked `npm view <pkg> version --prefer-online` receipt. No version bump, publish, push, external inference, server change or production change.

This is not a claim that the OMP mid-task freeze is fixed. Explicit `docs/` or `reports/` Markdown/text report contracts now require an owned successful write and a nonempty file. A two-harness-label multi-task forensic/scratch replay passes; it exercises the shared recorder, not a live OMP session. The exact historical release ledger replay and arbitrary report destinations remain unverified.

## Final acceptance attempt (2026-10-18)

- Historical CASE A: PASS through real OMP adapter exports and real child hook chains in an isolated template copy, using the original forensic prompt. PreToolUse/PostToolUse, ledger, read-only Stop, report artifact and bounded implementation Stop recovery exercised; no provider call. Found and fixed missing `cwd: projectRoot` in OMP's completion evaluator call (artifact/git checks otherwise used no explicit project cwd).
- Historical CASE B: PARTIAL. The session ledger now has a different task ID, 9 current receipts and no release receipts; original release ledger snapshot is unavailable. Deterministic command-shape replay rejects historical compound/pipeline/loop checks and accepts standalone prefer-online view. No 3.4.45 publish was run.
- Full hooks + consistency: 201 files passed, 3115 tests passed / 1 skipped (`/tmp/stall/p0-acceptance-suite.log`). Focused replay: 2 files / 7 passed (`/tmp/stall/p0-replay-final.log`). Counts overlap; do not sum them.
- Release NO-GO: `yarn release:verify` failed at Artifact smoke: compressed artifact 3,361,269 bytes exceeds strict <3,360,000 budget. 27 artifact tests passed, 1 failed; core release suite and final pack step were not reached. Consistency inside verifier passed 883 tests / 1 skipped. Log: `/tmp/stall/p0-release-verify.log`.
- Watchdog: BENIGN defensive mechanism; exact field trigger UNDETERMINED. `hook-input.sh` emits the warning on a staging-cap overflow or a reader not finishing within its existing 2-second budget. `task-watchdog.sh` uses a 64 KiB cap; large Edit/Write payloads can exceed it. Its skipped advisory task-budget pass does not record execution evidence. Production PostToolUse receipt recording is the separate in-process `record-execution.mjs` chain step, so skipping task-watchdog does not itself drop ledger receipts. Shell record-execution fallback could lose a receipt if its own staging degraded; no such event is proven here. Existing hookInputBounds coverage passed in the full suite. No timeout/cap changes applied; no causal proof of the reported multi-round freeze.
- No version bump/push/tag/GitHub Release/npm publish. No Windows/Linux native verification, no live OMP host verification, no claim of fixing mid-task freeze. UNIC Decision assessment/benchmark unchanged.
- Remaining bounded release work: inspect package contents to reduce artifact size without removing required runtime assets or raising the gate; then rerun the failed artifact gate, complete release verification and isolated install/update smoke before considering GO. Exact historical ledger reconstruction remains unavailable; retain PARTIAL disclosure.

## A — Verified findings and limits

### CASE A

The real investigation prompt is captured in `tests/fixtures/p0/omp-stall-investigation-prompt.txt`. Its negated Vietnamese enumeration was split on commas: `Không npm publish, git push, release, version bump` left a positive git operation. Noun phrases (`phương án sửa`) and `chính xác` also looked like mutations. Quoted logs and conditional recovery prose could introduce false orders. The original 14-case regression initially failed 6 cases; it passes after changes to the source classifier, shipped resolver and embedded hook classifier. The additional decision benchmark found `chưa implement` and `npm đã lên chưa?` false classifications; these now pass.

Known limitation: lexical neutralization is not a complete semantic parser. Quoted directives and compound negations need adversarial expansion before claiming general correctness.

### CASE B — evidence collection versus validation

The original session transcript records these release command shapes on 2026-10-17:

- 08:20:32Z: compound `cd ...; ...; npm publish ... | tail -4; ...; npm view ... version dist-tags --json`.
- 08:20:50Z: a shell loop collecting `npm view ... version --prefer-online`, then `echo registry=$v` and a dist-tag lookup.
- 08:23:55Z: compound `cd ...; ...; npm view ... version --prefer-online; git ...; ...`.

These do not mint the registry state receipt expected by `releasePublicationMissing`: publication behind a pipeline has unproven exit status; compounds cannot attribute mixed stdout; the view parser additionally rejected `--prefer-online` even on a standalone successful command. The parser now accepts that harmless freshness flag, but deliberately still rejects pipelines and compounds. Recovery instructions identify the accepted command shape and explicitly forbid republishing a version already served. A standalone check is needed to collect attributable evidence; no release is necessary.

This establishes collection rejection from the historical command shapes, NOT that the actual historical ledger has been replayed end to end. Ownership or adapter loss in that exact ledger is not ruled out by command-shape inspection alone. Existing synthetic release tests prove that valid native receipts accumulate across evaluations, wrong registry versions/tags/drift block, and valid publication does not require a new publish.

### Diagnostics

`evaluateCompletion` adds task ID, contract, unmet obligations, owned source/test proof summaries and ownership rejection. Its decision still comes from the existing deterministic verifier. These summaries are not comprehensive receipt-by-receipt diagnostics: operation receipts and individual rejection reasons need further work. Existing continuation/no-progress limits are unchanged.

## B — UNIC Decision hybrid architecture

### Recommendation

PROPOSED: evaluate task-boundary semantic classification in SHADOW first. Do not replace evidence verification or authorize completion with a model answer. Do not add model calls to Stop hooks. Stage C/D activation is DEFERRED.

### Existing interface, not an assumed generic reasoning model

Repository evidence:

- `src/decision/protocol.js`: choice (string enum), noul (boolean), score (integer legend); answers parsed once from `choices[0].message.tool_calls` as data, never executed.
- `src/decision/registry.js`: `route.intent-kind.v1` lists informational/mutation/investigation/review/delivery; `resume.next-action.v1` exists. Neither proves support for the requested completion taxonomy or STOP/CONTINUE semantics.
- `src/decision/client.js`: checkpoint selection distinguishes English, multilingual and unknown inputs; default timeout 5000 ms; circuit breaker threshold 3, cooldown 30000 ms. Breaker state is client-instance-local: creating a new hook process must not be assumed to preserve it.
- `src/decision/shadow.js`: off returns before transport; shadow receipts do not control routing; canary/default paths exist for other decisions. These stages are not authority to activate completion classification.
- `docs/pstack/UNIC_DECISION_SPEC.md`: at most 11 short distinguishable choice labels; larger sets need shortlisting or explicit uncalibrated ranking.

VERIFIED by source inspection only. No live server interface, checkpoint capability, inference latency, calibration quality, quote understanding, or Vietnamese/mixed-prompt accuracy was measured. Raw probabilities and repository confidence bands are not proof of calibration. Laya must not be assumed to understand the new labels without evaluation.

### Responsibility boundaries

`User request → semantic intent → task contract → deterministic evidence verifier → local lifecycle controller`.

Semantic candidate labels: READ_ONLY_ANALYSIS, DOCUMENTATION_OUTPUT, CODE_IMPLEMENTATION, OPERATIONAL_TASK, RELEASE, CONTINUATION, WAIT_OPERATOR, AMBIGUOUS. Mixed requests need obligation composition, not whichever label wins. The model advises intent, instruction-vs-quotation and boundary semantics. It cannot grant edit permission, waive explicit restrictions, change task ownership, fabricate receipts, declare registry state, or raise confidence until completion passes.

The verifier owns file changes, Safe Patch outcomes, requested artifacts, tests, git/tag identity, registry receipts, operational postconditions and freshness. The lifecycle controller owns bounded progress, failure/cancellation, wait, completion and escalation. Provider error is not completion. Unchanged evidence plus repeated denial must terminate in a visible stalled state, not recursive model requests.

### Proposed task-boundary contract

Use a versioned registered choice decision through the existing protocol, rather than a new free-form chat endpoint. Local envelope:

```json
{"schemaVersion":1,"decisionKey":"route.completion-intent.v1","taskInstanceId":"local-id","intentRevision":1,"promptHash":"hash","taxonomyVersion":1,"checkpoint":"configured-id","stage":"shadow","answer":{"value":"READ_ONLY_ANALYSIS"},"validation":"accepted","authority":"advisory-only"}
```

IDs, hashes and authority are host-owned, never taken from model output. Build obligations with deterministic policy. An ambiguous, missing, invalid, out-of-enum or uncalibrated answer falls back; it does not downgrade a mutation contract. Preserve direct user constraints and the existing explicit implementation floor.

### Cache, timeout and circuit strategy

PROPOSED: classify only on explicit new/changed user intent, not tool results or Stop. Cache key includes session, task ID, intent revision, prompt hash, taxonomy/checkpoint/config versions. Continuations reuse only the owned active contract. Never use a previous task's result. Atomically persist bounded local records; ignore late responses after task replacement. Cache no raw prompt in telemetry and do not enable capture.

Reuse the existing bounded client, with one attempt and no confidence retry loop. Choose a task-boundary deadline from measured latency rather than claiming the current 5-second default is acceptable. Stop reads only the local deterministic contract and evidence, regardless of an in-flight/offline semantic request. Cross-process breaker persistence, atomic ownership and cancellation need tests before integration; in-memory state alone is insufficient for hooks. On timeout, outage, invalid response or open breaker: deterministic fallback, bounded diagnostic, no task-ending dependency.

### Benchmark and rollout

IMPLEMENTED: `tests/fixtures/p0/decision-benchmark.json` separates expected intent, obligations, lifecycle and safety class for the 12 requested scenarios. `tests/hooks/decisionBenchmark.test.js` checks only supported deterministic classification cases. It is NOT an inference benchmark or lifecycle integration proof. RELEASE, CONTINUATION and WAIT_OPERATOR semantic labels are explicitly unsupported by this classifier-only baseline. Evidence-state cases need ledger replay rather than prompt-only scoring.

PROPOSED dataset: de-identified real P0 prompts, Vietnamese/English/mixed paraphrases; instruction/quotation pairs; negation scope, documentation artifacts, multi-operation requests, explicit no-edit boundaries, continuation/new-task pairs and stale receipt ownership. Split by scenario family, not random paraphrases; maintain held-out adversarial cases. Owner-reviewed labels and obligation sets are required before training or thresholds.

Report separate false-block and unsafe false-pass rates, per-class precision/recall, contract leakage, forbidden-mutation misclassification, missing-evidence passes, repeated-stop escalation, latency p50/p95/p99, timeout/offline/invalid rates and calibration/reliability by language. Do not choose rollout from aggregate accuracy. Any safety regression blocks promotion.

Stages:

1. A: land deterministic correctness patches with existing gate tests; extend artifact path grammar and replay the historical release ledger before claiming exhaustive coverage.
2. B: offline replay and model SHADOW only with explicit authorization; reuse existing client/protocol/registry. No runtime adapter added in this task.
3. C: allowlisted intent classification only after held-out evaluation, independent review, task ownership and outage tests; opt-in, reversible stage flag.
4. D: lifecycle consumes validated semantic contract plus deterministic evidence; no AI override of hard postconditions.

### Stall and platform risks

New stalls could come from synchronous HTTP in Stop, retries, process-local breakers resetting, stale cache locks, background requests holding Node open, unbounded payloads, or late results crossing task IDs. Keep all inference outside Stop, bound payload/deadline/attempts, reject stale results, and keep deterministic offline operation independent.

The proposed shared Node/JSON interface is portable in principle. Filesystem atomic replacement/locking, Windows paths/CRLF, shell adapters, process termination and cancellation must be tested on Windows/macOS/Linux. Only macOS was exercised here. No Linux/Windows result or live inference latency is claimed.
