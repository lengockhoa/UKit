# C97 module6 — integration and mandatory shipping
## §1 Intent
Verify reviewed C97 fixes through installed/package/all-engine fixtures and ship the same latest version through Git → GitHub Release → npm. No new product bug invented from missing automation; release is not complete without parity.
## §2 Scope
TASK016 owns bounded integration fixtures and task evidence; TASK017 owns release metadata, generated instruction render, living docs sync and actual ship chain. Both wait until all selected product tasks independently approved/landed;017 depends016. Candidate014/015 not admitted until grounded separate plan; coordinator must resolve queued modules before final gate. No planner RUN/INDEX/shared ledger rewrite; release executor/coordinator owns closure/archive. No destructive exploration cleanup, speculative verifier enhancement or quota filler. Existing legacy dispositions retained.
Queued dispositions (no task, no count): PLANNER-PARITY source-grounded — Claude planner template requires six PLAN sections while omp template names a seventh Global Constraints section; handoffDocValidator accepts extra trailing sections and no runtime/adapter behavior defect or failing test is grounded, so it stays an evidence-gated prose/contract candidate requiring product-owner contract decision plus all-engine skill-quality review before any edit. Legacy SO008/SO009/GO remain evidence-gated deferrals; coordinator records final INDEX disposition per RULES without relaxing ExitPredicate. Pressure014/015 remain candidate-only after persisted canonical grounding because host payload ownership/actual wrong write are not reproduced.

## §3 Approach
Canonical package/main/npm/GitHub/tag checked:3.4.22, latest nondraft nonprerelease v3.4.22. Provisional next3.4.23, requery immediately before bump, never overwrite published/tagged version. Canonical verify-release normal mode runs render/consistency/artifact/doc contracts/release-core/pack; post-publish mode only npm/package parity, so explicit tag and GitHub assertions mandatory. Existing integration installPipeline has Vitest and runInstallPipeline/runInstallAfterUpdate fixtures; use those patterns.016 adds bounded C97 artifact/installed behavior and adapter capability evidence, no invented native Codex hooks.017 runs one consolidated release:verify after final version/render and no competing broad suite; re-run only after actual fixes as required, not parallel duplicate. Handoff node tests are excluded by Vitest; explicit C97 and pertinent cycle regressions mandatory in016. Published artifact/version matches committed HEAD/tag/GH/npm. Permanent publish approval, no user question.
## §4 Test Plan
| Type | Test Name | Expected |
|---|---|---|
| happy | Fresh disposable install/update C97 runtime | reviewed template helpers/hooks installed byte-identical, selected fixed behavior matches tests |
| boundary | Existing owner file/workspace update | owner instructions/custom state preserved, no destructive worktree cleanup |
| capability edge | Claude/omp versus Codex adapter | supported hooks/agents correct; Codex manual/shared runtime no native hook claim |
| artifact | Packed shipped references | all referenced C97 new helpers present/resolvable, no exploration/evidence leakage |
| release | Package/tag/GH/npm | all equal next version, GH nondraft/nonprerelease, tag points released commit |
| error | Existing tag/version or publish/network/credential failure | refuse overwrite or record genuine blocker; not shipped/done until parity |
## §5 Verification
No lint/typecheck script exists. Exact scripts grounded. From root:
```bash
yarn test tests/integration/c97InstalledRuntime.test.js tests/integration/installPipeline.test.js tests/manifest/adapterSync.test.js tests/cli/adapters.test.js tests/core/update.test.js tests/cli/updateCommand.test.js
node --test tests/handoff/cycle97/*.test.mjs
yarn docs:render
yarn release:verify
npm publish --dry-run
```
Full yarn test once at reviewed wave boundaries per RULES, coordinated rather than duplicate with release-core. Ship commands fixed in SPEC §8; must run actual publish and explicit parity, not stop at dry-run.
## §6 Acceptance
- [ ] FR-M6-001→016: all-engine installed/update/package fixtures and explicit Node C97 regressions pass, actual evidence saved, no unsupported capability claim.
- [ ] FR-M6-002→017: final available version/changelog/render/living docs consistent; consolidated release gate success on exact released content.
- [ ] FR-M6-003→017: push branch/tag → GitHub Release → npm dry-run/publish, explicit four-way parity and postpublish success; no false done on failure.
- [ ] Coordinator: selected tasks done, actual distinct evidence consolidated honestly, archive/live predicate closure and git clean, exploration preserved. Count goal not fabricated.
## Planner Self-Audit
Checklist: 14/14 pass
Fixed during audit: canonical source/version/network reads replace stale grounder assumptions; explicit GH/tag parity added because postpublish script checks npm only; handoff Node tests separately selected.
Known gaps: credentials/network can only be confirmed during actual shipping;014/015 candidate scope unresolved and must be dispositioned before final release. Existing live cursor/archive closure remains coordinator-owned, not planner edits.
## Planner Report
PLANNER_MODEL: unic-opus

## Plan Review Log
### Round 1 — 2026-10-07 · unic-opus
Status: Issues Found

COMPLETENESS:
  - TASK-017 Target Files omit generated render outputs (declared only in Progress) and the post-publish evidence; acceptable only if the executor lists exact files, which Progress requires. Not blocking.
CONSISTENCY:
  - TASK-017 Test 3 / SPEC §8 step 6 compare tag commit to `HEAD`, but C97-017-evidence.json, STATUS/WORKLOG and archive/Phase:done commits necessarily land after the tag, so HEAD != tagged commit and the check fails or gets waived. Fix: record RELEASE_COMMIT=$(git rev-parse HEAD) before tagging, compare `v$VERSION^{commit}` and GH targetCommitish to it, and state that post-release evidence/archive commits are pushed afterwards to satisfy git:clean.
CLARITY:
  - Chain order git -> GH Release -> npm, dry-run first, version re-query before bump (SPEC §8 step 1), no recreate/overwrite on partial state, no TLS weakening, repo-only policy not templated: match PROJECT_IMPORTANT 4.1-4.3. 016 dependencies (004-013) are real and 017 depends on 016; 014/015, PLANNER-PARITY, SO008/SO009/GO are dispositioned without counting; Codex has no native hook claim.
SCOPE:
  - 016 evidence-only integration, 017 single release atom; budget dismissal fine.
YAGNI:
  - none

NOTES: One fix needed: compare against the recorded release commit, not HEAD.
### Round 2 — 2026-10-07 · unic-opus (modules 5 and 6)
Status: Approved
- M5 stale lock: MODULE05-SPEC.md:18 records {pid,token,ts}; reclaim only if pid dead (ESRCH) AND ts older than 30000ms, removes only that exact dir; EPERM/live/partial/doubt never stolen, timeout returns appended:false decision-log-lock-timeout. TASK-013 case 6 covers dead+stale reclaim and fresh-dead/live not reclaimed. Sufficient.
- M5 corrupt diagnostic: SPEC:12 and TASK-012 case 5 name pendingDiagnostics[{sha,code:"pending-marker-corrupt"}] plus exact stderr line; bytes retained. Sufficient.
- M6: SPEC:13/25 and TASK-017 case 3 compare tag peeled commit and GH targetCommitish to RELEASE_COMMIT recorded before tagging; HEAD informational. 017 targets list render outputs (line 16). Sufficient.
