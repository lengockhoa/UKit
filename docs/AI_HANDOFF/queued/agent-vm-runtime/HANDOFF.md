# HANDOFF — agent-vm-runtime blueprint

Source plan: `docs/plans/AGENT_VM_RUNTIME_PLAN.md` (owner-reviewed draft,
2026-09-26). This blueprint packages that plan's work items V1–V6 as queued
task files V-01..V-06.

## Activation

- Depends on: decision-first-runtime vertical slice already shipped (C76–C77),
  Data Foundation (C81, 3.1.0), decision plane live (3.1.2–3.1.9,
  `decisionPlane.stage: 'default'` + `unic-decision` sole checkpoint).
- Start when: owner approves. Recommended order V-01 (IR v2) is largest — can
  be skipped if recorded-trace evidence doesn't yet show ≥3× recurring
  workflows needing PARALLEL/RETRY/TIMEOUT (see gate G-V1).
- Safe entry points: V-03 (promotion path) and V-05 (decision nodes) are
  flag-gated and lowest risk; V-04 (reference plan library) is docs+compiler
  exercise, good first slice.

## Rules carried from the plan

- Every new surface behind an `off`-default flag with deterministic fallback.
- No model outage may block execution; `unic-decision` failure → deterministic
  lane rules.
- Multi-engine parity mandatory (Claude Code / Codex / omp) — a host without
  durable completion APIs reports honest `unsupported`, never faked.
- Release chain on shipped changes: git → tag → GitHub Release → npm publish.
