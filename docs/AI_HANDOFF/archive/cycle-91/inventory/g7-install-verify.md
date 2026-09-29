# G7 Install/Update Path Verification — decision-first-runtime (TASK-004)

- Date: 2026-09-25
- Worktree: `.worktrees/task-004` (base `main`, wave-1 commits c44e9250 applied)
- Scope: prove the shipped install/update path carries the full G1–G7
  `src/core/agentRuntime/` tree. Evidence-only; no ship steps.

## 1. `npm pack --dry-run --json`

- Total packaged files: **640**
- Tarball size: **2,622,129 B** · unpacked: **8,500,681 B**
- Ceilings in `tests/integration/packageArtifact.test.js` raised once for this
  wave (packed → 2,648,000; unpacked → 8,586,000) per the test's own
  raise-once convention, with measured deltas recorded in the comments.

## 2. agentRuntime pack parity — all 17 modules present

Every file under `src/core/agentRuntime/` in the worktree appears in the
dry-run file list (verified in-process by
`tests/integration/agentRuntimePackParity.test.js`):

```
src/core/agentRuntime/adapters.js
src/core/agentRuntime/artifacts.js
src/core/agentRuntime/completionGate.js
src/core/agentRuntime/context.js
src/core/agentRuntime/contract.js
src/core/agentRuntime/diagnostics.js
src/core/agentRuntime/evaluation.js
src/core/agentRuntime/eventStore.js
src/core/agentRuntime/liveness.js
src/core/agentRuntime/planCompiler.js
src/core/agentRuntime/promotion.js
src/core/agentRuntime/qualityComparison.js
src/core/agentRuntime/recovery.js
src/core/agentRuntime/resourcePolicy.js
src/core/agentRuntime/runtimeSupport.js
src/core/agentRuntime/supervisor.js
src/core/agentRuntime/vmEngine.js
```

Missing: **none**. The G7 deliverables (`diagnostics.js` explainable
trace/replay viewer, `runtimeSupport.js` privacy-sanitized support bundle)
ship in the tarball alongside the G1–G6 runtime modules.

## 3. Negative control (non-vacuity proof)

Probing the file list for `src/core/agentRuntime/does-not-exist.js` reports
it missing — the parity check fails loudly on an absent name rather than
passing vacuously. Locked in as the second test in
`agentRuntimePackParity.test.js`.

## 4. Install/update path

The packed artifact is installed by `bin/ukit` (install pipeline covered by
`tests/integration/installPipeline.test.js` and the packed-CLI smoke lane in
`packageArtifact.test.js`, which extracts the real tarball and runs
`node bin/ukit` against a temp project — all green in the `yarn test:artifact`
run recorded in `g7-release-readiness.md`). Because `agentRuntime/**` ships
in the tarball, every install/update path that deploys `src/` carries the
full decision-first-runtime tree.

## 5. Pre-existing failures observed during verification (not caused by this task)

- `tests/consistency/docContracts.test.js` — `budgets: docs/STATUS.md: 155
  lines > max_lines 150` (same pre-existing failure recorded by C62).
- `yarn docs:render:check` — `DRIFT CLAUDE.md` / `DRIFT AGENTS.md` (same
  pre-existing generated-file drift as C62; files unmodified in this worktree).
- `tests/integration/sensitiveDataGuard.test.js` — 10 failures, all
  `bash: .worktrees/task-004/.claude/hooks/sensitive-data-guard.sh: No such
  file or directory` (exit 127). The worktree lacks the dev `.claude/` tree;
  the test invokes the hook script by path. Environment/worktree-gap issue,
  unrelated to this task's edits (which touch only pack ceilings + a new
  test file).

## 6. Pack-parity test branch — recorded choice

`npm pack --dry-run --json` **is** consumable in-process (JSON.parse of the
stdout works; same technique as `packageArtifact.test.js`), so the parity
assertion lives in code: `tests/integration/agentRuntimePackParity.test.js`
was created rather than recording the file list only in this doc.
