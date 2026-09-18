# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done

Owner = tool đang giữ task: claude-code | kilo-code | codex | opencode | -
-->

Cycle: C22 · Target release: 2.6.4 · Base: main @ 2.6.3 · Spec: `docs/AI_HANDOFF/SPEC.md` · Register: `docs/AI_HANDOFF/BUGS-2.6.4.md` (created by TASK-064)

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-060 | Lane-A audit: hooks + staging + post-fix regression surface | high | M | done | claude-code | - | tasks/TASK-060.md |
| TASK-061 | Lane-B audit: runtime/index/storage growth + R1 surface | high | L | done | claude-code | - | tasks/TASK-061.md |
| TASK-062 | Lane-C audit: CLI + src core + scripts | high | M | done | claude-code | - | tasks/TASK-062.md |
| TASK-063 | Lane-D audit: wiring/manifest/RUN.md consumers + residual verify | high | M | done | claude-code | - | tasks/TASK-063.md |
| TASK-064 | Consolidate BUGS-2.6.4.md + ≥10 confirmed gate | high | M | done | claude-code | - | tasks/TASK-064.md |
| TASK-065 | Lane-A fixes (hooks/staging/announce + R2 residual) | high | L | done | claude-code | opus-review | tasks/TASK-065.md |
| TASK-066 | Lane-B fixes (runtime/storage + R1 residual) | high | L | done | claude-code | opus-review | tasks/TASK-066.md |
| TASK-067 | Lane-C fixes (CLI/core/scripts) | high | L | done | claude-code | opus-review | tasks/TASK-067.md |
| TASK-068 | Lane-D fixes (wiring/manifest/handoff-state) | high | M | done | - | opus-review | tasks/TASK-068.md |
| TASK-069 | Regression gate: suite + §8 sweep + parity + residual verify | high | M | done | claude-code | opus-review | tasks/TASK-069.md |
| TASK-070 | Docs sync + atomic 2.6.4 release (publish pre-approved) | high | M | done | claude-code | opus-review | tasks/TASK-070.md |

Waves: W1={060,061,062,063} → W2={064} → W3={065,066,067,068} → W4={069} → W5={070}
Carried-in fix-track: BUG-C21-R1 (→lane B), BUG-C21-R2 (→lane A) — already confirmed, numbered into BUGS-2.6.4.md by TASK-064.

Updated: 2026-09-18 (planner — fresh C22 cycle)
