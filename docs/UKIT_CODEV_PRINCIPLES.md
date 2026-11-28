# UKit CoDev — Non-Negotiable Product Principles

This document is the product constitution for developing **UKit itself**.

It exists to keep UKit aligned with its real job:

> hide complexity, preserve output quality, and let end users succeed after remembering only **`ukit install`**.

This is especially important whenever a release ships to production.

---

## 1. Primary Product Purpose

UKit is not a feature showcase.

UKit is a **local AI copilot layer** that installs once into a repo, prepares the workspace for supported coding agents, and then gets out of the user’s way.

After install:
- end users should work in natural language
- the system should automatically provide the right context, skills, guidance, and guardrails
- the user should not need to understand UKit internals

---

## 2. Non-Negotiable Priorities

### 2.1 Output quality is the highest priority

- Every optimization must preserve or improve output quality.
- If an optimization risks dropping important context, causing wrong recall, or reducing answer quality, it is not acceptable.
- When trade-offs are real:

```text
quality > speed
quality > token savings
```

### 2.2 Speed matters, but never through recklessness

- UKit should deliver useful results as fast as possible.
- But “fast” must not mean:
  - skipping needed verification
  - routing with weak context
  - over-compacting
  - auto-wiring risky behavior into production too early

### 2.3 Token efficiency matters, but waste is the real enemy

- Do not waste tokens on repetition, duplicate context, noisy output, or unnecessary model work.
- Spend tokens when they materially protect quality or safety.
- “Cheap but wrong” is worse than “slightly more expensive but correct.”

---

## 3. End-User Workflow Rule

For normal project usage, the end user should need to remember exactly one UKit command:

```bash
ukit install
```

Implications:
- do not require end users to learn UKit internals
- do not require end users to memorize maintainer commands
- do not require end users to choose skills, routes, or agent modes manually
- if the workspace needs refresh, the answer should usually be: rerun `ukit install`

Advanced commands may exist, but they are **maintainer/debug surfaces**, not the core workflow.

---

## 4. Supported Agent Surface

UKit must remain production-usable across these three coding agents:

- Claude Code
- Codex
- Oh My Pi (omp)

That means:
- core logic should stay agent-agnostic where possible
- adapters should translate the same product intent into each tool’s native format
- no critical behavior should depend on only one agent being present

---

## 5. Local Runtime + Git Behavior

The `.ukit/storage/` folder is a **local shared runtime**, not a git-tracked product artifact.

### Required behavior

- `.ukit/storage/` must be gitignored
- `.ukit/storage/` must still remain readable by local coding agents
- local runtime state should survive across sessions and reinstall flows when intended
- users should not need to manually manage this folder

### Product rule

The runtime may be hidden from git, but it must never be hidden from the installed agent workflows that depend on it.

---

## 6. Docs Are Operational Memory, Not Decoration

The root `docs/` folder must stay useful for real work.

At minimum, it should help with:
- project understanding
- memory/decision recall
- session continuation
- troubleshooting
- maintainability over time

The baseline docs are not optional clutter. They are part of UKit’s quality system.

If a doc exists in the default flow, it should earn its place.

---

## 7. Skills, Commands, and Subagents Must Be Automatic

End users should prompt naturally.

UKit should do the hard part:
- choose or activate the right skill automatically
- localize context automatically
- select the smallest useful verification lane automatically
- recall relevant memory automatically where safe
- use subagents only when they materially reduce context/noise or unlock parallel progress

The end user should not need to know:
- what skill exists
- what subagent exists
- what router exists
- what memory layer exists

If the user has to learn the orchestration model to succeed, UKit has failed its job.

---

## 8. Production Gate

Before treating a release as production-ready, changes should respect all of the following:

### 8.1 Safe behavior first

- no known blocker that can degrade end-user usage
- no silent corruption masking
- no cross-project memory bleed
- no destructive install/reinstall behavior against user content

### 8.2 Verify before claiming readiness

- targeted tests for the changed area
- integration verification when template_project/, installer, or runtime code is touched
- release verification before claiming ship-readiness

### 8.3 Prefer incremental rollout over risky “big intelligence” wiring

For any release:
- ship proven core behavior first
- wire only low-risk surfaces into real user flow
- avoid broad automatic intelligence loops until covered by tests and smoke checks

---

## 9. Decision Rules for Future Changes

When evaluating any new change, ask these questions in order:

1. **Does this improve output quality or protect it?**
2. **Does this keep the one-command user workflow intact?**
3. **Does this reduce waste without creating new risk?**
4. **Does this preserve multi-agent compatibility?**
5. **Does this keep the runtime readable by agents but invisible to git?**
6. **Does this help docs remain useful as real project memory?**
7. **Can this be shipped safely in production right now?**

If the answer to any critical question is “no” or “not sure,” the change should be narrowed, tested more, or deferred.

---

## 10. Things UKit Must Refuse to Become

UKit must not become:
- a system that forces users to learn internal commands to get value
- a token-saving system that degrades correctness
- a clever routing layer that recalls the wrong context
- an adapter set that behaves differently enough to confuse teams
- a doc-heavy system that generates files nobody uses
- an orchestration toy that feels smart internally but weak in real output

---

## 11. Practical Summary

The product promise is simple:

> Install once with **`ukit install`**, then let UKit quietly act like a smart local copilot layer across supported coding agents.

Everything in UKit development should reinforce that promise.
