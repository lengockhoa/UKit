---
id: open-pr
lanes: [review-release]
---
You own packaging this finished work into a review-ready PR — ordered commits,
a conventional title, a briefing-style body, and a PR a reviewer can open
cold. Landing the PR is not part of this playbook.
If the user says "new task", re-route — do not treat the message as the next step.
1. Confirm this is open-pr territory: a finished unit of work exists locally —
   commits already made or a working tree ready to commit — and the repo has a
   PR surface (a `gh`-reachable forge remote). No finished work to package, or
   a repo without a PR surface → not open-pr — say so and stop. If `gh` is
   missing or unauthenticated, report the CLI failure verbatim — never
   fabricate PR or check state.
2. Order or split the commits (RCC-01 class 1): read `git status` and `git
   log`/`diff` against the base branch, then shape the history a reviewer
   expects — one logical change per commit, ordered so each commit builds on
   the last, splits that separate mechanical moves from semantic edits. On a
   feature branch this is reversible and runs autonomously; never rewrite or
   reorder commits already pushed to the default branch — that belongs behind
   `Ask the human`.
3. Write the title: conventional-commit shape (`type(scope): summary` —
   `feat:`, `fix:`, `chore:` …) in imperative mood, sized to one line. The
   title names what the PR does, not the task that asked for it.
4. Write the body: briefing style — what changed and why up front, the
   evidence (commands run, output that proves it), then anything a reviewer
   must know before reading the diff. A reviewer who never saw this session
   should be able to approve from the body alone.
5. Open the PR with `gh pr create` (RCC-01 class 3): first push the feature
   branch — a reversible write, autonomous — then create with the title and
   body from steps 3–4. The fallback is forge REST over `gh api`/`curl` via
   Bash (RCC-01 §Provider-API fallback) — the trivial fallback that makes this
   the release group's lead entry; no step is connector-only.
6. Confirm ready state: `gh pr view` the new PR — it exists, is non-draft
   unless a draft was asked for, points at the right base, and carries the
   title/body you wrote. The merge itself, any push or merge to the default
   branch, is an irreversible write behind the RCC-01 §Land-authorization
   boundary — this playbook never performs it; if the ask was "open AND land",
   stop at the open PR and `Ask the human` for the land, or hand to `shipping`.
Every step here is `gh`/git over Bash (RCC-01 §Capability matrix) — full on
Claude Code and omp; on Codex the gate posture is advisory /
instruction-mediated (RCC-01 §Hook-free enforcement): the model is asked, not
stopped.
Reply: the PR URL plus the title and body verbatim, and the terminal state —
ready for review, or BLOCKED with the named cause.
Ask the human only for: irreversible writes (default-branch push/merge, the
land), a genuine preference call no experiment settles, or a real dead end.
Everything else: do it, report it.
