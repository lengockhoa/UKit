# UKit Usage Guide

## Core Product Promise

**Teammates should only need to remember one UKit command:**

```bash
ukit install
```

After that, the expected workflow is natural language.

UKit should handle:
- hidden skill selection
- source-code indexing
- compact context selection
- living project status for open-ended continuation prompts
- targeted verification
- optional internal delegation when it is actually useful

The user should **not** need to know skill names, router names, or agent names.

---

## How UKit should behave

### 1) Prompt first
The user asks naturally:
- `review this PR for regressions`
- `fix login bug in src/api/auth/login.js`
- `clone this screen following the existing pattern`
- `containerize this app with Docker and docker compose`
- `làm theo kiểu duraone cho flow này`

### 2) Skill auto-detection
UKit should infer the right lane from:
- prompt wording
- target file path
- tools already used (`Read`, `Grep`, `Glob`, `Edit`, `Write`, `Bash`)

### 3) Index-first localization
For real code work, UKit should use the **source-code index first** to find:
- primary targets
- analog/reference files
- shared abstractions
- related tests

This is extremely important: the index is what keeps file discovery fast and token-efficient.

### 4) Minimal useful verification
After the lane is clear, UKit should verify in scope order:
1. related tests
2. then lint/typecheck if the scope warrants it
3. then broader checks only when risk/shared scope justifies it

### 5) Internal delegation only when it helps
Subagents/internal delegation are optional implementation details.
They are useful when they:
- reduce context pollution
- allow parallel side work
- isolate noisy debug/research lanes

They are **not** part of the end-user mental model.

---

## Common workflows

### A) Fix a bug
User says:

```text
Fix the failing order summary total in src/cart/summary.ts and add the right test coverage.
```

Expected UKit behavior:
1. activate debug/testing lane if relevant
2. use the index to find the target + related test files
3. patch the smallest relevant area
4. run targeted verification first

### B) Review code
User says:

```text
Review this auth permission change for regressions.
```

Expected UKit behavior:
1. activate review/security lane if relevant
2. localize files with the index
3. inspect risky shared abstractions and related tests
4. avoid unrelated broad reads

### C) Clone/follow pattern
User says:

```text
Create supplier detail page similar to customer detail page.
```

Expected UKit behavior:
1. use the index to find the closest analog page
2. open shared abstractions and related tests
3. follow existing project structure instead of generating generic code

### D) Docker / packaging
User says:

```text
Package this app into Docker with a Dockerfile and docker compose setup.
```

Expected UKit behavior:
1. auto-load the hidden Docker packaging lane
2. still use the source-code index first to identify entrypoints, env, ports, services
3. generate packaging assets that match the real app

### E) DuraOne style
User says:

```text
Làm theo kiểu duraone cho màn agreement này.
```

Expected UKit behavior:
1. if the DuraOne skill is installed, auto-load it
2. use DuraOne references only when the repo actually matches that domain/shape
3. keep the user away from manual skill selection

### F) Continue / what next

User says:

```text
Project đang ở đâu, làm gì tiếp?
```

Expected UKit behavior:
1. auto-load the hidden next-step lane
2. read `docs/STATUS.md` first and show whether it is fresh, possibly stale, stale, or missing
3. read `docs/TASKS.md` only when selecting queued work or when status points at queued tasks
4. suggest only a few actionable next candidates
5. if status/tasks are stale, verify with source/index before treating any candidate as authoritative
6. if the prompt names a concrete bug/feature/review target, keep the concrete workflow primary instead of producing a global roadmap

---

## What users should NOT need to do

Users should not need to:
- remember `/ukit`-style slash commands
- remember skill names
- choose subagents manually
- know router/helper filenames
- manually orchestrate verification order

If UKit requires that, the UX is drifting away from the product goal.

---

## One-line summary

> `ukit install`, then ask naturally. UKit should auto-pick the right hidden skill, use the source-code index to find files fast, and verify only as broadly as needed.
