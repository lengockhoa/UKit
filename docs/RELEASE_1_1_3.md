# UKit 1.1.3 Release Notes

Date: 2026-04-22
Audience: public / GitHub release readers
Status: ready for release packaging

## Headline

**UKit 1.1.3 makes the fast path actually faster:** Vietnamese prompts route more reliably into English-heavy codebases, localized simple tasks pull less unnecessary context, and Claude/Codex/OpenCode verification lanes waste less startup I/O — while the team workflow still stays as simple as **`ukit install`**.

## Summary

UKit 1.1.2 made the shared runtime real.
UKit 1.1.3 focuses on the next practical bottleneck: **latency and over-reading on normal coding work**.

This release improves the “first useful action” path by:

- making retrieval/routing more Vietnamese-friendly
- tightening the simple direct-target context fast path
- skipping redundant previous-context / recent-output / lockfile-probe work when it does not change the outcome
- keeping the same behavior aligned across source runtime, shipped helpers, and the Claude hook lane

The product contract does **not** change:

```bash
ukit install
```

End users still should not need to learn helper commands, route names, or skill IDs.

## What’s new in 1.1.3

### 1) Vietnamese prompts now match English-heavy codebases better

UKit now adds shared Unicode-aware normalization plus compact Vietnamese alias expansion for query/routing intent.

That helps when the user writes requests such as:

- `sửa cache route helper này`
- `kiểm tra permission flow`
- `đọc ít thôi và thêm coverage`

while the real codebase still uses English-heavy:

- symbols
- file paths
- test names
- implementation terminology

This means users can keep writing naturally in Vietnamese without forcing a manual switch to English just to get decent retrieval.

### 2) Localized simple tasks stay more localized

For simple/trivial direct-target lanes where UKit already has enough evidence from the target file and related tests, v1.1.3 keeps the bundle tighter by avoiding unnecessary widening into:

- shared abstractions
- analog files
- extra memory/context injection
- recent-output replay

This helps the common “fix one failing test / update one file / keep reading small” lane feel less draggy.

### 3) Redundant startup verification I/O is lower

UKit now reuses declared `packageManager` metadata instead of probing every lockfile candidate just to derive the same verification commands.

That optimization now applies consistently across:

- shipped `route-task`
- shipped `verify-context`
- source verification planning
- Claude `skill-router` hook

So the runtime does less avoidable `package.json` / lockfile bookkeeping before getting to the actual next action.

### 4) Cross-adapter behavior stays aligned

The same fast-path ideas now exist across the main orchestration surfaces:

- source runtime
- installed helpers
- Claude hook routing

That matters because UKit is supposed to help the same repo feel coherent inside:

- Claude Code
- OpenAI Codex
- OpenCode
- Antigravity

not optimize one tool while the others still pay obvious overhead.

## What does **not** change

UKit 1.1.3 does **not** turn into reckless “skip context and hope” behavior.

The release still keeps these guardrails:

- quality first
- targeted verification before broad verification
- one-command human workflow
- internal helpers remain internal
- non-trivial work still reads deeper than trivial/simple work

This is a latency/reading-discipline release, not a “cut every safety check” release.

## Why this release exists

Local evidence on the UKit repo suggested the raw index engine itself was already fast.

The stronger problem was:

- adapters or helpers doing too much startup/context work before acting
- Vietnamese prompts not matching English-heavy code symbols as well as they should
- simple direct-target tasks still paying some non-essential orchestration overhead

UKit 1.1.3 is the release that attacks those specific sources of friction first.

## Bottom line

**UKit 1.1.3 is a production-focused latency and retrieval polish release:** it preserves the safer shared runtime introduced in 1.1.x, but makes the common “small real coding task” lane cheaper, tighter, and more multilingual-friendly — without changing the teammate promise that normal humans still just run `ukit install`. 
