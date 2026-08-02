# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done

Owner = tool đang giữ task: claude-code | kilo-code | codex | opencode | -
-->

## Cycle 4 — `unic-vision` enforced image lane + UNIC orchestration

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-001 | Repair the Cycle-3 config gap: modelTiers (4 models) + escalation | high | M | done | claude-code | claude-opus-5 | tasks/TASK-001.md |
| TASK-002 | extract-image.mjs — materialise transcript images + mark pending | high | L | done | claude-code | claude-opus-5 | tasks/TASK-002.md |
| TASK-003 | unic-gateway.mjs — detect `unicjsc.com` across all four tools | high | M | done | claude-code | claude-opus-5 | tasks/TASK-003.md |
| TASK-004 | ukit-vision-analyst — the only lane allowed to interpret images | high | S | done | claude-code | claude-opus-5 | tasks/TASK-004.md |
| TASK-005 | Harden `tierOf()` in handoff-model-guard.sh against vision/unknown | medium | S | done | claude-code | claude-opus-5 | tasks/TASK-005.md |
| TASK-006 | vision-router.sh — detect images and arm the enforcement gate | high | M | done | claude-code | claude-opus-5 | tasks/TASK-006.md |
| TASK-007 | route-task.mjs — emit `visionLane` alongside `modelTier` | high | M | done | claude-code | claude-opus-5 | tasks/TASK-007.md |
| TASK-008 | vision-gate.sh — HARD BLOCK Edit/Write until analysis exists | high | L | done | claude-code | claude-opus-5 | tasks/TASK-008.md |
| TASK-009 | route-task.mjs — make the escalation signal actually escalate | medium | M | done | claude-code | claude-opus-5 | tasks/TASK-009.md |
| TASK-010 | Ship it — manifest entries, hook wiring, CLAUDE.md | high | M | done | claude-code | claude-opus-5 | tasks/TASK-010.md |

Dependencies:
- TASK-001, TASK-002, TASK-003, TASK-004, TASK-005 → none
- TASK-006 → TASK-002, TASK-003
- TASK-007 → TASK-001, TASK-003
- TASK-008 → TASK-002, TASK-003, TASK-004, TASK-006
- TASK-009 → TASK-001, TASK-007
- TASK-010 → TASK-002, TASK-003, TASK-004, TASK-006, TASK-008, TASK-009

Wave structure (inferred from Dependencies):
- Wave 1: TASK-001, TASK-002, TASK-003, TASK-004, TASK-005 (parallel, disjoint files)
- Wave 2: TASK-006, TASK-007 (parallel, disjoint files)
- Wave 3: TASK-008, TASK-009 (parallel, disjoint files)
- Wave 4: TASK-010 (sole owner of manifest + settings.json ×2 + CLAUDE.md ×2)

File-ownership serialization: `route-task.mjs` (×2 copies) is owned by TASK-007 in Wave 2, then by
TASK-009 in Wave 3 — never by two tasks in the same wave.

## Previous cycles

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-001 (C3) | Add modelTier to contracts + modelTiers resolver map (config) | high | M | done | claude-code | claude-opus-4-8 | — |
| TASK-002 (C3) | Add escalation config block + document 3-tier routing in CLAUDE.md | high | S | done | claude-code | claude-opus-4-8 | — |
| TASK-003 (C3) | Emit modelTier from route-task.mjs based on selected contract | high | M | done | claude-code | claude-opus-4-8 | — |
| TASK-001 (C2) | Tighten thresholds + cumulative session pressure (source) | high | M | done | claude-code | claude-opus-4-8 | — |
| TASK-002 (C2) | Mirror threshold logic into runtime hook (parity) | high | S | done | claude-code | claude-opus-4-8 | — |
| TASK-003 (C2) | Ship tightened compact defaults in config | high | S | done | claude-code | claude-opus-4-8 | — |
| TASK-004 (C2) | Bump version to 1.6.0 | medium | S | done | claude-code | claude-opus-4-8 | — |

Updated: 2026-08-02 (Cycle 4 closed: 10/10 done — TASK-006 + TASK-008 findings fixed in an orchestrator pass, re-verified)
