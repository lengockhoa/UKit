# C97 module 4 — complete worktree landing and recoverable cleanup

## §1 Intent
Prevent executor milestone/staged changes and deletions from disappearing during landing, and prevent failed/unreported/unrelated worktrees from being destroyed. Success is a complete base-relative result safely landed or a zero-mutation refusal with recoverable source evidence. Two candidate roots, not a bug per manifestation; actual disposable-git baseline RED required before implementation.

## §2 Scope
TASK009 introduces a bounded installed landing helper, behavioral node:test fixtures, manifest entry and replaces tracked/untracked cp loops in both shipped/active command docs; corrects milestone claims in Claude/omp feature-implementer twins. TASK010 introduces receipt-gated task-specific cleanup and updates the same command documents plus handoff-clear.md (template+active) and replaces the fullstack/implement final-gate assertions ("only main"/"must be empty") with a retained-reason predicate, so depends on009. Never operate destructively on canonical worktrees during tests. No shared INDEX/RUN/ledger/current task reports edits. Coordinator owns all cycle state/release. Existing sweep remains safety-gated and unchanged; no broad sweep/delete as a substitute for task landing. Module3 (007/008/011) remains independently reviewed; later module5 vision/telemetry and module6 consolidated shipping queued outside this module. Legacy/WIP dispositions from canonical C97 plan remain in force, including exploration preservation and render-check output owned by coordinator.

## §3 Approach
Canonical source verified: fullstack 3c uses unstaged name-only cp loop and unconditional force removal; implement 3c same; fullstack final cleanup requires only main and force removes leftovers. feature-implementer claims commits do not affect copy-back, contradicting those loops. Existing worktree-sweep CLI is dry-run by default and protects dirty/active/unmerged trees; its safe behavior is regression context, not evidence the destructive command samples are safe.

009 chooses a new Node CLI `template_project/.claude/ukit/index/land-worktree.mjs` with active twin rather than another shell cp loop. Explicit immutable base commit plus task scope, source/destination identities and expected heads anchor authority. Snapshot final source state with a disposable Git index, using argument-array subprocesses and binary full-index diff relative to base; do not alter source index/HEAD. Use NUL-delimited enumeration, do not split paths on whitespace/newlines. Include milestone committed, staged, unstaged and nonignored untracked changes; apply deletions/rename origins, binary bytes, executable bits and symlinks. Scope-check all old/new paths before mutation. Require clean destination and checkpoint between sequential landings; refuse drift/conflicts without overwriting. Do not cherry-pick executor history or include ignored artifacts. `git apply --check` precedes apply; failed apply must verify/restore only touched preimages without discarding unrelated content, retain source and report failure. Receipt written only after exact landed-result verification; no cleanup in landing helper. §8 spec fixes CLI/schema and failure contract.

010 chooses separate narrow cleanup CLI consuming verified009 receipt and explicit review approval/expected task identities. Missing model, FAIL, pending review, dirty/active/locked/unmerged/unrelated or changed identities retain worktree and branch with named refusal. Default dry-run; explicit apply removes only this verified task, without --force, never arbitrary branch -D. Branch deletion only safe -d after verified ancestry; if landing used final snapshot without merging milestone history, retain unmerged branch as recovery evidence instead of force deleting it. Cleanup success may leave a retained branch; no assertion that only main must remain. Do not modify existing sweep into an indiscriminate cleanup API.

Trade-off: clean-destination checkpoints and conservative retention cost small orchestration steps but eliminate silently overwritten work and fabricated completion. A full merge engine, destructive reset and global sweeping are rejected. Two sequential tasks are genuine shared-command/receipt dependencies, not preferred ordering. Task-budget validator handles target counts; mirror/docs/evidence excess requires explicit justified dismissal, no threshold override.

## §4 Test Plan
| Type | Test Name | Expected |
|---|---|---|
| happy/regression | Committed milestone + staged + unstaged + nonignored untracked | destination final bytes equal source snapshot, source HEAD/index unchanged |
| regression/boundary | Delete and rename, spaces/backslashes/newline paths | deleted/old paths absent, new bytes exact; no truncated names |
| security | Destination edit/conflict or out-of-scope source change | nonzero refusal; destination/index/source unchanged; no receipt |
| boundary | Binary/executable/symlink, no changes | exact supported metadata; no-change receipt only for verified empty delta |
| concurrency/error | Source/destination head drift, apply failure, malicious traversal/invalid base | nonzero named refusal; source preserved, no success receipt; no unrelated rollback |
| happy | Approved landed clean task cleanup | dry-run unchanged; apply removes only eligible task, never force |
| recovery edge | FAIL, missing model, pending review, stale receipt | worktree/branch/files remain; named retention reason |
| security/boundary | Dirty/active/locked/unmerged task and unrelated tree | retained, no global only-main assertion; unrelated tree bytes/refs unchanged |
| security | Tracked-dirty destination; untracked target collision; unrelated untracked tolerated | refuse; refuse; landing proceeds and file untouched (three tests) |
| security | Receipt/approval inside source worktree or changed set | landing refuses receipt path; cleanup refuses both, exit2 |
| recovery | Later edit of a receipted path after checkpoint | retained, reason `destination-path-changed` |
| regression/static | No `--force`/`branch -D` in fullstack/implement/clear (template+active); retained-reason predicate text present | assertions pass |

## §5 Verification
Package scripts verified; no lint/typecheck script exists. New tests use node:test like cycle88; Vitest excludes handoff. All commands from repo root; fixtures disposable only.
```bash
node --test tests/handoff/cycle97/landing.test.mjs tests/handoff/cycle12/milestoneProtocol.test.mjs
node --test tests/handoff/cycle97/cleanup.test.mjs tests/handoff/cycle88/worktree-sweep.test.mjs
node .claude/ukit/index/land-worktree.mjs --help
node .claude/ukit/index/cleanup-task-worktree.mjs --help
yarn test tests/consistency/ompCommandParity.test.js tests/consistency/templateParity.test.js tests/index/indexCoreParity.test.js
```
New helper --help commands are specified deliverables, not existing invocations until implemented. Coordinator runs full yarn test once at reviewed wave boundary, never parallel duplicate suites. Template/active helper and command twins verified by tests; agent parity preserves omp frontmatter differences. All-engine evidence: Claude shared commands/agent, omp shared commands + distinct agent mirror, Codex manually invoked same helper/contract without inventing native hooks/agent support.

## §6 Acceptance
- [ ] FR-M4-001→009: baseline cp samples actually RED in disposable repos; fixed complete base-relative snapshot lands exact bytes/types/deletions/renames across committed/staged/untracked state and edge filenames.
- [ ] FR-M4-002→009: scope/base/identity/cleanliness/drift/conflict refusal preserves both repositories and recovery evidence; schema/receipt/--help and bounded Git calls tested.
- [ ] FR-M4-003/003a→010: handoff-clear and both final gates (fullstack, implement) use the retained-reason predicate, dirty = differs from receipt snapshot with final clean milestone commit; approval/receipt gated task-specific dry-run/apply; failed/unreported/unrelated/dirty/active work retained; no unconditional force deletion or global only-main rule.
- [ ] FR-M4-002→009 also: tracked-clean destination tests (three), `--no-renames` delta, landing refuses in-worktree/in-target receipt path; FR-M4-003→010 `destination-path-changed` and self-authored-authority refusal.
- [ ] FR-M4-004→009/010: shipped/active command samples and Claude/omp agent milestone prose agree; manifest ships helpers; all-engine fixtures and existing parity regressions pass.
- [ ] Both tasks: separate actual RED/GREEN, five matched baseline/fixed elapsed ms/stdout/stderr byte samples with base/environment, independent different-model targeted review; count at most two roots unless new independently distinct evidence justifies more.

## Planner Self-Audit
Checklist: 14/14 pass
Fixed during audit: verified omp uses shared Claude commands rather than nonexistent omp command copies; clean-destination checkpoint chosen to bound conflicts; unmerged milestone branches retained instead of unsafe -D; source fixtures never canonical destructive operations.
Known gaps: no actual baseline RED yet; new CLI contracts must be independently reviewed before executor implementation. Later modules5/6 not planned in this module; no release/completion claim.

## Planner Report
PLANNER_MODEL: unic-opus

## Round 1 Revision (planner, unic-opus)
Disclosure: round1 reviewer and planner are both unic-opus, so different-model independence is not met; the next review must use a different model or record the limit. Applied: (1) "dirty" defined vs receipt sourceSnapshotTree plus mandatory final clean milestone commit, never --force (SPEC FR-M4-003, TASK009/010); (2) handoff-clear.md template+active added to TASK010 targets (FR-M4-003a); (3) fullstack final-gate lines 551/747-748/755-756 named with replacement retained-reason predicate and test (TASK010 case 6); (4) milestoneProtocol.test.mjs:50 wording must satisfy regex, test is a conditional TASK009 target; clarity: tracked-only clean destination with three tests, `--no-renames` delta, path-scoped HEAD-blob comparison with `destination-path-changed`, receipt/approval outside source worktree and changed set, attestation limit stated.

## Plan Review Log

### Round 1 — 2026-10-07 · unic-opus (planner unic-opus; different-model independence NOT met, flagged below)
Status: Issues Found

COMPLETENESS:
  - handoff-clear.md carries a third destructive loop (template_project/.claude/commands/ukit/handoff-clear.md:18-19 `worktree remove "$wt" --force` + `branch -D "handoff/$name"`, :24 `branch -D handoff/integration`) plus active twin. Neither TASK-009 nor TASK-010 Target Files list it, yet PLAN §6/TASK-010 claim "all destructive final/task samples". Add both copies to TASK-010 targets or record explicit out-of-scope with reason.
  - Existing tests/handoff/cycle12/milestoneProtocol.test.mjs:50 requires `copy-back` AND `unaffected|untouched|free|unchanged|not affected` in both feature-implementer agents. TASK-009 rewrites that prose (feature-implementer.md:142-144) but the test file is not a target; state the corrected sentence must still satisfy this regex (or add the test as a target).
CONSISTENCY:
  - Cleanup happy path unreachable as specified. Landing copies uncommitted/staged/untracked work, so the source worktree stays dirty relative to HEAD after landing; SPEC §5 FR-M4-003 retains "dirty" trees and git worktree remove without --force refuses dirty/untracked trees. Define "dirty" as differing from receipt sourceSnapshotTree AND require/declare how a snapshot-identical tree is removed without --force (e.g. executor must end with a final clean milestone commit, written into feature-implementer contract and TASK-009 prose), else implementers will reintroduce --force.
  - Final-assertion rewrite: fullstack template lines 551 and 747 ("must show ONLY main worktree", "branch | grep handoff must be EMPTY") contradict retained unmerged branches (safe -d almost never provable because landing does not merge milestone history). TASK-010 acceptance says "no only-main rule" but no task step names these two lines; list them explicitly.
CLARITY:
  - "Clean destination" (SPEC FR-M4-002) is undefined: global tracked+untracked clean, or clean only on target paths? Canonical main routinely holds untracked coordinator files (git status now shows untracked MODULE/TASK/benchmark files). Specify: refuse on any tracked modification or any target-path/untracked collision; unrelated untracked files outside scope tolerated, or coordinator must checkpoint first. Add a test for each.
  - SPEC §8 cleanup: "verify receipt destination result against a temporary final-content tree" does not say working tree vs HEAD, nor behaviour when a later landing edited the same path. Specify path-scoped comparison of receipt changedPaths against destination HEAD blobs (checkpoint committed) and retain with named reason if later edits changed them.
  - Rename handling: specify `git diff --binary --full-index --no-renames` (delete+add, both endpoints in scope) or define similarity detection, so changedPaths and the scope-equality check are deterministic.
SCOPE:
  - Receipt/approval authority is attestation, not proof: approval JSON is a plain file with self-declared executorModel/reviewerModel; receiptSha256 gives integrity only. State this limit in SPEC §7, and require approval and receipt paths to lie outside the source worktree being removed and outside the changed set, so an executor cannot self-author authority inside its own tree.
YAGNI:
  - none (no merge engine/global sweep; two sequential tasks justified by receipt dependency).

NOTES: Hard anchors verified on canonical: copy loops fullstack:472-497 / implement:184-212 (git diff --name-only unstaged-only, --force/-D on PASS/FAIL/missing-model), final force cleanup fullstack:747-760, manifest worktree-sweep pattern manifests/platform.full.yaml:1644, tests/handoff/cycle97 absent, no land/cleanup helpers exist (grounding json accurate). Planner model equals this reviewer model (unic-opus): module-level independence is partial, coordinator should disclose. Re-review after fixes; no product files touched.

### Round 2 — findings applied (planner unic-opus, 2026-10-08)
Limitation: the round-2 reviewer and this planner are both unic-opus, so different-model independence is still not met (configured handoff.reviewer.model is unic-smart); re-review should use a different model. Applied: handoff-implement.md :249-250 final gate added to FR-M4-003a(i) and TASK-010 case 6; PLAN §2/§4/§6 synced (handoff-clear, final-gate predicate, clean-destination tests, destination-path-changed, self-authored-authority); SPEC §14 "Destination dirty" reworded to FR-M4-002; landing helper refuses an in-worktree/in-target receipt path (SPEC §7, TASK-009 case 3). No product files touched.
