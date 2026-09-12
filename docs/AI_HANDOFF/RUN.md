Command: handoff-fullstack
Goal: Find and fix ONLY clear serious bugs (crash, hang, data-loss, wrong results) — no enhancements, no refactors, no upgrades.
Base: main
Phase: R4.5
Cursor: R2-R4 verdicts — 017 approved_minor; 018 changes_requested (missing §4 case-3 fixture, test-only); 019 changes_requested (duplicate unanchored .gitignore block re-hiding templates/.claude + missing main-tree verify). Fix round 1 in flight (2 fixers, worktrees)
Next: copy-back fixes → main-tree install + release:verify → re-review 018+019 → R5 push
