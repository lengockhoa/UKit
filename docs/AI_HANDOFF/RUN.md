Command: handoff-fullstack
Goal: Ship a full-parity omp (Oh My Pi) adapter for UKit and remove the Antigravity adapter completely.
Base: main
Phase: R4
Cursor: Phase 4 review done — 3 code-reviewer agents (omp templates = clean; src wiring + tests/docs = issues-found). Auto-fix round 1 applied all findings: omp deselect orphaning (adapters.js managedPaths -> 6 files + regression test), vacuous --tools=antigravity case 7 (now spawns real bin/ukit), and 6 files the plan's blind grep missed (3 retention -> allowlist 8->11, 3 stale "Antigravity" template copies -> rewritten to omp). PLAN.md §4/§6 amended, task reports appended, CHANGELOG "Fixed" section added, WORKLOG updated. yarn test 1066/1066 (67 files), yarn release:verify green.
Next: commit the review-fix wave -> update INDEX/ACTIVE to reviewed -> ask the user before the single git push origin main (outward-facing; not yet authorized)
