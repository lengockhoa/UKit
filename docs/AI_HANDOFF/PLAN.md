# PLAN — 3-Tier Model Routing

- Cycle: 3
- Date: 2026-06-18
- Base branch: main
- Planner: Claude (opus)

## §1 Intent

**Problem.** UKit currently has no explicit mapping between orchestration complexity and model
cost. The 7 orchestration contracts (`tiny-fix` … `review-release`) classify task complexity but
carry **no `modelTier` field**. The skill-router (`route-task.mjs`) emits a chosen execution mode and
contract but **never tells the caller which model tier that work should run on**. As a result, work
tends to default to the highest-cost model regardless of whether it is a light read/git/bash task or
a deep-reasoning task.

**Success looks like.**
1. Every orchestration contract in `.ukit/storage/config.json` declares a `modelTier` (`lite` /
   `code` / `smart`).
2. A `modelTiers` resolver map in config maps each tier to both a Claude Code model id and a generic
   provider-agnostic name (`unic-lite` / `unic-code` / `unic-smart`).
3. An `escalation` config block defines `debugLoopThreshold` (default `2`): when the same file/symbol
   keeps failing in a session, the next tier up is used.
4. `route-task.mjs` emits a `modelTier` value in its printed route output, derived from the contract
   of the selected execution mode.
5. CLAUDE.md documents the 3-tier contract-based routing rule so the behavior is discoverable to
   maintainers without exposing any new end-user command.

Tier intent (validated against UKit principles, quality > speed > token discipline):

| Tier | Generic name | Claude id | Contracts that map here | Work profile |
|------|--------------|-----------|-------------------------|--------------|
| `lite`  | `unic-lite`  | `claude-haiku-4-5`   | `tiny-fix` | light reads, git ops, bash, summaries, one-line edits |
| `code`  | `unic-code`  | `claude-sonnet-4-6`  | `local-fix`, `local-build`, `shared-edit` | normal coding / standard implementation |
| `smart` | `unic-smart` | `claude-opus-4-6`    | `find-cause`, `map-impact`, `review-release` | deep reasoning, impact mapping, review, repeated-debug escalation |

## §2 Scope

**In scope**
- Add `modelTier` to each of the 7 orchestration contracts in config (TASK-001).
- Add `orchestration.modelTiers` resolver map in config (TASK-001).
- Add `orchestration.escalation` block in config (TASK-002).
- Update CLAUDE.md routing docs (TASK-002).
- Emit `modelTier` from `route-task.mjs` based on the selected contract (TASK-003).

**Out of scope**
- Actually swapping the running model at runtime (UKit only emits hints; adapters/providers act on
  them). No provider-side model switching is implemented here.
- Changing `handoff.reviewer.model` (`unic-smart`) — reviewer MUST differ from executor and already
  routes to the smart tier; left untouched.
- Implementing live session-state tracking of repeated debug loops. TASK-002 ships only the
  `debugLoopThreshold` config knob + the documented rule; the counting mechanism is a follow-up
  cycle.
- Any new end-user command. Routing stays internal/transparent.

**Same-file constraint.** TASK-001 and TASK-002 both edit `config.json`, so TASK-002 depends on
TASK-001 (different waves). TASK-003 edits only `route-task.mjs` and shares no file with either, so it
runs in Wave 1 in parallel with TASK-001.

## §3 Approach

**Carrier of the tier = the contract.** The contract is already the single source of complexity
classification (it exists both in `config.json` under `orchestration.contracts` and inline in
`route-task.mjs` `buildExecutionContract()`). Attaching `modelTier` to the contract keeps one
classification → one model decision, avoiding a second parallel routing axis.

**Config (TASK-001).** Add `"modelTier": "<lite|code|smart>"` to each of the 7 contract objects, and
add a sibling `orchestration.modelTiers` object:
```json
"modelTiers": {
  "lite":  { "claudeModel": "claude-haiku-4-5",  "genericModel": "unic-lite" },
  "code":  { "claudeModel": "claude-sonnet-4-6", "genericModel": "unic-code" },
  "smart": { "claudeModel": "claude-opus-4-6",   "genericModel": "unic-smart" }
}
```

**Escalation (TASK-002).** Add `orchestration.escalation`:
```json
"escalation": {
  "enabled": true,
  "debugLoopThreshold": 2,
  "escalateBy": 1,
  "tierOrder": ["lite", "code", "smart"],
  "note": "When the same file/symbol fails debugLoopThreshold times in one session, route the next attempt one tier higher (capped at smart)."
}
```
CLAUDE.md gains a short "3-Tier Model Routing" subsection documenting the tier table and the
escalation rule, with the explicit caveat that this is internal orchestration (end users still only
use natural language).

**Emit in route-task.mjs (TASK-003).** `buildExecutionContract()` returns the contract object for the
chosen mode. Add a `modelTier` field to each of the 7 inline contract objects there (matching the
config tiers), and add a `modelTier:` line in `printRouteState()` sourced from
`state.routeSummary?.executionContract?.modelTier`. This keeps the emitted tier consistent with the
contract that was actually selected.

**Trade-offs / alternatives rejected.**
- *Separate tier-scoring axis in the router* — rejected: duplicates the existing execution-mode
  scoring and risks drift between "which contract" and "which tier".
- *Only config, no router emit* — rejected: config alone is inert; the router output is what callers
  read, so the tier must surface in `printRouteState`.
- *Hardcode model ids in route-task.mjs* — rejected: tier→model id resolution lives in config
  (`modelTiers`) so maintainers can retune without editing the script; the script emits the tier
  *name*, not the resolved id.

## §4 Test Plan

All tests are Node assertions runnable without a test framework (project has no `test` script wired
for these paths). Config tests parse JSON and assert structure; router test runs the script and
inspects stdout. Test files live under `tests/handoff/cycle3/`.

| Type | Test Name | Expected |
|------|-----------|----------|
| Happy | config-contracts-have-modelTier | Every key under `orchestration.contracts` has a `modelTier` ∈ {`lite`,`code`,`smart`} |
| Happy | config-modelTiers-map-complete | `orchestration.modelTiers` has `lite`/`code`/`smart`, each with non-empty `claudeModel` + `genericModel` |
| Happy | config-tier-assignment-correct | `tiny-fix`=lite; `local-fix`/`local-build`/`shared-edit`=code; `find-cause`/`map-impact`/`review-release`=smart |
| Edge | config-still-valid-json | `JSON.parse(config.json)` succeeds after edit (no trailing comma / dup key) |
| Happy | config-escalation-block-present | `orchestration.escalation.debugLoopThreshold === 2` and `enabled === true` |
| Happy | config-escalation-tierOrder | `orchestration.escalation.tierOrder` deep-equals `["lite","code","smart"]` |
| Edge (regression) | config-reviewer-model-unchanged | `handoff.reviewer.model === "unic-smart"` (reviewer tier untouched) |
| Happy | claudemd-documents-tiers | `CLAUDE.md` contains a "3-Tier Model Routing" section mentioning `unic-lite`, `unic-code`, `unic-smart` |
| Happy | route-emits-modelTier | Running `route-task.mjs "<tiny one-line fix prompt>"` prints a line matching `/modelTier:\s*(lite\|code\|smart)/` |
| Happy | route-tier-matches-contract | A clear deep/debug prompt emits `modelTier: smart`; a clear tiny-fix prompt emits `modelTier: lite` |
| Edge | route-no-crash-non-code-lane | `route-task.mjs "summarize the changelog"` exits 0 and prints a tier or omits the line without error |

## §5 Verification Commands

Run from repo root `/Users/lenk/DATA/WORKING/AI PROJECT/UKit`.

```bash
# TASK-001 + TASK-002 — config structure (parse + field assertions)
node tests/handoff/cycle3/config-tiers.test.mjs

# TASK-002 — CLAUDE.md docs check
node tests/handoff/cycle3/claudemd-tiers.test.mjs

# TASK-003 — router emits modelTier
node tests/handoff/cycle3/route-tier.test.mjs

# Sanity: config must remain valid JSON
node -e "JSON.parse(require('fs').readFileSync('.ukit/storage/config.json','utf8')); console.log('config JSON OK')"

# Sanity: router script still runs and prints a route block
node .claude/ukit/index/route-task.mjs "fix one-line label typo in src/app.js" --type trivial
```

## §6 Acceptance Criteria

- [ ] `node -e "JSON.parse(...config.json)"` prints `config JSON OK` (config stays valid).
- [ ] All 7 contracts under `orchestration.contracts` have a `modelTier` with the assignment in §1.
- [ ] `orchestration.modelTiers` resolves `lite`/`code`/`smart` to both `claudeModel` and `genericModel`.
- [ ] `orchestration.escalation.debugLoopThreshold === 2`, `enabled === true`, `tierOrder === ["lite","code","smart"]`.
- [ ] `handoff.reviewer.model` is still `unic-smart` (unchanged regression check passes).
- [ ] `CLAUDE.md` has a "3-Tier Model Routing" section naming all three generic tier names + the escalation rule.
- [ ] `route-task.mjs` prints a `modelTier:` line; tier value matches the selected contract (lite for tiny-fix, smart for deep/debug).
- [ ] `node .claude/ukit/index/route-task.mjs "..."` exits 0 on a non-code lane prompt (no crash).
- [ ] All three cycle-3 test files exit 0.
