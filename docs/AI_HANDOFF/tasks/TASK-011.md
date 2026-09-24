# TASK-011 — Audit: shipped hooks (template_project/.claude/hooks)

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-002 (a,c,d), FR-003, FR-006; §6 row TASK-011
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit all 27 shipped hook files — `template_project/.claude/hooks/*` (23 `.sh`,
3 `.mjs`: block-dangerous, record-execution, sensitive-data-guard, plus
`session-start.md`) — for hangs, silent exit-0 error swallowing, injection/quoting
bugs, secret leakage, budget violations, `.sh`↔`.mjs` twin divergence, and stale
session-start content; fix real defects with regression tests.
Special attention: `skill-router.sh` (3.3k lines), `verification-guard.sh`,
`vision-router.sh`, `context-hardcap-gate.sh`, `context-window-guard.sh`,
`handoff-model-guard.sh`.

## Target Files

- `template_project/.claude/hooks/*` — audit scope (all file types incl. `.md`); edit only files with confirmed defects

## Progress

(planner note: append milestone entries per template contract)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `block-dangerous` (sh + mjs twins) blocks a dangerous command and allows a safe one — both twins agree | identical verdict from both implementations | `rm -rf /` vs `ls` payloads |
| 2 | edge (security) | `sensitive-data-guard` on a payload containing a token-shaped secret → redacts/blocks; secret never echoed to stdout/logs | no secret bytes in hook output | payload with `sk-...` value |
| 3 | edge (boundary/hang) | every `.sh` hook reads stdin with a bound (timeout or size cap) — a hook fed a stalled/oversized stdin exits within budget, never hangs | each hook terminates ≤ its documented budget | stalled-stdin fixture per hook |
| 4 | edge (malformed input) | hooks receiving malformed JSON on stdin → salvage/degrade path (documented advisory or pass-through), never crash with unhandled parse error | defined non-crash behavior | `stdin = '{broken'` per JSON-reading hook |
| 5 | edge (stale state) | `session-start.md` + hook docs reference only existing files/commands — no dead paths in shipped hook content | zero dangling references | reference walk over hook `.md`/comments |
| 6 | regression | one test per defect fixed during audit | RED on pre-fix code, GREEN after | per-defect repro |

## Test Files

- `tests/audit/templateHooks.test.js` — new file for cases 1–6.
- Existing coverage (subset exercised): `tests/hooks/{blockDangerous,blockDangerousModule,sensitiveDataGuard,sensitiveDataGuardModule,contextHardcapGate,contextWindowGuard,completionGateWrapper,handoffResumeHook,skillRouterHook,taskWatchdog,protectFiles,projectImportantHook,sessionEpisode,stopCoordinator,hookInputBounds}.test.js`.

## Verification Commands

```bash
yarn vitest run tests/audit/templateHooks.test.js tests/hooks/blockDangerous.test.js tests/hooks/blockDangerousModule.test.js tests/hooks/sensitiveDataGuard.test.js tests/hooks/sensitiveDataGuardModule.test.js tests/hooks/contextHardcapGate.test.js tests/hooks/contextWindowGuard.test.js tests/hooks/completionGateWrapper.test.js tests/hooks/handoffResumeHook.test.js tests/hooks/skillRouterHook.test.js tests/hooks/taskWatchdog.test.js tests/hooks/protectFiles.test.js tests/hooks/projectImportantHook.test.js tests/hooks/sessionEpisode.test.js tests/hooks/stopCoordinator.test.js tests/hooks/hookInputBounds.test.js
```

Lint/typecheck: none exists in `package.json` scripts (see PLAN §5); `bash -n` syntax
check on edited `.sh` files is part of the audit.

## Acceptance Criteria

- [ ] Every file in scope read; Executor Report lists per-file findings.
- [ ] Mọi test ở §Test Cases PASS (fresh run output pasted).
- [ ] Không regression ở suite liên quan (`tests/hooks/`).
- [ ] Each fixed defect has a RED→GREEN regression test.
- [ ] `.sh`↔`.mjs` twins stay behavior-identical after any fix (FR-006).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `.claude/ukit/runtime/*.mjs` helpers (TASK-012 owns those — read-only consumption here; a defect in a runtime helper goes to Discussion → @planner, not a cross-edit)
- Produces: hook stdin/stdout JSON contracts consumed by Claude Code/Codex/omp hook systems — field names and exit semantics must remain stable.

---

## Discussion

### 2026-09-24 · planner · omp/@slow (devin/swe-2)
Largest single file: `skill-router.sh` 3268 lines — audit in chunks, watch for
duplicated logic blocks that drifted. `protect-files.sh` had a duplicate BLOCKED echo
fixed in HEAD — check for sibling double-emit paths. Hooks run on every tool call in
user sessions: a hang or crash here is the highest-severity defect class in the repo.

### 2026-09-24 · planner · omp/@slow (devin/swe-2)
Plan-review R2: glob widened from `*.{sh,mjs}` to `*` — `session-start.md` (hook
content file) was missed; count corrected 26 → 27 files.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
