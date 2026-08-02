# TASK-004 — runtimeConfig: make `mergeObjects` refuse `__proto__` / `constructor` / `prototype`

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1 Finding 4, §3 TASK-004

## Goal

`buildDefaultRuntimeConfig` deep-merges the raw JSON of `.ukit/storage/config.json` — a hand-edited
file that gets copied between projects — with plain `merged[key] = value` assignment. `JSON.parse`
keeps `__proto__` as an own property, so a config can swap the prototype of the returned config
object (and of any nested object), and `validateRuntimeConfig` still reports it as valid. Filter the
three dangerous keys out of the merge.

## Target Files

- `src/core/runtimeConfig.js` — `mergeObjects` only (lines ~11-28). No other function changes.

### Reproduction (run this first, expect the bug)

```bash
node --input-type=module -e "
const { buildDefaultRuntimeConfig, validateRuntimeConfig } = await import('./src/core/runtimeConfig.js');
const hostile = JSON.parse('{\"__proto__\": {\"polluted\": \"yes\"}, \"agent\": \"codex\"}');
const cfg = buildDefaultRuntimeConfig(hostile);
console.log('cfg.polluted =', cfg.polluted);
console.log('proto intact:', Object.getPrototypeOf(cfg) === Object.prototype);
console.log('valid:', validateRuntimeConfig(cfg).valid);
const nested = JSON.parse('{\"router\": {\"__proto__\": {\"x\": 1}}}');
console.log('nested cfg.router.x =', buildDefaultRuntimeConfig(nested).router.x);
"
```

Today prints `cfg.polluted = yes`, `proto intact: false`, `valid: true`, `nested cfg.router.x = 1`.
After the fix: `undefined`, `true`, `true`, `undefined`.

### Implementation notes

- In the `for (const [key, value] of Object.entries(override))` loop, `continue` when `key` is
  `__proto__`, `constructor` or `prototype`. Define the blocked set as a module-level
  `const BLOCKED_MERGE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])`.
- Because the guard sits inside `mergeObjects`, it applies at every nesting depth automatically —
  do not add a separate recursive sanitiser.
- The merged object's prototype must remain `Object.prototype` (do **not** switch to
  `Object.create(null)`; `isPlainObject` and JSON round-tripping depend on the current shape — see
  the rejected alternative in PLAN.md §3).
- No legitimate UKit config key uses those names (verified against the full default tree and
  `templates/ukit/storage/config.json`), so no valid config changes behaviour.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | `a top-level __proto__ cannot swap the merged object's prototype` | RED before fix (`cfg.polluted === 'yes'`); GREEN after — `cfg.polluted === undefined` and `Object.getPrototypeOf(cfg) === Object.prototype` | `JSON.parse('{"__proto__":{"polluted":"yes"}}')` |
| 2 | edge | `a nested __proto__ is dropped too` | `buildDefaultRuntimeConfig(JSON.parse('{"router":{"__proto__":{"x":1}}}')).router.x === undefined`; `Object.getPrototypeOf(cfg.router) === Object.prototype` | nested hostile JSON |
| 3 | edge | `constructor and prototype keys are ignored` | `cfg.constructor === Object`; the injected payload is not reachable; `typeof cfg.constructor === 'function'` | `JSON.parse('{"constructor":{"x":1},"prototype":{"y":2}}')` |
| 4 | happy | `legitimate deep overrides still merge` | `cfg.router.defaultModel === 'zzz'`; `cfg.router.advisorModel` retains its default; `cfg.memory.enabled === true` | `{ router: { defaultModel: 'zzz' } }` |
| 5 | happy | `a hostile-but-otherwise-valid config still validates` | `validateRuntimeConfig(cfg).valid === true`; `cfg.agent === 'codex'` (the legitimate sibling key survives) | `JSON.parse('{"__proto__":{"polluted":"yes"},"agent":"codex"}')` |
| 6 | edge | `global Object.prototype is never touched` | `({}).polluted === undefined` after every case above | assert once at the end of the suite |

## Test Files

- `tests/core/runtimeConfigMergeSafety.test.js` — **new file**, owns all 6 cases. Do **not** edit
  `tests/core/runtimeConfigVersion.test.js` (owned by TASK-003), `tests/core/runtimeConfig.test.js`,
  or `tests/core/runtimeConfigCompactDefault.test.js`.

## Verification Commands

```bash
yarn test tests/core/runtimeConfigMergeSafety.test.js
yarn test tests/core/runtimeConfigVersion.test.js tests/core/runtimeConfig.test.js tests/core/runtimeConfigCompactDefault.test.js
yarn test tests/cli/statusCommand.test.js tests/cli/doctorCommand.test.js
yarn test:release-core
```

## Acceptance Criteria

- [ ] All 6 test cases PASS; case 1 was observed RED before the fix (RED output pasted into the
      Executor Report).
- [ ] The reproduction snippet prints `undefined` / `true` / `true` / `undefined`.
- [ ] TASK-003's `tests/core/runtimeConfigVersion.test.js` still passes untouched (no merge conflict
      with the version change in the same file).
- [ ] `mergeObjects` is the only function modified; the returned object's prototype is still
      `Object.prototype`.
- [ ] `yarn test:release-core` green.
- [ ] Only `src/core/runtimeConfig.js` and `tests/core/runtimeConfigMergeSafety.test.js` appear in
      `git status --porcelain`.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-003 — same file (`src/core/runtimeConfig.js`). Wave 2. Do not start until TASK-003 is `done`.

---

## Discussion

### 2026-08-02 · planner · claude-opus-5

Reproduced live; the surprising part is that `validateRuntimeConfig` returns `valid: true` for the
polluted object, so the existing "invalid config → fall back to defaults" safety net in
`loadRuntimeConfig` never fires. That is why this needs a fix in the merge rather than in the
validator.

Sequenced after TASK-003 purely for the file-ownership rule in PLAN.md §2 — the two edits are
independent in content and touch different lines.

→ @executor: `Object.entries` on a `JSON.parse` result *does* include `__proto__`, which is why the
plain `hasOwnProperty` intuition fails here. Verify by running the reproduction snippet before you
touch anything.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.
-->
