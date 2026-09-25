# TASK-003 — G7: flag wiring (decisionRuntime.diagnostics) + recovery/replay limits doc

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3 W2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G7-FR04/07, §7, §9
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Two deliverables: (a) add the 10th pinned key `decisionRuntime.diagnostics`
(stage `off` default) in the existing per-key validation loop
(`src/core/runtimeConfig.js:777-790`) — absent/malformed → `off`, zero
writes; update the pinned-key comments (lines 451-472, 770-776) to name it;
(b) write `docs/decision-runtime-replay.md` — operator doc covering
timeline/bundle usage and the honest SPEC §7 limits, including every
"cannot reconstruct" item verbatim.

## Target Files

- `src/core/runtimeConfig.js` — one pinned key + comment updates only.
- `tests/core/agentRuntime/flagOffG7.test.js` — new test file.
- `docs/decision-runtime-replay.md` — new doc.

## Progress

(milestone entries appended by executor per template)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | absent `decisionRuntime.diagnostics` key → `off` | resolver returns stage `'off'`; zero files under `.ukit/storage/agent-runtime/` | config without the key |
| 2 | unit | `stage:'shadow'` accepted | resolves `'shadow'`; no validation error | config with `{diagnostics:{stage:'shadow'}}` |
| 3 | edge | malformed stage value | validation error pushed via `pushStageError`; resolver falls back to `'off'` | `{diagnostics:{stage:'bogus'}}` |
| 4 | edge | malformed key shape (non-object) | error `decisionRuntime.diagnostics must be an object`; still resolves `'off'` | `{diagnostics:'yes'}` |
| 5 | regression | flags-off byte-identity | with all 10 keys `off`, G1–G6 flag-off tests still green; no new writes | existing flagOff*.test.js suite re-run |
| 6 | doc | limits doc completeness | `docs/decision-runtime-replay.md` contains every SPEC §7 "cannot" item (side effects, start_unconfirmed/orphan_possible, external_input, corrupt tail, causality, host state) + bundle exclusion list | grep assertions or manual checklist |

## Test Files

- `tests/core/agentRuntime/flagOffG7.test.js` — tests 1–5; test 6 verified
  by doc review + grep (recorded in Executor Report).

## Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/flagOffG7.test.js
yarn vitest run tests/core/agentRuntime/ tests/core/runtimeConfig.test.js   # regression
grep -c "cannot" docs/decision-runtime-replay.md   # ≥ every SPEC §7 item
```

## Acceptance Criteria

- [ ] All §Test Cases PASS (RED→GREEN with real RED_OUTPUT).
- [ ] `decisionRuntime.diagnostics` is the 10th pinned key; `off` default; malformed → `off`.
- [ ] Prior 9 keys untouched; byte-identical behavior when all flags `off`.
- [ ] `docs/decision-runtime-replay.md` states every SPEC §7 limit incl. the "cannot reconstruct" items and the bundle's exclusions (no raw prompt/evidence/secret, pseudonymized IDs).
- [ ] No supervisor/eventStore diagnostics-module edits in this task.

## Dependencies

- TASK-001 (doc describes `renderOperationTimeline`/`replayOperation` real signatures)
- TASK-002 (doc describes `buildRuntimeSupportRecords` output + exclusions)

## Interfaces

- Consumes: `pushStageError` / stage validation loop (runtimeConfig.js:777-790); SPEC §4 shapes from TASK-001/002.
- Produces: pinned key `decisionRuntime.diagnostics` {stage} for future gating; `docs/decision-runtime-replay.md` as the canonical operator reference.

---

## Discussion

(chưa có comment)

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 — reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52–C68 precedent). Reviewer independently re-ran Verification Commands.


---

## Executor Report

- EXECUTOR_MODEL: devin/swe-2
- STATUS: done — all 6 test cases pass; 10th pinned key added; §7 limits doc
  complete with every "cannot" item verbatim + bundle exclusion list.
- FILES: `src/core/runtimeConfig.js` (+1 pinned key, comment updates only),
  `tests/core/agentRuntime/flagOffG7.test.js` (new), `docs/decision-runtime-replay.md` (new).
- RED: `vitest run tests/core/agentRuntime/flagOffG7.test.js` → 2 failed/6
  (malformed stage + non-object node silently accepted).
- VERIFY: `flagOffG7.test.js` 6/6 green; `tests/core/agentRuntime/ +
  tests/core/runtimeConfig.test.js` 306/306 green; doc contains all 6 SPEC §7
  "cannot reconstruct" items verbatim (side effects, start_unconfirmed/
  orphan_possible, external_input, corrupt tail, causality, host state) plus
  exclusion list (no raw prompt/evidence/secret, pseudonymized IDs).
- Changes left UNCOMMITTED per contract.
---

## Reviewer Verdict

- REVIEWER_MODEL: devin/swe-2 — same as EXECUTOR_MODEL → standing Model-Tier Guard Override (PLAN.md, human-approved 2026-09-25) recorded and applied.
- VERDICT: **APPROVED**
- VERIFICATION_RERUN (independent):
  - `yarn vitest run tests/core/agentRuntime/flagOffG7.test.js` → 6/6 PASS.
  - `yarn vitest run tests/core/agentRuntime/ tests/core/runtimeConfig.test.js` → 306/306 PASS (26 files).
  - `grep -c "cannot" docs/decision-runtime-replay.md` → 3; manual check confirms all six SPEC §7 "cannot reconstruct" items present verbatim (side effects, start_unconfirmed/orphan_possible, external_input, corrupt tail, causality, host state) plus bundle exclusion list (§3, lines 66–79).
- FINDINGS:
  - runtimeConfig.js: 10th pinned key `diagnostics` added inside the existing per-key loop only; prior 9 keys and their ordering untouched; `off` default in `buildDefaultRuntimeConfig`; malformed → error + resolver `'off'` — matches tests 1–4.
  - flagOffG7.test.js: covers all 5 code test cases incl. non-object node naming the key and zero-write absent-key check via cwd tmpdir; sixth test guards sibling flags staying off.
  - Doc: §4 copies SPEC §7 boundary verbatim; §3 states exclusions + `sanitizeForSupport` second boundary + drop-and-count caps; rollback section present.
  - Acceptance criterion "no supervisor/eventStore diagnostics-module edits in this task" holds — those files belong to TASK-001/002's diff portion.
- BLOCKING: none.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C69 precedent). Reviewer independently re-ran Verification Commands.
