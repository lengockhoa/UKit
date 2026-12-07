# UVE - Universal Intelligent Verification Engine

Single engine: `template_project/.claude/ukit/index/uve.mjs` (dependency-free ESM; `src/index/uve.js` re-exports it), wired into
`test-batches.mjs` as `plan|run --changed [--since <ref>] [--explain [file]] [--json]`. Discovery, batching and execution reuse the existing runner.

## Invariant
Every test file the runner lists gets exactly one status: `executed`, `cached`, `unaffected` or `required`. `assertInvariant` throws if the sum differs from
the universe or a file is dropped/unknown. A ranker can only add `required`; removals are ignored and recorded.

## Impact model
Changed files = git (staged + unstaged + untracked) vs `--since`/HEAD, minus UKit-generated paths (`docs/memory/topics/**`, `.cache/**`,
`.ukit/storage/**` except `config.json`). Reverse import closure over `.cache/index/imports.json` selects affected tests.

All tests become `required` when: index missing/inconsistent/older than a changed file or content hash mismatch; changed file not in the import graph or
deleted; package.json, lockfiles, vitest/jest config, test setup, `tests/helpers|fixtures`, `.env*`, `native/`, `prebuilds/`, claude settings, node-version
pins; non-literal `import()`/`require()` in a changed file; node/platform change since the last UVE run. Files with a non-literal dynamic load, an unresolved
import, or a textual reference to a changed file's basename are treated as extra seeds. A test the runner lists but the index lacks is `required`.

## Evidence and gate
`.ukit/storage/uve/evidence/<sha256>.json`, key = test content + transitive closure hashes + runner/version + config + lockfile + fixtures + node/platform + schema.
A record is reusable only with a UVE-written receipt (run id, exit 0, result count >= 1, project id, not partial) and a valid integrity hash; otherwise it is ignored.
Writes are atomic; LRU-pruned. `run --changed` skips unaffected tests only when `docs/release/uve-evidence/gate.json` (integrity + rules-hash checked) records
>= 1 seeded fault and 0 missed. No gate file exists yet, so the default is: run the full set and report what would have been skipped. A closed receipt
(missing results, collection error, incomplete batch) can never yield PASS.

## Shadow results (`scripts/bench/uve-shadow.mjs`, raw: `uve-evidence/shadow-2026-12-07.json`)
6 seeded mutations on real functions; suite = tests/core + tests/index + tests/cli (377 files, 5 pre-existing failures excluded).

| # | mutation | selected / 377 | failing files | false negatives |
|---|---|---|---|---|
| 1 | inverted condition, npmCommand.js | 106 | 4 | 0 |
| 2 | missing null check, runtimeConfig.js | 231 | 0 | 0 |
| 3 | changed default, sensitivePath.js | 150 | 1 | 0 |
| 4 | wrong arithmetic, importResolution.js | 84 | 0 | 0 |
| 5 | shared helper, index/paths.js | 190 | 1 | 0 |
| 6 | test config, vitest.config.js | 377 | 0 | 0 |

Mean selection 50.3%. Accounting equal to the universe in all 6. Failing files = 6 in total, all inside the selection (recall 1.0 on those 6).
Caveats: only 3 of 6 mutations were caught by any test, so recall rests on 6 failing files; the suite covered 377 of 1037 files; the gate file was not written
(seeded count is below a meaningful bar). The run predates the last `loadIndex` fix (imports.json older than meta after an incremental refresh is now accepted).

## Timings (`uve-evidence/core-2026-12-07.json`)
`plan --changed` for a 1-line `src/index/sensitivePath.js` edit: 0.55-0.66 s, 435 required / 602 unaffected of 1037. `test-batches plan` (collection only): 57 s.
A full-suite run time was not measured.

## Open gaps
No gate written; larger seeded set needed. Index must be refreshed after each edit or everything is `required` (by design). Python/cargo adapters use the
file universe but the import graph is JS/TS only, so non-JS projects fall to all-required. Plain `run` records receipts only, not a UVE plan.
