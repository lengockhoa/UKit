# TASK-004 — Persisted decision-plane circuit breaker (BUG-4)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 (TASK-004 row), §3 (BUG-4), §4
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1 (BUG-4 evidence), §5 FR-004, §7, §8, §10, §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`decisionPlane.circuitBreaker {failureThreshold: 3, cooldownMs: 30000}` is configured but
`unic-decision.mjs` never reads it, and the only breaker (`src/decision/client.js:249-275`) is
in-memory — useless for the hook path, where every prompt runs a fresh detached
`route-task.mjs --decision-shadow` → `spawnSync(node unic-decision.mjs)`. Measured:
`decisions.tsv` has 4,820 `auth-rejected` fallbacks (up to 2,080/day), 620 `deadline-exceeded`
(each holding a process up to the deadline) and 20 `gateway-error` since 2026-09-27. Add a
file-backed breaker to `requestBatch` and let the route shadow skip the CLI spawn while open.

## Target Files

- `template_project/.claude/ukit/index/unic-decision.mjs` — new exports `readDecisionCircuit`, `isDecisionCircuitOpen`; internal `recordCircuitOutcome`; `requestBatch` (:724-910) consults/updates the breaker per SPEC FR-004 (only when `projectRoot` is a non-empty string; local validation returns keep their order and never touch the breaker; `runHealthProbe` (:917) bypasses it).
- `template_project/.claude/ukit/index/route-task.mjs` — `runRouteDecisionShadow` (:1719): before `spawnImpl` (:1775), lazily `import('./unic-decision.mjs')` inside try/catch and, when `isDecisionCircuitOpen(rootDir, { config, now })` is true, set `result = { status: 'unavailable', fallbackCode: 'circuit-open' }` and skip the spawn. Half-open does not skip.
- `tests/index/unicDecisionCircuit.test.js` (new).

Copy-only, not source edits (gitignored installed twins): `.claude/ukit/index/unic-decision.mjs`, `.claude/ukit/index/route-task.mjs`.

Conditional (only to give a test its own fresh `projectRoot` if the breaker now carries state between cases, with a Discussion note): `tests/index/unicDecision.test.js`. No other task touches it.

## Progress

(none yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | `after 3 transport failures the 4th requestBatch makes zero transport calls` | calls 1-3 return `status: 'timeout'` or `'unavailable'`; call 4 returns `{ status: 'unavailable', fallbackCode: 'circuit-open' }` and the transport spy count does not increase on call 4; `decision-circuit.json` has `consecutiveFailures >= 3`, finite `openedAt`. RED on pre-fix code (call 4 hits transport) | fresh tmp `projectRoot`; transport stub rejecting with `Object.assign(new Error('x'), { code: 'ECONNREFUSED' })`; fixed `now`; endpoint configured via `env`/`homeDir` exactly as existing `tests/index/unicDecision.test.js` cases do; a valid one-question batch |
| 2 | unit (happy) | `after cooldownMs one half-open probe passes and success closes the circuit` | with `now` advanced by 30,001 ms, transport called once and returns a valid batch answer → result is not `circuit-open`; file then has `consecutiveFailures: 0, openedAt: null` | state file pre-written as open (`openedAt = t0`, `consecutiveFailures: 3`) |
| 3 | edge (failed probe) | `a failed half-open probe re-opens with a fresh openedAt` | `openedAt` equals the probe time; the next call (same `now`) returns `circuit-open` without transport | state as case 2, transport fails |
| 4 | edge (corrupt state) | `corrupt / wrongly-typed decision-circuit.json is treated as closed and never throws` | transport called; no throw; for `'{not json'`, `[]` and `{"openedAt":"x"}` | pre-written bad files |
| 5 | edge (no root) | `requestBatch without projectRoot never opens a circuit` | 5 consecutive failures → transport called 5 × attempts; no file written anywhere under the tmp dir | `projectRoot` undefined |
| 6 | edge (status classification) | `HTTP 400 (endpoint-rejected) neither increments nor resets; HTTP 401 (auth-rejected) counts` | 400 with pre-written `consecutiveFailures: 2` → still 2; then 3 × 401 on a fresh root → 4th call `circuit-open` with `circuitCause: 'auth-rejected'` | transport returns `{ ok: false, status: 400 }` / `{ ok: false, status: 401 }` |
| 7 | integration | `runRouteDecisionShadow skips spawnImpl while the circuit is open` | `spawnImpl` spy call count 0; returned receipt has `fallbackCode: 'circuit-open'`; with the file absent the spy is called once | open state file in `rootDir`; config with stage ≠ `off` and ≥1 enabled family (same config shape as existing shadow tests in `tests/index/unicDecision.test.js`); `appendDecisionImpl` stub |
| 8 | edge (local validation first) | `disabled / empty-batch / endpoint-unconfigured outcomes are returned even while open and never touch the file` | returns `decision-plane-disabled` / `empty-batch` / `endpoint-unconfigured`; file mtime unchanged | open state file |

## Test Files

- `tests/index/unicDecisionCircuit.test.js` (new) — follow `tests/index/unicDecision.test.js`: vitest imports, `const loadCliModule = () => import('../../template_project/.claude/ukit/index/unic-decision.mjs')`, `loadRouteTaskModule` likewise, tmp `workRoot`/`homeDir` per test via `fs.mkdtemp(os.tmpdir())`, injected `transport` and `now`.

## Verification Commands

```bash
yarn vitest run tests/index/unicDecisionCircuit.test.js tests/index/unicDecision.test.js tests/index/reviewVerdictCli.test.js tests/index/routeResolver.test.js tests/index/indexCoreParity.test.js tests/decision/shadow.test.js tests/decision/client.test.js tests/audit/decisionPlane.test.js tests/hooks/skillRouterHook.test.js
for f in unic-decision.mjs route-task.mjs; do cp template_project/.claude/ukit/index/$f .claude/ukit/index/$f && cmp template_project/.claude/ukit/index/$f .claude/ukit/index/$f || exit 1; done
```

No lint/typecheck script exists in `package.json` (stated, not omitted).

## Acceptance Criteria

- [ ] All Test Cases pass; case 1 RED output on pre-fix code captured in the Executor Report.
- [ ] While open: 0 transport calls from `requestBatch`, 0 CLI spawns from `runRouteDecisionShadow`.
- [ ] Breaker state write is atomic (tmp + rename) and every breaker I/O error degrades to "closed" without throwing.
- [ ] No behaviour change when `projectRoot` is absent, for `runHealthProbe`, or for local-validation outcomes.
- [ ] `src/decision/client.js` untouched; no new config keys.
- [ ] Installed twins `cmp` exit 0.

## Dependencies

- none

## Interfaces

- Consumes: existing `requestBatch(batch, { config, transport, now, projectRoot, homeDir, env })` and `function outcome(status, extra)` in `unic-decision.mjs`; existing `runRouteDecisionShadow({ rootDir, config, routeSummary, routingContext, spawnImpl, appendDecisionImpl, now })` in `route-task.mjs`.
- Produces: `readDecisionCircuit(projectRoot, { config = null, now = () => Date.now() } = {}) → { state: 'closed'|'open'|'half-open', consecutiveFailures: number, openedAt: number|null, lastFallbackCode: string|null }`; `isDecisionCircuitOpen(projectRoot, opts) → boolean`; state file `<projectRoot>/.ukit/storage/cache/decision-circuit.json` `{ schemaVersion: 1, consecutiveFailures, openedAt, lastFallbackCode, updatedAt }`; outcome `{ status: 'unavailable', fallbackCode: 'circuit-open', circuitCause }`.

---

## Discussion

### 2026-10-06 · planner · claude-opus-5-5
- Counting mirrors `src/decision/client.js:552` (`lastError === 'timeout' || lastError === 'unavailable'`). In `unic-decision.mjs` 401/403 map to `lastError = 'unavailable'` (:862-864), so `auth-rejected` counts, which is what stops the 4,820 futile calls.
- Half-open lease: the process that finds `now - openedAt >= cooldownMs` rewrites `openedAt = now()` before calling the transport, so concurrent processes see `open`; lost increments under a race are acceptable (advisory breaker).
- Clock skew: `now() < openedAt` → treat as closed (SPEC §10) so a bad stamp can never pin the circuit open.
- Existing `tests/index/unicDecision.test.js` passes `projectRoot: workRoot` in several failure cases (:663-748). If a shared `workRoot` now carries breaker state across cases, give the affected cases a fresh root — never weaken assertions.
- Budget note: the validator counts 3 target files. The conditional `tests/index/unicDecision.test.js` fixture isolation would make it 4; accepted as the documented dismissal (isolation only, no assertion change).
- Out of scope: `decisions.tsv` growth (receipts still land with `circuit-open`), `skill-router.sh` spawn of the detached `route-task.mjs` child.

