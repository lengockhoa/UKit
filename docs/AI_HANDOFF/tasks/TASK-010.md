# TASK-010 — Install-time `Documents/UKit Support` provisioning

- Status: `ready`
- Size: `S`
- Wave: `5`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF2-FR10, §13
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`support/provision.js` resolves + creates `Documents/UKit Support` at
install: writes `README.md` stub (what the folder is, how to zip+send) and
a minimal `manifest.json` skeleton marked `provisioned:true` so the
projector knows it owns the dir. Wired into `runInstall` post-success;
degrades to an install WARNING — never a failure.

## Target Files

- `src/core/observability/support/provision.js` — NEW: `provisionSupportDir({homeDir?,env?,platform?,now?}) → {status:'created'|'exists'|'degraded',dir?,reason?}`; idempotent; never overwrites projector-owned files; symlink/foreign-file safe (same invariants as projector).
- `src/cli/commands/install.js` — call provision after successful install; print `[UKit] Support folder: <dir>` or `[UKit] Support folder: deferred (<reason>)` warning.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | fresh install path → dir + README + manifest skeleton | `{status:'created'}`; files parse | tmp homeDir |
| 2 | unit | second provision → `{status:'exists'}`; files untouched (mtime/bytes equal) | idempotent | prior provision |
| 3 | edge-permission | Documents unwritable | `{status:'degraded',reason:'documents_not_writable'}`; install continues | chmod-0 Documents |
| 4 | edge-missing | no Documents dir at all | degraded `documents_not_found`; NO fallback write elsewhere | homeDir w/o Documents |
| 5 | unit | install summary line shows created/deferred | output contract | stub install run |
| 6 | edge-foreign | existing `UKit Support` containing foreign file | exists-status; foreign file untouched | pre-seeded dir |
| 7 | edge-symlink | `UKit Support` is a symlink | degraded `blocked_symlink` typed reason; nothing followed | forged symlink |

## Test Files

- `tests/core/observability/provision.test.js` — NEW.
- `tests/cli/installCommand.test.js` — extend for summary line (existing file; check it covers install output).

## Verification Commands

```bash
npx vitest run tests/core/observability/provision.test.js tests/cli/installCommand.test.js tests/integration/installPipeline.test.js
npx vitest run tests/core/observability
```

## Acceptance Criteria

- [ ] All Test Cases PASS; install pipeline suite green.
- [ ] Provision runs once per install; idempotent across updates.
- [ ] `ukit uninstall` behavior unchanged (documented: leaves user folder).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none) — uses existing `resolveSupportDir` + projector invariants.

## Interfaces

- Consumes: `resolveSupportDir({homeDir?,env?,platform?})` (support/paths.js), `ioReason` (segments/internal.js).
- Produces: `provisionSupportDir(...)`; on-disk contract `manifest.json{provisioned:true,redaction_version,created_at}` — read by projector (existing) + doctor (TASK-016).

---

## Discussion

### 2026-09-26 · planner · devin/swe-2 (single-model host, override per PLAN.md)
Where exactly in runInstall: after mirror sync + config write succeed, before summary print — provision result joins the summary block. Uninstall: deliberately untouched (user data retention); executor documents this in the task's Executor Report, not in code.

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).
