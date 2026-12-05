---
id: shipping
lanes: [review-release]
---
You own finished work's journey to the default branch in up to three phases:
package it into a review-ready PR, drive an open PR to merge-ready, and land
a ready stack. Enter at the phase the work is in and stop at the phase the
request names: "open a PR" ends after step 3, "babysit/get it green" ends at
merge-ready (step 4, no land and no land prompt); only an explicit land/ship-it
request continues past step 4. Every merge/land is gated per action.
If the user says "new task", re-route — do not treat the message as the next step.
1. Confirm territory and pick the phase. Package: finished work exists locally
   (commits or a tree ready to commit) and the repo has a `gh`-reachable PR
   surface. Babysit: a PR is open and you can reach CI/review state. Land:
   every unit is open and merge-ready. Nothing finished, no open PR, no
   PR surface, or no CI/review access for the phase → not shipping — say so
   and stop. If `gh` is missing or unauthenticated, report the CLI failure
   verbatim — never fabricate PR, check, review, or head state.
2. Package (RCC-01 class 1): read `git status` and `git log`/`diff` against the
   base, then shape history — one logical change per commit, each building on
   the last, mechanical moves split from semantic edits. On a feature branch
   this is reversible and autonomous; never rewrite commits already pushed
   to the default branch without `Ask the human`.
3. Open the PR: conventional title (`type(scope): summary`, imperative, one
   line, naming what the PR does) and a briefing body — what and why up
   front, then evidence (commands, output), then what a reviewer must know.
   Push the feature branch (reversible, autonomous), `gh pr create` (class 3;
   fallback forge REST over `gh api`), then `gh pr view`: non-draft unless
   asked, right base, your title/body.
4. Babysit to merge-ready (class 4–5 loop): read `gh pr checks`, `gh pr view`,
   and review threads via `gh api repos/{owner}/{repo}/pulls/{n}/comments`;
   snapshot CI, unresolved threads, conflicts. Fix what it names — failing
   checks, comments, conflicts — then `git push` (feature-branch pushes are
   autonomous) and re-check. Repeat each round until CI green, threads
   resolved, no conflicts. Polling is manual: you re-run the reads.
5. Land a ready stack: verify each unit independently — the step-4 reads plus
   the unit's own test/build run, one per-unit verification receipt; a green
   unit never vouches for its neighbor. Confirm contiguity: each unit's base
   is the previous unit's head (`gh pr view --json baseRefName,headRefName`,
   git branch inspection). A unit that fails verification, or a gap, breaks the chain: skip it if
   the remainder lands on its own base, else stop there; never land
   unverified or non-contiguous work.
6. Land in order behind RCC-01 §Land-authorization — merge/land and push to
   the default branch are irreversible writes: stop and `Ask the human` before
   each; authorization is per-action, never carried forward ("land the stack"
   authorizes the sequence once). Fallback: `gh pr merge` or `git merge` plus
   `git push`; no connector-only step. A model never authorizes. Then `git
   log`/`git rev-parse` the default branch and confirm every unit is in.
   Missing authorization, a failed unit, or broken contiguity → BLOCKED at
   that step naming the boundary or unit; never soft-fail or land silently.
Every step is `gh`/git over Bash (RCC-01 §Capability matrix) — full on
Claude Code and omp; on Codex the gate posture is advisory /
instruction-mediated (RCC-01 §Hook-free enforcement): the model is asked, not
stopped.
Reply: the PR URL with title and body verbatim, per-round CI and
review-thread snapshots, the ordered unit list with receipts, authorizations
asked and granted, the final-head confirmation, and the terminal state —
ready for review, merge-ready, landed, or BLOCKED with the named cause.
Ask the human at every irreversible write (default-branch push/merge, the
land) — per-action, even mid-stack — and for a genuine preference call no
experiment settles or a real dead end. Everything else: do it, report it.
