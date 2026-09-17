# UKit 1.1.2 Release Notes

Date: 2026-04-22
Audience: public / GitHub release readers
Status: ready for release packaging

## Headline

**UKit 1.1.2 turns the 1.1.0 runtime foundation into a live compact/compress upgrade:** safer automatic context pressure handling, lower repeated terminal/context noise, stronger cross-adapter continuity, and better maintainer visibility — while keeping the team workflow as simple as **`ukit install`**.

## Summary

UKit 1.1.0 shipped the production-safe runtime foundation.
UKit 1.1.2 is the next step: it keeps that safety posture, but now wires a real compact/compress slice into runtime behavior.

This means UKit can now:

- compact safe-zone context when sessions get large
- compress noisy command output into reusable summaries
- reuse compact previous-context / recent-output state across adapters
- keep memory recall useful under pressure without dropping critical anchors

The important product contract does **not** change:

```bash
ukit install
```

End users still should not need to understand compact lanes, cache files, routing internals, or pressure state.

## What’s new in 1.1.2

### 1) Threshold-based auto-compact is now live

UKit now ships a real compact-pressure lane instead of only config placeholders.

Key behavior:

- soft threshold comes from the configured compact token threshold
- hard threshold is about **20% above** the soft threshold
- hysteresis + cooldown reduce compact flapping
- compacting stays focused on **safe zones** first:
  - repeated history
  - duplicated context
  - noisy logs / summaries
- active task, key decisions, rules, and current code focus stay priority-first

This is intentionally conservative: quality remains more important than maximal token cutting.

### 2) Compact memory bridge is smarter

When UKit reuses previous context, it now prefers a compact bridge such as:

- `task=...`
- `decision=...`
- `rule=...`
- `next=...`

instead of replaying the entire older context snapshot again.

That reduces repeated token drag while keeping the parts most likely to matter for continuation quality.

### 3) Memory recall is pressure-aware

`ukit memory recall` and the shared recall path now:

- use live input compaction
- reuse prompt cache
- record compaction history
- tighten recall budgets under hard compact pressure
- keep project anchors and key decisions even when lower-value extras are trimmed

This makes recall more practical in long-running sessions without making it reckless.

### 4) Recent output compression is now reusable runtime state

UKit now compresses noisy Bash output into reusable summaries and stores them under shared runtime cache.

This especially helps for outputs such as:

- search / grep style output
- file lists
- tree output
- git summaries
- long test failure logs

The goal is not to hide important signals, but to preserve:

- anchor paths
- failure lines
- actionable next-step clues

while dropping repeated noise.

### 5) Cross-adapter continuity is stronger

Claude Code, Codex, Antigravity, and OpenCode now share richer routed runtime state:

- compact previous context
- recent compressed output
- adapter-aware route identity

This improves continuation quality and lowers the need to recompute or restate the same context when work hops across tools.

### 6) Maintainers can now see the compact/compress lanes working

`ukit status` now exposes more runtime visibility for:

- prompt-cache usage
- output-compression usage
- compact history
- compact-pressure state
- threshold compact runs

That gives maintainers a more truthful view of whether UKit is actually saving context/tokens in practice.

## UKit 1.1.2 vs 1.1.0

| Area | UKit 1.1.0 | UKit 1.1.2 |
|---|---|---|
| Release posture | Production-safe foundation | Foundation + live compact/compress runtime slice |
| Auto-compact | Mostly future-facing | Live threshold-pressure lane |
| Output compression | Limited / not broadly live | Live safe-zone compression + reuse |
| Previous-context reuse | Safe recall lane | Shared compact bridge in runtime flow |
| Memory recall | Safe, compact, manual-first | Compact, cached, and pressure-aware |
| Maintainer observability | Runtime status foundation | Real compact/cache/output metrics |

If you want the detailed internal comparison, see:

- `docs/RELEASE_1_1_2_VS_1_1_0.md`

## Important scope note

UKit 1.1.2 is **not** a reckless “compress everything” release.

It is still intentionally conservative:

- no blind global compaction
- no aggressive dropping of critical context
- no end-user workflow changes
- no requirement for users to learn UKit internals

This is by design and aligns with UKit’s core product principles:

- quality first
- speed optimized without hurting quality
- save tokens without waste
- keep the human workflow centered on `ukit install`

## Verification snapshot

Local release-ready verification completed in-repo:

- `npm test`
- package-artifact smoke matrix passing
- local `npm pack --dry-run --json` packaging gate passing

At the time of this release note, the verified repo state is:

- **39 test files passed**
- **578 tests passed**

## Upgrade note

If a project already uses UKit 1.1.0:

1. rerun `ukit install`
2. keep the docs baseline filled (`docs/PROJECT.md`, `docs/MEMORY.md`, `docs/WORKLOG.md`)
3. continue working in natural language

The point of 1.1.2 is that the runtime gets smarter **without** increasing end-user burden.

## Short public blurb

**UKit 1.1.2 upgrades the 1.1 runtime foundation with live compact/compress behavior: threshold-based safe auto-compaction, reusable command-output summaries, stronger cross-adapter continuity, and better runtime observability — while keeping the team workflow as simple as `ukit install`.**
