# TASK-003 — Durability contract doc + capability-honesty consistency test

- Status: `done`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G2-FR05/FR06, §5–§7
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Freeze the W2 durability contract as a written artifact backed by TASK-002's
real fault evidence, and enforce honesty mechanically: the doc may claim
only what fault tests prove, every capability cell it cites must exist
verbatim in `w0-df-capabilities.yaml`, and `unknown` cells stay `unknown`.

## Target Files

- `docs/AI_HANDOFF/inventory/w2-durability-contract.md` — NEW: lost-tail bound, cap/eviction semantics, quarantine semantics, gap visibility, explicit unknowns
- `tests/consistency/w2Durability.test.js` — NEW
- `docs/AI_HANDOFF/inventory/w0-df-capabilities.yaml` — read-only citation source; edit only to fix a discovered inaccuracy, never to upgrade a cell

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | durability contract doc exists and is well-formed | file present, carries lost-tail bound + cap + quarantine + coverage sections | `w2-durability-contract.md` after TASK-002 evidence lands |
| 2 | honesty | no zero-loss / overclaim language | doc contains no "zero loss", "no data loss", "durable" claims about sealed-integrity beyond what fault tests demonstrate; every claim line references a proven behavior | doc text scan |
| 3 | honesty | capability cells cited verbatim | every `cell:` cited in the doc exists in `w0-df-capabilities.yaml` with identical value; `unknown`/`unsupported` never rendered as `tested`/`observed` | parse yaml + doc citations |
| 4 | edge | unknowns carried | doc lists network-FS durability and installed-hook deadline as `unknown`; test fails if the doc upgrades them | doc + yaml cross-check |
| 5 | edge | fault-evidence traceability | each durability claim cites a faults.test.js case name that exists in the file | doc citations ∩ `faults.test.js` describe/it names |

## Test Files

- `tests/consistency/w2Durability.test.js` — cases 1–5

## Verification Commands

```bash
yarn vitest run tests/consistency/w2Durability.test.js
yarn vitest run tests/consistency/w0Inventory.test.js
yarn vitest run tests/core/observability/
```

Lint/typecheck: N/A (no project scripts).

## Acceptance Criteria

- [ ] All §Test Cases PASS; RED output for new test recorded in Executor Report.
- [ ] Contract doc states the lost-tail bound honestly (no per-event fsync → bounded tail loss), cap/eviction/quarantine semantics, and gap-visibility contract.
- [ ] All cited capability cells verbatim from yaml; unknown/unsupported preserved; zero overclaim language.
- [ ] No diff outside Target Files.
- [ ] Reviewer verdict APPROVED / APPROVED-WITH-MINOR.

## Dependencies

- TASK-002 — needs real fault evidence + case names before writing the contract (case 5 traceability)

## Interfaces

- Consumes: `tests/core/observability/faults.test.js` describe/it names (TASK-002); `w0-df-capabilities.yaml` cell vocabulary (`tested|observed|unsupported|unknown`); `w0-threat-model.md` residual-risk rows.
- Produces: `w2-durability-contract.md` — cited by W3+ waves and the W2 gate; `w2Durability.test.js` convention mirrors `w1Taxonomy.test.js`.

---

## Discussion

### 2026-09-25 · planner · devin/swe-2
Mirrors C71 TASK-003's pattern (taxonomy doc + honesty test). The doc is an
evidence-linked contract, not marketing: every durability assertion must
name the fault case that proves it. If TASK-002 finds a fault case that
cannot be made to pass within the cycle, the doc must record it as an
explicit gap — an honest gap is a valid gate outcome; a papered-over one is
not.

## Executor Report

EXECUTOR_MODEL: devin/swe-2
STATUS: DONE

Files: NEW `docs/AI_HANDOFF/inventory/w2-durability-contract.md`,
NEW `tests/consistency/w2Durability.test.js`. No diff outside Target Files
(`.ukit`/`node_modules` are untracked worktree symlinks, ignored).

RED (doc absent — 5/5 fail, ENOENT on contract):

```
 Test Files  1 failed (1)
      Tests  5 failed (5)
 ❯ tests/consistency/w2Durability.test.js:135:34  loadDoc ENOENT
```

GREEN: `yarn vitest run tests/consistency/w2Durability.test.js` → 5/5 pass.
`yarn vitest run tests/consistency/w0Inventory.test.js w1Taxonomy.test.js`
→ 15/15 pass. `tests/core/observability/` — two pre-existing/unrelated
failures, neither caused by this task: `rollout.test.js › npm pack/docs
parity` fails identically on clean main (`render-instructions --check`
reports DRIFT CLAUDE.md/AGENTS.md on main); `faults.test.js › case 4`
timed out under parallel suite load but passes standalone (328ms) and
passed on main's suite run — TASK-002 flake, not a TASK-003 regression.

Honesty mechanics: doc cites cells as `cell: <cap>.<engine> = <state>`
(verified verbatim vs yaml incl. codex `unsupported`); fault evidence as
`fault: <exact it() title>` (all 5 TASK-002 case names cited and exist);
explicit unknowns (network-FS, installed-hook deadline, usage/cache cells)
carried as `unknown`; overclaim vocabulary scan clean (zero-loss,
lossless, guaranteed-durable, crash-proof, cannot-lose banned).

## Reviewer Verdict

REVIEWER_MODEL: devin/swe-2 — Override: same model as executor (EXECUTOR_MODEL
devin/swe-2); proceeding per R3 same-model override policy.

VERDICT: APPROVED

Verification re-run:
- `yarn vitest run tests/consistency/w2Durability.test.js w0Inventory.test.js` → 12/12 pass.
- `yarn vitest run tests/core/observability/` → 375/377 pass; 2 failures
  match executor's report exactly and are not TASK-003 regressions:
  `rollout.test.js › docs parity` (pre-existing render-instructions DRIFT on
  main) and `faults.test.js › case 4` 30s timeout (TASK-002 flake —
  tracked by TASK-002 fix round, passes standalone).

Diff review (`git diff 71d4b45a`, TASK-003 portion): +254 lines, only the two
target files; `w0-df-capabilities.yaml` untouched (read-only respected).
- Doc cites all 5 `it()` titles verbatim from faults.test.js; each claim
  section carries its evidence line.
- 8 `cell:` citations verified verbatim vs yaml — incl. codex `unsupported`
  and the `tested`/`observed` split correctly scoped to local APFS.
- §6 carries network-FS, installed-hook deadline, usage/cache unknowns
  without upgrading any cell.
- Honesty test is machine-checked, not hardcoded: cell parse ∩ yaml,
  fault-name parse ∩ faults.test.js, overclaim regex scan, unknowns
  cross-check both directions (doc rows + yaml cells).

Minor (non-blocking): doc §5 says "codex has no hook surface" while also
citing `filesystem-guarantees.codex = observed` — internally consistent,
but W3 readers should note the codex evidence channel is file-only.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C72 precedent). Reviewer independently re-ran Verification Commands.
