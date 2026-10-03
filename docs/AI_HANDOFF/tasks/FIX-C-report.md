# FIX-C report — create-scope guard defects

Worktree branch: handoff/task-fix-c. Executor: claude-sonnet-5-5 (claude-code, Claude:feature-implementer).

## RED (tests 9-12 added first; output of `yarn vitest run tests/hooks/createScopeGuard.test.js` before the fix)
```
   ✓ handoff-model-guard — create write-scope (C94) > 2 edge: create intent blocks exec-surface, template, config and runtime-extension paths 739ms
   ✓ handoff-model-guard — create write-scope (C94) > 7 edge: shell write patterns blocked in create intent, read-only commands pass 679ms
   × handoff-model-guard — create write-scope (C94) > 9 defect: patch-body-only tool inputs are checked in create intent 76ms
     → expected { …(2) } to deeply equal { …(2) }
   × handoff-model-guard — create write-scope (C94) > 10 defect: fd-numbered redirects are writes; fd duplication and /dev/null stay benign 72ms
     → expected { Object (cmd, status) } to deeply equal { cmd: 'echo x 1>src/a.js', status: 2 }
   × handoff-model-guard — create write-scope (C94) > 11 defect: touch / patch / curl -o / awk -i inplace / git global options are writes 71ms
     → expected { cmd: 'touch src/a.js', status: +0 } to deeply equal { cmd: 'touch src/a.js', status: 2 }
   × handoff-model-guard — create write-scope (C94) > 12 defect: project dir symlink alias vs real path does not block an allowed docs write 77ms
     → expected { …(5) } to match object { …(4) }
   ✓ handoff-model-guard — create write-scope (C94) > 8 regression: kill switch, marker cannot bypass, non-create skips node, bad planner still blocked 828ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 4 ⎯⎯⎯⎯⎯⎯⎯
 FAIL  tests/hooks/createScopeGuard.test.js > handoff-model-guard — create write-scope (C94) > 9 defect: patch-body-only tool inputs are checked in create intent
 FAIL  tests/hooks/createScopeGuard.test.js > handoff-model-guard — create write-scope (C94) > 10 defect: fd-numbered redirects are writes; fd duplication and /dev/null stay benign
 FAIL  tests/hooks/createScopeGuard.test.js > handoff-model-guard — create write-scope (C94) > 11 defect: touch / patch / curl -o / awk -i inplace / git global options are writes
 FAIL  tests/hooks/createScopeGuard.test.js > handoff-model-guard — create write-scope (C94) > 12 defect: project dir symlink alias vs real path does not block an allowed docs write
 Test Files  1 failed (1)
      Tests  4 failed | 8 passed (12)
```
(Test 9 = patch-body-only inputs, 10 = fd-numbered redirects, 11 = touch/patch/curl -o/awk -i inplace/git global options, 12 = project-dir symlink alias.)

## GREEN
```
   ✓ handoff-model-guard — create write-scope (C94) > 2 edge: create intent blocks exec-surface, template, config and runtime-extension paths 712ms
   ✓ handoff-model-guard — create write-scope (C94) > 7 edge: shell write patterns blocked in create intent, read-only commands pass 646ms
   ✓ handoff-model-guard — create write-scope (C94) > 9 defect: patch-body-only tool inputs are checked in create intent 1048ms
   ✓ handoff-model-guard — create write-scope (C94) > 10 defect: fd-numbered redirects are writes; fd duplication and /dev/null stay benign 1184ms
   ✓ handoff-model-guard — create write-scope (C94) > 11 defect: touch / patch / curl -o / awk -i inplace / git global options are writes 1910ms
   ✓ handoff-model-guard — create write-scope (C94) > 12 defect: project dir symlink alias vs real path does not block an allowed docs write 471ms
   ✓ handoff-model-guard — create write-scope (C94) > 8 regression: kill switch, marker cannot bypass, non-create skips node, bad planner still blocked 713ms
 ✓ tests/consistency/handoffCreateQueueing.test.js (13 tests) 4ms

 Test Files  4 passed (4)
      Tests  56 passed (56)
   Start at  06:04:09
   Duration  7.91s (transform 108ms, setup 0ms, collect 199ms, tests 7.90s, environment 0ms, prepare 147ms)

```
Wider run (tests/hooks, consistency/{handoffCreateQueueing,hostCapabilityMatrix,advisorReleaseDocs,c33FreezeAudit,engineConformance}, audit/{payloadDocs,templateHooks}, handoff/cycle4/model-guard-tier, integration/artifactReferenceIntegrity, manifest/advisorPlanSkill): 61 files pass, 15 fail / 23 tests fail. Every failure is in a file that reads the untracked live mirror (`.claude/`, `.omp/`, `.claude/settings.json` are absent in the worktree: byte-identical-mirror, installed settings, block-dangerous/record-execution/session-episode chain tests). None touches handoff-model-guard.sh behavior; not chased.

## Changes
1. patchTargets(): `*** Add|Update|Delete File:`, `*** Move to:`, `diff --git`, `---`/`+++` targets from `input.input|patch|diff` join the checked path list; a patch-like body with no parseable path is denied (`unparseable-patch`).
2. Redirect regex now `(^|[^>])&?>{1,2}\s*(?:&(?![0-9-]))?((?!&)\S+)`: `1>f`, `3>f`, `&>f`, `>&f` blocked; `2>&1`, `>&2`, `>&-`, `/dev/null` targets allowed.
3. New patterns (command-position anchored to avoid `grep touch docs` false positives): touch, patch, curl -o/-O/--output, awk -i inplace; git pattern accepts global options (`-c k=v`, `-C dir`, `--no-pager`, `--git-dir`), which also closes `git -C <dir> commit`. Remaining gap list (node -e, python -c, git aliases, mkdir, eval/bash -c) documented in the matrix.
4. classifyTarget: the resolved path decides "outside"; lexical rel is checked for deny only when under either spelling of the root (alias vs real). Unresolvable still fails closed (catch).
5. handoff-create.md names the docs/** and tests/** denials. 6. handoff-create.md queue contract inline; no link to repo-only queued/README.md (handoffCreateQueueing.test.js did not demand it; unchanged).
