# 3.4.72 evidence integrity and release recovery

Date: 2026-10-28. Status: ACTIVE / NOT SHIPPED. This record is not a review approval, verifier receipt or publication authorization.

## Baseline and release incident

3.4.71 is published at `78ea87fd` / `v3.4.71`; npm latest was confirmed as 3.4.71. Official verifier `btqkqrd82` passed. Publication incorrectly preceded the final independent delta review, whose verdict was CHANGES-REQUESTED. The consumer normal-update probe also upgraded the owner's actual Node 22 global UKit to 3.4.71 instead of staying isolated. Neither error is waived by successful registry/fresh-install checks. Do not unpublish, overwrite, republish or revert 3.4.71 or the owner's global installation.

## Native attribution: reproduced versus regression controls

- A clean Claude Code PostToolUse response proves the shell returned normally, not that a background child completed successfully. `git push origin main &` and `git push origin main & wait` reproduced false successful operation receipts before this repair (2 RED failures).
- `(git push origin main) | cat` is retained as an explicit negative regression; it did not reproduce a false PASS in the current baseline. Do not conflate that result with the earlier reviewer report.
- Local shell demonstrations used `false`, not remote operations: background, pipeline, semicolon and `|| true` can return zero despite failure; bare failure and a failing `&&` chain retain nonzero status.
- The shared adapter now uses a bounded foreground-exit attribution recognizer. Backgrounding, pipelines/groups, substitutions and status-swallowing sequences cannot mint successful operation proof. Bare commands, foreground AND chains, simple redirection and quoted literal separators retain controls. This is not a complete shell parser or a claim that arbitrary shell expressions are supported.
- Verification command substitutions separately reproduced two failures: unquoted substitution minted PASS; double-quoted substitution produced no verification receipt. Both now register UNPROVEN rather than PASS. Existing supported runner/wrapper/pipeline controls remain subject to their existing bounded recognizer.
- Claude Code, OMP and Codex explicit native-exit fixtures cover success/failure and background rejection. OMP missing native exit remains fail-closed; the Claude clean-event inference is not generalized to other engines. Fixtures are not live-host certification.

## Publication-only correlation

Native publication-only routing already omits generic operation-verification when there is no operationGoal. The repaired case is a retained legacy/recipe-enriched class: the previous generic operation policy returned null forever. The class now uses the same scoped registry publication postcondition only when publication is ordered and operationGoal is absent.

Controls: missing proof BLOCK; correct task-owned package/version proof clears the retained publication class; another task or wrong version does not; a real Git operationGoal remains blocked even with registry success. No registry receipt substitutes for an unrelated native operation.

## Separate historical task contexts

Reference IDs:

- `task-2037d17ef629c9a520f6e66918cb3e3d`
- `task-82f3c80bf9308ed3a698585886a41e05`

The owner explicitly started a new 3.4.72 cycle rather than continuing the capped earlier Stop/recovery task. Preserve these as separate historical contexts, not satisfied obligations or a merged evidence pool. Their recorded MIXED classifications alone do not prove an F-7 defect. Original prompt attribution and complete historical receipt inventories were not established by the read-only investigation. Zero receipts for these IDs in the current session ledger is only a current-ledger observation, not proof that historical receipts never existed. No ledger was reset or hand-edited; no fake write, operation, review or publication is required to clear old contexts.

Current task: `task-7b6547b84a7d7b15b3d50c6954e71892`, session `937028a8-69f6-4af4-8c14-8ce0af4be973`. Its real code/Git/publication duties remain independently enforced.

## Verification checkpoints (not final acceptance)

- Native attribution RED2; verification substitutions RED2; retained-class correlation RED1, then focused GREEN.
- Host-exit 24 + Codex staging 12 PASS, native exit 0. Subsequent native `/bin/sh` controls substitute a local failing Git function: both exact owner command shapes return shell zero but no successful operation receipt. The latest host-exit 31 + verification exit-proof 52 selection passed all 83 tests, native exit 0; it also covers malformed explicit exits and host background acknowledgements.
- Publication/Stop/task ownership/isolation selection 151 PASS, native exit 0 (`b4wftf4rf`, full output/footer consumed).
- Added wrong-version and real-Git-goal negative controls: 3 selected PASS, 45 unselected, native exit 0; subsequent full publication-correlation suite 48 PASS, native exit 0.
- Earlier adjacent ledger/operation/OMP/ownership selection 333 PASS, native exit 0 (`bbxarwpsc`). Counts overlap; do not sum them as unique coverage.
- Live-status preflight 11 PASS, native exit 0. Full doc contracts initially found this new report orphaned (34 PASS / 1 FAIL); linking it from STATUS restored 35 PASS, native exit 0. An earlier nonexistent docs-test path selected no test and receives no credit.

Latest combined main-delta selection: 226 PASS / 9 files, native exit 0 (native attribution, verification exit proof, full publication correlation, receipt ingestion/isolation/diagnostics and documentation contracts/freshness). This is targeted verification, not the official release gate.

Intermediate review returned CHANGES-REQUESTED: a genuine `[[ … ]]` false-PASS vector was reproduced. Additional regressions exposed `[ … ]` and `test` argument laundering; coproc/setsid explicit-exit fixtures are conservative controls, not live detached-process certification on this host. RED8 → GREEN141 across native attribution (36), verification exit proof (57) and publication correlation (48), native exit 0. Leading-CD stripping now refuses expansion-bearing double-quoted paths; this closes recognizer desynchronization, not a demonstrated historical false clearing. Reviewer identity: requested Sonnet/configured unic-smart, host transcript observed glm-5.3-flash; intermediate review is not final independent approval.

The prerequisite guard is integrated: official phase list/native exits/candidate identity, exact APPROVED plus required-findings ledger, source-bound conditional owner authorization, and persist-before-drift-refusal. Shipped verifier imports remain packaged. Intermediate adversarial review confirmed zero-unresolved wording false refusal and missing unconditional-denial phrases; nine failing assertions (including one refusal-reason mismatch) preceded repair. Guard/candidate/progress/truthfulness now 69 PASS, native exit 0. Arbitrary writable evidence remains an authenticity limitation: self-consistent files/hashes/model names do not prove host provenance or serving weights. Host-source hardening is under investigation, not accepted or waived. The first delegated patch was rejected before integration: it missed the native subagent-store layout, accepted detached review/findings text, and ran a synthetic decision probe in the real repo. That probe reported cleanup and no guard directory remains at inspection; no synthetic decision receives acceptance credit. Its new linked-worktree fixture was also rejected under the retained no-allocation boundary; no retained worktree was cleaned or reset. Corrections must use ordinary disposable roots and read-only genuine-source probes.

Queue replay/merge is integrated under the shared cross-process lock with preserved snapshots/provenance, corrupt/legacy entries, exactly-once thaw and read-only dryRun controls. Main integration initially found 1 FAIL/41 PASS: children incorrectly replaced/thawed the parent's freeze. Children now only observe that marker; unchanged production code passes 42/42 targeted queue/caller tests. Latest combined native/verification/publication/queue/guard selection: 214 PASS, native exit 0. Intermediate queue review found no loss/duplicate/corruption defect, but reproduced a false persisted-deferral count when a corrupt queue blocks saving. RED1 → GREEN42 after moving the count assignment after successful save; corrupt bytes remain untouched and the freeze skip remains visible. Comment condensation only recovered package budget; last measured pack 3,464,983 compressed /11,199,590 unpacked /745 files precedes this reporting fix and final release metadata. Limits remain unchanged. Subsequent native/verification/publication/queue/doc-contract selection: 193 PASS /5 files, native exit 0. Three-engine ingestion/scoping: 203 PASS /5 files; local artifact/reference: 41 PASS, native exit 0. Counts overlap and are not a unique total. No 3.4.72 version bump, frozen official verifier, final independent approval, tag or publication at this checkpoint.

### Repair-cap accounting

The current owner cycle began on 2026-10-28 around 11:05, separate from prior capped tasks. No explicit current-cycle round counter was recorded; RED8 denotes eight failing regression cases, not round eight. Retained milestones are initial native/correlation repair, rejected delegated revisions and correction, intermediate native-boundary findings repair, then intermediate guard findings repair plus queue integration. This record does not reset the maximum ten rounds, invent a historical counter, or borrow allowance from older tasks. Before another repair/review cycle, reconcile these milestones against that cap.

### Final-candidate preparation checkpoint

Native-source hardening is now integrated: exact cited assistant text, native recency, cited-entry cwd/session/agent binding, observed model/fallback disclosure and independent actor checks. An owner-spawned reviewer subagent correctly inherits the parent sessionId; its verified distinct agentId establishes the separate actor. Guard 65 PASS. The first adjacent run retained 1 truthfulness FAIL/66 PASS because package 3.4.71 disagreed with the 3.4.72 changelog; two nonexistent test paths collected nothing. After preparing local 3.4.72/date and rendering, the actual guard/truthfulness/progress selection passed 70/70, native exit 0. No official final verification or approval yet.

Worktree boundary reconciled against genuine owner UUID `3d63d4c4-231f-49b5-b801-2ac176e50b4e`: no resetting/repurposing/deleting retained worktrees and no new worktrees to retry denied dispatches. The carried blanket no-allocation interpretation was broader than that text. Existing mandatory tests may use independent disposable Git fixture repositories; no source-repo worktree allocation or denied-dispatch retry is authorized. The rejected delegated fixture remains disclosed, not erased. The provenance cwd test now works in both main and retained checkouts without allocating a worktree.

The retained repair milestones now include native-source corrections and persisted-count correction. This is not a new ten-round allowance; finish candidate verification/review/release without unrelated expansion.

Official attempt `b7uqfmeu4`, candidate `9b3f89c2b310b28ad99d9ac7051e4a33f6122b5c6ac7f0b84952f46838e43c82`, failed consistency (1 FAIL/1189 PASS/1 skipped): this report lacked documentation-registry classification. Render and live preflight passed; later phases did not run. Evidence remains at `/var/folders/ts/19rcd7fx4fs3cfl66t1vbpq00000gn/T/ukit-release-run-RlINgL/result.json`. Added the missing canonical/on-demand release record; stale failed evidence cannot authorize publication.

Revised attempt `bo2utnenp` / `ukit-release-run-qhvV1Q` retained unchanged fingerprint `85fbbf7b378621f1408bb38bcbdfca3a41b52fb333c3e37eabc9b791ae277ea8` through six passing phases, then failed core: 2 FAIL/11457 PASS/3 skipped. Both failures were stale source-text wiring assertions in `verifyReleaseHandoffLane.test.js`, still looking for phases moved into the shared definition. Assertions now inspect the real shared list and verify the verifier consumes it, preserving isolated command and ordering requirements. Focused wiring/progress/guard 71 PASS/native0. The failed run is not acceptance. No final independent review or publication yet.

## Consumer isolation and preserved state

A disposable prefix/home/project has 3.4.70 installed. Both npm prefix environment spellings, isolated HOME/cache and prefix-first PATH were used. `npm root -g` was checked against the disposable prefix before preparation; the owner's global recursive digest remained unchanged afterward. Actual 3.4.72 normal update is NOT RUN. External runners are syntax-checked, and project-only preservation sentinels were added to the disposable project's skip/data files. The installed-runtime probe passed against the current development mirror and failed against the retained 3.4.70 consumer on background native-exit attribution; this calibrates the probe, not a registry-consumer PASS. Recheck confinement immediately before updating, then compare owner global package bytes/modes/symlinks, version and bin identity afterward. If confinement cannot be established, report BLOCKED, not substitute a different probe.

Preserve untracked AUTO-006 and existing quarantine. Approved strict limits remain compressed <3,470,000 and unpacked <11,200,000 bytes; no other increase authorized.

## Backlog reconciliation

No fresh native acceptance was produced for dispatch isolation, worker attribution, unattended lifecycle, create/guidance, historical ukitcmd25 or unidentified 79/1. They remain OPEN/UNVERIFIED with existing evidence in `HANDOFF-GOAL-COVERAGE.md`, `HANDOFF-WRITE-BOUNDARY.md`, `STATUS-HISTORY-2026-10-25.md` and `ROUND4-TERMINAL-CORE-DIAGNOSTICS.md`. P2 phase-progress evidence, protected `.omp/config.yml` threshold review and general hygiene remain open. No verified roadmap/Round4 work is reopened, and no unfinished task is archived as DONE_VERIFIED.
