# C97 module 3 — create-scope shell detection and protected path separators

## §1 Intent
Repair reproducible guard false refusals and writer omissions without weakening planning-only scope or protected-file decisions. Candidate probe commands were never executed; actual TDD and independent review still required. Count distinct root causes, not each command/path.

## §2 Scope
TASK-C97-007 owns handoff-model-guard.sh twins and new shell detection tests/evidence. TASK-C97-008 owns protect-files.sh twins and new separator tests/evidence. Disjoint wave of two; max2 executors. TASK-C97-011 follows007 and owns the same guard twins plus new patch parser tests/evidence. No INDEX/RUN/shared ledger/task001–006 edits. Module2 review remains separate. Canonical C97-module3-patch-probes.json now grounds header-in-hunk candidate; separate TASK011 requires actual executor RED before edits, not part of007 or confirmed count. Already-allowed `x=$(ls 2>/dev/null)` is rejected stale symptom. No skills/agents edits, no cleanup or permission changes.

## §3 Approach
007 minimal lexical correction at existing shellWriteHit boundary: redirect destination ends at unquoted shell control delimiter, not after following command; read-only arguments that happen to say cp are not commands. Preserve actual command-position writers and wrappers/segments/substitutions, redirections to real files, inline interpreter write APIs and conservative handling when uncertain. Extend real writer detection for sed --in-place (including =suffix), unlink and find -delete; related missing patterns count at most one coverage cause unless genuinely distinct independently reviewed mechanisms are proved. Three candidate causes: redirect token boundary, command-position false match, writer coverage. Never broaden allow to arbitrary unknown shell scripts. Payload command strings are inputs only, not executed.
008 normalize backslash spelling for lexical basename/components before existing matches, preserve original path diagnostic privacy and decision matrix. No filesystem resolution/native Windows claim. All protected path manifestations share separator root cause; component/name lookalikes and .env.example remain allowed. Direct Claude-shaped invocation exits0 deny; chain env exits2 ask. Codex compatibility is fixture/documented advisory, not nonexistent native hook claim; omp bridge semantics tested via chain env. Existing salvage/no-jq behavior preserved.
Both tasks actual RED/GREEN and independent Opus rerun. Five matched before/after samples elapsed ms + stdout/stderr UTF8 bytes, median/max/environment/base; >10% and >20ms median growth explained to reviewer, never safety weakened. Task-owned evidence; coordinator merges after complete base-relative landing. Existing module2 classifier latest implementation controls guard; verify create→implement source Edit is not create-scope denied (after module2 lands), without changing classifier.

011 repairs existing internal patchTargets using format-aware metadata/hunk state, not blind suppression of ---/+++ lines. Unified/git counts validate complete old/new hunk consumption before subsequent metadata; omitted count=1, zero side and no-newline marker supported. apply_patch keeps its own uncounted delimiters and Add/Update/Delete/Move authority. Ambiguous/truncated/overrun apparent patches fail closed via existing unparseable contract. Valid content is never path authority; genuine multi-file source targets remain denied. Patch fixture strings are JSON hook inputs only, never applied. Dependency007 prevents same-file collision;008 independent. New scope must receive round2 independent plan review.

## §4 Test Plan
| Type | Test Name | Expected |
|---|---|---|
| happy | Planning docs Edit | exit0 no scope block |
| regression | ls 2>/dev/null||true | exit0 no shell-write block |
| boundary/security | Null redirect then real writer/file redirect | exit2 block; operator must not hide writer |
| regression | grep cp docs/a.md | exit0; cp as argument not writer |
| security | Actual cp/wrappers/pipe cp | exit2 block |
| security/nested execution | `echo "$(cp src/a src/b)"` and ``echo "`cp src/a src/b`"`` | each exit2 shell-write block; double-quoted argument masking cannot conceal execution |
| boundary/read-only | `echo 'cp src/a src/b'`, `echo "cp src/a src/b"`, `echo '$(cp src/a src/b)'`, ``echo '`cp src/a src/b`'`` | each exit0, no shell-write block; literal quoting remains read-only |
| regression | sed --in-place/unlink/find -delete | exit2 block, one coverage cause |
| edge | Read-only sed/find and interpreter | exit0 unchanged |
| regression | Backslash protected names/components | direct deny0 / chain ask2 |
| empty edge | Missing path | existing silent exit0 |
| boundary | .env.example/lookalike components | allowed, no structured block |
| integration | Forward/mixed slash, no-jq/salvage | equivalent protection and existing privacy |
| happy/regression | Valid docs patch with removed/added header-shaped hunk content | exit0; content is not a source target |
| security/boundary | Genuine multi-file source headers/moves/deletes after completed hunks | exit2 deny-exec-surface |
| malformed edge | Truncated/overrun/invalid unified counts | exit2 unparseable-patch, no silent allow |
| integration/boundary | Omitted/zero counts, multiple hunks/no-newline marker; apply_patch sections | valid docs exit0; actual source exit2; format authority preserved |

## §5 Verification
No lint/typecheck script in package.json. Hook path convention resolves existing tests, opened createScopeGuard/protectFiles Vitest neighbours. New parents verified.
```bash
yarn test tests/hooks/c97ShellScopeDetection.test.js tests/hooks/createScopeGuard.test.js tests/hooks/taskSkeletonAmendment.test.js
cmp template_project/.claude/hooks/handoff-model-guard.sh .claude/hooks/handoff-model-guard.sh
yarn test tests/hooks/c97PatchScopeParsing.test.js tests/hooks/createScopeGuard.test.js tests/hooks/c97ShellScopeDetection.test.js tests/hooks/taskSkeletonAmendment.test.js
cmp template_project/.claude/hooks/handoff-model-guard.sh .claude/hooks/handoff-model-guard.sh
yarn test tests/hooks/c97ProtectedPathSeparators.test.js tests/hooks/protectFiles.test.js tests/hooks/permissionDecisionEmit.test.mjs
cmp template_project/.claude/hooks/protect-files.sh .claude/hooks/protect-files.sh
```
Coordinator full yarn test once after previous suite finishes and reviewed wave lands; not broad per executor. Actual commands/payloads used for RED saved on disk, short returns.

## §6 Acceptance
- [ ] FR-M3-001→007: separate actual RED evidence per three candidate causes; real writers stay blocked, docs-only plan scope and explicit implementation reacquisition unchanged.
- [ ] FR-M3-002→008: separator equivalents protect same exact files/components, .env.example/lookalikes allowed, deny/ask matrix/privacy preserved.
- [ ] FR-M3-003→011: actual header-shaped-content RED/GREEN; complete hunk counts and real source metadata enforced; malformed ambiguity denied; all existing patch formats/keys preserved.
- [ ] All three: actual five samples, twins cmp, targeted different-model review; no native Windows claim, no fabricated quota.
- [ ] Coordinator: no shared state overwrites, max2 disjoint agents, no worktree deletion.

## Planner Self-Audit
Checklist: 14/14 pass
Fixed during audit: excluded stale substitution symptom and unconfirmed patch-hunk candidate; grouped writer omissions and separator manifestations by root cause; round1 revision adds exact double-quoted executing substitution controls paired with literal quoted controls in SPEC/007/test matrix, preventing command-position narrowing from masking nested writers.
Known gaps: executor RED/host-native evidence pending; shell parsing remains conservative, not a full shell grammar. Patch-hunk candidate now has bounded011 plan from real hook verdict probe, still unconfirmed until executor RED/GREEN/review.

## Independent Plan Review Log
### 2026-10-07 · round1 · unic-opus · Issues Found
Coordinator supplied finding: TASK007 lacked concrete nested-writer controls despite FR-M3-001 substitution preservation. Command-position narrowing must not mask executing substitutions inside quoted arguments.
Revision: SPEC FR-M3-001, §4 matrix and TASK007 now require double-quoted `$()` and backtick cp verdict fixtures to block, paired plain quoted cp and single-quoted substitution literals to allow. All fixture strings remain JSON inputs to the hook, never executed. This is preservation coverage, not a new confirmed root cause. TASK008 unchanged; no product/shared state/task001–006 edits. Additional authorized scope after round1: canonical patch verdict probe promotes previously deferred header-in-hunk candidate into separate sequential TASK011/FR-M3-003 with count-validating parser and negative controls. Round2 reviewer must review this NEW scope as well as nested-writer revision. Single round2 independent plan review required before implementation.

### 2026-10-07 · round2 · unic-opus · Approved
Independent retained c97-plan-review reviewed canonical MODULE03 PLAN/SPEC and007/008/011. Prior nested-substitution issue resolved by explicit executing `$()`/backtick and paired literal controls (TASK007:27,40). New011 counted-hunk parsing, genuine source header/move/delete controls, malformed fail-closed and apply_patch preservation accepted (TASK011:21–26,36–38); probe remains candidate until actual executor RED/GREEN/review. Dependency004→007→011 prevents shared guard edits;008 independent. No remaining blocking findings; target-count-only dismissal documented. Reviewer returned no raw log; no log fabricated.

## Planner Report
PLANNER_MODEL: unic-opus
