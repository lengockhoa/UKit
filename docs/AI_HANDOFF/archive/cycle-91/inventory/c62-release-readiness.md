# C62 Release Readiness — ukit-memory W6 (TASK-005)

- Date: 2026-09-25
- Current version: `3.0.8` (package.json; tag `v3.0.8`; npm `@ngockhoale/ukit@3.0.8`)
- Proposed next version: **`3.0.9`** (minor feature content, semver patch per repo convention of one-number bumps)
- Scope: release **preparation only** — changelog draft + verify/pack evidence. **not shipped — still missing push/release/npm**

## 1. Inputs

| Input | Verdict |
|-------|---------|
| `inventory/w6-security-review.md` (TASK-003) | 11/11 security tests PASS; 0 open high-severity; symlink + manifest-escape fixes landed |
| `inventory/g6-verdict.md` (TASK-004) | **GO** — canary delta 0 hits/0 queries divergence, `hitIdsMatchBaseline: true`, kill-switch drill `pass` both legs |
| `inventory/c62-canary.json` | medium tier, seed 20260925, 2000 records, 8 queries, candidate `shadow`, `errorCodes: ok` only |

## 2. `verify-release.mjs` (pre-publish checks)

Command: `node scripts/release/verify-release.mjs`

| Step | Result |
|------|--------|
| Artifact smoke (`yarn test:artifact`) | PASS |
| Doc contracts (`tests/consistency/docContracts.test.js`) | **FAIL — pre-existing** |

Failure detail (reproduces on the base tree, unrelated to this task's edits — `docs/STATUS.md` is 155 lines > `max_lines 150` budget; both failing assertions are the same `budgets` check):

```
FAIL tests/consistency/docContracts.test.js > docContracts — budgets check
  budgets: docs/STATUS.md: 155 lines > max_lines 150
```

Action for the approval chain: shrink `docs/STATUS.md` to ≤150 lines (or raise the budget) before publish. Not fixed here — out of TASK-005 scope and shared with sibling worktrees.

## 3. `docs:render:check`

Command: `yarn docs:render:check` → `node scripts/docs/render-instructions.mjs --check`

```
DRIFT CLAUDE.md
DRIFT AGENTS.md
exit 1
```

Pre-existing generated-file drift (CLAUDE.md/AGENTS.md unmodified in this worktree). Action for the approval chain: run `yarn docs:render` and commit the regenerated files before publish.

## 4. `npm pack --dry-run --json`

- Files: **618** · tarball size: **2,565,228 B** · unpacked: **8,293,215 B**
- Memory modules present: all 22 `src/core/memory/*.js` (storeV2, retrieval, policy, memoryFlags, memoryFreshness, storeBackup, writeGuard, writeClassification, migrate, userMemory, …), `src/cli/commands/memory.js`, `src/core/observability/**`, `scripts/bench/memory-*.mjs`.
- Installed mirrors present: `template_project/.claude/ukit/runtime/memory-flags.mjs`, `memory-freshness.mjs`, `memory-policy.mjs`; `template_project/ukit/storage/memory/` seed dirs + `user.json`.

## 5. Version parity checklist

| Source | Value | Status |
|--------|-------|--------|
| `package.json` | 3.0.8 | current |
| `CHANGELOG.md` | 3.0.9 draft entry added (top of file) | drafted, version not yet bumped |
| git tag | none created | correct — tag belongs to the approval chain |
| GitHub Release | none created | correct |
| npm registry | not published | correct |

`tests/core/packageVersion.test.js`: **PASS** (2 passed, 1 skipped) — no version bump was committed, so parity holds.

## 6. Ship checklist for the owner approval chain

1. Fix `docs/STATUS.md` budget violation; run `yarn docs:render` and commit CLAUDE.md/AGENTS.md.
2. Bump `package.json` → 3.0.9, commit, `git push origin` + tag `v3.0.9`.
3. `gh release create v3.0.9`.
4. `npm publish --dry-run` then `npm publish`.
5. `node scripts/release/verify-release.mjs --post-publish` — confirm package.json = tag = npm = 3.0.9.

**Status: not shipped — still missing push/release/npm.**
