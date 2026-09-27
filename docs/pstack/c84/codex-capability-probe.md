# Codex capability probe — TASK-001 (BL-001 + BL-002)

Date: 2026-09-27 · Host: darwin/arm64 · Workspace: `.worktrees/task-001` (fresh `node bin/ukit install`)

## Method

Scripted probe `scripts/probe/codex-capability-probe.mjs`, run against the
installed `.codex/` surface of a real `ukit install`. The probe:

1. checks `codex` CLI presence on PATH (live-session gate);
2. inventories `.codex/` (symlinks + files shipped by install);
3. resolves `.codex/agents` into its real agent definitions;
4. invokes `review-verdict.mjs` and `review-panel-aggregate.mjs` **through the
   `.codex/ukit` symlink** — the exact path instruction-mediated Codex Bash
   uses (`node .codex/ukit/index/...`, per `.codex/README.md:59`);
5. confirms instruction mediation (README helper references +
   `settings.json skillRouter.helperCommand`).

`review-verdict.mjs` is run with `UKIT_TEST_ROOT`/`UKIT_TEST_HOME` pointing at
an empty fixture dir so `decisionPlane.families.review.stage` resolves `off` —
the deterministic fallback is exercised, zero gateway calls.

## Verbatim output

```text
probe-root: /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-001
probe-at: 2026-09-27T08:03:26.696Z
codex-cli: absent
--- .codex surface inventory ---
  .codex/README.md: file (11087B)
  .codex/agents: symlink -> ../.claude/agents
  .codex/settings.json: file (10228B)
  .codex/settings.local.json: file (150B)
  .codex/skills: symlink -> ../.claude/skills
  .codex/ukit: symlink -> ../.claude/ukit
--- .codex/agents resolution ---
  resolved-agent-files: 6 [bug-debugger.md, code-reviewer.md, feature-implementer.md, handoff-planner.md, ukit-small-task-maintainer.md, ukit-vision-analyst.md]
  code-reviewer.md: present
  handoff-planner.md: present
  handoff-review.md: absent
--- review-lane reachability (via .codex/ukit symlink) ---
  .codex/ukit/index/review-verdict.mjs: resolves
  .codex/ukit/index/review-panel-aggregate.mjs: resolves
  review-verdict run: exit=0 verdict=APPROVED stage=off verdictSource=deterministic outcomeClass=skipped
  review-panel-aggregate run: exit=0 VERDICT: approved
--- instruction mediation ---
  .codex/README.md helper references: .codex/ukit/index/refresh-index.mjs, .codex/ukit/index/build-index.mjs, .codex/ukit/index/query-index.mjs, .codex/ukit/index/triage.mjs, .codex/ukit/index/route-task.mjs, .codex/ukit/index/resolve-context.mjs, .codex/ukit/index/verify-context.mjs
  .codex/settings.json skillRouter.helperCommand: node .codex/ukit/index/route-task.mjs "<prompt>" [--tool-command <cmd>] [--target <file>] [--type trivial|simple|non-trivial]
--- verdicts ---
codex.subagents: INCONCLUSIVE (.codex/agents surface shipped+resolved; host consumption unprovable — codex CLI absent)
codex.review-lane: ADVISORY-REACHABLE (instruction-mediated Bash via .codex/ukit symlink; review-verdict=ran, panel-aggregate=ran; enforcement: advisory — Codex exposes no hook surface)
probe-end
```

## Per-cell verdicts

| cell | verdict | basis |
|---|---|---|
| codex.subagents | INCONCLUSIVE | `.codex/agents` symlink ships and resolves to the six `.claude/agents/*.md` definitions (surface `observed`), but whether the Codex host consumes `.codex/agents` subagent definitions is unprovable on this host — `codex` CLI is absent and no live-session drive exists. Cell flips `unknown → observed` on the shipped-surface definition of the state, with the note naming the consumption limitation; never `tested`. |
| codex.review-lane | ADVISORY-REACHABLE | Both `review-verdict.mjs` and `review-panel-aggregate.mjs` resolve through the `.codex/ukit` symlink and run to correct output (verdict + panel aggregate) via plain `node` invocation — the instruction-mediated Bash path. Enforcement bound: advisory only — Codex exposes no hook surface (`engineConformance.yaml:19,25` `degraded`); the scripts themselves are advisory by design (always exit 0). |

## Defect found and fixed by this probe

- `review-panel-aggregate.mjs` kept the stale literal
  `pathToFileURL(argv[1]) === import.meta.url` isMainModule gate: under
  `.codex/ukit` symlinked invocation (`node .codex/ukit/index/review-panel-
  aggregate.mjs …`) it silently exited 0 with no output — the review lane was
  dead on the exact path BL-002 probes. Fixed with the `realpathSync` +
  basename-equality gate already shipped in `review-verdict.mjs` /
  `sidecar-decision.mjs` (CHANGELOG 3.1.1 "all three index CLIs" — the panel
  aggregate was missed). Covered by `tests/index/reviewPanelAggregateCli.test.js`.

## Known limitations / residual gaps

- `codex` CLI is absent on this host (and `~/.codex/` supplies no probeable
  binary): BL-001 (subagent consumption) cannot reach a `tested` value; the
  cell honestly reports the shipped-surface `observed` state and names the
  limitation. Re-running this probe on a host with Codex CLI + a live-session
  drive is required to promote the cell.
- `handoff-review.md` does not exist under `.claude/agents/` (stale name in
  PLAN.md target list); `handoff-planner.md` is the shipped planner/review
  agent. Non-fatal for reachability: agent-docs path is `code-reviewer.md`.
- Same stale-gate class observed in `task-budget-validator.mjs`
  (`pathToFileURL(argv[1]) === import.meta.url` at :241) — outside the review
  lane; left for a follow-up rather than expanding this task's file set.
- `engineConformance.yaml` unchanged: no conformance cell is resolved by this
  probe — `codex` host-enforced/state-checked classes stay `degraded` (named
  in the review-lane verdict's enforcement bound); the `routeParity:
  shared-mirror` auto-route correction belongs to TASK-006.
