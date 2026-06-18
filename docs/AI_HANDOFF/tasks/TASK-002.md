# TASK-002 — Add escalation config block + document 3-tier routing in CLAUDE.md

- Status: `pending_review`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3

## Goal

Add an `orchestration.escalation` block to `.ukit/storage/config.json` (with `debugLoopThreshold`
default `2`), and add a "3-Tier Model Routing" section to `CLAUDE.md` that documents the tier table
and the escalation rule as internal orchestration.

## Target Files

- `.ukit/storage/config.json` — add `orchestration.escalation` block (sibling of `contracts` and `modelTiers` from TASK-001). Keep file valid JSON; do not alter TASK-001's `modelTier`/`modelTiers` additions.
  ```json
  "escalation": {
    "enabled": true,
    "debugLoopThreshold": 2,
    "escalateBy": 1,
    "tierOrder": ["lite", "code", "smart"],
    "note": "When the same file/symbol fails debugLoopThreshold times in one session, route the next attempt one tier higher (capped at smart)."
  }
  ```
- `CLAUDE.md` — add a "3-Tier Model Routing" subsection (under the orchestration/automatic-skill area) describing: the three tiers (`unic-lite`/`unic-code`/`unic-smart`), which contract complexity maps to each, the escalation rule, and the explicit caveat that this is internal orchestration (end users still only use natural language; no new command).

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | config-escalation-block-present | `orchestration.escalation.enabled === true` and `debugLoopThreshold === 2` | parsed config.json |
| 2 | unit | config-escalation-tierOrder | `orchestration.escalation.tierOrder` deep-equals `["lite","code","smart"]` | parsed config.json |
| 3 | edge | config-still-valid-json-after-escalation | `JSON.parse(config.json)` does not throw | raw file bytes |
| 4 | unit | claudemd-documents-tiers | `CLAUDE.md` text contains "3-Tier Model Routing" and all of `unic-lite`, `unic-code`, `unic-smart` | raw CLAUDE.md text |
| 5 | regression | config-tiers-still-pass | TASK-001 assertions still hold (re-run `config-tiers.test.mjs`) | parsed config.json |

## Test Files

- `tests/handoff/cycle3/config-tiers.test.mjs` — APPEND tests 1-3 + 5 here (escalation assertions next to the TASK-001 tier assertions; same file, safe because TASK-002 runs after TASK-001).
- `tests/handoff/cycle3/claudemd-tiers.test.mjs` — NEW file, test 4. Reads `CLAUDE.md`, asserts the section + three tier names present, prints `claudemd-tiers OK`.

## Verification Commands

```bash
node tests/handoff/cycle3/config-tiers.test.mjs
node tests/handoff/cycle3/claudemd-tiers.test.mjs
node -e "JSON.parse(require('fs').readFileSync('.ukit/storage/config.json','utf8')); console.log('config JSON OK')"
```

## Acceptance Criteria

- [ ] `orchestration.escalation.debugLoopThreshold === 2`, `enabled === true`, `tierOrder === ["lite","code","smart"]`.
- [ ] config.json still valid JSON; TASK-001 additions intact.
- [ ] `CLAUDE.md` has "3-Tier Model Routing" section naming all three tier names + escalation rule + internal-orchestration caveat.
- [ ] Both test files exit 0.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (must be done first — both edit `.ukit/storage/config.json` and the same test file)

---

## Discussion

### 2026-06-18 · planner · Claude (opus)
This ships only the escalation KNOB + documented rule. Live session-level repeated-debug counting is
out of scope (follow-up cycle) — see PLAN §2 out-of-scope. Sequenced after TASK-001 strictly because
of the shared `config.json` + shared test file (same-wave-same-file constraint).

---

(chưa có comment)

---

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-4-6
EXECUTOR_SUBAGENT: feature-implementer
Verification Output:
```
$ node tests/handoff/cycle3/config-tiers.test.mjs
config-tiers OK
EXIT:0

$ node tests/handoff/cycle3/claudemd-tiers.test.mjs
claudemd-tiers OK
EXIT:0

$ node -e "JSON.parse(require('fs').readFileSync('.ukit/storage/config.json','utf8')); console.log('config JSON OK')"
config JSON OK
EXIT:0
```
Status: PASS
Note: none

---

## Reviewer Verdict
VERDICT: approved
REVIEWER_MODEL: claude-opus-4-8
EXECUTOR_MODEL: claude-sonnet-4-6
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: none
  minor: none
NEXT_STATUS_FOR_INDEX: approved
NOTES: escalation block exact (enabled=true, debugLoopThreshold=2, tierOrder=[lite,code,smart]). "3-Tier Model Routing" section present and byte-identical in root CLAUDE.md:139 and templates/CLAUDE.md:139, includes all three tier names + escalation rule + internal-orchestration caveat. config-tiers + claudemd-tiers tests re-run PASS.
