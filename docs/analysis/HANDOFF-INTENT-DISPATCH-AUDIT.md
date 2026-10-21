# Handoff intent and dispatch audit

Date: 2026-10-21. Baseline: UKit 3.4.50, commit `21f2970a`.
Status: released in 3.4.51; historical CKit wrapper/contract origin remains unknown.

## Scope and evidence rules

Trace request → routing → playbook/task contract → dispatch → receipts → Stop/resume.
The reported CKit OMP 18.12.5 incident is a symptom report, not proof of a root cause.
Historical attribution requires matched invocation/result and installed-source evidence.
Unknown historical fields remain unknown. No live CKit provider probes are used.

Owner changes excluded: `.omp/config.yml`, `docs/AI_HANDOFF/tasks/AUTO-002.md`.
CI remains manual-only; no workflow trigger or automatic retry is authorized by this audit.

## Verification boundary

Unit/contract payload replays do not establish live host or cross-OS conformance.
A review that did not execute is NOT_RUN, never PASS. No mutation is not desired-state proof.
No synthetic product edit or test run may be created to satisfy a completion gate.

## Investigation lanes

- Contract provenance and task/receipt identity: routing helpers, hook fallback and ledger.
- Dispatch ownership: actual OMP Task schema, UKit prompts/bridge, deterministic failure recovery.
- Continuity: handoff cursor, pending reviews, blocked branches and compaction.

## Retained historical evidence (read-only inspection)

The retained CKit OMP session from 2026-10-21 contains 284 Task calls with associated
results: 273 rejected `sourceSession` on non-seance agents, two rejected `model`, and
nine other results. The rejected model arguments include the offending fields; several
relevant-argument fingerprints repeat dozens of times despite task-prose changes.
This establishes caller-visible invalid payloads and ineffective retry changes, not
that UKit injected those fields. The installed OMP 18.12.5 binary's embedded validator
checks field presence (`!== undefined`), so empty strings/arrays/null are not omission.
Its ordinary-agent restriction and separate valid-seance branch were inspected without
executing a provider call. Historical wrapper attribution and pre-hook ordering remain unknown.

Matched agent-attributed `session-stop-continuation` entries record:

- 11:02:17Z: `task-38b9582f0f7b1ea13e32e1f798a4206d`, CONFIGURATION,
  operation-verification missing, accepted-count=0.
- 11:06:55Z: `task-2625a61218999672578b513af59aa195`, READ_ONLY,
  verification-evidence missing, accepted-count=0 (not CONFIGURATION).
- 11:44:56Z: `task-7b1fca828cb689f1ab65cb9e424abe2c`, READ_ONLY,
  verification-evidence missing, accepted-count=0.

The current inspected CKit route cache/shared state stores gate feedback as
`lastExplicitUserPromptText`; that is synthetic agent feedback, not a genuine user request.
Neither of the first two task IDs occurs in the inspected current execution ledgers;
this does not establish that a historical ledger never existed. The original creation
of the first CONFIGURATION contract and exact historical installed UKit source version
remain **unknown**. The preceding actual user request concerned reviewer diagnosis,
partial evidence and safe owner actions; its reporting question about changed
parameters/configuration is not authorization to invent a configuration mutation.

No CKit files, sessions, provider state, owner drafts or evidence were changed.

## Verification accumulated so far (not final-tree release acceptance)

- Exact resumable-record task ownership: three collision regressions RED before fix;
  integrated core + wiring **26/26 PASS**. Sanitized/truncated filenames can collide;
  reads now reject records whose stored taskId differs exactly. This is a proven
  isolation defect, not a proven historical cause of the reported CKit IDs.
- Handoff dispatch guidance: **39/39 PASS** across dispatch/OMP command/intent
  contracts. Resume/empty-diff public-hook and vocabulary checks: **40/40 PASS**.
  These test instruction surfaces, not autonomous model compliance or native dispatch.
- OMP branch-origin helper: four missing-helper tests initially RED (API absence,
  not an end-to-end behavioral reproduction); helper plus public payload replay
  **5/5 PASS**. Existing bridge suite **131/131 PASS** after mirror synchronization.
  An initial mirror-parity failure and a test-only inline-payload assumption were
  corrected; no host success is inferred from the fake runner.
- Existing task/session/operation boundary suites **65/65 PASS**, rerun after the
  initial provenance integration (before independent-review fixes). Real configuration mutations still require native desired-state
  proof; reads, no-write state, foreign receipts and stale callbacks cannot substitute.
- One post-guidance model pressure scenario correctly chose NOT_RUN after exhausted
  unchanged retries, continued local independent evidence inspection, kept P00 closed,
  and rejected seance/configuration workarounds. This single behavioral sample is not
  a general compliance rate or live OMP acceptance test.

## Proven mechanisms versus historical unknowns

| Boundary | Evidence and bounded conclusion |
| --- | --- |
| Request → semantic contract | The current classifier reproduced diagnostic config-report wording as a mutation before narrowing; forward mutation controls remain CONFIGURATION. This proves a classifier defect, not the historical creator of the first contract. |
| Contract → dispatch | Actual OMP validator rejects present ordinary-agent fields; retained calls contain those fields. Rewording task text left relevant invalid arguments unchanged. No UKit field-injection source was found. |
| Stop → next request | Native agent continuation entries and current cached explicit prompt demonstrate synthetic text entering request state. New native-entry/public-hook replays exercise origin preservation; exact historical installed code and hook ordering remain unknown. |
| Task → resumed evidence | Exact task-id equality was missing after lossy resumable filename normalization. Collision regressions prove foreign-record reuse was possible; no evidence connects that collision to the historical CKit IDs. |
| Review → completion | Independent parser reproductions exposed blocking verification being discarded or ignored. These are current source defects; neither docs-only `commands:none` nor a failed reviewer establishes product acceptance. |

The original CKit goal remains an integration-evidence review with two unsatisfied
native acceptance criteria. A release repairs orchestration; it cannot manufacture
those missing product observations or retroactively approve the review.

## Integrated repair and review checkpoint

- Native OMP branch attribution is passed as adapter metadata, not inferred from a
  quoted prefix. Routing retains the original explicit request and task contract on
  verified internal continuation. A pending marker stores only an exact reason hash,
  session/task identity and bounded timestamp; receipt IDs are not rewritten.
- The config classifier distinguishes diagnostic reporting about past changes from
  an authorized forward configuration mutation. Genuine configuration controls retain
  desired-state proof requirements. Mixed-clause coverage is still under review.
- OMP task preflight blocks unsupported ordinary-agent `sourceSession`/`model`
  placeholders with exact removal guidance; it neither rewrites native arguments nor
  switches agents. Corrected ordinary calls and native-owned seance calls continue
  through existing guards. Retry counters are session/task-instance/fingerprint scoped,
  hashed, bounded and persistent; prose/name/status changes cannot reset them. This
  covers events reaching the extension, not an unverified earlier native rejection.
- Integrated provenance/dispatch replay: **58/58 PASS** (14 provenance, 36 guard,
  three public dispatch bridge and five origin tests). The first bridge fixture failed
  because its fake runner omitted expected script results; the fixture was corrected,
  not the safety gate. No native dispatch/provider success is claimed.
- Independent review found four actionable gaps in verification metadata parsing,
  command verdict vocabulary, executable-check N/A handling and evidence-only reviewer
  TDD applicability. A second review reproduced marker-only user misattribution,
  unlocked marker record/consume races and a relative-clause configuration false negative.
  It also caught an end-to-end test expecting JSON from an intentionally silent successful
  Stop. These are being fixed and must be re-reviewed before release; earlier green
  checkpoints do not constitute acceptance of the final tree.

## Safe CKit recovery boundary

After the fixed version is published, update from the CKit root with `ukit update`,
then check `ukit --version`. The supported update snapshots the project before refresh;
retain that snapshot and existing task/evidence files. Restart the OMP process so it
loads the refreshed extension. Do not clear ledgers, rewrite task IDs, delete owner
drafts, reset the handoff cycle, or copy a new RULES.md over the active project.
Commands/hooks are managed updates; existing `docs/AI_HANDOFF/` is seed-once and remains
owner-owned. Read its active RUN.md/INDEX.md and reconcile only a demonstrated stale
procedure clause, preserving all task decisions and evidence.

Resume with an explicit natural-language goal: independent **integration-evidence**
review of the existing T00-03 partial evidence, not a configuration mutation or a new
provider probe. Diagnose the ordinary Task shape and omit unsupported fields entirely;
if the supported independent reviewer cannot run, record NOT_RUN and its real reason,
never orchestrator self-review as independent PASS. Proceed with other authorized,
independent evidence inspection; a blocked reviewer does not authorize unsafe eval or
new permissions. T00-03 acceptance still requires safe Claude binding plus an observed
blank composer without touching/sending owner drafts. T00-04 still requires the original
native session/focus evidence. Keep P00 closed and T01-01 unstarted while those criteria
are unmet. Request only the smallest concrete owner interaction when tools genuinely
cannot observe/control it; never ask for invented configuration path/key/value/scope.

## Shipping evidence

Released as 3.4.51: commit 3ac1e5a4, tag v3.4.51, GitHub Release, npm 3.4.51 (post-publish parity PASS), fresh registry consumer smoke PASS. Independent review of the final classifier delta APPROVED. Offline replay on macOS/Node 22 only; no live host proof.
