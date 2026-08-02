# TASK-003 — runtimeConfig: derive the default `version` from package.json (kills the 1.5.2 drift)

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1 Finding 3, §3 TASK-003

## Goal

`src/core/runtimeConfig.js:52` hardcodes `version: '1.5.2'` while `package.json` is `1.6.5`. Whenever
`.ukit/storage/config.json` is missing or invalid, `loadRuntimeConfig` falls back to these defaults
and `ukit status` prints `UKit v1.5.2 — Status`. Make the default read `package.json` so the drift
cannot recur at the next release, and pin it with a test.

## Target Files

- `src/core/runtimeConfig.js` — replace the `version: '1.5.2'` literal in
  `buildDefaultRuntimeConfig` with the version read from `package.json`.

### Reproduction (run this first, expect the bug)

```bash
node --input-type=module -e "
const { buildDefaultRuntimeConfig } = await import('./src/core/runtimeConfig.js');
const { createRequire } = await import('node:module');
const pkg = createRequire(import.meta.url)('./package.json');
console.log('default config version:', buildDefaultRuntimeConfig().version);
console.log('package.json version:  ', pkg.version);
"
```

Today prints `1.5.2` vs `1.6.5`.

### Implementation notes

- Read once at module load, top of file:
  ```js
  import { createRequire } from 'node:module';
  const require = createRequire(import.meta.url);
  const { version: PACKAGE_VERSION } = require('../../package.json');
  ```
  `../../package.json` resolves from `src/core/` to the package root in-repo and in the published
  tarball (`bin/ukit` already reads the same file). Do not use a runtime `fs` read — the function is
  synchronous and called from hot paths.
- Use `PACKAGE_VERSION` as the default only. `mergeObjects` must keep letting an explicit
  `overrides.version` win, exactly as today.
- Change nothing else in the default tree and nothing in `validateRuntimeConfig`.
- Do not touch `templates/ukit/storage/config.json` — it already renders `{{ukit.version}}`.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | `default runtime config version equals package.json version` | RED before fix (`1.5.2` !== `1.6.5`); GREEN after — `buildDefaultRuntimeConfig().version === pkg.version` | `createRequire(import.meta.url)('../../package.json')` |
| 2 | edge | `an explicit version override still wins` | `buildDefaultRuntimeConfig({ version: '9.9.9' }).version === '9.9.9'` | override object |
| 3 | edge | `a non-object override argument falls back to the package version` | `buildDefaultRuntimeConfig(null).version` and `buildDefaultRuntimeConfig('nope').version` both `=== pkg.version` | `null`, `'nope'` |
| 4 | happy | `the defaults still validate` | `validateRuntimeConfig(buildDefaultRuntimeConfig()).valid === true` and `errors` is empty | no override |
| 5 | happy | `no stale version literal remains in the source` | the source text of `src/core/runtimeConfig.js` does not contain `'1.5.2'` | `fs.readFile` of the module, asserted in-test |

## Test Files

- `tests/core/runtimeConfigVersion.test.js` — **new file**, owns all 5 cases. Do **not** edit
  `tests/core/runtimeConfig.test.js` or `tests/core/runtimeConfigCompactDefault.test.js` (regression
  guards only), and do not edit `tests/core/packageVersion.test.js`.

## Verification Commands

```bash
yarn test tests/core/runtimeConfigVersion.test.js
yarn test tests/core/runtimeConfig.test.js tests/core/runtimeConfigCompactDefault.test.js tests/core/packageVersion.test.js
yarn test tests/cli/statusCommand.test.js tests/cli/doctorCommand.test.js
yarn test:release-core
grep -n "1\.5\.2" src/core/runtimeConfig.js   # must print nothing
node ./bin/ukit status                        # must print "UKit v1.6.5 — Status"
```

## Acceptance Criteria

- [ ] All 5 test cases PASS; case 1 was observed RED before the fix (RED output pasted into the
      Executor Report).
- [ ] `grep -n "1\.5\.2" src/core/runtimeConfig.js` returns nothing.
- [ ] `node ./bin/ukit status` prints `UKit v1.6.5 — Status`.
- [ ] `package.json`, `CHANGELOG.md` and `templates/**` are untouched (no version bump in this task).
- [ ] `yarn test:release-core` green.
- [ ] Only `src/core/runtimeConfig.js` and `tests/core/runtimeConfigVersion.test.js` appear in
      `git status --porcelain`.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

---

## Discussion

### 2026-08-02 · planner · claude-opus-5

Confirmed the drift is a lone literal: `grep -rn "1\.5\.2" src/ templates/ tests/` matches only
`src/core/runtimeConfig.js:52` (plus an unrelated comment in `packageArtifact.test.js`). Nothing
asserts `1.5.2`, so this is safe to change.

→ @executor: this task owns `src/core/runtimeConfig.js` in Wave 1. **TASK-004 edits the same file in
Wave 2** — finish and commit this task before TASK-004 starts, so the two never race.

→ @reviewer: case 5 is the real guard. Without it, a future release re-introduces the literal and
nothing notices.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.
-->
