# UKit 1.1.6 Release Sign-off

Date: 2026-04-23
Status: ready for release packaging / publish
Release owner lane: hidden runtime root cleanup
Release name: **Hidden Runtime Root**

## Release decision

UKit **v1.1.6** is the correct patch release for hiding the shared runtime root and migrating legacy installs safely.

This is the right product shape because it:

- removes the confusing visible root `ukit/` folder from normal installs
- keeps `.claude/ukit/` focused on shipped helper/index/hook machinery
- preserves the same teammate workflow: **`ukit install`**

## What is considered ready in 1.1.6

### 1) Hidden shared runtime root

Installed projects now place runtime state under:

- `.ukit/`

instead of visible root:

- `ukit/`

### 2) Safe reinstall migration

Rerunning `ukit install` now migrates legacy runtime assets from old `ukit/` into `.ukit/` when the target paths are available, without force-overwriting newer runtime state.

### 3) Docs / tests / release smoke aligned

Current install/runtime docs, uninstall/gitignore ownership handling, manifest targets, and packed-artifact smoke now all agree on the same hidden runtime layout.

## What remains intentionally unchanged

The following are **not** part of this patch release:

- a new teammate command surface
- moving runtime state into `.claude/ukit/`
- changes to the owned npm scope (`@ngockhoale/ukit`)
- feature expansion beyond runtime-root cleanup + migration safety

## Verification evidence

The final sign-off for v1.1.6 is based on fresh local release verification:

```bash
yarn release:verify
```

Result at sign-off:

- artifact smoke: **1 test file / 6 tests passed**
- core suite: **38 test files / 592 tests passed**
- local `npm pack --dry-run --json`: **passed**
  - package id: **`@ngockhoale/ukit@1.1.6`**
  - packed size: **1,542,294 bytes**
  - unpacked size: **4,786,498 bytes**
  - packed file count: **344**
  - tarball filename: **`ngockhoale-ukit-1.1.6.tgz`**

## Final statement

**Sign-off outcome:** UKit `1.1.6` is approved as the clean follow-up release that hides the shared runtime under `.ukit/`, preserves the same `ukit install` contract, and migrates legacy visible runtime roots safely.
