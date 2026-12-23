# UKit Production Release Checklist

Maintainer-facing only.

For normal teammates, the workflow remains:

```bash
ukit install
```

This checklist exists so maintainers can ship a production release **without** pushing extra commands or complexity onto the team.

---

## 1) Product invariants to re-check

Before release, confirm these are still true:

- Team-facing guidance still centers on **one remembered command**: `ukit install`
- Source-code **index remains priority #1** for code/file/test discovery
- Hidden skills remain hidden and auto-load from prompt + tool/file evidence
- Docker / DuraOne / docs / security lanes still route automatically when relevant
- Verification stays scoped first (related tests before broad blanket runs)
- Reinstall behavior prunes stale managed outputs instead of accumulating drift

---

## 2) Mandatory verification commands

Run from the repo root.

### Single-command maintainer helper

If you want the whole release bar in one command, run:

```bash
yarn release:verify
```

This executes the checks below in sequence and stops on first failure. Its real step labels (`scripts/release/release-steps.mjs`) are:

1. Rendered instructions up to date (`yarn docs:render:check`)
2. Live documentation preflight (headers, budgets, current status)
3. Consistency suite (`tests/consistency`)
4. Artifact smoke (`yarn test:artifact`)
5. Doc contracts (`tests/consistency/docContracts.test.js`)
6. Handoff isolated lane (`yarn test:handoff`)
7. Core test suite batches
8. Local package dry-run, which is `npm pack --dry-run --json` and is NOT `npm publish --dry-run`
9. Security check (`yarn security:check`): known advisories of every shipped npm package and native crate, and credentials in packed files; a source that cannot be reached fails the step

That keeps release verification faster without dropping coverage and avoids touching npmjs during the normal release-ready lane.

### Core automated suite

```bash
yarn test:release-core
```

### Release-artifact smoke matrix

```bash
yarn test:artifact
```

This must prove that the packed npm artifact can:
- include every declared publish file
- run `ukit install`
- ship working index helpers
- route a Docker task from the packed artifact
- support default adapters
- support nested DuraOne activation

### Local package dry-run

Use a writable temp cache if the local npm cache is dirty or permission-broken:

```bash
npm_config_cache=/tmp/ukit-npm-cache npm pack --dry-run --json
```

Pass criteria:
- no missing-file/install failure
- no packaging/runtime blocker
- tarball contents look sane for a public release

### Optional registry / publish dry-run

Only run this when you are intentionally preparing a real public publish and you explicitly want the npm-registry-facing check.
Do **not** make this part of the default repo verification path.

```bash
npm_config_cache=/tmp/ukit-npm-cache npm publish --dry-run
```

---

## 3) Manual smoke checks worth doing

These are optional if automation already covers them, but useful before a major release.

### Core/default project

- temp React/Vue app
- run `ukit install`
- confirm:
  - `CLAUDE.md`
  - `AGENTS.md`
  - `.claude/ukit/index/*`
  - `.codex/settings.json`

### DuraOne-shaped project

- nested layout such as `apps/web/FE_DuraOne/...`
- run `ukit install`
- confirm hidden DuraOne skill installs
- confirm routed task output includes `duraone`

### Docker intent

- from an installed temp project, run the shipped route helper
- confirm Docker/containerization prompts route to `docker-packaging`

---

## 4) Version + release prep

Before publishing:

1. choose release type
   - patch
   - minor
   - major
2. bump `package.json` version
3. confirm scoped publish metadata is release-safe:
   - `publishConfig.access=public`
   - `repository`, `homepage`, `bugs`, and `license` metadata are present
   - root `LICENSE` file exists
4. update release notes / changelog:
   - `CHANGELOG.md`
   - any version-specific release overview doc if you are publishing one
5. make sure README/docs match the actual released behavior
6. record meaningful production changes in:
   - `docs/MEMORY.md`
   - `docs/WORKLOG.md`

---

## 5) Publish steps

Release chain (one consistent order):

1. Bump the version, update `CHANGELOG.md`, run `yarn docs:render`.
2. `yarn release:verify` (it includes a *pack* dry-run; that is not a publish dry-run) -> PASS `result.json`.
3. Independent review APPROVED on the exact candidate fingerprint -> receipt `.ukit/storage/release/receipt-<version>.json`. Receipt contract (`scripts/release/publish-guard-core.mjs`): schema `ukit-release-review-receipt/1`; candidate fingerprint equal to the verify run's; `reviewer.model` differs from the executor model; a native reviewer session message cited with a `contentSha256`; a transcript containing the fingerprint.
4. Commit, tag, push the branch and tags.
5. `gh release create`.
6. `npm publish --dry-run`, then `npm publish`. `prepublishOnly` runs the publish guard, which needs a verify PASS and the APPROVED receipt, and it also runs on `--dry-run`, so both commands take the same env:

```bash
export UKIT_RELEASE_VERIFY_RESULT=<path to result.json>
export UKIT_RELEASE_REVIEW_RECEIPT=.ukit/storage/release/receipt-<version>.json
npm publish --dry-run
npm publish
```

7. Parity: `npm view @ngockhoale/ukit version`, the GitHub Release and the git tag all equal `package.json`; `node scripts/release/verify-release.mjs --post-publish` PASS.
8. Consumer install check in a fresh temp project.

A GitHub Release alone is never "done"; completion needs all of the parity and consumer checks above.

If the package is public and scoped, make sure publish access is configured correctly for your registry workflow.

---

## 6) Post-publish validation

After publishing:

1. install the released package in a fresh temp project
2. run:

```bash
ukit install
```

3. confirm:
   - install succeeds
   - shipped index builds
   - hidden skill routing still works
   - no release-only missing-file issue appears

---

## 7) Release bar

Call UKit production-ready only when all of these are true:

- repo suite passes
- packed artifact passes smoke tests
- local `npm pack --dry-run --json` passes cleanly
- docs and runtime behavior still honor the one-command team UX
- no known blocker remains for install, index, routing, or adapter runtime

---

## 8) One-line maintainer reminder

> Ship sophistication into UKit, but keep the human-facing workflow simple: `ukit install`, then natural-language work.
