# Instruction audit

Procedure for auditing agent-facing guidance (AGENTS.md, CLAUDE.md, skills, playbooks) by evidence. Routed via the `skill-evaluation` playbook.

1. Inventory: `yarn audit:instructions inventory [--json out.json] [--md out.md]` lists bytes, token estimate (`estimate:bytes/3.6`), origin (canonical vs generated mirror), ownership, delivery and SKILL.md metadata bytes.
2. Classify each claim: restates-code (delete), enforceable (replace with a lint/test/type), judgment (keep, measure).
3. Land the check first; show it catches a violation and accepts legitimate use; only then prune the prose.
4. Pre-register arms A/B/C (full / domain / minimal), tasks, probes and the rule. Run 3 fresh isolated reps per task x arm; judge blind; probes are mandatory.
5. `yarn audit:instructions scorecard <results.json> [--rule '{"margin":2}']` applies `applyPruningRule` (`src/core/experiments/scorecard.js`): smallest eligible arm wins unless a larger one beats it by the margin or passes more probes; overall winner is the largest per-task winner.

Isolation checklist (learned 2026-12-07, see `docs/audits/instruction-audit-2026-12-07.md`):
- Give every trial its own `TMPDIR`; concurrent trials sharing `/tmp/o.txt` read each other's test output (contamination).
- Capture probe baselines in exactly the environment the probes run in (harness-added `.claude/settings.json` changed a suite result).
- Verify each hidden probe fails on the start tree and passes on the reference fix before the first trial.
- Scan transcripts for other run ids and outside paths before judging; contaminated runs are rerun once, alone.

Results format: `[{task, arm, rep, valid, probesPass, score, tokens?, costUsd?, durationMs?}]`.
