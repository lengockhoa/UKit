# Before the verification engine: what one release check cost

> Scope: the state of UKit 5.0.14 (commit `21ec6d0d`), before the first commit of the Unified Verification Engine (`7af614c9`).
> Record: [`uve-before.json`](uve-before.json). Check: `tests/release/uveBefore.test.js`.

The figures are taken from the session log of 2026-12-07, except the listing, which was measured afterwards on the same commit. The extract was made on 2026-12-23. The log itself is private; the record keeps its hash and the quoted lines.

Machine: Apple M4, 10 cores, 24 GB, darwin-arm64, node v22.22.1. The machine was in use; none of these runs had it alone.

## Steps, timed separately

| Step | Command or work | Started | Time |
|---|---|---|---|
| Full verification | `yarn release:verify` | 2026-12-07T04:31:52Z | 1161.7 s |
| Native build, 8 targets | `node scripts/native/build-all-local.mjs` | 2026-12-07T02:59:23Z | 56.3 s |
| Independent review | reviewer on the baseline commit | 2026-12-07T04:51:41.277Z | 247.7 s |
| Publication check | wait for the registry, `verify-release.mjs --post-publish`, clean install | 2026-12-07T04:56:31Z | 584 s |

## Phases of the full verification

| Phase | Seconds |
|---|---|
| Rendered instructions up to date (fix: yarn docs:render) | 0.4 |
| Live documentation preflight (headers, budgets, current status) | 0.7 |
| Skill audit (template skills: frontmatter, names, triggers, references) | 0.3 |
| Test design audit (files changed since last tag) | 69.6 |
| Consistency suite (template<->active sync, watchdog coverage, render parity) | 17.0 |
| Artifact smoke | 57.7 |
| Doc contracts | 1.2 |
| Handoff isolated lane | 131.4 |
| Core test suite (batch 1/4) | 221.7 |
| Core test suite (batch 2/4) | 259.1 |
| Core test suite (batch 3/4) | 231.9 |
| Core test suite (batch 4/4) | 165.1 |
| Local package dry-run | 1.5 |

## Listing the tests without running them

`vitest list --json=<file> --disableConsoleIntercept` found 16878 cases. No test ran.

| Checkout | Listing | Started | Time |
|---|---|---|---|
| base22 | first | 2026-12-23T13:06:18.790Z | 81.2 s |
| base22 | again | 2026-12-23T13:07:39.980Z | 78.2 s |
| base22 | again | 2026-12-23T13:08:58.169Z | 79.7 s |
| base22b | first | 2026-12-23T13:10:17.893Z | 83.7 s |
| base22b | again | 2026-12-23T13:11:41.561Z | 79.1 s |
| base22b | again | 2026-12-23T13:13:00.703Z | 82.4 s |

"First" is the first listing in a newly made checkout. vitest 2.1.9 keeps no listing cache, so a repeated listing costs the same. The disk cache of the operating system was not emptied.

The earlier inventory counts 16871 cases. It was made without the Python environment and without the git history that seven more cases need (six in `c91ThumbnailArgs`, one in `editHintHistory`).
