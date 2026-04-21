# UKit 1.1.2 Release Sign-off

Date: 2026-04-22
Status: Ready for release packaging / tagging
Release owner lane: compact + compress runtime hardening

## Release decision

UKit **v1.1.2** is approved as a **release-ready compact/compress upgrade** on top of the safe 1.1.0 runtime foundation.

This release is considered ready because it improves real runtime behavior while staying inside UKit’s product guardrails:

- **quality first**
- speed gains without reckless shortcuts
- token savings without wasteful context loss
- end users still only need **`ukit install`**

## What is considered ready in 1.1.2

### 1) Threshold compact pressure lane

The release now includes a live compact-pressure planner/runtime path with:

- soft threshold from runtime config
- hard threshold about **20% above** soft
- hysteresis to avoid rapid phase flapping
- cooldown reuse for repeated similar compact plans
- layered compact plans instead of one-shot blind truncation

### 2) Smarter compact preservation rules

The runtime now preserves critical anchors first:

- active task
- key decisions
- important rules
- next step
- current code focus

This is the correct product tradeoff for UKit: save tokens, but not by damaging output quality.

### 3) Pressure-aware memory recall

Shared memory recall now shrinks itself under hard compact pressure while still preserving:

- current project anchor
- key project decisions
- relevant session continuation

Lower-value extras are trimmed before critical anchors are lost.

### 4) Live output compression + reuse

The runtime now turns noisy Bash output into reusable compact summaries and can bridge that recent output into continuation/routing flows.

This reduces repeated terminal noise without hiding the signals that matter for debugging or verification.

### 5) Maintainer visibility

`ukit status` now gives meaningful visibility into:

- compact history
- threshold compact runs
- prompt cache usage
- output compression usage
- runtime context pressure

This is important because 1.1.2 is no longer “config vision only”; maintainers can now inspect real runtime behavior.

## What remains intentionally conservative

The following are **still intentionally not treated as reckless full automation**:

- blind global context compression
- aggressive dropping of unresolved critical context
- universal compression of every prompt region
- any end-user workflow expansion beyond `ukit install`

This is correct for the release.

## Verification evidence

The current release-ready sign-off is based on local repo verification:

### Core/full suite

```bash
npm test
```

Result at sign-off:

- **39 test files passed**
- **578 tests passed**

### Artifact/release-facing checks

Verified in-repo via:

- package artifact smoke matrix
- local `npm pack --dry-run --json`

The default release verification lane is now intentionally **local-first** and does **not** require touching npmjs during normal release readiness checks.

## Release bar considered passed

v1.1.2 is considered release-ready because these bars are met:

- compact/compress runtime slice is live
- threshold compact lane is tested
- pressure-aware recall is tested
- package artifact smoke passes
- full repo suite passes
- end-user UX still centers on `ukit install`
- no known blocker remains in the compact/compress ship lane

## Final statement

**Sign-off outcome:** UKit `1.1.2` is approved for release packaging/tagging as a conservative but meaningful live compact/compress upgrade over `1.1.0`.

The recommended maintainer posture is:

- ship the smarter runtime
- keep the human workflow unchanged
- continue future optimization only when it preserves or improves output quality
