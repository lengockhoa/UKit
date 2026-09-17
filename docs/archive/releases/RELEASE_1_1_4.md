# UKit 1.1.4 Release Notes

Date: 2026-04-23
Audience: public / GitHub release readers
Status: ready for release packaging
Release name: **Recovery-Safe Output Compaction**

## Headline

**UKit 1.1.4 adds recovery-safe output compaction:** noisy command output still gets compressed to save tokens, but high-value raw output now remains recoverable from the shared runtime when the compact summary is not enough — while the teammate workflow still stays as simple as **`ukit install`**.

## Summary

UKit 1.1.2 made compact/compress runtime behavior real.
UKit 1.1.3 made the common fast path tighter and more multilingual-friendly.
UKit 1.1.4 hardens the next practical gap: **safe recovery when compact summaries are not enough**.

This release improves the runtime by:

- preserving raw high-value tool output under the existing shared runtime cache
- attaching recovery metadata to the same `output-history` lane UKit already uses
- surfacing a compact `Full output:` hint only when it still keeps net token savings honest
- keeping source runtime logic and the shipped Claude hook aligned instead of inventing a second recovery subsystem

The product contract does **not** change:

```bash
ukit install
```

End users still should not need to learn log-recovery commands, proxy modes, or UKit internals.

## What’s new in 1.1.4

### 1) High-value raw tool output is now recoverable

When command output is worth preserving — especially failures, large raw outputs, or unusually high-savings compaction cases — UKit now stores the raw output in:

- `ukit/storage/cache/tee/`

This gives the runtime a safe recovery path without forcing a blind rerun of the original command.

### 2) Recovery stays inside the existing output-history lane

UKit does **not** add a second “recent logs” system for this release.

Instead, recovery metadata now rides on the same shared runtime lane already used for compressed command summaries:

- `ukit/storage/cache/output-history.json`

Entries can now carry recovery fields such as:

- whether raw output was preserved
- where the preserved output lives
- how large the raw artifact is
- why UKit decided recovery was worth keeping

That means the runtime stays lean and route-aware instead of splitting the same concept across multiple caches.

### 3) Compact summaries can point to the raw output when it is still worth it

If UKit can still save tokens honestly after adding a recovery hint, the compact summary now includes:

- `Full output: ukit/storage/cache/tee/...`

If adding that hint would erase the token savings, UKit keeps the raw artifact and metadata anyway but skips inflating the inline summary.

This is the right product tradeoff:

- quality first
- still save tokens
- do not pretend “compact” is helpful if it stops being compact

### 4) Maintainers can now see recovery activity in status

`ukit status` now reports output-compaction recovery counts in addition to the existing savings metrics.

That helps maintainers answer:

- how often the runtime preserved raw evidence
- whether the recovery lane is actually being used
- whether future tuning should target quality or noise reduction next

## What does **not** change

UKit 1.1.4 does **not** become a standalone proxy product.

This release still keeps these guardrails:

- quality first
- one-command human workflow
- no new required end-user commands
- no second runtime history system
- no reckless “compact everything” behavior

This is a recovery-hardening release, not a workflow-expansion release.

## Why this release exists

Research against RTK showed that UKit already had most of the right compact/compress primitives:

- command-aware output profiles
- prompt-cache reuse
- shared recent-output routing
- runtime status visibility

The missing value was not “more compression.”
It was **safe recovery** when compressed output stops being enough.

UKit 1.1.4 is the release that fills that gap without abandoning the install-first design.

## Bottom line

**UKit 1.1.4 is a recovery-hardening runtime release:** it preserves the existing compact/compress architecture, but adds a safer raw-output recovery path so UKit can save tokens without throwing away the evidence needed to debug or continue work accurately.

## Verification snapshot

Fresh local release verification completed in-repo:

- `yarn release:verify`

At the time of this release note, the verified repo state is:

- artifact smoke: **1 test file / 6 tests passed**
- core suite: **38 test files / 588 tests passed**
- local `npm pack --dry-run --json`: **passed**
  - packed size: **1,541,056 bytes**
  - unpacked size: **4,781,286 bytes**
  - packed file count: **344**
