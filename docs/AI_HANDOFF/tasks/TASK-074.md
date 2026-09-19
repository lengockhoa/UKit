# TASK-074 — Lane-D audit: wiring/manifest/settings/omp config + RUN.md consumers + config drift

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1 seeds, §5 FR-001/FR-002/FR-004, §6 lane D, §10 edges
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit the wiring layer — settings.json registration/timeout tables, manifest coverage, omp `config.yml` chain budgets, `.ukit/storage/config.json` defaults drift, and every RUN.md `Phase:`/cursor consumer — for hang/idle/silent-block defects. Includes: registered-timeout vs internal-deadline budget re-verification on 2.6.4 (C22-22/23/24 changed three timeouts — any NEW block added since could re-break margin), `stopGateMaxCrashStreaks` config-key parity (template vs installed vs docs), `chainExecTimeoutMs`/`ceiling` consumers after the C22-25 re-baseline, LD-05 env-keys re-trial, duplicate-registration double-decision checks, and handoff state files (RUN.md cursor consumers — any 5th consumer). Produces `docs/AI_HANDOFF/audit/lane-d-wiring.md`. Read-only against shipped source.

## Target Files

- `docs/AI_HANDOFF/audit/lane-d-wiring.md` — the ONLY file this task writes.
- Throwaway repro/scratch scripts go under `/tmp` ONLY — never a repo path (no `tests/fixtures/`); `git status` must show only the audit file.
- Audit surface (read-only): `.claude/settings*.json`, `templates/.claude/settings*.json`, `templates/.omp/config.yml`, `.omp/config.yml`, `manifests/**`, `docs/AI_HANDOFF/RUN.md` + every consumer of its `Phase:` field (grep across hooks/runtime/index), `.ukit/storage/config.json` (SHARED-READ with lanes A, B, E).

## Progress

## Test Cases (REQUIRED — evidence procedures, not TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | every SPEC §1 lane-D seed resolved | confirmed-with-evidence or cleared-with-proof — incl. LD-05 env-keys re-trial, `stopGateMaxCrashStreaks` parity, `chainExecTimeoutMs` consumers, RUN.md 5th-consumer check | seed list in SPEC §1 |
| 2 | edge (budget) | every registered hook: timeout > stage + Σ sequential block deadlines + margin | arithmetic per hook on BOTH settings files; post-C22-22/23/24 values re-verified (auto-allow 15s, skill-router 20s, stale-spec 11s); any NEW hook/block re-breaking margin is a bug | settings + deadline grep |
| 3 | edge (chain-budget) | omp chain ceiling consistent with child budget on all consumers | `chainExecTimeoutMs`/`ceiling` consumers all re-baselined to child 12000/ceiling 52000 OR a stale literal is a confirmed bug | config + consumer grep |
| 4 | edge (proof) | no unproven confirmation; no `.bak`-sourced evidence | every `confirmed` row carries repro output OR file:line + mechanism from a SHIPPED file; greps exclude `**/.ukit/backups/**`, `**/*.bak` | register rows |
| 5 | regression (scope) | C22 wiring fixes not re-flagged without new evidence | C22-22/23/24 timeouts, C22-25 chain budget, C22-05 config key — flag only regressions tripped over | archive/cycle-22/BUGS-2.6.4.md |

## Test Files

- `docs/AI_HANDOFF/audit/lane-d-wiring.md` — rows follow SPEC §7 entry shape minus fix fields.

## Verification Commands

```bash
git status --porcelain                     # only the audit file appears
node -e "JSON.parse(require('fs').readFileSync('.claude/settings.json','utf8'))"   # settings parse
node -e "JSON.parse(require('fs').readFileSync('.ukit/storage/config.json','utf8'))"  # config parse
grep -rn "Phase:" .claude/hooks/*.sh .claude/ukit/runtime/*.mjs .claude/ukit/index/*.mjs src/ --include='*.sh' --include='*.mjs' --include='*.js' | grep -v "\.bak"   # RUN.md consumer census
grep -rn "stopGateMaxCrashStreaks\|chainExecTimeoutMs\|UKIT_HOOK_CHILD_BUDGET\|ceiling" .claude/ .omp/ templates/ src/ --include='*.json' --include='*.yml' --include='*.mjs' --include='*.js' --include='*.sh' | grep -v "\.bak\|tests/"   # budget-key census
```

## Acceptance Criteria

- [ ] Every lane-D seed in SPEC §1 has a verdict with evidence; registered-vs-internal budget arithmetic complete for all hooks; chain-budget consumers re-verified.
- [ ] RUN.md `Phase:` consumer census complete (any consumer beyond the known 4 is flagged).
- [ ] New findings beyond seeds recorded with the same evidence bar.
- [ ] No shipped source modified (`git status` shows only the audit file); no `.bak` evidence.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: SPEC §1 seeds, §6 lane map, §7 row shape, archive/cycle-22/BUGS-2.6.4.md.
- Produces: `docs/AI_HANDOFF/audit/lane-d-wiring.md` — consumed by TASK-076 merge.

---

## Discussion

(chưa có comment)

---

## Executor Report

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: swe-2-medium
- EXECUTOR_SUBAGENT: feature-implementer
- Status: PASS
- Note: 12 rows audited — 0 confirmed bugs, 9 cleared (LD-05 install-ownership boundary, LD-06 omp streak-breaker parity verified at ukit-bridge.js:827-905, stopGateMaxCrashStreaks=3 template/installed/docs, chainExecTimeoutMs single-source 12000/52000, RUN.md Phase census = exactly 4 consumers, all registered timeouts > internal budgets post-C22-22/23/24, no duplicate-matcher registrations, no config defaults drift, manifest coverage complete), 2 informational. No C22 wiring fix regressed. Audit: docs/AI_HANDOFF/audit/lane-d-wiring.md.
