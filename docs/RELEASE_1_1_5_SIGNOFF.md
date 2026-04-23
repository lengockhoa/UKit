# UKit 1.1.5 Release Sign-off

Date: 2026-04-23
Status: ready for release packaging / publish
Release owner lane: owned-scope npm distribution alignment
Release name: **Owned-Scope npm Distribution Alignment**

## Release decision

UKit **v1.1.5** is the correct patch release for npm package identity realignment.

This is the right product shape because it:

- keeps the already-pushed `v1.1.4` history intact
- moves npm publication onto a maintainer-owned scope
- preserves the same human-facing workflow: **`ukit install`**

## What is considered ready in 1.1.5

### 1) Owned-scope package publication surface

The package is prepared to publish as:

- `@ngockhoale/ukit`

### 2) CLI/user contract remains unchanged

The shipped binary remains:

- `ukit`

and the teammate workflow remains:

- `ukit install`

### 3) Docs/install surfaces are aligned

Current install guidance now points maintainers at:

```bash
npm install -g @ngockhoale/ukit
```

## What remains intentionally unchanged

The following are **not** part of this patch release:

- runtime feature changes
- additional commands
- hook/routing redesign
- release-history rewrite of `v1.1.4`

## Verification evidence

The final sign-off for v1.1.5 is based on fresh local release verification:

```bash
yarn release:verify
```

Result at sign-off:

- artifact smoke: **1 test file / 6 tests passed**
- core suite: **38 test files / 588 tests passed**
- local `npm pack --dry-run --json`: **passed**
  - package id: **`@ngockhoale/ukit@1.1.5`**
  - packed size: **1,541,455 bytes**
  - unpacked size: **4,782,467 bytes**
  - packed file count: **344**
  - tarball filename: **`ngockhoale-ukit-1.1.5.tgz`**

## Final statement

**Sign-off outcome:** UKit `1.1.5` is approved as the clean follow-up release to publish under `@ngockhoale/ukit` while preserving the same `ukit install` product contract.
