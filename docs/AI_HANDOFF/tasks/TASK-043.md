# TASK-043 — Codex/OpenCode AGENTS.md fallback (Phase 6)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 TASK-043 · spec `docs/PROJECT_IMPORTANT_SPEC.md` §11, §17 Phase 6

## Goal

Add the exact spec §11 `## Project Owner Instructions — Codex and OpenCode` section to `templates/AGENTS.md` (verbatim, explicitly Codex/OpenCode-scoped so omp — which imports root `AGENTS.md` — does not self-read the file a second time and duplicate the runtime body), and update `AGENTS_ONLY` in `tests/consistency/contextDocsParity.test.js` with the documented reason (Claude + omp get runtime hooks; Codex/OpenCode have no verified runtime include channel; copying to Claude creates an unnecessary correctness dependency). `templates/CLAUDE.md` is NOT touched.

## Target Files

- `templates/AGENTS.md` — append the spec §11 section verbatim.
- `tests/consistency/contextDocsParity.test.js` — allowlist the section with reason.
- `tests/consistency/ompDocsSync.test.js` — extend if sync assertions need the new section.
- `tests/consistency/templateParity.test.js` — extend if template parity covers AGENTS.md.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | AGENTS.md carries pointer section | file contains the exact spec §11 section text incl. canonical filename `PROJECT_IMPORTANT.md` and the "Do not copy its contents into this file" clause | template grep |
| 2 | edge (scoping) | section is Codex/OpenCode-scoped | section explicitly says "when running in Codex or OpenCode"; omp import path does not add a second read instruction | section text assertion |
| 3 | edge (parity) | CLAUDE.md independent | `templates/CLAUDE.md` gains no owner-file section; `AGENTS_ONLY` allowlist updated with the four-bullet spec reason | parity suite |
| 4 | edge (content) | no owner body copied | AGENTS.md diff adds only the pointer section — zero owner-body text, no 6,000-char embedding | diff/grep assertion |

## Test Files

- `tests/consistency/contextDocsParity.test.js`
- `tests/consistency/ompDocsSync.test.js`
- `tests/consistency/templateParity.test.js`

## Verification Commands

```bash
yarn vitest run tests/consistency/contextDocsParity.test.js tests/consistency/ompDocsSync.test.js tests/consistency/templateParity.test.js
```

Lint/typecheck: N/A — no lint/typecheck script exists in this repo.

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first where assertions are new).
- [ ] Section is the verbatim spec §11 text; `CLAUDE.md` untouched; no invented Codex/OpenCode config features; no runtime-equivalence claims.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: AGENTS.md pointer contract consumed by TASK-044 doctor fallback checks (`Codex fallback present when Codex installed`; `OpenCode fallback present when OpenCode installed`).

---

## Discussion

(chưa có comment)

---
