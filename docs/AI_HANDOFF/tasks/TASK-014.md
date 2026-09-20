# TASK-014 — C35 audit row + CHANGELOG + WORKLOG

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §6
- Spec references: `docs/AI_HANDOFF/SPEC.md` FR-010, §3, §4
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Record the unattended-mode cycle in the docs of record: a C35 row in
`docs/AI_REPORT/AI_FREEZE_AUDIT.md` documenting the C34→C35 reversal and
residual surfaces, plus CHANGELOG and WORKLOG entries for the feature.

## Target Files

- `docs/AI_REPORT/AI_FREEZE_AUDIT.md` — new C35 row(s)
- `CHANGELOG.md` — feature entry under the version TASK-015 will ship
- `docs/WORKLOG.md` — cycle entry (repo convention)

## Progress

<!-- executor appends milestone entries here per the fixed format -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | audit doc contains a `C35`/`TASK-0` citation row whose verdict uses an ALLOWED label | GREEN after | audit doc |
| 2 | edge — required content | C35 row Notes mention ALL of: the superseded C34 omission decision, eval residual risk ("dangerously autonomous, user-chosen" + roadmap eval-sandbox note), the deferred opencode `bash."*":"ask"` flip | GREEN after | audit doc |
| 3 | regression | `tests/consistency/c33FreezeAudit.test.js` stays green under the widened `/TASK-\d+/` citation regex | PASS | existing suite |

## Test Files

- N/A — doc-only task; the consistency suite IS the executable check
  (justification: no new test file needed per RULES.md — `N/A` allowed
  with reason; case list documents what the consistency test enforces).

## Verification Commands

```bash
yarn test tests/consistency/c33FreezeAudit.test.js
yarn docs:render:check
```

## Acceptance Criteria

- [ ] Audit C35 row(s) record: approval surface fixed (`fixed`, citing
  TASK-008/009), migration shipped (`fixed`, citing TASK-010), doctor
  checks (`fixed`, citing TASK-011), completion loop (`fixed`, citing
  TASK-012), canonical-path check (`fixed`, citing TASK-013), eval
  residual risk with "dangerously autonomous, user-chosen" wording +
  roadmap eval-sandbox note, opencode `ask` deferral
  (`needs_breakdown`-style follow-up row — same posture as C34).
- [ ] Stale rows corrected if any now-contradicted claims remain
  (e.g. any row still claiming the template omits approvalMode).
- [ ] CHANGELOG entry lists the feature surface; WORKLOG has a C35 entry.
- [ ] Consistency test green; docs:render:check green.
- [ ] Reviewer verdict approved / approved_minor.

## Dependencies

- TASK-008, TASK-009, TASK-010, TASK-011, TASK-012, TASK-013 (audit cites
  their landed file state + task ids as evidence)

## Interfaces

- Consumes: landed file state from all implementation tasks (evidence
  only); detection string `## Unattended Completion Loop` (TASK-012).
- Produces: `docs/AI_REPORT/AI_FREEZE_AUDIT.md` C35 row set consumed by
  `tests/consistency/c33FreezeAudit.test.js` (citation regex `/TASK-\d+/`).

---

## Discussion

### 2026-09-20 · planner · unic-smart

@executor — keep verdict labels inside the four ALLOWED values the
consistency test enforces (check `tests/consistency/c33FreezeAudit.test.js`
for the exact set before writing). The reversal wording matters: the row
must say the C34 omission was *correct for its premise* (user-choice-wins)
and is superseded because unattended is now a *declared product mode* —
not "C34 was wrong".

---
