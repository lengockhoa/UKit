# UKit 1.1.5 Release Notes

Date: 2026-04-23
Audience: public / GitHub release readers
Status: ready for release packaging / publish
Release name: **Owned-Scope npm Distribution Alignment**

## Headline

**UKit 1.1.5 moves the npm distribution to `@ngockhoale/ukit`:** maintainers get a publishable owned scope, while the real teammate workflow inside projects stays exactly the same — **`ukit install`**.

## Summary

UKit 1.1.4 already shipped the recovery-safe output compaction runtime lane.
The next blocker was not product behavior.
It was release distribution.

This patch release keeps the code/runtime contract intact while making the package publishable under an owned npm scope:

- published package name: `@ngockhoale/ukit`
- installed CLI binary: `ukit`
- in-project workflow: `ukit install`

## What’s new in 1.1.5

### 1) npm package identity now uses an owned scope

The package is now prepared for publication as:

- `@ngockhoale/ukit`

This avoids the unresolved publish blocker on `@ukit/cli` while preserving UKit branding at the product/CLI level.

### 2) The end-user workflow does not change

The package distribution name changed, but the actual command teammates use after installation does not:

```bash
ukit install
```

That means UKit still honors the core rule:

- one remembered command for normal humans
- all routing/runtime complexity stays internal

### 3) Release history stays clean

UKit does **not** rewrite the already-pushed `v1.1.4` GitHub tag.

Instead, the package-identity change is promoted as a clean follow-up patch release so:

- Git history stays honest
- GitHub release history stays stable
- npm distribution can move forward without force-retagging

## What does not change

UKit 1.1.5 does **not** change:

- runtime behavior
- install hooks
- output compaction/recovery behavior
- skill routing strategy
- the teammate-facing `ukit install` contract

This is a packaging/distribution correction release, not a feature expansion release.

## Bottom line

**UKit 1.1.5 is a distribution-alignment patch:** publish from an owned npm scope, keep the same `ukit` binary, keep the same install-first user workflow, and avoid rewriting the already-completed `1.1.4` release history.

## Verification snapshot

Fresh local release verification completed in-repo:

- `yarn release:verify`

At the time of this release note, the verified repo state is:

- artifact smoke: **1 test file / 6 tests passed**
- core suite: **38 test files / 588 tests passed**
- local `npm pack --dry-run --json`: **passed**
  - package id: **`@ngockhoale/ukit@1.1.5`**
  - packed size: **1,541,455 bytes**
  - unpacked size: **4,782,467 bytes**
  - packed file count: **344**
  - tarball filename: **`ngockhoale-ukit-1.1.5.tgz`**
