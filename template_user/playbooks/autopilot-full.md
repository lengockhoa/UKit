---
id: autopilot-full
lanes: [review-release]
---
You own a set of changes that each become a verified PR, in one of two modes:
independent PRs (each stands alone on the base branch, landed independently)
or a stacked/linear series (each layer depends on the one beneath it, handed
to the operator to land). You split or order the work, assign one owner per
PR, verify each unit, and never land anything without per-action authorization.
If the user says "new task", re-route — do not treat the message as the next step.
1. Confirm this is autopilot-full territory: two or more changes that each
   ship as their own verified PR, and you can reach CI/review state plus git
   history. A single change goes down the feature path — say so and stop. If
   `gh` or git is missing or unauthenticated, report the CLI failure
   verbatim and stop — never fabricate stack, check, review, or head state.
2. Pick the mode. Independent: the changes need no ordering and touch no
   shared files — an overlap that makes order matter is a dependency.
   Stacked: the layers genuinely depend on each other and a linear order
   exists. Mixed work: stack the dependent chain, run the rest as independent.
3. Split or order. Independent: split into independent units — each with its
   own branch, diff, checks, and PR; name the seam and files per unit.
   Stacked: order the stack base-to-tip and record it — an ordering record
   naming each layer, its branch, and its parent; an ambiguous order is
   resolved before the first branch exists.
4. Build. One owner per PR, run as sequential worktree waves (RCC-01 classes
   1–3: branch/commit, feature-branch push, `gh pr create`) — the handoff
   pipeline's executor worktree pattern plus `gh` per PR. Parallelism is a
   cost optimization, not a correctness requirement. Stacked: each layer
   branches off its parent's head (`git checkout -b <layer-branch>
   <parent-branch>`, never off the default branch mid-stack) and opens with
   `gh pr create --base <parent>` — explicit git chaining per RCC-01
   §Provider-API fallback; no step is connector-only.
5. Verify each unit merge-ready, independently (RCC-01 classes 4–5): `gh pr checks`, `gh pr
   view`, review threads via `gh api repos/{owner}/{repo}/pulls/{n}/comments`,
   plus the unit's own test/build run; stacked layers also run against their
   parent in stack order. Record a per-PR verification receipt — commands,
   output, result. A green unit never vouches for its neighbor. A failing
   unit goes back to its owner and is never landed unverified; a failing
   layer stops the chain there — later layers are never built on an
   unverified parent, the layer is named verbatim, BLOCKED, never a fake green.
6. Land each independently behind RCC-01 §Land-authorization — every merge/land
   and push to default branch is an irreversible write: stop and `Ask the human` before
   each one; authorization is per-action and never carried forward ("land the
   set" authorizes the described sequence once). Independent mode lands each
   unit with `gh pr merge` or `git merge` plus `git push` and records a land
   receipt (authorization, command, resulting head). Stacked mode: the agent
   never lands the stack itself — hand the verified stack to the operator; if
   the operator delegates a merge, ask before each one. A model never
   authorizes; the gate stays deterministic and human.
7. Finish: independent — `git log`/`git rev-parse` the default branch and
   confirm every intended unit is in as a verified head; stacked — stack
   fully built and verified, ordering record and receipts attached, operator
   reviewing. Missing authorization or a failed unit → BLOCKED at that step
   naming the boundary or unit; remaining units stay unlanded, never soft-fail.
Every step is `gh`/git over Bash (RCC-01 §Capability matrix) — full on
Claude Code and omp; on Codex the gate posture is advisory /
instruction-mediated (RCC-01 §Hook-free enforcement): the model is asked, not
stopped.
Reply: the chosen mode, the unit map or stack ordering record with its
`--base` chain, each per-PR verification receipt, the authorizations asked
and granted, land receipts with resulting heads, and the terminal state —
landed, handed to the operator, or BLOCKED with the named cause.
Ask the human at every irreversible write — per-action, even mid-set — and
for a genuine preference or ordering call no experiment settles or a real
dead end. Everything else: do it, report it.
