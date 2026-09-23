# TASK-001 — User-layer path resolution (userPaths.js)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (approach 1)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, §7
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Create `src/core/userPaths.js` exporting `buildUserPaths({ homeDir = os.homedir() } = {})`
— the single source of truth for every `~/.ukit/` path, mirroring
`buildRuntimePaths(projectRoot)` in `src/core/runtimePaths.js`.

## Target Files

- `src/core/userPaths.js` — (new) `buildUserPaths` returning `{ homeDir, userRoot,
  storageRoot, configPath, playbooksDir, memoryRoot, memoryV2Dir,
  memoryV2RecordsPath, installMetaPath }`.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | joins all paths under homeDir | `buildUserPaths({homeDir:'/tmp/h'})` → `userRoot='/tmp/h/.ukit'`, `configPath='/tmp/h/.ukit/storage/config.json'`, `playbooksDir='/tmp/h/.ukit/playbooks'`, `memoryV2RecordsPath='/tmp/h/.ukit/storage/memory/v2/records.json'`, `installMetaPath='/tmp/h/.ukit/install.json'` | homeDir='/tmp/h' |
| 2 | edge (platform path) | Windows-style homeDir | `buildUserPaths({homeDir:'C:\\Users\\x'})` → `userRoot` ends with `.ukit` under that dir via `path.join` (no literal `~`/`/home` in source — assert `userRoot === path.join('C:\\Users\\x', '.ukit')`) | homeDir='C:\\Users\\x' |
| 3 | edge (no fs access) | pure function | calling with a nonexistent homeDir returns paths without throwing and performs no fs I/O (assert no ENOENT throw; function is sync) | homeDir='/nonexistent/xyz' |

## Test Files

- `tests/core/userPaths.test.js` — (new) contains the tests above.

## Verification Commands

```bash
yarn test tests/core/userPaths.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS.
- [ ] No literal `~`, `/home`, or `%USERPROFILE%` in `src/core/userPaths.js`.
- [ ] `homeDir` defaults to `os.homedir()` and is injectable.
- [ ] No regression in related suites.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: `buildUserPaths({homeDir?}={}) → {homeDir,userRoot,storageRoot,configPath,playbooksDir,memoryRoot,memoryV2Dir,memoryV2RecordsPath,installMetaPath}` — consumed by TASK-003, TASK-004, TASK-005, TASK-006, TASK-008.

---

## Discussion

(chưa có comment)

---
