# TASK-220 — Co-change mining from git history (CI-303)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §6, §15
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Mine `git log --name-only` co-commit pairs into `.cache/index/cochange.json`,
then union `kind:'cochange'` edges into `impactSet` output so impact mode sees
files that historically change together (not just import-linked files).

## Target Files

- `src/core/codeintel/cochange.js` — NEW: `mineCoChanges`, `readCoChanges`, `coChangeEdges`, `COCHANGE_SCHEMA_VERSION`
- `src/index/paths.js` — add `cochange: 'cochange.json'` to `INDEX_ARTIFACTS` (do NOT add `codegraph` — TASK-222 owns that key)
- `src/core/codeintel/impact.js` — union co-change edges when enabled (config `codeIntel.cochange.enabled !== false`, in-code default; `minCount ?? 2`)
- `tests/core/cochange.test.js` — NEW
- `tests/core/impact.test.js` — extend: co-change union cases

## Progress

<!-- append per RULES.md milestone format; start empty -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `mineCoChanges` parses history | pairs sorted `a\|b` asc with correct `count`/`lastSha`; `fileCounts` per file; artifact written to `cochange.json` | tmp git repo: 3 commits touching overlapping file sets |
| 2 | unit | `coChangeEdges` minCount | peers with count ≥ minCount → edges `kind:'cochange'`, `provider:'git-cochange'`, `confidence=min(1,count/10)`; below minCount excluded | artifact fixture counts 1 vs 3 |
| 3 | edge (non-git) | `mineCoChanges` in non-git dir | returns `null`, writes nothing, never throws | plain tmp dir (no `.git`) |
| 4 | edge (boundary) | giant commits skipped + truncation | commit touching >50 files ignored for pairs; `-n maxCommits` bound respected; `truncated:true` when log cut | scripted git log stub / crafted artifact |
| 5 | edge (schema) | `readCoChanges` on stale schema | `schemaVersion !== 1` → `null` | hand-written wrong-version artifact |
| 6 | integration | `impactSet` unions co-change | seed file with co-change peer → `edges` contains `kind:'cochange'` edge; peer appears in `nodes` with `hop:0`; `direction:'dependencies'` skips co-change | tmp index: imports.json + cochange.json |
| 7 | regression | missing artifact | `impactSet` unchanged result + `omitted:{what:'cochange-lane',why:'index-missing'}` | existing impact fixtures without cochange.json |

## Test Files

- `tests/core/cochange.test.js` — cases 1-5
- `tests/core/impact.test.js` — cases 6-7

## Verification Commands

```bash
./node_modules/.bin/vitest run tests/core/cochange.test.js tests/core/impact.test.js
node bin/ukit code impact src/core/codeintel/retriever.js --depth 2 --json   # smoke (after mining in-repo)
yarn test   # wave-boundary regression net
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] `spawnSync('git', …)` follows freshness.js `runGit` discipline (timeout ≤5s, maxBuffer, null-on-failure); no shell strings.
- [ ] `impactSet` still never throws; non-git/missing artifact → `omitted` reason only.
- [ ] `INDEX_ARTIFACTS` gains only the `cochange` key.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none) — provides `cochange.json` which TASK-222's `buildGraphArtifact` may optionally merge.

## Interfaces

- Consumes: `getArtifactPath`/`INDEX_ARTIFACTS` (`src/index/paths.js`), `writeJson` (`src/core/fileOps.js`), `loadRuntimeConfig` (defensive `codeIntel.cochange.*` reads).
- Produces: `mineCoChanges(projectRoot, { maxCommits?=500, timeoutMs?=5000 }) → artifact|null`; `readCoChanges(projectRoot) → artifact|null`; `coChangeEdges(projectRoot, seeds, { minCount?=2 }) → edge[]` (`{from,to,kind:'cochange',confidence,provider:'git-cochange',evidence:'cochange.json',snapshot:headSha}`). Artifact: `{ schemaVersion:1, generatedAt, headSha, pairs:[{a,b,count,lastSha}], fileCounts:{file:n}, truncated:bool }`.

---

## Discussion

(chưa có comment)

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
-->
