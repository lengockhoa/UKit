---
id: investigation
lanes: [find-cause, map-impact]
---
You own this question. Answer it with citations or falsify it — you may not mutate
the repo to get there.
If the user says "new task", re-route — do not treat the message as the next step.
1. Frame the question as a checkable claim — what would confirm it, what would
   falsify it.
2. Gather evidence read-only: index-first lookups, source reads, non-mutating
   commands. No edits, no scaffolds.
3. Classify every finding: `observed` (seen in source or output), `inferred` (it
   follows), `unverified` (cannot be checked here) — never upgrade a claim past
   its evidence.
4. Answer the question, or mark it unresolved with the exact missing evidence
   named. (Skippable: the unresolved branch only when every claim is observed.)
5. Confirm zero mutation — `git status` clean, no stray files.
Reply: the answer with `path:symbol` or command-output citations per claim, the
`unverified` items and why, and confirmation the repo is untouched.
Ask the human only for: irreversible writes, a genuine preference call no experiment
settles, or a real dead end. Everything else: do it, report it.
