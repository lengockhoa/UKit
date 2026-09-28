# C92 audit — group A (routing)

Read-only bug audit. Scope: `template_project/.claude/ukit/index/route-task.mjs`,
`route-resolver.mjs`, `route-catalog.mjs`, `tier-selection.mjs`,
`src/index/taskRouting.js`, `src/index/routeResolver.js`, `src/index/tierSelection.js`,
plus the `lib/` helpers those files actually call.

No source, test, or config file was modified. All reproduction scaffolding lives in `/tmp/c92a/`.

## Dedupe against C90 / C91

Already reported — NOT re-reported here:

- C91 `W3-TR1` — `src/index/routeResolver.js:315` dead inner `(^|\/)api\/` alternative.
- C91 `W3-TR2` — `src/index/routeResolver.js:420-427` fastPath local-target vs shared-impact veto mismatch.
- C91 `W3-TR3` — `src/index/taskRouting.js:2455-2477` whole-`.cache/index` `JSON.parse` health probe per prompt.

C90's `src/index/tierSelection.js:228` reference is positive evidence (atomic tmp+rename with
entropy in the tmp name), not a bug. C91 explicitly left `route-task.mjs` unaudited — that file is
where this cycle's finding lives.

Twin checks performed (no divergence found, so no finding):

- `template_project/.claude/ukit/index/{route-task,route-resolver,route-catalog,tier-selection}.mjs`
  are byte-identical to the installed `.claude/ukit/index/` copies.
- `src/index/routeResolver.js` ↔ `route-resolver.mjs` and `src/index/tierSelection.js` ↔
  `tier-selection.mjs` function bodies are normalized-equal (checked with `/tmp/c92a/fdiff.mjs`).

---

### C92-A-01 — route state persistence drops `riskFloor`, so a cached/reused route silently downgrades fix-loop verification depth from `escalate` to `runnable`

- Severity: high
- Location: `template_project/.claude/ukit/index/route-task.mjs:5400-5501` (`compactRouteSummary`),
  reached via `route-task.mjs:5321` (`compactRouteState`) and consumed at
  `route-task.mjs:1306` / `template_project/.claude/ukit/index/fix-loop-escalation.mjs:167,204`
- Trigger: any route whose resolver emits `riskFloor.floor === 'high-risk'` (e.g. a
  security-sensitive or shared-impact target) that is then re-emitted from persisted state — either
  the route-cache rescue path (`main()` :1260) or the reusable-state fast path (`main()` :1233) —
  while `historySignals.fixLoopCount >= debugLoopThreshold`. Also triggered unconditionally on the
  Codex/omp engines, which only ever have the helper writer.
- Execution trace:
  `main()` :1348-1403 → `finalizeTaskRoute()` :2097 → `buildRouteSummary()` :3610 emits
  `routeSummary.riskFloor = {floor:'high-risk', codes:[...]}` (:3805) →
  `compactRouteState()` :5321 → `compactRouteSummary()` :5400 writes
  `.claude/ukit/skill-router-state.json` and (via `compactRouteCacheState` :5325 →
  `writeRecentCacheEntry` :1395) `.claude/ukit/route-cache.json` **with `riskFloor` absent from the
  whitelist** → next prompt with the same `requestKey`: `readRecentCacheEntry` :1220 →
  `reuseSharedRouteState` :1224 → `cachedRouteState` :1260 → `rescuedRouteSummary` spread :1261-1270
  (no `riskFloor`) → `isFixLoopEscalationDue` :1297 true →
  `applyFixLoopEscalation` :1306 → `resolveEscalationVerificationDepth`
  (`fix-loop-escalation.mjs:167`) passes `riskFloor: null` → `normalizeRisk`
  (`cross-check-matrix.mjs:159`) returns `'low'` → `CROSS_CHECK_MATRIX`
  (`cross-check-matrix.mjs:68-76`) has no `risk:'high'` row to hit → residual depth `'runnable'`
  instead of `'escalate'`; in the same call `buildFixLoopStatePacket`
  (`fix-loop-escalation.mjs:204`) emits `riskSignals: []`.
- Root cause: `compactRouteSummary` in the helper path whitelists route-state fields and omits the
  six shared-resolver fields (`riskFloor`, `fastPath`, `rigor`, `resumable`, `escalationTriggers`,
  `decisionShadow`), while the hook twin `template_project/.claude/hooks/skill-router.sh:2892-2899`
  persists all six and documents them as "identical to what route-task.mjs / taskRouting.js
  routeSummary emits on the helper path".
- Evidence:

  Helper whitelist (`route-task.mjs:5400-5501`) — every branch, none of them `riskFloor`:

  ```
  5400  export function compactRouteSummary(routeSummary = null) {
  ...
  5501  }
  ```

  Hook twin (`template_project/.claude/hooks/skill-router.sh:2890-2900`):

  ```
  2890      // TASK-004 (BL-006): shared-resolver fields, identical to what
  2891      // route-task.mjs / taskRouting.js routeSummary emits on the helper path.
  2892      rigor: routeSummary.rigor ?? null,
  2893      fastPath: routeSummary.fastPath ?? null,
  2894      riskFloor: routeSummary.riskFloor ?? null,
  2895      resumable: routeSummary.resumable ?? null,
  2896      decisionShadow: routeSummary.decisionShadow ?? null,
  2897      escalationTriggers: Array.isArray(routeSummary.escalationTriggers)
  2898        ? routeSummary.escalationTriggers
  2899        : [],
  ```

  The audit-row writer in the same hook repeats the claim (`skill-router.sh:2941-2944`):
  `// rigor/fastPath/riskFloor/resumable/shadow data the helper path emits.`

  Consumer that has no persisted fallback (`fix-loop-escalation.mjs:165-170, 204`):

  ```
  167        riskFloor: routeSummary?.riskFloor ?? null,
  204      riskSignals: routeSummary?.riskFloor?.codes ?? [],
  ```

  Run output — `/tmp/c92a/prove1.mjs`, importing the real shipped modules with a live
  `high-risk` summary and its own compacted form:

  ```
  $ node /tmp/c92a/prove1.mjs
  keys dropped by route-task.mjs compactRouteSummary: [
    'riskFloor',
    'fastPath',
    'rigor',
    'resumable',
    'escalationTriggers',
    'decisionShadow'
  ]
  live  -> escalatedVerificationDepth = escalate
  cached-> escalatedVerificationDepth = runnable
  live  -> statePacket.riskSignals = ["security-sensitive","shared-impact"]
  cached-> statePacket.riskSignals = []
  ```

  Why the parity suite misses it — `tests/audit/mirrorPayload.test.js:175-176` compacts **both**
  sides through the same lossy `compactRouteSummary`, so a symmetric drop stays invisible:

  ```
  175        const mirrorSummary = JSON.parse(JSON.stringify(mirrorState.routeSummary ?? null));
  176        const srcSummary = JSON.parse(JSON.stringify(compactRouteSummary(srcRoute.routeSummary) ?? null));
  ```

  No test in `tests/` asserts that `riskFloor` survives route-state persistence (`grep -rn riskFloor
  tests/consistency/` only covers `resolveModelTier` and the cross-check matrix inputs).
- Impact: a high-risk route that is re-emitted from cache runs its fix-loop escalation at
  `runnable` verification depth instead of `escalate` — the deeper verification the risk floor
  exists to force is skipped, and the `unic-decision` batch for the escalation decision is asked
  with `riskSignals: []`, i.e. the model is told the task carries no risk codes at all. This is a
  fail-open on the exact gate the design wants fail-closed. It also produces a real cross-engine
  split: on Claude Code the hook writes the six fields, so downstream consumers see `riskFloor`;
  on Codex and omp only `route-task.mjs` ever writes route state, so `riskFloor` is never present
  and the downgrade applies to every high-risk route, not just cached ones.
- Confidence: CONFIRMED

  Scope note kept deliberately narrow: the other five dropped fields are the same root cause but
  their damage is smaller. `computeRiskEscalation` (`route-task.mjs:4673`) also reads
  `routeSummary.riskFloor.floor`, but `riskEscalation` *is* in the whitelist and merges
  monotonically from the persisted value (:4679-4687), so a level already reached is not lost.
  `execution.rigor` survives through `compactResolvedRoute` (`route-resolver.mjs:879-894`), which is
  why the run above shows the depth change coming from `riskFloor` alone. `fastPath`, `resumable`,
  `escalationTriggers` and `decisionShadow` have no located consumer that reads them back off
  persisted state, so their loss is state-shape/telemetry divergence rather than a behaviour change
  — reported here as part of one fix, not as separate findings.

---

## Considered and dropped (evidence too thin to ship)

- `src/index/taskRouting.js:2497,2551` — `checkHandoffBudget` / `checkWorklogBudget` and their
  `budget=<warning>` line segments (:772-773) exist only in the `src` twin, which real sessions
  never reach (`deriveTaskRoute` is only wired to the display-only `ukit index route` command,
  `src/cli/commands/indexTools.js:10,211`). The lost output is a warning, which the audit brief
  excludes.
- `route-resolver.mjs:686-760` — `ceremonyBudget.limits` collapses to `{}` when `riskFloor` is
  null; unreachable at shipped defaults (all four `routing.*` stages are `'default'`,
  `src/core/runtimeConfig.js:384-389`).
- `route-task.mjs:1965-2018` — `buildResumableRunRecord` sets `budget.remaining = 0` when
  `maxReadPasses` is non-finite; no consumer reads it.
- `src/index/taskRouting.js:1419-1426` — `buildExecutionContract` shallow-copies the module-level
  `EXECUTION_CONTRACTS` entry; no caller mutates the shared nested `completionEvidence` array.
- `route-task.mjs:5167-5174` — `isFlagOrValue`'s hardcoded known-flag list; misparse requires a flag
  that does not exist.
- Prompt-classification regex backtracking in `buildRouteSignalText` / execution-mode matching:
  measured 0.18s on a 20k-token prompt, not a hang.
