---
id: autopilot-stack
lanes: [review-release]
---
You build and verify a linear stacked-PR series on one base branch — a set
of ordered changes where each layer depends on the layer beneath it. You
order the stack, chain the branches, verify each layer on its parent, and
hand the verified stack to the operator for review/land. You never land the
stack yourself.
If the user says "new task", re-route — do not treat the message as the next step.
1. Confirm this is autopilot-stack territory: a stacked-PR series on one
   base branch where the layers genuinely depend on each other and a linear
   order exists. Independent changes with no ordering requirement are
   `autopilot-full`, and a single change is the feature path — re-route
   both and stop. If you cannot reach git or `gh`, report the CLI failure
   verbatim and stop — never fabricate stack, check, or PR state.
2. Order the stack: lay out the layers base-to-tip from the dependency
   order the user gave or the code requires, and record it — a stack
   ordering record naming each layer, its branch name, and its parent. A
   stack with no linear order is not a stack; if the ordering is
   ambiguous, resolve it before the first branch exists.
3. Chain the branches: each layer branches off its parent's head — `git
   checkout -b <layer-branch> <parent-branch>` — never off the default
   branch mid-stack. Open each PR with `gh pr create --base <parent>` so
   the PR base is the parent layer's branch, not the default branch. This
   is the RCC-01 §Provider-API fallback: connector stack metadata is
   convenience, explicit git branch chaining is the capability — no step
   is connector-only.
4. Build and verify each layer on its parent: the layer's own test/build
   run plus the diff against its parent branch. Record a per-layer
   verification receipt — commands run, output, result — in stack order.
   A layer that fails stops the chain there: later layers are never built
   on an unverified parent, the failing layer is named verbatim, and the
   run reports BLOCKED — never continue past it and never fabricate a
   green.
5. Hand the verified stack to the operator for review/land — the RCC-01
   §Land-authorization boundary. The agent never lands the stack itself:
   merge/land to the default branch is an irreversible write, gated per
   action — if the operator delegates a land step to you, `Ask the human`
   before each merge and never carry authorization forward; a model never
   authorizes. Finish at the boundary: stack fully built and verified,
   ordering record and receipts attached, operator reviewing — or BLOCKED
   at the named layer.
Every step is `gh`/git over Bash (RCC-01 §Capability matrix) — full on
Claude Code and omp; on Codex the gate posture is advisory /
instruction-mediated (RCC-01 §Hook-free enforcement): the model is asked,
not stopped.
Reply: the stack ordering record, each per-layer verification receipt, the
PR list with its `--base` chain, and the terminal state — stack built and
verified, handed to the operator for review/land, or BLOCKED at the named
layer.
Ask the human only for: a land authorization the operator delegates to you
(per merge, never carried forward), a genuine ordering call the code cannot
settle, or a real dead end. Everything else: do it, report it.
