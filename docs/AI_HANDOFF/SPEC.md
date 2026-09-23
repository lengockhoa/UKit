# SPEC — C51: DOC-201..206 shipped-state verification + stale queue cleanup

<!--
Cycle C51 spec. The Phase 0 sweep queued DOC-201..206 from a stale STATUS.md
line; git history + HISTORY.md row 028 show all six shipped in cycle-28.
This spec therefore covers (a) fresh acceptance-evidence verification of the
six shipped items and (b) removal of the stale queue pointer so the next
Phase 0 sweep does not re-queue shipped work.
-->

## 1. Problem and context

`docs/STATUS.md` line ~92 (inside the historical C25 close-out entry) still
reads `Next queued: DOC-201..206 (P2)`. The C51 Phase 0 sweep read that line
and queued the six items. However `docs/AI_HANDOFF/HISTORY.md` row 028 records
"Docs quality P2 (DOC-201..206) … 6 tasks done … shipped", and git log shows
the C28/C29 commits landing every deliverable:

- DOC-201 — `CONTEXT_LAYER_DOCS` + `deriveContextDocs` in
  `.claude/ukit/index/route-task.mjs` (canonical copy in
  `src/index/taskRouting.js`), declared in `manifests/documentation.yaml`
  `context_layers`; covered by `tests/index/taskRouting.test.js` and
  `tests/consistency/docRegistry.test.js`.
- DOC-202 — `docs/HOST_CAPABILITY_MATRIX.md` with tested/observed/unknown
  evidence states; locked by `tests/consistency/hostCapabilityMatrix.test.js`.
- DOC-203 — `src/core/docContracts.js` `runDocContractChecks` (links,
  stale-version, render-vars, commands, budgets, registry, templates,
  dead-docs, archive-suggestions); `tests/consistency/docContracts.test.js`.
- DOC-204 — `ukit doctor --docs` flag in `src/cli/commands/doctor.js` and
  `tests/consistency/docContracts.test.js` wired into
  `scripts/release/verify-release.mjs` (line ~51). No new user command.
- DOC-205 — bug docs consolidated: `docs/BUGFIX.md`, `BUG_TEMPLATE.md`,
  `BUG_METRICS.md` are 3-line stubs; `BUG_INDEX.md` (124 lines) retained as
  the index-consumed surface; `scripts/bug/triage.mjs` + BMK-03 fixture.
- DOC-206 — `template_project/docs/PROMPT_CACHING.md` split to a 127-line
  invariant reference; full research stays in `docs/PROMPT_CACHING.md`
  (190 lines); CTX rule IDs locked by `tests/consistency/instructionRules.test.js`.

This is the same stale-queue defect C50 fixed for DOC-101..107 (C50 TASK-005).
The remaining real work is: prove the six acceptance criteria still pass on
current HEAD, and correct the pointer so the sweep stops re-queuing them.

## 2. Goals

- Fresh PASS evidence on current HEAD for every DOC-201..206 acceptance
  criterion named in `docs/DOCUMENTATION_IMPROVEMENT_ROADMAP.md` §9 P2 table.
- `docs/STATUS.md` no longer claims DOC-201..206 are queued; the pointer
  reflects the real next queued work (or "none").
- `docs/DOCUMENTATION_IMPROVEMENT_ROADMAP.md` §9 P2/P3 rows annotated with
  shipped status so the roadmap itself stops being a re-queue source.

## 3. Non-goals

- No re-implementation of any DOC-201..206 deliverable.
- No new user-facing command, no new runtime feature, no version bump, no
  npm publish (docs/metadata-only cycle).
- No changes to `manifests/documentation.yaml`, `src/core/docContracts.js`,
  `route-task.mjs`, or any shipped behavior — verification only.
- No edit to `docs/AI_HANDOFF/HISTORY.md` row 028 (it is already correct).

## 4. User journeys

- Maintainer runs the verification commands → every check exits 0 → evidence
  is recorded in the task Executor Report.
- Next handoff-fullstack Phase 0 sweep reads STATUS.md → sees no stale
  DOC-201..206 queue → does not spawn a redundant cycle.
- Unhappy path: a verification command fails → the task does NOT silently
  pass; executor records the failure and the item is re-opened as a real
  bug instead of being marked verified.

## 5. Functional requirements

- FR-001: Re-run the acceptance evidence for DOC-201..206 on current HEAD.
  - Given: clean `main` checkout at current HEAD.
  - When: the §11 commands run.
  - Then: every command exits 0; output is pasted into the Executor Report.
  - Error cases: any non-zero exit → task reports the failing check verbatim
    and does not claim verification.

- FR-002: Remove the stale queue pointer.
  - Given: `docs/STATUS.md` line ~92 `Next queued: DOC-201..206 (P2)`.
  - When: TASK-002 edits the file.
  - Then: the line states DOC-201..206 shipped (C28, HISTORY row 028) and
    names the real next queued work or `none`.
  - Error cases: none — single-line prose edit.

- FR-003: Annotate roadmap shipped status.
  - Given: `docs/DOCUMENTATION_IMPROVEMENT_ROADMAP.md` §9 P2/P3 tables list
    DOC-201..206 / DOC-301..305 with no status column.
  - When: TASK-002 edits the file.
  - Then: each shipped row is marked shipped (cycle + version) so the table
    is no longer a re-queue source.
  - Error cases: none — table annotation only; no row removal.

## 6. Fullstack scope

### Backend
N/A — no runtime code changes.

### Database / schema / migrations
N/A.

### API contract
N/A.

### Frontend UI and state
N/A.

### Integration
Verification only: `scripts/release/verify-release.mjs` already invokes
`tests/consistency/docContracts.test.js` (DOC-204 evidence); no wiring change.

### Security and permissions
N/A — docs/metadata only; no owner-file, secret, or permission surface touched.

### Performance
N/A.

### Observability / logging
Executor Report captures verbatim PASS output as the audit trail.

### Deployment and rollback
Single docs commit; rollback = revert. No release/publish this cycle.

## 7. Data model

N/A — no entities or schema.

## 8. API contract

N/A.

## 9. UI behavior

N/A.

## 10. Edge cases

- A verification command that fails on current HEAD → recorded as a real
  regression, not waived; the DOC item is treated as broken, not "verified".
- STATUS.md edit must not disturb the surrounding historical C25 entry —
  only the stale `Next queued` clause is corrected.
- Roadmap annotation must not delete backlog rows — shipped status is added,
  history is preserved.

## 11. Test matrix

| Area | Cases | Test file / command |
|------|-------|---------------------|
| DOC-201 route trace | context-layer docs selected + bounded | `yarn test tests/index/taskRouting.test.js` |
| DOC-201 registry decl | `context_layers` declared | `yarn test tests/consistency/docRegistry.test.js` |
| DOC-202 capability matrix | every capability tested/observed/unknown | `yarn test tests/consistency/hostCapabilityMatrix.test.js` |
| DOC-203 contract validator | links/versions/vars/commands/budgets | `yarn test tests/consistency/docContracts.test.js` |
| DOC-204 doctor+release | `--docs` flag + release wiring | `yarn doctor --docs` + `yarn test tests/core/releaseDocs.test.js` |
| DOC-205 bug-doc triage | index benchmark passes | `yarn test tests/consistency/bugDocs.test.js` + `yarn bug:triage --help` |
| DOC-206 caching split | concise shipped doc + CTX rules | `yarn test tests/consistency/instructionRules.test.js` |

## 12. Acceptance criteria

- [ ] Every §11 command exits 0 on current HEAD; output pasted in Executor Report.
- [ ] `grep -n "DOC-201..206" docs/STATUS.md` no longer shows a `Next queued` claim.
- [ ] Roadmap §9 P2/P3 rows carry a shipped marker.
- [ ] `git status` clean after the docs commit; no source file modified.

## 13. Migration / upgrade steps

N/A — no install/runtime change.

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| Re-implement DOC-201..206 or verify-and-close? | verify-and-close | HISTORY row 028 + git log + on-disk deliverables prove they shipped; re-implementing would duplicate shipped code. |
| Annotate roadmap or leave it? | annotate shipped status | the roadmap table is the re-queue source; marking rows shipped prevents a third stale-queue cycle. |
| Any new test file? | no | the shipped acceptance tests already exist and are the evidence; adding tests would be padding. |

## 15. Review checklist

- [x] Mọi FR testable (command + expected exit 0).
- [x] Layers covered or N/A with reason.
- [x] No vague instruction — every criterion is a command or grep.
- [x] Dependencies recorded (TASK-002 independent of TASK-001).
- [x] Phase 0 sweep folded in — the stale queue line IS the work.
