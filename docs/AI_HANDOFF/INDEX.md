# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done

Owner = tool đang giữ task: claude-code | kilo-code | codex | opencode | -
-->

## Cycle 6 — vision gate false-positive deadlock (`unicMode` detection + router remedy)

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-007 | `unic-gateway` — scope `unicMode` to Claude Code's own endpoint (drop Codex/Kilo/OPENAI probes) | high | M | done | claude-code | claude-opus-5 | tasks/TASK-007.md |
| TASK-008 | `vision-router` — branch the remedy message on `unicMode` (fallback-model override) | high | M | done | claude-code | claude-opus-5 | tasks/TASK-008.md |

Dependencies:
- TASK-007 → none
- TASK-008 → TASK-007

Wave structure (inferred from Dependencies):
- Wave 1: TASK-007
- Wave 2: TASK-008

File ownership: 007 owns `unic-gateway.mjs` (+ mirror), `unic-gateway.test.mjs`, `CLAUDE.md`
(+ mirror). 008 owns `vision-router.sh` (+ mirror), `vision-hook.test.mjs`, `CHANGELOG.md`.
Disjoint sets, and sequential waves anyway. Task numbering continues from Cycle 5 (nothing archived,
cycle-5 files left intact).

## Cycle 5 — core install/uninstall pipeline correctness audit

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-001 | ensureGitignore — repair an unterminated UKit block instead of silently no-op'ing | high | M | done | - | claude-sonnet-5 | tasks/TASK-001.md |
| TASK-002 | Install summary — count denied skips against the action they cancelled (no negative counts) | high | M | done | - | claude-opus-5 | tasks/TASK-002.md |
| TASK-003 | runtimeConfig — derive default `version` from package.json (kills the 1.5.2 drift) | medium | S | done | - | claude-opus-5 | tasks/TASK-003.md |
| TASK-004 | runtimeConfig — `mergeObjects` refuses `__proto__`/`constructor`/`prototype` | medium | S | done | - | claude-opus-5 | tasks/TASK-004.md |
| TASK-005 | buildInstallPlan — missing template for a non-selected item must not abort the install | medium | M | done | - | claude-opus-5 | tasks/TASK-005.md |
| TASK-006 | uninstall — report out-of-scope tracked paths on real runs, not only `--dry-run` | low | S | done | - | claude-opus-5 | tasks/TASK-006.md |

Dependencies:
- TASK-001, TASK-002, TASK-003, TASK-005, TASK-006 → none
- TASK-004 → TASK-003

Wave structure (inferred from Dependencies):
- Wave 1: TASK-001, TASK-002, TASK-003, TASK-005, TASK-006 (parallel, disjoint source + test files)
- Wave 2: TASK-004 (sole owner of `src/core/runtimeConfig.js` after TASK-003 releases it)

File-ownership serialization: `src/core/runtimeConfig.js` is owned by TASK-003 in Wave 1, then by
TASK-004 in Wave 2 — never by two tasks in the same wave. Every other task owns a disjoint file set:
`ensureGitignore.js` (001), `applyPlan.js` + `runInstallPipeline.js` (002), `buildPlan.js` (005),
`uninstall.js` (006).

## Previous cycles

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-001..010 (C4) | `unic-vision` enforced image lane + UNIC 4-model orchestration (10 tasks) | high | — | done | claude-code | claude-opus-5 | archive/cycle-4/ |
| TASK-001 (C3) | Add modelTier to contracts + modelTiers resolver map (config) | high | M | done | claude-code | claude-opus-4-8 | — |
| TASK-002 (C3) | Add escalation config block + document 3-tier routing in CLAUDE.md | high | S | done | claude-code | claude-opus-4-8 | — |
| TASK-003 (C3) | Emit modelTier from route-task.mjs based on selected contract | high | M | done | claude-code | claude-opus-4-8 | — |
| TASK-001 (C2) | Tighten thresholds + cumulative session pressure (source) | high | M | done | claude-code | claude-opus-4-8 | — |
| TASK-002 (C2) | Mirror threshold logic into runtime hook (parity) | high | S | done | claude-code | claude-opus-4-8 | — |
| TASK-003 (C2) | Ship tightened compact defaults in config | high | S | done | claude-code | claude-opus-4-8 | — |
| TASK-004 (C2) | Bump version to 1.6.0 | medium | S | done | claude-code | claude-opus-4-8 | — |

Updated: 2026-08-08 (Cycle 6 re-reviewed by claude-opus-5 after a test-harness-only fix to `route-vision.test.mjs` [HOME override for hermeticity, no product code touched]: TASK-007 + TASK-008 now `approved_minor` → `done`. Remaining minors are non-blocking and carried forward: stale advisory string in `unic-gateway.mjs`, bare reason line in `vision-router.sh` fallback branch, and a pre-existing `packageArtifact.test.js` size-budget overage unrelated to this cycle. Cycle 5 closed — all 6 done.)
