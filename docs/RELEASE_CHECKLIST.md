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

This executes the same checks below in sequence and stops on first failure.
It runs the packed-artifact smoke, then a `Doc contracts` step validating `manifests/documentation.yaml` via `tests/consistency/docContracts.test.js`, then the core Vitest suite without rerunning that same artifact test, then a local `npm pack --dry-run --json` packaging check.
That keeps release verification faster without dropping coverage and avoids touching npmjs during the normal release-ready lane.

### Core automated suite

```bash
yarn test:release-core
```

### Release-artifact smoke matrix

```bash
yarn test tests/integration/packageArtifact.test.js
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
  - `.antigravity/skills` symlink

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

Typical sequence:

```bash
# final confidence check
yarn test
npm_config_cache=/tmp/ukit-npm-cache npm pack --dry-run --json

# real publish (when credentials + registry are ready)
npm publish
```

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
