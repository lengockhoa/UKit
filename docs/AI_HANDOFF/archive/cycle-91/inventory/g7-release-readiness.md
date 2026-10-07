# C69 Release Readiness — decision-first-runtime G7 (TASK-004)

- Date: 2026-09-25
- Current version: `3.0.8` (package.json; tag `v3.0.8`; npm `@ngockhoale/ukit@3.0.8`)
- Proposed next version: **`3.0.9`** (semver patch per repo convention of
  one-number bumps) — NOT bumped; no approval-chain authorization for a bump
  in this cycle.
- Scope: release **preparation only** — verify/pack evidence.
  **not shipped — still missing push/release/npm**

## 1. Inputs

| Input | Verdict |
|-------|---------|
| `inventory/g7-install-verify.md` (this task) | all 17 `src/core/agentRuntime/*.js` present in `npm pack` dry-run file list; negative control fails loudly |
| `tests/integration/agentRuntimePackParity.test.js` (this task) | 2/2 PASS — parity assertion + non-vacuity probe |
| TASK-001/002 deliverables | `diagnostics.js`, `runtimeSupport.js` committed (wave-1 c44e9250) |
| TASK-003 (`runtimeConfig.js` flag wiring) | in-flight sibling task; its edit touches an already-shipped file — no new packed paths, so pack parity is unaffected |

## 2. `verify-release.mjs` (pre-publish checks)

Command: `node scripts/release/verify-release.mjs`

| Step | Result |
|------|--------|
| Artifact smoke (`yarn test:artifact`) | PASS (after ceiling raise — see §4) |
| Doc contracts (`tests/consistency/docContracts.test.js`) | **FAIL — pre-existing** |

Failure detail (identical to C62 — `docs/STATUS.md` is 155 lines >
`max_lines 150` budget; both failing assertions are the same `budgets`
check):

```
FAIL tests/consistency/docContracts.test.js > docContracts — budgets check
  budgets: docs/STATUS.md: 155 lines > max_lines 150
```

Action for the approval chain: shrink `docs/STATUS.md` to ≤150 lines (or
raise the budget) before publish. Not fixed here — shared doc outside this
task's target files.

## 3. `docs:render:check`

Command: `yarn docs:render:check` → `node scripts/docs/render-instructions.mjs --check`

```
DRIFT CLAUDE.md
DRIFT AGENTS.md
exit 1
```

Pre-existing generated-file drift (CLAUDE.md/AGENTS.md unmodified in this
worktree, same as C62). Action for the approval chain: run
`yarn docs:render` and commit the regenerated files before publish.

## 4. `npm pack --dry-run --json`

- Files: **640** · tarball size: **2,622,129 B** · unpacked: **8,500,681 B**
- The agentRuntime wave pushed both measurements over the previous ceilings
  (packed 2,583,000 / unpacked 8,346,000). Ceilings in
  `tests/integration/packageArtifact.test.js` were raised once each per the
  file's own convention — packed → 2,648,000, unpacked → 8,586,000 — with
  measured deltas recorded in the comments. The three-suite run
  (`packageArtifact` + `artifactReferenceIntegrity` = `yarn test:artifact`,
  plus the new `agentRuntimePackParity`) then passed 21/21: 19 artifact
  tests + 2 parity tests.
- agentRuntime modules present: all 17 (full list in
  `inventory/g7-install-verify.md` §2).

## 5. `tests/integration/` regression sweep

`yarn vitest run tests/integration/` → **188 passed, 10 failed**. All 10
failures are in `sensitiveDataGuard.test.js` ("dev copy" lane) with
`bash: .worktrees/task-004/.claude/hooks/sensitive-data-guard.sh: No such
file or directory` — the worktree lacks the dev `.claude/` hook tree.
Environment gap, pre-existing relative to this worktree, unrelated to this
task's edits.

## 6. Version parity checklist

| Source | Value | Status |
|--------|-------|--------|
| `package.json` | 3.0.8 | current |
| `CHANGELOG.md` | no entry drafted | release prep does not warrant one yet (pre-existing blockers in §2/§3 must clear first) |
| git tag | `v3.0.8` latest | correct — no new tag |
| GitHub Release | none created | correct |
| npm registry | `@ngockhoale/ukit@3.0.8` | parity holds |

`tests/core/packageVersion.test.js`: **PASS** (2 passed, 1 skipped) — no
version bump was committed, so parity trivially holds.

## 7. Ship checklist for the owner approval chain

1. Fix `docs/STATUS.md` budget violation; run `yarn docs:render` and commit
   CLAUDE.md/AGENTS.md.
2. Re-run `tests/integration/sensitiveDataGuard.test.js` in a checkout that
   includes the dev `.claude/` tree (or accept the worktree-gap exclusion).
3. Draft CHANGELOG entry, bump `package.json` → 3.0.9, commit,
   `git push origin` + tag `v3.0.9`.
4. `gh release create v3.0.9`.
5. `npm publish --dry-run` then `npm publish`.
6. `node scripts/release/verify-release.mjs --post-publish` — confirm
   package.json = tag = npm = 3.0.9.

**Status: not shipped — still missing push/release/npm.**
