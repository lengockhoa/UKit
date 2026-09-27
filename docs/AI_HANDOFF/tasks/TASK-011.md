# TASK-011 — Integration matrix (playbook × engine × runtime edge)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-012, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Produce the playbook × engine × runtime-edge integration matrix with fixed columns and the
honest status enum (`PROVEN LIVE | SOURCE ONLY | CONFIG ONLY | SHADOW | UNSUPPORTED |
INCONCLUSIVE`), where every `TO BUILD` cell carries a `BL-` task ID — plus a file-level change
map (existing files to modify / new files / deletable files) with real verified paths.

## Target Files

- `docs/pstack/c82/INTEGRATION_MATRIX.md` (new) — the matrix deliverable.
- Read-only inputs: `docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md` (runtime wiring path,
  verification map), `docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md` (playbook IDs + source paths),
  `docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md` (draft `id:`/`lanes:` values),
  `docs/pstack/c82/UKIT_PLAYBOOK_TASKS.md` (`BL-` IDs for TO BUILD cells),
  `docs/pstack/c82/GROUND_TRUTH_AUDIT.md` (audited real paths).

## Progress

<!-- append milestone entries per RULES.md -->

## Test Cases (REQUIRED — TDD)

Doc/research deliverable — no code-under-test; tests are doc-contract checks run via Verification Commands.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | doc-contract | deliverable exists; `## Matrix` + `## File Change Map` sections; fixed column header present | `test -f` + `grep -q` for both sections + header containing `playbook_id` and `installed path` and `status` | TASK-004/005/009/010 outputs on disk |
| 2 | doc-contract-edge | status enum used exactly | `grep -cE 'PROVEN LIVE\|SOURCE ONLY\|CONFIG ONLY\|SHADOW\|UNSUPPORTED\|INCONCLUSIVE'` ≥ 15 AND no row uses a status outside the enum | doc written |
| 3 | doc-anti-pattern | TO BUILD cells resolvable | every `TO BUILD` cell cites a `BL-` ID defined in UKIT_PLAYBOOK_TASKS.md — `grep -o 'BL-[0-9]*'` in matrix ⊆ IDs in backlog | doc written |
| 4 | doc-contract-edge | file change map real | every path in `## File Change Map` exists on disk OR is marked `(new)` — spot-check ≥5 paths with `test -e`/`test -d` | doc written |
| 5 | doc-contract-edge | honest engine coverage | each playbook row has ≥1 cell per engine or an `UNSUPPORTED`/`INCONCLUSIVE` status — no engine column left blank | doc written |

## Test Files

- `N/A — doc/research deliverable; verified by §Verification Commands + yarn test:release-core floor (RULES test-selection step 3). Repo has no lint/typecheck script.`

## Verification Commands

```bash
test -f docs/pstack/c82/INTEGRATION_MATRIX.md
grep -q '## Matrix' docs/pstack/c82/INTEGRATION_MATRIX.md && grep -q '## File Change Map' docs/pstack/c82/INTEGRATION_MATRIX.md
grep -q 'playbook_id' docs/pstack/c82/INTEGRATION_MATRIX.md && grep -q 'installed path' docs/pstack/c82/INTEGRATION_MATRIX.md
grep -cE 'PROVEN LIVE|SOURCE ONLY|CONFIG ONLY|SHADOW|UNSUPPORTED|INCONCLUSIVE' docs/pstack/c82/INTEGRATION_MATRIX.md   # >= 15
grep -c 'BL-' docs/pstack/c82/INTEGRATION_MATRIX.md                                                                 # >= 1
yarn test:release-core
```

## Acceptance Criteria

- [ ] All §Test Cases doc-contract checks PASS.
- [ ] Matrix uses the fixed 12-column list verbatim; every row carries a status from the 6-value
      enum; every `TO BUILD` cell cites a resolvable `BL-` ID.
- [ ] `## File Change Map` separates existing-to-modify / new / deletable files; all paths real or
      marked `(new)`.
- [ ] No engine capability claimed `PROVEN LIVE` without a runtime trace/evidence cell filled —
      honest parity, never implied.
- [ ] No file outside `docs/pstack/c82/` + `docs/AI_HANDOFF/` modified.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-004
- TASK-005
- TASK-009
- TASK-010

## Interfaces

- Consumes: `docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md` `## Runtime Wiring` + `##
  Verification Map`; census playbook IDs + source paths; drafts `id:`/`lanes:`; backlog `BL-` IDs;
  audit `## Module Status` real paths.
- Produces: `docs/pstack/c82/INTEGRATION_MATRIX.md` — status cells consumed by TASK-007 (phase
  GO/NO-GO targets move cells toward `PROVEN LIVE`) and TASK-008 (report summary).

---

## Discussion

### 2026-09-27 · planner · devin/swe-2
This matrix is the brief's "is it actually used?" proof surface: a playbook counts as supported on
an engine only when the row shows a real route key + caller + trace, not when a file merely
exists. `SHADOW` = wired but not executed in production; `CONFIG ONLY` = a flag/manifest entry
with no code path; `INCONCLUSIVE` is a valid, honest cell value — use it rather than guessing.
