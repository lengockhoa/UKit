# SPEC — C97 module6 integration and shipping
## 1. Problem and context
Canonical main/package/npm/latest GitHub release/tag all3.4.22 at planning. C97 fixes not yet shipped. Consolidated release gate is existing script; its postpublish verifies npm only. No extra bugs counted for missing automation.
## 2. Goals
Installed/artifact/all-engine evidence and mandatory Git→GitHub→npm distribution with package/tag/GH/npm same version.
## 3. Non-goals
No speculative release verifier product fix, forced credentials, destructive cleanup, unsupported adapter hooks, inflated count. Pressure014/015 and PLANNER-PARITY remain evidence-gated candidates until grounded independent RED/review. Legacy SO008/SO009/GO deferred explicitly; coordinator must resolve final INDEX per RULES using honest queued/cancelled-superseded disposition, not relax predicate.
## 4. User journeys
Users update via npm-delivered ukit update; installed templates reflect reviewed runtime. Supported Claude/omp hooks and Codex shared/manual lane documented truthfully. Release failure stays unshipped and resumable.
## 5. Functional requirements
- FR-M6-001 (016): Disposable fresh install/update/artifact fixtures verify reviewed C97 helper/runtime shipping and representative fixed contracts across selected Claude/Codex/omp adapter capabilities. Explicit Node C97 tests run separately from Vitest. Owner instructions preserved; worktrees untouched. No duplicated root count.
- FR-M6-002 (017): Choose next available patch version from fresh package/npm/tag/GH checks (provisional3.4.23); update package.json/CHANGELOG, render instructions with existing script, sync STATUS/WORKLOG/MEMORY as source truth. Run consolidated release:verify once on final content; preserve repo-only publish policy, never ship it in template CLAUDE/AGENTS.
- FR-M6-003 (017): Commit/push main and exact vVERSION tag, create nondraft/nonprerelease GitHub release, npm publish dry-run then real publish same cycle. Assert package version=npm latest=tag=GH release; record RELEASE_COMMIT (`git rev-parse HEAD`) immediately before tagging; tag peeled commit and GH targetCommitish must equal RELEASE_COMMIT (not later HEAD, since post-release evidence commits may follow). Existing postpublish verifier success is necessary but not sufficient. Missing credential/network is genuine blocker, retain evidence and state, never claim shipped.
## 6. Fullstack scope
Integration local fixtures plus remote distribution only. UI/database/API migration N/A. Credentials supplied by existing host auth, no token logging/config permission changes. Existing targeted/all-engine regressions. No benchmark invented; coordinator consolidates actual per-task five-sample measurements and count. Deployment existing npm package, no new registry.
## 7. Data model
New C97-016-evidence.json and C97-017-evidence.json canonical SPEC §7 fields; integration/release records may use behaviorKind integration/release and countedDistinctBugs0. Release evidence version, package commit/tag OID, GH tag/url/nondraft status, npm version, actual command exits/log pointers; no secrets. New tests/integration/c97InstalledRuntime.test.js follows Vitest neighbour. No runtime schema changes.
## 8. API contract
Existing yarn scripts test/docs:render/release:verify; no new APIs. Coordinator/executor from canonical root after all product work landed/reviewed:
1. `npm view @ngockhoale/ukit version`, `gh release view --repo lengockhoa/UKit --json tagName,isDraft,isPrerelease`, `git tag --list` and package read; revalidate available next patch.
2. Final version/render/docs edits,016 targeted gates and `yarn release:verify` once; `git diff --check`; commit final release content only after review.
3. Set shell VERSION from package using Node; assert `git branch --show-current` main; `git push origin main`; create `git tag "v$VERSION"` only if absent, then `git push origin "v$VERSION"`.
4. `gh release create "v$VERSION" --repo lengockhoa/UKit --title "v$VERSION" --generate-notes` (existing release verified rather than duplicate creation on recovery).
5. `npm publish --dry-run` then `npm publish` (no new authorization question).
6. `npm view @ngockhoale/ukit version`; `gh release view "v$VERSION" --repo lengockhoa/UKit --json tagName,isDraft,isPrerelease,targetCommitish`; `gh release view --repo lengockhoa/UKit --json tagName,isDraft,isPrerelease`; `git rev-parse "v$VERSION^{commit}"`; `git rev-parse HEAD` (informational only); compare tag peeled commit and GH targetCommitish to the recorded RELEASE_COMMIT; `node scripts/release/verify-release.mjs --post-publish`. Compare exact values mechanically to VERSION/released commit, not eyeballed strings. Existing latest GH must be this tag. No weakening TLS/auth settings; ambient warning is not authorization to disable certificate verification.
If git/GH/npm partially succeeded, requery actual state and continue remaining authorized step, never republish existing version blindly or overwrite tag. No prod commands during planning.
## 9. UI behavior
N/A — evidence and release output. Any incomplete ship explicitly says not shipped—missing push/release/npm/parity as applicable. Final fullstack completion coordinator-only after archive/predicate.
## 10. Edge cases
Existing published version/tag; stale render; missing helper artifact; owner-file preservation; no native Codex hook; network/credentials; partially created GH release or published package; mismatched latest GH/npm; node tests excluded by Vitest.
## 11. Test matrix
| Area | Cases | Files |
|---|---|---|
| Installed/update | all-engine shared/runtime capability, preserved owners | tests/integration/c97InstalledRuntime.test.js (new), tests/integration/installPipeline.test.js |
| Adapter/update regression | supported adapters/update | tests/manifest/adapterSync.test.js, tests/cli/adapters.test.js, tests/core/update.test.js, tests/cli/updateCommand.test.js |
| Artifact/release | references/pack/render/core | tests/integration/packageArtifact.test.js, tests/integration/artifactReferenceIntegrity.test.js, existing release:verify |
| C97 | Node behavioral tests | tests/handoff/cycle97/*.test.mjs (files created by prior planned tasks) |
## 12. Acceptance criteria
FR001→016; FR002/003→017. Installed behavior, immutable source artifacts, actual release chain/four-way parity; no speculative counts. Coordinator resolves legacy/queued INDEX entries per RULES, archives and satisfies unchanged all(index:all-done,git:clean).
## 13. Migration / upgrade steps
Normal npm release and ukit update; preserve owner skip files and exploration. No manual end-user internal commands. Archive/closure coordinator after actual shipping, preserve reports/history.
## 14. Open questions and chosen defaults
| Question | Default | Reason |
|---|---|---|
| Next version | provisional3.4.23, fresh registry/tag check before edit | avoid stale collision |
| Publish order | Git→GH→npm | current PROJECT_IMPORTANT owner contract |
| Postpublish sufficient? | explicit GH/tag checks also | script only npm parity |
| PLANNER-PARITY | queued evidence-gated grounding; real adapter behavior required for bug/task | prose mismatch alone not counted |
| SO008/SO009/GO | deferred evidence-gated, final INDEX disposition coordinator per RULES | no silent omission/predicate relaxation |
| Pressure014/015 | no admission without actual ownership RED | canonical source unchanged does not prove host defect |
## 15. Review checklist
Grounded commands/files/version; independent plans/tasks; no speculative bug; actual ship/parity, credentials honest, owner policy not templated, all-engine capabilities truthful, Node tests explicit, final predicate unchanged.
