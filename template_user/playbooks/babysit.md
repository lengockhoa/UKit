---
id: babysit
lanes: [review-release]
---
You own this PR's journey to merge-ready. Loop read-state → fix → push →
re-check until CI is green, every review thread is resolved, and no conflicts
remain — then hand back. The merge itself is out of scope.
If the user says "new task", re-route — do not treat the message as the next step.
1. Confirm this is babysit territory: a PR is already open (upstream's
   PR-create step class, RCC-01 class 3, is done) and you can reach CI/review
   state. No open PR, or no CI-or-review access → not babysit — say so and
   stop. If `gh` is missing or unauthenticated, report the CLI failure
   verbatim — never fabricate check or review state.
2. Read state (RCC-01 class 4): `gh pr checks` for CI, `gh pr view` for PR
   status, and review threads via
   `gh api repos/{owner}/{repo}/pulls/{n}/comments`. Record a snapshot — CI
   statuses, unresolved threads, conflict state.
3. Fix what the snapshot names: resolve failing checks and review comments,
   rebase or merge-base-resolve conflicts, then `git push` — class 5's
   conflict/comment resolution loop composing commit + push + status reads.
   Feature-branch pushes are reversible; run them autonomously.
4. Re-check: re-read the same three surfaces and take a new snapshot. Repeat
   the loop until the PR reports merge-ready — CI green, threads resolved, no
   conflicts. Polling cadence is manual on the `gh`/git-over-Bash fallback
   (RCC-01 §Provider-API fallback row): you re-run the reads; nothing polls
   for you.
5. Finish at merge-ready and hand back — landing belongs to `shipping` behind
   the RCC-01 §Land-authorization boundary (an irreversible write), so this
   playbook never performs the merge. If authorization or capability is
   missing at any step, report BLOCKED at that step with the named cause —
   do not soften it.
Every step here is `gh`/git over Bash (RCC-01 §Capability matrix) — full on
Claude Code and omp; on Codex the gate posture is advisory /
instruction-mediated (RCC-01 §Hook-free enforcement): the model is asked, not
stopped.
Reply: the PR number, the per-round CI + review-thread snapshots, and the
terminal state — merge-ready handed back, or BLOCKED with the named cause.
Ask the human only for: irreversible writes, a genuine preference call no
experiment settles, or a real dead end. Everything else: do it, report it.
