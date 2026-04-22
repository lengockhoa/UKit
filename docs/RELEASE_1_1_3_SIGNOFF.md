# UKit 1.1.3 Release Sign-off

Date: 2026-04-22
Status: Ready for release packaging / tagging
Release owner lane: latency + retrieval hardening

## Release decision

UKit **v1.1.3** is approved as a **production-focused latency and retrieval polish release** on top of the safe 1.1 runtime foundation.

This release is considered ready because it improves the common coding fast path without breaking UKit’s product guardrails:

- **quality first**
- speed gains without reckless shortcuts
- token savings without unnecessary over-reading
- end users still only need **`ukit install`**

## What is considered ready in 1.1.3

### 1) Vietnamese-friendly retrieval/routing

The runtime now includes shared normalization and compact Vietnamese alias expansion so Vietnamese prompts can match English-heavy code paths, symbols, and route signals more reliably.

### 2) More aggressive simple direct-target fast paths

Localized simple/trivial tasks now skip some unnecessary work when UKit already has enough evidence from the direct target and related tests, including:

- extra context widening
- previous-context injection
- recent-output replay

This is the right tradeoff for clearly localized work.

### 3) Lower redundant verification environment I/O

Declared `packageManager` metadata now short-circuits avoidable lockfile fingerprint probing across the main verification/orchestration surfaces.

This keeps helpers/hooks from doing repeated “which package manager is this?” work when the answer is already in `package.json`.

### 4) Better parity across release surfaces

The fast-path behavior is now aligned across:

- source verification planning
- shipped `route-task`
- shipped `verify-context`
- Claude `skill-router` hook

That matters for production because UKit’s value is cross-tool consistency, not isolated speedups in one adapter only.

## What remains intentionally conservative

The following are **still intentionally not treated as reckless automation**:

- blind skipping of necessary context on risky/non-trivial work
- blanket broad verification without scope evidence
- forcing users to switch to English manually
- expanding the teammate-facing workflow beyond `ukit install`

This is correct for the release.

## Verification evidence

The final sign-off for v1.1.3 is based on fresh local release verification:

### Maintainer release gate

```bash
yarn release:verify
```

Result at sign-off:

- artifact smoke: **1 test file / 6 tests passed**
- core suite: **38 test files / 586 tests passed**
- local `npm pack --dry-run --json`: **passed**
  - packed size: **1,537,443 bytes**
  - unpacked size: **4,764,991 bytes**
  - packed file count: **344**

## Release bar considered passed

v1.1.3 is considered release-ready when these bars are met:

- latency/retrieval hardening is implemented in source + shipped runtime surfaces
- package artifact smoke passes
- core suite passes
- local `npm pack --dry-run --json` passes
- end-user UX still centers on `ukit install`
- no known blocker remains for install, routing, context resolution, or verification startup

## Final statement

**Sign-off outcome:** UKit `1.1.3` is approved for release packaging/tagging as a conservative but meaningful latency + retrieval upgrade.

The recommended maintainer posture is:

- ship the tighter fast path
- keep the human workflow unchanged
- continue future optimization only when it preserves or improves output quality
