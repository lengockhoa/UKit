# C54 Release Evidence — v3.0.7 (TASK-015)

Recorded in worktree `.worktrees/task-015` (branch `handoff/task-015`) on 2026-09-24.
All outputs below are actual command output captured in this worktree.

## Gate results

| Gate | Command | Result |
|---|---|---|
| Observability suite | `yarn vitest run tests/core/observability/` | 14 files / 237 tests passed (124.6s) |
| Release core suite | `yarn test:release-core` (via `yarn release:verify`) | 288 files / 4388 tests passed |
| Artifact parity | `yarn test:artifact` | 18 passed (2 files) |
| Doc contracts | `yarn vitest run tests/consistency/docContracts.test.js` | 24 passed |
| Docs render | `yarn docs:render:check` | clean (exit 0) |
| Release verify | `yarn release:verify` | `[release:verify] All release checks passed.` (194.4s) |
| Pack dry-run | `npm pack --dry-run --json` | `@ngockhoale/ukit@3.0.7`, 594 files, 2.5 MB |
| Publish dry-run | `npm publish --dry-run` | `+ @ngockhoale/ukit@3.0.7` (dry-run, no publish) |

## npm pack --dry-run --json (excerpt)

```json
{"id": "@ngockhoale/ukit@3.0.7", "name": "@ngockhoale/ukit", "version": "3.0.7",
 "size": 2481888, "unpackedSize": 7992101,
 "filename": "ngockhoale-ukit-3.0.7.tgz", "entryCount": 594}
```

## npm publish --dry-run (tail)

```
npm notice package size: 2.5 MB
npm notice unpacked size: 8.0 MB
npm notice total files: 594
npm notice Publishing to https://registry.npmjs.org/ with tag latest and public access (dry-run)
+ @ngockhoale/ukit@3.0.7
```

## Ship chain status

Per the C54 contract, the real ship chain (`git push`, `gh release create v3.0.7`,
`npm publish`, three-source parity) is executed by the orchestrator at R5/F —
this task ran dry-run only. **Not shipped — still missing push/release/npm.**

## Worktree environment notes

The worktree lacks gitignored install-time artifacts; the following were copied
from the main checkout so gates run (all gitignored, zero diff impact):
`.claude/` (hooks, skills, agents, commands, settings.json, ukit mirror),
`.omp/`, `.codex/`, `.ukit/storage/` (config.json version set to 3.0.7),
`docs/WORKLOG_ARCHIVE.md`, `.cache/index/` (rebuilt via `node scripts/index/build-index.mjs`),
and a real `yarn install` (a `node_modules` symlink breaks `rm -rf node_modules`
realpath checks in hook tests).

## Defects fixed during this task

- `error_detail` added to `DENIED_PAYLOAD_FIELDS` + `REDACTION_VERSION` → `df-redact-3`:
  the corpus fixture secret (`FIXTURE_SECRET_DO_NOT_LEAK_7f3a9c`) reached canonical
  segment bytes verbatim — free-form detail text is not a code and is now dropped.
- `template_project/instructions/overlays/omp-rules.md` trimmed: TASK-005's
  `decision`-lane note pushed rendered `.omp/RULES.md` to 81 lines over the <80
  per-turn budget (instructionRender DOC-104 + ompContextLayer budget tests).
- `tests/consistency/ompContextLayer.test.js` updated for the `decision`
  capability lane (UD-FR02): role key list + `unic-decision` name pattern.
- `tests/audit/testHealth.test.js`: `NO_TEST_JUSTIFIED` entries for
  `observability/adapters/common.js` and `observability/privacy/redaction.js`
  (internal modules exercised transitively via adapters/privacy suites).
