# TASK-063 — Lane-D audit: wiring/manifest/settings + RUN.md consumers + residual verification

- Status: `done`
- Size: `M`
- Owner: `claude-code`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1 seeds, §5 FR-001/FR-002/FR-004, §6 lane D, §10 edges
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit wiring/state machinery — settings registration vs shipped hooks + internal budget parity (C21-05 re-verify), manifest completeness (C21-14 re-verify), omp config parity, `docs/AI_HANDOFF/RUN.md` `Phase:` consumers (C21-15 fixed 4 consumers — enumerate ALL current readers and verify none treat a terminal phase as live), and `.ukit/storage/config.json` defaults drift (C21-17 re-verify). Also re-verifies R1/R2 presence from the wiring side (settings registration of `handoff-resume.sh` + `context-hardcap-gate.sh` deadline values). Produces `docs/AI_HANDOFF/audit/lane-d-wiring.md`. Read-only against shipped source.

## Target Files

- `docs/AI_HANDOFF/audit/lane-d-wiring.md` — the ONLY file this task writes.
- Audit surface (read-only): `.claude/settings*.json`, `templates/.claude/settings*.json`, `templates/.omp/config.yml`, `.omp/config.yml`, `manifests/**`, `docs/AI_HANDOFF/**` (RUN.md cursor semantics + every `Phase:` reader across `.claude/hooks/**`, `.claude/ukit/**` — SHARED-READ with lanes A+B), `.ukit/storage/config.json`, `compact-threshold.mjs` caller enumeration for R1 (SHARED-READ with lane B).

## Progress

## Test Cases (REQUIRED — evidence procedures, not TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | registration↔shipped parity + budget parity verified | every shipped hook registered OR documented-unwired; every registered timeout ≥ internal staging+node budget; every manifest item resolves | `diff` of settings hook lists vs `ls .claude/hooks/*.sh`; per-hook budget math |
| 2 | edge (enumeration) | every `Phase:`/RUN.md consumer counted | consumer list with file:line; each terminal-phase (`done`/`blocked`) path verified terminal (C21-15) or `confirmed` bug | `grep -rn "Phase:" .claude/ docs/` enumeration |
| 3 | edge (proof) | no unproven confirmation | every `confirmed` row carries repro output OR file:line + mechanism from a SHIPPED file (exclude `**/*.bak`, `.claude/ukit/.ukit/backups/**`) | register rows |
| 4 | regression (scope) | C21-14/15/16/17 verified-clean | manifest `task-budget-validator.mjs` resolves; `Phase:blocked` terminal in all consumers; `verification-guard.sh` registration verdict matches its documented intent; `subagents.decisionPolicy.decisions` includes `codex-context-budget` — all marked `verified-clean`, not counted | live files vs archive/cycle-21 register |

## Test Files

- `docs/AI_HANDOFF/audit/lane-d-wiring.md` — rows follow SPEC §7 entry shape minus fix fields.

## Verification Commands

```bash
git status --porcelain                          # only the audit file appears
diff <(grep -o 'hooks/[a-z-]*\.sh' .claude/settings.json | sort -u) <(ls .claude/hooks/*.sh | sed 's|.*/|hooks/|')
grep -rn "Phase:" .claude/hooks/*.sh .claude/ukit/**/*.mjs | grep -v '\.bak'   # RUN.md consumer census
```

## Acceptance Criteria

- [ ] Registration parity + per-hook timeout-vs-internal-budget table produced (C21-05 hold verified or NEW drift confirmed).
- [ ] Complete `Phase:` consumer list with terminal-state verdicts.
- [ ] R1 caller list: every `buildCompactThresholds`/`resolveCompactCapacity`/`readContextCapacityRecord` importer enumerated with file:line (SHARED deliverable with lane B — used by TASK-066 fix).
- [ ] C21-14/15/16/17 marked `verified-clean` with evidence OR new-drift `confirmed`.
- [ ] No shipped source modified; no `.bak` evidence in any row.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: SPEC §1 seeds, §6 lane map, archive/cycle-21/BUGS-2.6.2.md (C21-05/14/15/16/17 fixed list + SUS-07), `compact-threshold.mjs` exported signatures.
- Produces: `docs/AI_HANDOFF/audit/lane-d-wiring.md` — consumed by TASK-064 merge; R1 caller census consumed by TASK-066.

---

## Discussion

(chưa có comment)

---
