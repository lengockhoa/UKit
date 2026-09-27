# TASK-006 — Codex no-hook enforcement fallback contract (BL-008)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` FR-006, §4 journey 4, §14 (enforcement marker source)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Write the honesty contract every Codex cell cites: on Codex (no hook surface), every
playbook-covered ask resolves to either a measured live path or an advisory fallback —
instruction to load the playbook file via `.codex/README.md`, `enforcement: advisory`
on outcome records (emitted by TASK-005), stale capability claims corrected, and
`ukit doctor` reporting the Codex surface truthfully. UKit never claims enforcement it
lacks; no CX cell may claim `PROVEN LIVE`.

## Target Files

- `manifests/engineConformance.yaml` + `manifests/hostCapabilities.yaml` — correct the stale
  `routeParity`/`shared-mirror` auto-route claim; record the advisory-fallback contract;
  fold in TASK-001 probe values.
- `template_project/.codex/README.md` (+ `.codex/` mirror) — advisory wording: natural
  prompts route via `route-task.mjs`; on a `playbookId`, read `~/.ukit/playbooks/<id>.md`;
  outcome records carry `enforcement: advisory`; honest ceiling statement.
- `src/cli/commands/doctor.js` — Codex check: hook-surface absence, `.codex/agents`
  symlink state, `subagents` capability (from manifest), advisory ceiling — statements,
  never assumptions.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | engineConformance holds no stale auto-route claim for Codex | `routeParity` codex row describes instruction-mediated path honestly (`degraded`/advisory wording), not `shared-mirror` live routing | manifest text |
| 2 | happy | doctor reports Codex surface | `node bin/ukit doctor` output names the advisory ceiling + probe-tested capabilities, no `PROVEN LIVE`-style claim | doctor fixture/output snapshot |
| 3 | edge (missing surface) | project without `.codex/` dir | doctor reports "codex surface not installed" cleanly, no crash | temp project fixture |
| 4 | edge (advisory marker) | outcome record produced under codex engine | `enforcement: advisory` (field from TASK-005); contract test asserts wording consistency between README + manifest | fixture record |

## Test Files

- `tests/consistency/engineConformance.test.js` — extend (case 1, 4 wording).
- `tests/consistency/hostCapabilityMatrix.test.js` — confirm TASK-001 cells read
  correctly (no new assertions beyond TASK-001's).
- `tests/cli/doctorCommand.test.js` / `tests/core/unattendedDoctor.test.js` /
  `tests/core/permissionDoctor.test.js` — extend the applicable one (cases 2-3).

## Verification Commands

```bash
yarn test tests/consistency/engineConformance.test.js tests/consistency/hostCapabilityMatrix.test.js tests/cli/doctorCommand.test.js tests/cli/hookChainDoctor.test.js tests/core/unattendedDoctor.test.js tests/core/permissionDoctor.test.js
node bin/ukit doctor | grep -i codex || true
node scripts/install/sync-installed-mirror.mjs --check
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] `routeParity: shared-mirror` stale claim corrected; CX cells consistent with
      TASK-001 evidence.
- [ ] `.codex/README.md` advisory wording covers playbook-load + `enforcement:
      advisory` + the honest ceiling.
- [ ] `ukit doctor` output shows the Codex check.
- [ ] No wording anywhere in touched files claims Codex hook enforcement.
- [ ] `sync-installed-mirror --check` clean.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (probe values to fold in), TASK-005 (`enforcement` field the contract cites)

## Interfaces

- Consumes: TASK-001 evidence doc `docs/pstack/c84/codex-capability-probe.md` +
  manifest cells; TASK-005 `OutcomeRecord.enforcement` values `enforced|advisory`.
- Produces: the advisory contract wording cited by MATRIX CX cells (`enforcement:
  advisory`, `SHADOW` ceiling); doctor check surface for future cycles.

---

## Discussion

### 2026-09-27 · planner · devin/swe-2
Deliberately does NOT touch `route-task.mjs` or `skill-router.sh` (owned by
TASK-004/007 waves). If Codex-path ledger records need an `enforcement` stamp beyond
TASK-005's emitters, prefer stamping inside `record-execution.mjs`/ledger layer
(TASK-005 files) — discuss in-thread before widening scope.

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).

---
