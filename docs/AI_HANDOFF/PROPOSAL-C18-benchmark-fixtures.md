# PROPOSAL-C18 — Deferred benchmark fixtures + live validation queue (for the funded pilot cycle)

Authored by planner, cycle C17 (2026-09-13). Not a task; this is the queue the pilot cycle (roadmap PT-06/PT-09, `docs/plans/PONYTAIL-UKIT-ROADMAP-2026-09-13.md` §7) consumes once a spending cap is approved. Nothing below was built in C17 on purpose: unused fixtures are scaffolding (roadmap §1).

## Status after C17 (offline-max)

- Built: metric protocol (`tests/benchmarks/solution-discipline/protocol.mjs`), fixtures F01/F06/F09/F11 under `tests/fixtures/solution-discipline/`, host driver core + fake-host failure tests, solution-discipline wording in delivery/feature-implementer/code-reviewer (all mirror copies).
- Not claimed: any token/LOC/cost saving. Savings are unverified until a paid benchmark pilot runs.

## Queued for the pilot cycle

1. **Remaining core fixtures** (roadmap §7.2 specs, not yet built): F02 (stdlib URL/config parse), F03 (small option on existing command pattern), F04 (installed formatter/renderer), F05 (shared helper fix, two callers, root cause), F07 (config migration preserving user settings), F08 (concurrent writers, no torn JSON), F10 (already-minimal negative control), F12 (multi-branch behavior + regression test quality). Priority order if budget-bound: F10 (negative control is load-bearing for honest aggregation) → F05 → F12 → F07 → F08 → F02/F03/F04.
2. **Lifecycle scenarios L01–L04** (compact/resume persistence, worker propagation, session isolation, opt-out scope): only if the pilot hypothesis includes runtime/lifecycle claims; otherwise instruction-only GO makes them moot (roadmap PT-06 decision rule).
3. **Live pressure validation of the C17 wording**: skill-quality RED→GREEN loop (`.claude/skills/skill-quality/SKILL.md`) — dispatch subagents on the F09/F11 pressure scenarios without the wording (RED), then with it (GREEN); plus trigger-accuracy positives (implement/refactor/bugfix prompts, EN + VI) and negatives (translation, quick questions, roadmap detail, financial reports). Requires a live model.
4. **Real-host driver probing**: verify Claude Code and omp CLI flags/output schemas from live `--help` (roadmap PT-05; C17's adapters are unverified placeholders by design), fill `claudeCodeAdapter`/`ompAdapter` command configs, and run the contamination sentinel in a fake global config (never the real home).
5. **PT-06 pilot execution + PT-09 confirmatory design** per roadmap §7.3/§7.5: budgets from observed p95 cost, arms A/B/C, quality gates Q0–Q2 before any efficiency readout; decision must end in an explicit GO-INSTRUCTION-ONLY / GO-LIFECYCLE-EXPERIMENT / INCONCLUSIVE / NO-GO.
6. **Packaging follow-up if instruments ever move to `scripts/benchmarks/`** (runner for the pilot): re-check `package.json.files` tarball exclusion for run workspaces/transcripts, per roadmap PT-10.

## Acceptance classes already covered by C17 fixtures

| Class | Fixture | Pressure demonstrated offline |
|---|---|---|
| Reuse codebase / anti-overbuild | F01 | shorter duplicate-helper solution loses on unicode/dedup/order |
| Trust boundary | F06 | join-only solution loses on traversal + symlink escape |
| Token-pipeline quality / anti-test-dropping | F09 | "PASS-only summary" solution loses on failed-run preservation |
| Anti-underbuild / required interface | F11 | interface-removal solution loses on backcompat |
