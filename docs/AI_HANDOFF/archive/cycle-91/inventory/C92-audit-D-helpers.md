# C92 audit — group D (remaining index helper scripts)

Read-only bug audit. Scope: `template_project/.claude/ukit/index/{anchor-search,impact-context,playbook-registry,post-edit-verify,pre-edit-backup,provision-worktree,session-history-extractor,task-budget-validator,verification-map,worktree-sweep,extract-image,fix-loop-escalation,handoff-doc-validator,review-panel-aggregate,review-policy}.mjs` plus the `src/index/**` and `src/core/**` twins.

FOUND: 3 (critical 0, high 1, medium 2)

Twin note: all 15 scope files are **byte-identical** between `template_project/.claude/ukit/index/` and the installed `.claude/ukit/index/`. The only twin divergence found is `src/index/` vs the shipped `.mjs` mirror (C92-D-01).

---

### C92-D-01 — canonical `applyFixLoopEscalation` lacks the non-object `batchResult` guard the shipped mirror has

- Severity: medium
- Location: `src/index/fixLoopEscalation.js:375-380` (missing) vs `template_project/.claude/ukit/index/fix-loop-escalation.mjs:375-383` (present)
- Trigger: fix-loop escalation is due (`fixLoopCount >= debugLoopThreshold`), `decisionPlane.stage` is not `off`, and the injected `ask` resolves to anything that is not a plain object (`undefined`, `null`-ish, a string) or rejects. Injection point: `escalationDecision.ask` on `resolveTaskRoute` (`src/index/taskRouting.js:490`) / `route-task.mjs:2291`.
- Execution trace: `resolveTaskRoute` (`src/index/taskRouting.js:463-474`, **not** inside a try/catch) → `applyFixLoopEscalation` → `batchResult = await ask({ batch })` (`:376`) → mirror normalizes at `:380-382`, canonical does not → `const endpointDown = batchResult !== null && batchResult.status !== 'accepted' …` (`src/index/fixLoopEscalation.js:396-399`) → `TypeError: Cannot read properties of undefined (reading 'status')` propagates out of `resolveTaskRoute`.
- Root cause: the `isPlainObject(batchResult)` fallback normalization added to the shipped mirror was never ported back into the canonical `src/index/` module, so only the mirror treats a malformed adapter reply as `status:'unavailable'`.
- Evidence:

  mirror `template_project/.claude/ukit/index/fix-loop-escalation.mjs`:
  ```
  375:    try {
  376:      batchResult = await ask({ batch });
  377:    } catch {
  378:      batchResult = null;
  379:    }
  380:    if (!isPlainObject(batchResult)) {
  381:      batchResult = { status: 'unavailable', fallbackCode: 'adapter-failed', answers: [] };
  382:    }
  383:  }
  ```
  canonical `src/index/fixLoopEscalation.js` — block ends at `:380`, no guard:
  ```
  375:    try {
  376:      batchResult = await ask({ batch });
  377:    } catch {
  378:      batchResult = null;
  379:    }
  380:  }
  ```
  Real run (`/tmp/c92d/repro-fixloop.mjs`, both modules, identical inputs, `decisionPlane.stage:'default'`):
  ```
  ask THROWS            | canonical src/ => action=escalate reason=… laneDeepening=find-cause (deterministic)
  ask THROWS            | mirror .mjs    => action=escalate reason=… laneDeepening=find-cause (fallback:tier-bump)
  ask returns undefined | canonical src/ => THREW: TypeError: Cannot read properties of undefined (reading 'status')
  ask returns undefined | mirror .mjs    => action=escalate reason=… laneDeepening=find-cause (fallback:tier-bump)
  ```
- Impact: two divergent behaviours on the same inputs. (1) A malformed adapter reply crashes routing on the canonical surface but degrades cleanly on the shipped surface. (2) When `ask` rejects, the canonical surface loses the endpoint-down signal entirely and stamps the escalation `(deterministic)` instead of `(fallback:tier-bump)` — a degraded decision plane is recorded as a healthy deterministic decision, so the audit trail cannot distinguish "no model needed" from "model unreachable".
- Reachability bound (stated honestly): the default production `ask` is `createDecisionClient().requestBatch`, which always returns a typed outcome object and never throws (`src/decision/client.js:251-252,254-347`). Both consequences therefore need a caller-supplied `escalationDecision.ask` — the documented input surface of `resolveTaskRoute`/`route-task.mjs` — not the default client path.
- Confidence: CONFIRMED (divergence + both consequences reproduced side by side)

Why the parity test misses it: `tests/index/routeTaskRiskEscalation.test.js:271-274` pins `FIX_LOOP_CONFIG = { routing: { escalation: { stage: 'default' } }, decisionPlane: { enabled: true, stage: 'off' } }`. With `decisionPlane.stage:'off'` the `ask` block at `:375` is never entered, so the divergent lines are never executed by the parity assertion at `:356-361`.

---

### C92-D-02 — one stalled `git status` aborts the whole worktree sweep; the documented per-entry "treat as dirty" fallback is unreachable

- Severity: medium
- Location: `template_project/.claude/ukit/index/worktree-sweep.mjs:45-55` (`git()`), `:123-128` (`isDirty()`), `:40-43` (`fail()`)
- Trigger: any single linked worktree whose `git status --porcelain` exceeds `GIT_CALL_TIMEOUT_MS` (`:35-38`, default from `UKIT_SWEEP_GIT_TIMEOUT_MS`) or fails to spawn — e.g. a stale worktree left on an unmounted/NFS volume, or a hung credential/filter process.
- Execution trace: `main` → per-worktree loop → `isDirty(wtPath)` (`:123`) → `git(wtPath, ['status','--porcelain'])` (`:45`) → `spawnSync` returns `res.error = Error: spawnSync git ETIMEDOUT` (`:47`) → `fail(...)` → `process.exit(1)` — the entire sweep ends before any remaining worktree is examined, and `isDirty`'s own `if (res.status !== 0) return true;` fallback at `:126` is never reached for this class.
- Root cause: `git()` escalates every `res.error` (which includes per-call timeouts) to a process-fatal `fail()`, so the per-entry degrade path `isDirty` was written to provide is dead code for spawn/timeout failures.
- Evidence:
  ```
  45:  function git(root, args) {
  46:    const res = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', timeout: GIT_CALL_TIMEOUT_MS, killSignal: 'SIGKILL' });
  47:    if (res.error) {
  48:      fail(`git ${args[0]} failed to run: ${res.error.message ?? res.error}`);
  49:    }
  ...
  123:  function isDirty(wtPath) {
  124:    const res = git(wtPath, ['status', '--porcelain']);
  125:    // Unreadable status → treat as dirty: unknown state is never removable.
  126:    if (res.status !== 0) return true;
  127:    return res.stdout.trim().length > 0;
  128:  }
  ```
  Real run — scratch repo `/tmp/c92d/wtlab/main` with one linked worktree, a PATH shim that makes only `git status` sleep 5s, `UKIT_SWEEP_GIT_TIMEOUT_MS=1000`:
  ```
  worktree-sweep: git status failed to run: spawnSync git ETIMEDOUT
  exit=1
  ```
  Control run, same repo, no shim:
  ```
  worktree-sweep (dry-run) — root: /private/tmp/c92d/wtlab/main
  default branch: main
  /private/tmp/c92d/wtlab/wt-feat  branch=feat  verdict=skip-dirty
  exit=0
  ```
- Impact: a transient stall in one worktree silently blocks cleanup of every other worktree — the leak the tool exists to prevent persists, with no per-entry report. The sweep is also the only self-service path for reclaiming stale worktrees, so the failure mode is sticky as long as the bad volume stays mounted.
- Contract tension (stated honestly): the file header at `:24-26` does permit `non-zero only on invocation error (bad flag, not-a-repo, git spawn failure)`. A per-call **timeout** is not an invocation error, and `isDirty`'s comment shows per-entry degradation was the intent for unreadable status; the two cannot both be right.
- Confidence: CONFIRMED

---

### C92-D-03 — `post-edit-verify` diffs against a stale, never-consumed pre-edit backup → false `BLOCKED` (exit 2) and a rollback pointer to two-generations-old content

- Severity: high
- Location: `template_project/.claude/ukit/index/post-edit-verify.mjs:77-89` (`findLatestBackup`), `:181-208`, `:249`; interacts with `template_project/.claude/ukit/index/pre-edit-backup.mjs:55-56`
- Trigger: a file whose `risk.strict` classification oscillates — `pre-edit-backup` skips (`reason: 'low-risk'`) for an edit, but the *resulting* file is strict, so `post-edit-verify` runs the delta gate and picks up an earlier, still-unconsumed pre-edit entry for the same path. Reachable with zero failures on a non-shared-risk file that crosses `largeFileLineThreshold` (800) / `largeFileByteThreshold` (200 000) downward and then back up, and also whenever `pre-edit-backup` exits early (its `UKIT_HOOK_DEADLINE_MS` `process.exit(0)` at `:10-13`, or a `copyFile`/`appendFile` failure) while the edit itself lands.
- Execution trace: PostToolUse `Edit|Write` → `post-edit-verify.mjs main()` → `verifyPostEdit` → `findLatestBackup` scans manifests newest-date-first and returns the last entry matching `entry.file === relativePath && entry.rollbackPath && !entry.afterHash` (`:83`) — the pre-edit entry is never marked consumed, so it keeps matching forever → `beforeBuffer = await fs.readFile(rollbackPath)` (`:177`) loads content from *two generations back* → `diffLineStats` (`:181-183`) reports the accumulated delta, not this edit's → `overChangedLines` (`:185`) → `status = 'blocked'` (`:188`) → stderr + `systemMessage` + `process.exit(2)` (`:237-249`).
- Root cause: a pre-edit manifest entry is never invalidated after the post-edit pass consumes it, so `findLatestBackup` cannot tell "the backup for this edit" from "some older backup of this path".
- Evidence — real run against a scratch project `/tmp/c92d/sp` (repo untouched; only `CLAUDE_PROJECT_DIR` pointed elsewhere), file `lib/big.js`, default config (`deltaMaxChangedLines=120`, `deltaMaxHunks=3`):

  Step 1 — file is 900 lines, pre-edit backup taken:
  ```
  [ukit-safe-patch] backup=.ukit/storage/backups/2026-09-28/files/c6aa6dfb…5c1a-before file=lib/big.js
  ```
  Step 2 — edit 1 lands (delete 200 lines → 700 lines); post-edit verify passes and does **not** consume the entry:
  ```
  {"event":"post-edit","file":"lib/big.js","delta":{"changedLines":200,"hunkCount":1,…},"riskLabels":[],"status":"ok"}
  ```
  Step 3 — pre-edit-backup runs for edit 2 and correctly skips (700 lines, not shared-risk → `risk.strict === false`): manifest line count unchanged at 2, still only the one `…5c1a-before` blob on disk.

  Step 4 — edit 2 lands (append 110 lines → 810 lines, now `large-file` ⇒ strict). The true delta is `changedLines=110, hunks=1` — inside budget. Actual output:
  ```
  [ukit-safe-patch] BLOCKED: 'lib/big.js' exceeded Safe Patch delta budget (changedLines=310/120, hunks=1/3). Review diff or restore from .ukit/storage/backups/2026-09-28/files/c6aa6dfb…5c1a-before.
  {"systemMessage":"[ukit-safe-patch] BLOCKED: 'lib/big.js' exceeded Safe Patch delta budget (changedLines=310/120, hunks=1/3). …"}
  post-edit exit=2
  ```
  (`changedLines=310` = 200 from edit 1 + 110 from edit 2, i.e. the diff against the two-generations-old backup.)
- Impact: two losses. (1) The gate blocks a legitimate in-budget edit with a fabricated delta and exits 2, stalling the tool call. (2) The remediation text names `…5c1a-before` as the restore target — that blob predates edit 1, so following the hook's own instruction silently discards edit 1's 200-line change. The bogus `delta`/`beforeHash` is also appended to `manifest.jsonl` (`:201`) as the audit record for this edit.
- Confidence: CONFIRMED

---

## Deduped (already claimed — not re-reported)

From `docs/AI_HANDOFF/REPORT-C90-bug-sweep.md`, `REPORT-C91-bug-sweep-addendum.md`, `TASK-C91-016.md`, `TASK-C91-017.md`:

| Item | File | Claim |
|---|---|---|
| W3-01 | worktree-sweep.mjs `:152-154,181-189` | prunable entries need `git worktree prune`; `remove` exits 128 |
| W3-06 | worktree-sweep.mjs `:96-99` | positional `shift()` main-worktree exclusion can delete own cwd |
| W3-02 | provision-worktree.mjs `:132-146,189-196` | `trackedClaudeFiles(mainRoot)` queries the wrong index |
| W3-AGG1/AGG2 | review-panel-aggregate.mjs `:106-112` | lone CHANGES-REQUESTED ignored; zero parseable blocks → approval |
| W3-AGG3 | review-panel-aggregate.mjs `:48-55` | fixed-indent finding regexes drop non-canonical criticals |
| W3-PB1 | playbook-registry.mjs `:377-385` | CRLF frontmatter fence |
| W3-PB2 | playbook-registry.mjs `:81-90` | sync `readdirSync` on the route path |
| W3-05 | task-budget-validator.mjs `:43-51` | whole-suite `yarn test` estimated at 0 minutes |
| BUG-C90-18 | impact-context.mjs `:125-127` | top-level-await guard drift — **already resolved**; twins now byte-identical |

## Hypotheses tested and dropped (evidence below bar)

- `worktree-sweep.mjs hasActiveRun` RUN.md regex `/^Phase:\s*(\S+)/m` — verified against the real `docs/AI_HANDOFF/RUN.md`; works.
- `playbook-registry.mjs inferWorkGroup` prototype-chain lookup (`id: toString`) yields a function-valued `workGroup`, but `findRegistryRecord` can never select such a record → no crash, no wrong gate.
- `pre-edit-backup.mjs:62` content-addressed backup name `${sha256}-before` — collisions are content-identical, so no data loss.
- `extract-image.mjs:381-389` unbounded `readFileSync` of the session transcript on every prompt — measured 0.33 s on a real 84 MB transcript, and `vision-router.sh:230-255` arms a bounded SIGKILL with `clearTimeout` in `settle`. No leak, no hang.
- `anchor-search.mjs:11-15` / `impact-context.mjs:114-118` next-flag-consumed-as-value — same class already filed as W2-A01/W3-VC3 for other files.
- `session-history-extractor.mjs` `FAILURE_PATTERN` substring false positives ("unblocked", "no-error").
- `handoff-doc-validator.mjs` / `task-budget-validator.mjs` — run read-only against the real `PLAN.md` and `TASK-C91-016/017.md`: `PASS` ×3 / `VERDICT: ok`, exit 0. No fail-open or fail-closed defect found.
- `verification-map.mjs` `classifyArtifactClass` / `unquotePorcelainPath` misclassifications all skew fail-**closed**.
- `review-policy.mjs` — `resolveCrossCheckDepth` returns `{depth, reasons[]}` and both `:317` and `:319` handle the object shape correctly (only a stale doc comment).

## Coverage

full — all 15 `.mjs` scope files plus `src/index/{playbookRegistry,verificationMap,fixLoopEscalation,impactContext,sessionHistoryExtractor,reviewPolicy}.js` and `src/core/{taskBudgetValidator,handoffDocValidator,reviewPanelAggregate}.js` read; template↔installed byte-diff run on all 15; `src`↔`.mjs` normalized diff run on all 9 twins.

## Test artifacts

All scratch work lived outside the repo: `/tmp/c92d/repro-fixloop.mjs`, `/tmp/c92d/wtlab/` (scratch git repo + linked worktree), `/tmp/c92d/bin/git` (PATH shim), `/tmp/c92d/sp/` (Safe Patch scratch project). No repo file was modified and no git worktree was created in this repo.
