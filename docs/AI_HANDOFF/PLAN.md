# PLAN — C33: UKit performance review + speed fixes

## 1. Intent

User reports UKit feels noticeably slower over the last ~10 days — in handoff runs
and normal use — and demands: identify which features cause the slowdown, write
`docs/AI_REPORT/AI_REVIEW_BUGS_REPORT.md`, and improve speed **without** hurting
output quality. Success = report delivered with measured evidence + the top
measured overheads fixed with behavior preserved + before/after numbers proving
improvement.

## 2. Scope

In scope:
- Per-tool-call hook overhead (PreToolUse/PostToolUse chains, 7–10 process spawns
  per Edit/Bash call — measured ~486–550ms/call).
- `project-important.sh` 1.5s p95 tail.
- Audit of recent C29–C32 additions on hot paths (retriever/code-intel lanes,
  feedback/learning hooks, skill-router, output-compression, watchdog chains).
- `record-execution.sh` triple-fire per PostToolUse.

Out of scope: quality/model changes, removing any gate/hook, omp bridge internals,
npm release.

## 3. Approach

Evidence-first: telemetry already on disk (28k hook-latency rows) + planner's
process-floor measurements (node ≈27ms, bash ≈10ms, shared hook floor ≈36ms;
Read ≈127ms / Bash ≈486ms / Edit ≈550ms per call). Root cause is structural:
every settings.json hook row spawns a fresh bash+node process, while the omp
bridge already consolidates through `hook-chain-runner.mjs` (one node process,
sequential children, budgets + telemetry intact).

Fixes:
1. Consolidate each settings.json hook group through `hook-chain-runner.mjs`
   (FR-002) — cuts ~N spawns to 1 per group. Matchers stay in settings.json.
2. `project-important.sh` mtime/hash-keyed fast path (FR-003).
3. Audit covers everything else; findings drive the report (FR-001/FR-004).

Alternatives rejected: removing hooks (breaks security posture); parallel hook
execution (ordering is semantically required for gates); rewriting hooks in a
faster language (infrastructure already exists — boring reuse wins).

## 4. Test Plan

- Happy path: consolidated chain produces identical verdicts for Read/Edit/Bash
  fixtures; `yarn test` green.
- Edge 1 (fail-closed): a blocking hook mid-chain still blocks; later scripts
  still run per existing chain semantics (or match current behavior exactly).
- Edge 2 (degrade): missing script in chain → same failure taxonomy as today
  (`error`/`exit-code`), never a silent pass for fail-closed scripts.
- Edge 3 (cache): project-important second run <200ms; mtime change → full run.
- Regression: full `yarn test` at wave boundary; hook verdict parity matrix
  (safe/dangerous/secret fixtures) old-vs-new.

## 5. Verification

```bash
yarn test
# verdict parity: invoke old per-script path and new chain path on fixtures, diff outputs
# timing: node spawn-count + wall-time harness per simulated tool call, before/after
bash .claude/hooks/project-important.sh '<payload>'   # twice: cold vs cached timing
```

## 6. Acceptance

- [ ] `docs/AI_REPORT/AI_REVIEW_BUGS_REPORT.md` exists with measured evidence,
      findings table, root causes, fixes, before/after numbers.
- [ ] `docs/AI_REPORT/perf-findings.json` exists (machine-readable findings).
- [ ] PreToolUse/PostToolUse groups run through hook-chain-runner; per-call spawn
      count measurably reduced; verdict parity proven.
- [ ] project-important.sh repeat run <200ms with exact invalidation.
- [ ] `yarn test` green; no hook/gate removed; telemetry still written.
- [ ] All tasks approved by reviewer (model ≠ executor).

## Planner Report

PLANNER_MODEL: devin/swe-2 (orchestrator fallback — unic-smart pool returned 503
after 10 retries; handoff-planner agent completed measurements but died before
writing files. Plan authored by orchestrator from planner's own measurements +
telemetry evidence.)
