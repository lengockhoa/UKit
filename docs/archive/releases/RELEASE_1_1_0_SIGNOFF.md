# UKit 1.1.0 Production Sign-off

Date: 2026-04-21
Status: Approved for production ship
Release owner lane: repo/runtime hardening

## Release decision

UKit **v1.1.0** is signed off for production ship as a **safe runtime foundation release**.

This release is intentionally focused on the parts that can be shipped confidently without harming end-user workflow:

- shared project-local runtime under `ukit/`
- safer install / doctor / uninstall lifecycle
- maintainer visibility via `ukit status`
- safe file-based memory management via `ukit memory ...`
- safe recall lane via `ukit memory recall "<task>"`
- clearer installed guidance so agents reuse shared runtime state
- UX wording that keeps the team-facing workflow centered on **`ukit install`**

## What is production-ready in 1.1.0

### 1) Shared runtime foundation

Installed projects now get a shared local runtime under `ukit/` for:

- runtime config
- cache files
- shared cross-agent memory
- future compact/token/router features

This runtime is:

- local to the project
- gitignored by default
- readable by supported coding agents locally
- resilient to reinstall and uninstall flows

### 2) Safe maintainer commands

These commands are ready for production support/debug lanes:

- `ukit status`
- `ukit doctor`
- `ukit memory list`
- `ukit memory search "<query>"`
- `ukit memory recall "<task>"`
- `ukit memory forget <id>`
- `ukit memory export`

They are intentionally **maintainer-facing**, not new required end-user workflow.

### 3) Safe memory recall

The shipped recall lane is production-safe for current scope because it was hardened to:

- stay inside the **current project boundary**
- fail closed when `ukit/storage/config.json` is invalid
- return a compact `## Previous Context` block instead of dumping large memory blobs
- do nothing cleanly when no relevant memory exists

### 4) End-user UX remains simple

The end-user product contract is still:

```bash
ukit install
```

After the first install, the only extra expectation is:

- fill the docs baseline once with real project context
- then open the AI tool and work in natural language

No extra command memorization is required for normal teammates.

## What was intentionally NOT auto-wired yet

These items are **not** broadly auto-enabled in live runtime yet, on purpose:

- aggressive automatic compact execution across all adapters
- full live token input/output compression pipeline hooks
- automatic runtime model routing/executor switching
- automatic advisor escalation to expensive models during live tasks
- automatic output validation + retry loop on every response
- broad auto-injection of memory beyond the safe `memory recall` lane

Reason: these features can affect correctness, UX predictability, or cost if wired too early.

For v1.1.0, the release choice is:

> ship the safe runtime foundation first, then auto-wire heavier intelligence only after separate hardening.

## Safety review results

### Audits completed

- production safety audit on runtime + memory surfaces
- memory recall audit for project isolation and config integrity
- UX / help text / install messaging review
- packed artifact verification review

### Real blockers found and fixed before sign-off

1. **Cross-project memory bleed risk**
   - fixed by scoping recall to the current detected project

2. **Corrupt runtime config being masked by defaults**
   - fixed by making recall fail closed with a repair message

No known blocker remains in the audited 1.1.0 ship lane.

## Verification evidence

The following gates were verified in the repo before sign-off:

### Targeted suites

- router core tests
- validation core tests
- memory retrieval tests
- memory command tests
- install/index integration tests
- CLI help/install wording tests

### Real CLI smoke coverage

Validated against temp projects using the real CLI:

- `ukit install`
- `ukit doctor`
- `ukit status`
- `ukit memory list`
- `ukit memory recall "<task>"`
- corrupted runtime config handling
- reinstall health

### Full release gate

```bash
yarn release:verify
```

Release sign-off requires this command to pass because it covers:

- packed artifact smoke
- release-core test suite
- `npm publish --dry-run`

Fresh sign-off rerun status: **passed on 2026-04-21**.

## Ship criteria that are considered passed

v1.1.0 is considered ready only because these bars are currently met:

- version bumped to `1.1.0`
- release-facing docs and install messaging aligned with actual behavior
- shared runtime files install correctly
- doctor validates runtime health
- recall is scoped and fail-closed
- packed npm artifact includes required files
- release verification passes
- no known install/runtime blocker remains in the signed-off scope

## End-user expectation after ship

What the end user should experience:

1. run `ukit install`
2. if first install, fill `docs/PROJECT.md`, `docs/MEMORY.md`, `docs/WORKLOG.md` once
3. open Claude Code / Codex / Antigravity / OpenCode
4. prompt naturally

What the end user should **not** need to understand:

- memory internals
- runtime config structure
- routing tiers
- compact strategy
- validation internals
- shared cache mechanics

## Maintainer caveat

If someone asks whether **all** v1.1.0 PRD intelligence is already live by default, the honest answer is **no**.

What is shipped now is the production-safe base that supports that roadmap without forcing risky automation onto end users too early.

That is intentional, and correct for this release.

## Final ship statement

**Sign-off outcome:** UKit `1.1.0` is approved to ship to end users as a production-safe runtime foundation release.

The recommended maintainer posture is:

- ship this version
- keep end-user UX centered on `ukit install`
- introduce heavier automation only behind a new hardening pass
