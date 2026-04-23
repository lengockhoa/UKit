# UKit 1.1.6 Release Notes

Date: 2026-04-23
Audience: public / GitHub release readers
Status: ready for release packaging / publish
Release name: **Hidden Runtime Root**

## Headline

**UKit 1.1.6 hides the shared runtime under `.ukit/`:** installed projects no longer get a confusing visible `ukit/` folder at root, while the real teammate workflow still stays exactly the same — **`ukit install`**.

## Summary

UKit already had two different hidden lanes with different responsibilities:

- `.claude/ukit/` for installed helper/index/hook machinery
- `ukit/` for mutable shared runtime state

The user feedback was correct: the visible `ukit/` root was confusing, easy to mistake for product code, and easy for teammates to delete accidentally.

This patch release keeps the install-first workflow intact while cleaning up the runtime layout:

- runtime root: `.ukit/`
- helper/index root: `.claude/ukit/`
- teammate workflow: `ukit install`

## What’s new in 1.1.6

### 1) Shared runtime is now hidden at `.ukit/`

Installed projects now place the mutable runtime under:

- `.ukit/README.md`
- `.ukit/storage/config.json`
- `.ukit/storage/cache/`
- `.ukit/storage/memory/`

This removes the visible root `ukit/` folder from the normal installed layout.

### 2) `.claude/ukit/` keeps its own responsibility

UKit does **not** merge runtime cache/memory into `.claude/ukit/`.

That folder still owns:

- installed helper scripts
- index helpers
- hook runtime code
- installer metadata / backups under `.claude/ukit/.ukit/`

This keeps shipped helper code separate from generated mutable runtime state.

### 3) Legacy repos migrate safely on reinstall

Rerunning:

```bash
ukit install
```

now migrates legacy runtime assets from old `ukit/` into `.ukit/` when the new target paths are free.

The migration is conservative:

- it moves the shared runtime payload (`README.md`, `storage/`)
- it does **not** overwrite newer `.ukit/` paths
- it keeps unknown user files under old `ukit/`
- it removes old `ukit/` only when it becomes empty after migration/cleanup

## What does not change

UKit 1.1.6 does **not** change:

- the CLI binary name (`ukit`)
- the teammate-facing workflow (`ukit install`)
- the owned npm package scope (`@ngockhoale/ukit`)
- the helper/index contract under `.claude/ukit/`

This is a layout + migration hardening patch, not a new user workflow.

## Bottom line

**UKit 1.1.6 is a workspace-clarity patch:** hide the shared runtime, keep helper code where it already belongs, migrate old installs safely, and preserve the one-command teammate workflow.

## Verification snapshot

Fresh local release verification completed in-repo:

- `yarn release:verify`

At the time of this release note, the verified repo state is:

- artifact smoke: **1 test file / 6 tests passed**
- core suite: **38 test files / 592 tests passed**
- local `npm pack --dry-run --json`: **passed**
  - package id: **`@ngockhoale/ukit@1.1.6`**
  - packed size: **1,542,097 bytes**
  - unpacked size: **4,785,410 bytes**
  - packed file count: **344**
  - tarball filename: **`ngockhoale-ukit-1.1.6.tgz`**
