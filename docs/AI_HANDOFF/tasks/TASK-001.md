# TASK-001 — Add modelTier to contracts + modelTiers resolver map (config)

- Status: `pending_review`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3

## Goal

Attach a `modelTier` (`lite`/`code`/`smart`) to each of the 7 orchestration contracts in
`.ukit/storage/config.json`, and add a sibling `orchestration.modelTiers` resolver map that maps each
tier to a Claude Code model id and a generic provider-agnostic name.

## Target Files

- `.ukit/storage/config.json` — add `"modelTier"` to each contract under `orchestration.contracts`; add `orchestration.modelTiers` object. Keep all existing keys/values intact and the file valid JSON. Do NOT touch `_help` text in this task (TASK-002 owns help/escalation edits).

Tier assignment (per PLAN §1):
- `tiny-fix` → `lite`
- `local-fix`, `local-build`, `shared-edit` → `code`
- `find-cause`, `map-impact`, `review-release` → `smart`

`orchestration.modelTiers`:
```json
"modelTiers": {
  "lite":  { "claudeModel": "claude-haiku-4-5",  "genericModel": "unic-lite" },
  "code":  { "claudeModel": "claude-sonnet-4-6", "genericModel": "unic-code" },
  "smart": { "claudeModel": "claude-opus-4-6",   "genericModel": "unic-smart" }
}
```

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | config-contracts-have-modelTier | Every key under `orchestration.contracts` has `modelTier` ∈ {lite,code,smart} | parsed config.json |
| 2 | unit | config-tier-assignment-correct | tiny-fix=lite; local-fix/local-build/shared-edit=code; find-cause/map-impact/review-release=smart | parsed config.json |
| 3 | unit | config-modelTiers-map-complete | `orchestration.modelTiers.{lite,code,smart}` each has non-empty `claudeModel` + `genericModel` | parsed config.json |
| 4 | edge | config-still-valid-json | `JSON.parse(config.json)` does not throw (no trailing comma / dup key) | raw file bytes |
| 5 | regression | config-reviewer-model-unchanged | `handoff.reviewer.model === "unic-smart"` after edit | parsed config.json |

## Test Files

- `tests/handoff/cycle3/config-tiers.test.mjs` — contains tests 1-5. Reads `.ukit/storage/config.json` via `fs.readFileSync`, `JSON.parse`, asserts with `node:assert/strict`, exits non-zero on any failure, prints `config-tiers OK` on success. (TASK-002 later appends escalation tests to the same file; TASK-002 depends on TASK-001 so there is no concurrent edit.)

## Verification Commands

```bash
node tests/handoff/cycle3/config-tiers.test.mjs
node -e "JSON.parse(require('fs').readFileSync('.ukit/storage/config.json','utf8')); console.log('config JSON OK')"
```

## Acceptance Criteria

- [ ] Tests 1-5 PASS (script exits 0, prints `config-tiers OK`).
- [ ] `config JSON OK` printed (file is valid JSON).
- [ ] All 7 contracts have correct `modelTier`.
- [ ] `orchestration.modelTiers` complete with both model names per tier.
- [ ] `handoff.reviewer.model` still `unic-smart`; no unrelated config keys changed.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

---

## Discussion

### 2026-06-18 · planner · Claude (opus)
modelTier lives ON the contract because the contract is already the single complexity classifier
(mirrored in config + route-task.mjs). This avoids a second routing axis. Tier→model-id resolution is
in `modelTiers` so retuning needs no code change. Reviewer model intentionally untouched.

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
Exit code: 0

$ node -e "JSON.parse(require('fs').readFileSync('.ukit/storage/config.json','utf8')); console.log('config JSON OK')"
config JSON OK
Exit code: 0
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
NOTES: config-tiers.test.mjs (5 assertions) re-run PASS; JSON valid. All 7 contract tiers, modelTiers map (claude-haiku-4-5/sonnet-4-6/opus-4-6 + unic-*), and handoff.reviewer.model=unic-smart match spec exactly. No unrelated keys touched.
