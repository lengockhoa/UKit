# TASK-023 — Fail-loud completion-gate + record-execution wrappers (Claude Code)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2/§3 (Wrappers), §4 (T23 rows)

## Goal

`completion-gate.sh` and `record-execution.sh` `exit 0` in **silence** when the runtime script is
missing (`:8-10`), and pass a failing node invocation through unheard. Make both fail loud:
missing runtime → a `systemMessage` naming the remedy (`ukit install`); non-zero node exit → the
same loud treatment. Happy-path stdout pass-through must stay byte-identical.

## Target Files

- `templates/.claude/hooks/completion-gate.sh` (+ its gitignored live twin
  `.claude/hooks/completion-gate.sh`, byte-identical after edit — template↔twin is one logical
  unit, C14 precedent) — missing runtime (`[ ! -f "$SCRIPT" ]`) → print
  `{"systemMessage":"UKit completion gate: runtime script missing — run: ukit install"}` before
  `exit 0`; run the node invocation so a non-zero exit (or empty stdout with non-zero status)
  also prints a loud `systemMessage`. Keep `#!/bin/bash` + POSIX-safe syntax.
- `templates/.claude/hooks/record-execution.sh` (+ its gitignored live twin
  `.claude/hooks/record-execution.sh`, byte-identical) — same fail-loud pattern (PostToolUse).
- `tests/hooks/completionGateWrapper.test.js` — (new) cases below; spawn the template `.sh`
  with `spawnSync('bash', …)` in a temp dir with stub runtimes (pattern:
  `tests/hooks/handoffResumeHook.test.js` lines 9-26/88).

No other file may change (wave-1 exclusivity: TASK-022 owns the ledger, TASK-024 owns omp).

## Progress

<!--
Append: <ISO-8601 local> · milestone: <name> · last-green: <suite N/N> · files: <paths> · drift: none|<reason>
-->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `completion-gate.sh passes the runtime decision through unchanged` | runtime stub prints `{"decision":"block","reason":"x"}` → wrapper stdout is that JSON verbatim, exit 0 | temp dir with stub `runtime/execution-ledger.mjs` echoing block JSON; Stop payload on stdin |
| 2 | regression | `completion-gate.sh is loud when the runtime script is missing` | no runtime script → stdout JSON `systemMessage` contains "ukit install", exit 0. RED today (silent exit 0) | temp dir without `runtime/execution-ledger.mjs` |
| 3 | regression | `record-execution.sh is loud when the runtime script is missing` | same as case 2 for the PostToolUse wrapper. RED today | temp dir without runtime script |
| 4 | edge-failure | `wrapper is loud when the runtime script fails` | runtime stub exits 1 with no stdout → wrapper prints a `systemMessage` (crash + remedy text), exit 0; case 1 pass-through unaffected | stub runtime script `exit 1` |

## Test Files

- `tests/hooks/completionGateWrapper.test.js` — (new) cases 1-4.

## Verification Commands

```bash
yarn vitest run tests/hooks/completionGateWrapper.test.js
diff templates/.claude/hooks/completion-gate.sh .claude/hooks/completion-gate.sh
diff templates/.claude/hooks/record-execution.sh .claude/hooks/record-execution.sh
```

No lint/typecheck script exists in this repo (checked package.json `scripts`) — N/A. Wave
boundary net (`yarn test`) runs at wave end, not per task.

## Acceptance Criteria

- [ ] All 4 cases PASS fresh; cases 2-3 were pasted RED before the fix.
- [ ] Happy-path pass-through provably unchanged (case 1).
- [ ] Live twins byte-identical to templates (`diff` empty for both pairs).
- [ ] No new config knob, no new npm dependency; wrappers keep `exit 0` in failure branches (never exit 2 on a broken runtime — loud-then-allow is the fail-safe shape).
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: the Claude Code hook JSON protocol — hook stdout `{"systemMessage":…}` is shown to
  the user without affecting the event; absence of `decision` allows the event. Consumes the
  runtime layout `$PROJECT_ROOT/.claude/ukit/runtime/execution-ledger.mjs` (installed by
  `ukit install`).
- Produces: wrapper stdout contract — missing/failing runtime always emits one JSON line whose
  `systemMessage` contains "ukit install". TASK-025's CHANGELOG wording references this
  contract; no code consumer.

---

## Discussion

### 2026-09-13 · planner · bao-opus
Split out of the original combined TASK-023 by the task-budget validator (`maxTargetFiles=3`);
the seam is real — this task is Claude Code-only, TASK-024 is omp-only, no shared file or
symbol. Wrappers deliberately keep `exit 0` in failure branches: a Stop hook exit 2 would
hard-block on a broken runtime and could wedge every turn; loud-then-allow is fail-safe. The
runtime-missing message must name `ukit install` (the only remedy a user needs, per Core Rule).

(chưa có comment khác)

---

<!-- Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này. Phase 4 reviewer append `## Reviewer Verdict` bên dưới. -->
