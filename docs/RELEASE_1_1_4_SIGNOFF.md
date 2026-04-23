# UKit 1.1.4 Release Sign-off

Date: 2026-04-23
Status: Ready for release packaging / tagging
Release owner lane: recovery-safe output compaction
Release name: **Recovery-Safe Output Compaction**

## Release decision

UKit **v1.1.4** is approved as a **recovery-hardening compact/compress release** on top of the safe 1.1 runtime foundation.

This release is considered correct in product shape because it strengthens UKit’s guardrails without expanding end-user workflow:

- **quality first**
- speed preserved without reckless shortcuts
- token savings stay honest
- end users still only need **`ukit install`**

## What is considered ready in 1.1.4

### 1) Recovery-safe output compaction

High-value raw tool output can now be preserved under:

- `ukit/storage/cache/tee/`

when the runtime decides the compact summary alone is not enough protection.

### 2) Recovery metadata stays in the existing runtime lane

The release keeps recovery inside the same `output-history` / prompt-cache path instead of creating a second recent-output/history system.

### 3) Inline recovery hints remain token-disciplined

The runtime only adds a compact `Full output:` hint when doing so still preserves net token savings.

### 4) Maintainer visibility improves

`ukit status` now reports recovery counts alongside output-compression savings, so maintainers can see when UKit preserved raw evidence in addition to saving tokens.

## What remains intentionally conservative

The following are **still intentionally not treated as broad automation**:

- universal raw-log preservation for every command
- a second output-history subsystem
- end-user-facing recovery commands
- full proxy-style command rewriting across every supported agent

This is correct for the release.

## Verification evidence

The final sign-off for v1.1.4 is based on fresh local release verification:

```bash
yarn release:verify
```

Result at sign-off:

- artifact smoke: **1 test file / 6 tests passed**
- core suite: **38 test files / 588 tests passed**
- local `npm pack --dry-run --json`: **passed**
  - packed size: **1,541,056 bytes**
  - unpacked size: **4,781,286 bytes**
  - packed file count: **344**

## Release bar to finalize

v1.1.4 is considered release-ready when:

- maintainer `release:verify` passes
- package artifact smoke passes
- core suite passes
- local packaging gate passes
- the one-command human workflow remains intact

## Final statement

**Sign-off outcome:** UKit `1.1.4` is approved for release packaging/tagging as a conservative but meaningful recovery-safe compaction upgrade.
