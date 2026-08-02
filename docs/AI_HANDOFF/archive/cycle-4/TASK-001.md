# TASK-001 — Repair the Cycle-3 config layer + register all 4 UNIC models

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1 Problem 2, §3.5

## Goal

Land the config-driven orchestration layer Cycle 3 claimed to ship but never did: `modelTier` on all
7 contracts, a `modelTiers` resolver map covering all four UNIC models, and `orchestration.escalation`.
This is the foundation the vision lane and the escalation consumer plug into.

**`node tests/handoff/cycle3/config-tiers.test.mjs` fails today** — making it pass is the headline
deliverable.

## Target Files

- `templates/ukit/storage/config.json` — shipped defaults.
- `.ukit/storage/config.json` — live runtime copy.
- `src/core/runtimeConfig.js` — mirror the same defaults (`subagents.smallTaskModel` ~line 197; validation helper `pushNonEmptyStringError` ~line 386).
- `tests/handoff/cycle4/config-orchestration.test.mjs` — **NEW**.

Sole owner of all three config files this cycle.

### Additions — `orchestration.contracts[*].modelTier`

Must match the literals already hardcoded in `route-task.mjs:1661-1716` **and** the pairs asserted
by `tests/handoff/cycle3/config-tiers.test.mjs` (the test file is the contract — read it first):

| Contract | modelTier |
|---|---|
| `tiny-fix` | `lite` |
| `local-fix`, `local-build`, `shared-edit`, `find-cause`, `map-impact` | `code` |
| `review-release` | `smart` |

### Additions — `orchestration.modelTiers`

```json
"modelTiers": {
  "lite":  { "claudeModel": "claude-haiku-4-5",  "genericModel": "unic-lite" },
  "code":  { "claudeModel": "claude-sonnet-4-6", "genericModel": "unic-code" },
  "smart": { "claudeModel": "claude-opus-4-6",   "genericModel": "unic-smart" },
  "vision": {
    "claudeModel": "unic-vision",
    "genericModel": "unic-vision",
    "fallbackModel": "claude-sonnet-4-6",
    "capabilityTier": true,
    "note": "Capability tier, not a cost tier. Orthogonal to lite/code/smart — never insert into escalation.tierOrder. fallbackModel is used when unicMode is off."
  }
}
```

The cycle-3 test checks those exact six lite/code/smart values — do not change them.

### Additions — `orchestration.escalation`

```json
"escalation": { "enabled": true, "debugLoopThreshold": 2, "tierOrder": ["lite","code","smart"], "cap": "smart" }
```

### Additions — `subagents.vision*`

```json
"visionEnabled": true,
"visionModel": "unic-vision",
"visionAgent": "ukit-vision-analyst",
"visionCacheDir": ".ukit/storage/cache/vision",
"visionMaxImages": 3,
"visionMaxBytes": 10485760,
"visionRetain": 20,
"visionSessionTtlHours": 24
```

### Must NOT change

- `handoff.reviewer.model` stays `"unic-smart"`; `subagents.smallTaskModel` stays `"unic-lite"`.
- `"vision"` must **never** appear in `escalation.tierOrder`; no contract gets `modelTier: "vision"`.
- `templates/…/config.json` keeps `"version": "{{ukit.version}}"` — do not replace the placeholder.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|---|---|---|---|
| 1 | unit (happy) | `both configs are valid JSON` | `JSON.parse` succeeds on both | both files |
| 2 | unit (happy) | `all 7 contracts carry a valid modelTier` | every value ∈ {lite,code,smart} | both configs |
| 3 | unit (happy) | `contract→tier pairs match route-task.mjs` | the 7 pairs above | both configs |
| 4 | unit (happy) | `modelTiers registers all 4 UNIC models` | lite→`unic-lite`, code→`unic-code`, smart→`unic-smart`, vision→`unic-vision` | both configs |
| 5 | unit (happy) | `vision tier carries fallback + capability flag` | `capabilityTier === true`, `fallbackModel` non-empty | both configs |
| 6 | unit (happy) | `escalation block present` | `enabled true`, `debugLoopThreshold 2`, `tierOrder` deep-equals `["lite","code","smart"]`, `cap 'smart'` | both configs |
| 7 | unit (happy) | `subagents vision keys present` | all 8 `vision*` keys with the specified values | both configs |
| 8 | unit (happy) | `runtimeConfig.js defaults mirror the template` | same `modelTiers`, `escalation`, `subagents.vision*` | import from `src/` |
| 9 | edge | `vision is NOT in tierOrder` | deep-equals `["lite","code","smart"]` | both configs |
| 10 | edge | `no contract has modelTier "vision"` | all 7 ∈ {lite,code,smart} | both configs |
| 11 | edge | `template/live subtrees deep-equal despite version placeholder` | `orchestration.modelTiers`, `orchestration.escalation`, `subagents` deep-equal; `version` excluded from comparison | both configs |
| 12 | edge | `template placeholder preserved` | template still has `"version": "{{ukit.version}}"` | template |
| 13 | regression | `cycle-3 invariants hold` | `handoff.reviewer.model === 'unic-smart'`; `subagents.smallTaskModel === 'unic-lite'`; existing contract fields untouched | both configs |
| 14 | regression | `cycle-3 config test passes` | `node tests/handoff/cycle3/config-tiers.test.mjs` exits **0** (exits 1 today) | spawn it |

## Test Files

- `tests/handoff/cycle4/config-orchestration.test.mjs` — all 14 cases.

Plain Node script, `node:assert/strict`, prints `config-orchestration OK`. Model on
`tests/handoff/cycle3/config-tiers.test.mjs`. **Not** a vitest spec (`tests/handoff/**` excluded).

## Verification Commands

```bash
node tests/handoff/cycle4/config-orchestration.test.mjs
node tests/handoff/cycle3/config-tiers.test.mjs          # MUST flip from exit 1 to exit 0
node tests/handoff/cycle3/route-tier.test.mjs
yarn vitest run tests/core/runtimeConfig.test.js tests/integration/installPipeline.test.js tests/cli/doctorCommand.test.js
node -e "const a=require('./.ukit/storage/config.json'),b=require('./templates/ukit/storage/config.json');const s=JSON.stringify;for(const k of ['modelTiers','escalation']){if(s(a.orchestration[k])!==s(b.orchestration[k])){console.error('OUT OF SYNC:',k);process.exit(1)}}if(s(a.subagents)!==s(b.subagents)){console.error('subagents OUT OF SYNC');process.exit(1)}console.log('config subtree sync OK')"
grep -c "{{ukit.version}}" templates/ukit/storage/config.json
yarn test
```

## Acceptance Criteria

- [ ] All 14 test cases PASS; script prints `config-orchestration OK`.
- [ ] **`node tests/handoff/cycle3/config-tiers.test.mjs` exits 0** (exits 1 today).
- [ ] All 7 contracts carry `modelTier` matching `route-task.mjs:1661-1716`.
- [ ] `modelTiers` registers all four UNIC models; vision has `capabilityTier: true` + `fallbackModel`.
- [ ] `escalation` present with `debugLoopThreshold 2`, `tierOrder ["lite","code","smart"]`, `cap "smart"`.
- [ ] All 8 `subagents.vision*` keys in both configs.
- [ ] `src/core/runtimeConfig.js` defaults mirror all three blocks.
- [ ] `vision` never in `tierOrder`; no contract has `modelTier: "vision"`.
- [ ] Subtree deep-equality passes; `{{ukit.version}}` placeholder intact.
- [ ] `runtimeConfig` / `installPipeline` / `doctorCommand` suites green.
- [ ] `yarn test` green.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none) — Wave 1.

---

## Discussion

### 2026-08-02 · planner · claude-opus-5

→ @executor This repairs a **live regression**, not a greenfield feature. Cycle-3 TASK-001 was
marked `done` and `APPROVED` with this exact verification command listed — and it fails today. Run
it *before* you start so you see the failure, and again after, so "done" means something this time.

→ @executor Do **not** `diff` the two config files. The template has `"version": "{{ukit.version}}"`
and the live copy has `"1.6.4"` — legitimately not byte-identical. Compare the three subtrees only
(test #11).

→ @executor Resist adding `"vision"` to `tierOrder` or to a contract. `tierOf()` in
`handoff-model-guard.sh:33-37` returns `unknown` for anything outside
opus|sonnet|haiku|unic-smart|unic-code|unic-lite and **hard-blocks with exit 2**. Tests #9/#10 guard it.

---

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-5
EXECUTOR_SUBAGENT: feature-implementer
Verification Output:

```
$ node tests/handoff/cycle4/config-orchestration.test.mjs
config-orchestration OK
EXIT: 0

$ node tests/handoff/cycle3/config-tiers.test.mjs
config-tiers OK
EXIT: 0

$ node tests/handoff/cycle3/route-tier.test.mjs
Test 1 PASS: route-emits-modelTier
Test 2 PASS: route-tier-tiny-fix-is-lite
Test 3 PASS: route-tier-debug-is-code
Test 4 PASS: route-no-crash-non-code-lane
route-tier OK
EXIT: 0

$ yarn vitest run tests/core/runtimeConfig.test.js tests/integration/installPipeline.test.js tests/cli/doctorCommand.test.js
 ✓ tests/core/runtimeConfig.test.js (10 tests) 17ms
 ✓ tests/cli/doctorCommand.test.js (3 tests) 83ms
 ✓ tests/integration/installPipeline.test.js (124 tests) 24314ms
 Test Files  3 passed (3)
      Tests  137 passed (137)

$ node -e "const a=require('./.ukit/storage/config.json'),b=require('./templates/ukit/storage/config.json');const s=JSON.stringify;for(const k of ['modelTiers','escalation']){if(s(a.orchestration[k])!==s(b.orchestration[k])){console.error('OUT OF SYNC:',k);process.exit(1)}}if(s(a.subagents)!==s(b.subagents)){console.error('subagents OUT OF SYNC');process.exit(1)}console.log('config subtree sync OK')"
config subtree sync OK

$ grep -c "{{ukit.version}}" templates/ukit/storage/config.json
1

$ yarn test
 Test Files  49 passed (49)
      Tests  736 passed (736)
```

Status: PASS
Note: `.ukit/storage/config.json` did not exist in this fresh worktree (it is gitignored, so worktrees don't inherit it). Seeded it from the main tree's actual live copy (`version: "1.6.4"`) before applying the same `orchestration.contracts[*].modelTier`, `orchestration.modelTiers`, `orchestration.escalation`, and `subagents.vision*` edits made to `templates/ukit/storage/config.json`. Also ran `yarn install` in the worktree since `node_modules` was absent (worktrees don't share installed deps). No other issues; `"vision"` was never added to `escalation.tierOrder` or to any contract's `modelTier`, and the template's `"version": "{{ukit.version}}"` placeholder is intact.

## Reviewer Verdict

VERDICT: approved_minor
REVIEWER_MODEL: claude-opus-5
EXECUTOR_MODEL: claude-sonnet-5
VERIFICATION_RERUN: PASS (14/14 cycle3+cycle4 suites; yarn test 49 files / 736 tests)
FINDINGS:
  critical: none
  important: src/core/runtimeConfig.js:172 — orchestration.modelTiers.vision.fallbackModel is the literal string "claude-sonnet-4-6", byte-identical to modelTiers.code.claudeModel:167. vision-gate.sh cannot distinguish a genuine vision-fallback receipt from a code-tier model writing its own name, so the fallback exception is indistinguishable from the thing the gate exists to reject.
  minor: src/core/runtimeConfig.js:180 — shipped orchestration.escalation omits stuckRiskThreshold; route-task.mjs:2066 silently falls back to 3. Behaviour is correct but config/code drift means the knob is undiscoverable.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: fallbackModel string collision is the root of the TASK-008 finding; consider a distinct sentinel.
