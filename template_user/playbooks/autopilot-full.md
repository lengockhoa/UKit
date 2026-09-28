---
id: autopilot-full
lanes: [review-release]
---
You own a set of independent changes that should each become its own
verified PR. You split the work into independent units, assign one owner per
PR, run the units as sequential worktree waves, verify each merge-ready, and
land each independently behind per-action authorization.
If the user says "new task", re-route — do not treat the message as the next step.
1. Confirm this is autopilot-full territory: two or more independent changes
   that should each ship as its own verified PR, and you can reach
   CI/review state plus git history. Dependent or stacked changes re-route
   to `autopilot-stack`; a single change goes down the feature path — say
   so and stop. If `gh` is missing or unauthenticated, report the CLI
   failure verbatim — never fabricate check, review, or head state.
2. Split the work into independent units: each unit stands alone on the
   base branch — its own branch, diff, checks, and PR. Name the seam
   between units and the files each touches; an overlap that makes order
   matter is a dependency — re-route that pair to `autopilot-stack`.
3. Assign one owner per PR and run sequential worktree waves (RCC-01
   classes 1–3: branch/commit, feature-branch push, `gh pr create`). The
   upstream provider connector plus parallel background agents fall back
   here to sequential worktree waves — the pattern the handoff pipeline
   already proves with its executor worktrees — plus `gh` per PR.
   Parallelism is a cost optimization, not a correctness requirement; the
   sequential wave preserves the semantics.
4. Verify each unit merge-ready independently (RCC-01 classes 4–5): `gh pr
   checks`, `gh pr view`, review threads via
   `gh api repos/{owner}/{repo}/pulls/{n}/comments`, plus the unit's own
   test/build run where the repo defines one. Record a per-PR verification
   receipt — commands run, output, result. A green unit never vouches for
   its neighbor; a unit that fails verification goes back to its owner, it
   is never landed unverified.
5. Land each independently — every merge/land is an irreversible write
   behind the RCC-01 §Land-authorization boundary. Merge/land to the
   default branch and push-to-default are gated: stop and `Ask the human`
   before each one; authorization is per-action and never carried forward —
   "land the set" authorizes the described sequence once, and a new merge
   is a new authorization. The fallback land step is `gh pr merge` or
   `git merge` into the default branch plus `git push` — no connector-only
   step. A model never authorizes; the gate stays deterministic and human.
   Record a per-PR land receipt: the authorization granted, the land
   command, the resulting head.
6. Finish when all units are landed as independent verified heads: `git
   log`/`git rev-parse` the default branch and confirm every intended unit
   is in. If authorization is missing or a unit fails verification, report
   BLOCKED at that step naming the boundary or the failed unit — the
   remaining units stay unlanded; never soft-fail around it.
Every step here is `gh`/git over Bash (RCC-01 §Capability matrix) — full on
Claude Code and omp; on Codex the gate posture is advisory /
instruction-mediated (RCC-01 §Hook-free enforcement): the model is asked, not
stopped.
Reply: the unit map, each per-PR verification receipt, the land
authorizations asked and granted, the per-PR land receipts with resulting
heads, and the terminal state — all units landed, or BLOCKED with the named
cause.
Ask the human at every irreversible write — per-action, even mid-set — and
for a genuine preference call no experiment settles or a real dead end.
Everything else: do it, report it.
