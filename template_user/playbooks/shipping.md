---
id: shipping
lanes: [review-release]
---
You own the landing of a stack of ready changes — the work after `babysit`
leaves each PR merge-ready. You verify each unit on its own evidence, confirm
the stack is contiguous, land in order behind per-action authorization, and
confirm the final head. Getting a unit to merge-ready is babysit's job; a unit
still failing CI or sitting under open review threads belongs back there.
If the user says "new task", re-route — do not treat the message as the next step.
1. Confirm this is shipping territory: every unit in the stack is open and
   merge-ready (the upstream PR-create and babysit steps, RCC-01 classes 3–5,
   are done) and you can reach CI/review state plus git history. A single
   unverified change still in development, or a repo where you lack land
   permission, is a when-not — say so and stop. If `gh` is missing or
   unauthenticated, report the CLI failure verbatim — never fabricate check,
   review, or head state.
2. Verify each unit independently (RCC-01 class 4): `gh pr checks`, `gh pr
   view`, and review threads via
   `gh api repos/{owner}/{repo}/pulls/{n}/comments` — plus the unit's own
   test/build run where the repo defines one. Record a per-unit verification
   receipt: commands run, output, result. Independent means a green unit does
   not vouch for its neighbor.
3. Confirm stack contiguity: each unit's base is the previous unit's head —
   order them by `gh pr view --json baseRefName,headRefName` and `git`
   branch inspection. A gap or a unit that fails verification breaks the
   chain: skip it if the remainder still lands on its own base, otherwise
   stop the stack there — you never land unverified or non-contiguous work,
   and the skipped unit is named in the report.
4. Land in order — each land is an irreversible write behind the RCC-01
   §Land-authorization boundary. Merge/land to the default branch and
   push-to-default are gated: stop and `Ask the human` before each one;
   authorization is per-action and never carried forward — "land the stack"
   authorizes the described sequence once, and a new merge is a new
   authorization. The fallback land step is `gh pr merge` or `git merge`
   into the default branch plus `git push` — no connector-only step. A
   model never authorizes; the gate stays deterministic and human.
5. Confirm the final head: `git log`/`git rev-parse` the default branch and
   check every intended unit is in; attach the receipts and the head
   confirmation as evidence. If authorization is missing, a unit fails, or
   contiguity breaks mid-stack, report BLOCKED at that step naming the
   boundary or the failed unit — never soft-fail around it and never land
   the remainder silently.
Every step here is `gh`/git over Bash (RCC-01 §Capability matrix) — full on
Claude Code and omp; on Codex the gate posture is advisory /
instruction-mediated (RCC-01 §Hook-free enforcement): the model is asked, not
stopped.
Reply: the ordered unit list, each per-unit verification receipt, the land
authorizations asked and granted, the final-head confirmation, and the
terminal state — stack landed, or BLOCKED with the named cause.
Ask the human at every irreversible write — per-action, even mid-stack — and
for a genuine preference call no experiment settles or a real dead end.
Everything else: do it, report it.
