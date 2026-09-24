# Memory baseline report

- sha: `37472e94464cd1d6f1c8354c2ce7a8ae28421c66`
- version: `3.0.8`
- node: `v22.22.1` · os: `darwin` · arch: `arm64`
- date: 2026-09-24T14:23:55.336Z
- fs: `local` — local filesystem only; SMB/network-FS write burst deferred (SPEC §14)

## Commands

| id | cmd | exit | durationMs | verdict |
|----|-----|------|------------|---------|
| vitest-memory-set | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/node_modules/vitest/vitest.mjs run tests/core/memoryV2.test.js tests/core/memoryRetrieval.test.js tests/core/memoryMigration.test.js tests/core/migrateLegacy.test.js tests/core/userMemory.test.js tests/core/deltaOverlays.test.js tests/core/learningCandidates.test.js tests/cli/memoryCommand.test.js tests/audit/memory.test.js tests/hooks/sessionEpisode.test.js tests/hooks/sessionEpisodeHook.test.js tests/index/routeTaskUserLayer.test.js` | 0 | 2583 | pass |
| pack | `npm pack --dry-run --json` | 0 | 739 | pass |
| cli-search | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/bin/ukit memory search <probe>` | 0 | 55 | measured |
| cli-search | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/bin/ukit memory search <probe>` | 0 | 55 | measured |
| cli-search | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/bin/ukit memory search <probe>` | 0 | 56 | measured |
| cli-search | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/bin/ukit memory search <probe>` | 0 | 55 | measured |
| cli-search | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/bin/ukit memory search <probe>` | 0 | 55 | measured |
| cli-search | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/bin/ukit memory search <probe>` | 0 | 55 | measured |
| cli-search | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/bin/ukit memory search <probe>` | 0 | 54 | measured |
| cli-search | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/bin/ukit memory search <probe>` | 0 | 55 | measured |
| cli-search | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/bin/ukit memory search <probe>` | 0 | 55 | measured |
| cli-recall | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/bin/ukit memory recall <probe>` | 0 | 57 | measured |
| cli-recall | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/bin/ukit memory recall <probe>` | 0 | 58 | measured |
| cli-recall | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/bin/ukit memory recall <probe>` | 0 | 57 | measured |
| cli-recall | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/bin/ukit memory recall <probe>` | 0 | 57 | measured |
| cli-recall | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/bin/ukit memory recall <probe>` | 0 | 57 | measured |
| cli-recall | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/bin/ukit memory recall <probe>` | 0 | 58 | measured |
| cli-recall | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/bin/ukit memory recall <probe>` | 0 | 57 | measured |
| cli-recall | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/bin/ukit memory recall <probe>` | 0 | 56 | measured |
| cli-recall | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/bin/ukit memory recall <probe>` | 0 | 57 | measured |
| route-task | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/template_project/.claude/ukit/index/route-task.mjs <probe> --root /var/folders/ts/19rcd7fx4fs3cfl66t1vbpq00000gn/T/ukit-baseline-bt8MU8/probe-repo` | 0 | 63 | measured |
| route-task | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/template_project/.claude/ukit/index/route-task.mjs <probe> --root /var/folders/ts/19rcd7fx4fs3cfl66t1vbpq00000gn/T/ukit-baseline-bt8MU8/probe-repo` | 0 | 58 | measured |
| route-task | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/template_project/.claude/ukit/index/route-task.mjs <probe> --root /var/folders/ts/19rcd7fx4fs3cfl66t1vbpq00000gn/T/ukit-baseline-bt8MU8/probe-repo` | 0 | 58 | measured |
| route-task | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/template_project/.claude/ukit/index/route-task.mjs <probe> --root /var/folders/ts/19rcd7fx4fs3cfl66t1vbpq00000gn/T/ukit-baseline-bt8MU8/probe-repo` | 0 | 57 | measured |
| route-task | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/template_project/.claude/ukit/index/route-task.mjs <probe> --root /var/folders/ts/19rcd7fx4fs3cfl66t1vbpq00000gn/T/ukit-baseline-bt8MU8/probe-repo` | 0 | 57 | measured |
| route-task | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/template_project/.claude/ukit/index/route-task.mjs <probe> --root /var/folders/ts/19rcd7fx4fs3cfl66t1vbpq00000gn/T/ukit-baseline-bt8MU8/probe-repo` | 0 | 58 | measured |
| route-task | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/template_project/.claude/ukit/index/route-task.mjs <probe> --root /var/folders/ts/19rcd7fx4fs3cfl66t1vbpq00000gn/T/ukit-baseline-bt8MU8/probe-repo` | 0 | 58 | measured |
| route-task | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/template_project/.claude/ukit/index/route-task.mjs <probe> --root /var/folders/ts/19rcd7fx4fs3cfl66t1vbpq00000gn/T/ukit-baseline-bt8MU8/probe-repo` | 0 | 58 | measured |
| route-task | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/template_project/.claude/ukit/index/route-task.mjs <probe> --root /var/folders/ts/19rcd7fx4fs3cfl66t1vbpq00000gn/T/ukit-baseline-bt8MU8/probe-repo` | 0 | 58 | measured |
| reinject-context | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/template_project/.claude/ukit/runtime/reinject-context.mjs` | 0 | 30 | measured |
| reinject-context | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/template_project/.claude/ukit/runtime/reinject-context.mjs` | 0 | 30 | measured |
| reinject-context | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/template_project/.claude/ukit/runtime/reinject-context.mjs` | 0 | 29 | measured |
| reinject-context | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/template_project/.claude/ukit/runtime/reinject-context.mjs` | 0 | 30 | measured |
| reinject-context | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/template_project/.claude/ukit/runtime/reinject-context.mjs` | 0 | 28 | measured |
| reinject-context | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/template_project/.claude/ukit/runtime/reinject-context.mjs` | 0 | 29 | measured |
| reinject-context | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/template_project/.claude/ukit/runtime/reinject-context.mjs` | 0 | 28 | measured |
| reinject-context | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/template_project/.claude/ukit/runtime/reinject-context.mjs` | 0 | 29 | measured |
| reinject-context | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/template_project/.claude/ukit/runtime/reinject-context.mjs` | 0 | 29 | measured |
| write-burst | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node bin/ukit memory --user add <probe> ×40 (4×10)` | 0 | 690 | measured |
| corrupt-store | `/Users/lenk/.nvm/versions/node/v22.22.1/bin/node /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/bin/ukit memory search <probe>` | 0 | 58 | measured |

## Latency (ms)

| probe | runs | p50 | p95 | p99 |
|-------|------|-----|-----|-----|
| cli-search | 9 | 55 | 56 | 56 |
| cli-recall | 9 | 57 | 58 | 58 |
| route-task | 9 | 58 | 63 | 63 |
| reinject-context | 9 | 29 | 30 | 30 |

## Write burst

- 4 processes × 10 writes = 40 expected
- persisted: 40 · lost updates: 0 · spawn failures: 0
- verdict: **not-reproduced**

## Corrupt store

- readOk: true · fileBytesUnchanged: true · wroteEmpty: false
- verdict: **read-degrades-safely**

## Pack

- fileCount: 595 · totalBytes: 8016879 · verdict: measured
