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

## Golden rules for prompts

### Good prompts
- `Fix the failing invoice export in src/features/billing/exportInvoice.js and keep the current CSV format.`
- `Review this auth token change for regressions and security issues.`
- `Add a new screen similar to src/pages/CustomerDetail.vue for suppliers.`
- `Create Dockerfile and docker compose for this Nuxt app and include healthcheck.`
- `Làm theo kiểu duraone cho agreement composable và API này.`

### Weak prompts
- `fix this`
- `do review`
- `make feature`

UKit should still try to help, but clearer prompts make routing/indexing much faster.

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
4. avoid wasting time on unrelated broad reads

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

## Speed + token efficiency rules

UKit should optimize for **fast resolution without waste**.

That means:
- do not read the whole repo by default
- do not activate every possible skill
- do not run the whole test suite when 1 related test is enough
- do not delegate work unless delegation is actually cheaper or faster
- do use powerful lanes when they provide real value

The goal is **not** “use fewer tokens at all costs”.
The goal is **do not waste tokens**.

---

## Maintainer guidance

When improving UKit itself:
- keep `ukit install` as the single remembered command
- keep the source-code index as priority #1 for navigation
- keep hidden skills hidden unless a maintainer is debugging UKit
- ship improvements into template_project/, hooks, and router behavior so teammates do not need retraining
- document meaningful changes in `docs/MEMORY.md` and `docs/WORKLOG.md`

---

## One-line summary

> `ukit install`, then ask naturally. UKit should auto-pick the right hidden skill, use the source-code index to find files fast, and verify only as broadly as needed.
