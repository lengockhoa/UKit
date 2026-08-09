# UKit 2.0.1 Release Notes

Date: 2026-08-10
Audience: public / GitHub release readers
Status: ready for release packaging / publish
Release name: **Superpowers Upgrade — patch**

## Headline

**UKit 2.0.1 is a small patch fixing two Project Pattern Learning CLI gaps found during the 2.0.0 release signoff pass — no new capability, no workflow change.**

## Summary

UKit 2.0.0 shipped Project Pattern Learning (`ukit memory list --pending` / `approve` / `reject`). During its post-release signoff (`docs/RELEASE_2_0_0_SIGNOFF.md`), two real gaps were found in that new surface. Neither is a regression — both are bugs in code that was entirely new in 2.0.0. This patch fixes both.

## What's fixed in 2.0.1

### 1) `approve`/`reject` can now target a non-current project

`ukit memory list --pending` scans every project under the shared `.ukit/storage/memory/` runtime (supports monorepos with multiple detected projects), but `approve`/`reject` only ever resolved candidates against the currently-detected project, with no override. A candidate belonging to a sibling project would show up in `list --pending` and then fail `approve`/`reject` with a confusing "not found" error — the id was real, just scoped to the wrong project.

`approve`/`reject` now accept an optional `--project <id>` flag, matching the flag `hygiene` already had:

```bash
ukit memory approve pc_1a2b3c --project other-project
ukit memory reject pc_1a2b3c --project other-project
```

Omitting the flag keeps the existing behavior: resolve against the current project.

### 2) `ukit memory list` now shows approved conventions

Approving a candidate moves its text into a project's `conventions`, but `ukit memory list`'s per-project summary line never counted or surfaced `conventions` — only `decisions` and tech stack. After an approval there was no CLI-visible confirmation beyond the one-line `Approved <id>.` message.

`ukit memory list` now includes a conventions count in each project's summary line, e.g.:

```
project:demo-project — 3 decisions, 2 conventions — node, vitest
```

## What does not change

UKit 2.0.1 does **not** change:

- the CLI binary name (`ukit`) or the teammate-facing workflow (`ukit install`)
- pattern-learning's human-approval-required scope — nothing is auto-applied
- any other 2.0.0 capability (skill-quality, doctor --skills, hygiene wiring, executing-plans/handoff-planner/code-reviewer changes, skill word-count trim)

## Verification snapshot

Fresh local release verification completed in-repo:

- `yarn test` — **812/812 tests passed** (56/56 files; +2 tests vs. 2.0.0 covering the two fixes above)
- `yarn test:artifact` — **6/6 tests passed**
- `yarn release:verify` — passed
- local `npm pack --dry-run --json`:
  - package id: **`@ngockhoale/ukit@2.0.1`**
  - packed size: **1,684,892 bytes**
  - unpacked size: **5,292,596 bytes**
  - packed file count: **411**
  - tarball filename: **`ngockhoale-ukit-2.0.1.tgz`**

## Upgrade note

If a project already uses UKit 2.0.0, rerun `ukit install` and continue working in natural language — nothing else to do.
