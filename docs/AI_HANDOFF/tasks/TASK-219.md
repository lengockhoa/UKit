# TASK-219 — Procedural fingerprints + real analogy lane (CI-302)

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §4, §5, §15
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Replace the `analogy` mode's `provider unavailable` stub with a real lane:
`analogy.js` fingerprints memory `procedure` records + index symbols/files and
ranks analogies by Jaccard; `compiler.js` wires it into `compileContext`.

## Target Files

- `src/core/codeintel/analogy.js` — NEW: `fingerprintText`, `fingerprintRecord`, `fingerprintFile`, `findAnalogies`
- `src/core/codeintel/compiler.js` — remove `'analogy'` from `UNAVAILABLE_LANES`; add analogy lane block (leave `'deep_flow'` in place — TASK-221 owns it)
- `tests/core/analogy.test.js` — NEW
- `tests/core/codeintel.test.js` — extend: analogy-mode packet assertions

## Progress

- 2026-09-19 — RED: `analogy.test.js` failed to load (`analogy.js` missing); `codeintel.test.js` analogy-lane test failed on stub packet.
- 2026-09-19 — GREEN: implemented `analogy.js` + compiler wiring; 32/32 scoped tests pass; smoke CLI emits real lane, no `provider unavailable` for analogy; `deep_flow` stub retained.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `fingerprintText` normalizes | lowercase, stopwords stripped, tokens <3 chars dropped, sorted-unique, deterministic | `"Route the Task to Files!"` |
| 2 | unit | `findAnalogies` ranks procedure + code | record whose text shares features ranks top; `analogies[].kind/ref/score/matched` populated | tmp root: v2 records.json w/ 2 `procedure` records + index symbols.json |
| 3 | edge (empty) | `findAnalogies` with no records and no index | `{ analogies: [], omitted: [...] }` — never throws | empty tmp root |
| 4 | edge (disabled/missing dep) | memoryV2 disabled or records unreadable | code analogies still returned; `omitted` notes memory lane | config `memoryV2.enabled:false` stub or corrupt records.json |
| 5 | edge (boundary) | Jaccard `score` floor | zero-overlap candidates excluded; `matched` ≤8 features | crafted non-overlapping fingerprints |
| 6 | integration | `compileContext` mode `analogy` | packet evidence includes `source:'memory'` items for procedure hits + `packet.memory` entries `{id,score}`; NO `{what:'graph evidence'}` omitted entry for analogy; still validatePacket-clean | tmp root with procedure record matching prompt |
| 7 | regression | non-analogy modes unchanged | `targeted`/`explore` packets byte-identical evidence vs pre-change for same fixture | existing codeintel.test.js fixtures |

## Test Files

- `tests/core/analogy.test.js` — cases 1-5
- `tests/core/codeintel.test.js` — cases 6-7

## Verification Commands

```bash
./node_modules/.bin/vitest run tests/core/analogy.test.js tests/core/codeintel.test.js
node bin/ukit code context "find pattern similar to skill routing" --mode analogy --json   # smoke
yarn test   # wave-boundary regression net
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] `analogy` mode emits real anchors/evidence/memory rows; `omitted` no longer reports `graph evidence — provider unavailable` for analogy.
- [ ] Lane is read-only: no writes to memory store or index artifacts.
- [ ] `deep_flow` still reports `provider unavailable` (TASK-221 removes it).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none) — reads `loadV2Records` + `isRecordUsable` from existing `src/core/memory/` modules (lazy `import()` inside try/catch).

## Interfaces

- Consumes: `loadV2Records(projectRoot, { type }) → record[]` (`src/core/memory/storeV2Loader.js`), `isRecordUsable(record)` (`records.js`); `INDEX_ARTIFACTS.symbols/files` + `getArtifactPath` (`src/index/paths.js`).
- Produces: `findAnalogies(projectRoot, query, { limit? = 5 }) → { analogies: [{ kind:'procedure'|'code', ref, path?, score, matched:string[] }], omitted: [{what,why}] }`. Compiler emits evidence `{level:'L2', source:'memory'|'index', why:'analogy: …', path?}` and `packet.memory` entries `{id, score}`.

---

## Discussion

(chưa có comment)

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
-->

## Executor Report

- EXECUTOR_TOOL: Claude Code (API harness)
- EXECUTOR_MODEL: claude-sonnet-4-6
- EXECUTOR_SUBAGENT: none (direct execution)
- RED_OUTPUT:
  ```
  FAIL tests/core/analogy.test.js [ tests/core/analogy.test.js ]
  Error: Failed to load url ../../src/core/codeintel/analogy.js ... Does the file exist?
  FAIL tests/core/codeintel.test.js > compileContext > analogy mode ... → analogy-lane omitted missing (stub 'provider unavailable')
  Test Files 2 failed (2) · Tests 2 failed | 21 passed (23)
  ```

### Implementation

- `src/core/codeintel/analogy.js` (NEW): `fingerprintText` (lowercase `[a-z0-9_$.-]` tokens, length≥3, stopword-filtered, camelCase/punctuation sub-splits, sorted-unique); `fingerprintRecord` (procedure-only, text+meta+provenance); `fingerprintFile` (path tokens incl. dir basenames + symbol names); `findAnalogies(projectRoot, query, {limit=5})` — Jaccard over fingerprint sets, score>0 only, `matched` ≤8, ties by `ref` localeCompare. Memory lane lazy-imports `storeV2Loader`/`records` inside try/catch, respects `memoryV2.enabled===false` → `omitted:{what:'analogy-lane',why:'memory-unavailable'}`; index side reads `files.json`/`symbols.json` schema-guarded. Never throws, read-only.
- `src/core/codeintel/compiler.js`: `'analogy'` removed from `UNAVAILABLE_LANES` (`'deep_flow'` retained — TASK-221); mode `analogy` block after retrieve maps procedure hits → `{level:'L2', source:'memory', why:'analogy: <ref> (score s)'}` + `packet.memory.push({id,score})`, code hits → `{level:'L2', source:'index'}` + deduped anchors; lane `omitted` forwarded; empty result → `omitted:{analogy-lane, no-match}`.
- `tests/core/analogy.test.js` (NEW): cases 1–5 (9 tests).
- `tests/core/codeintel.test.js`: split deep_flow/analogy stub test (deep_flow keeps `provider unavailable`), added analogy integration test (memory+index evidence, `packet.memory` rows, validatePacket-clean), empty-result test, and exact-shape regression asserting targeted/explore packets unchanged (baselines captured pre-change).

### Verification

```
vitest run tests/core/analogy.test.js tests/core/codeintel.test.js
  ✓ tests/core/analogy.test.js (9 tests)
  ✓ tests/core/codeintel.test.js (23 tests)
  Tests 32 passed (32)

node bin/ukit code context "find pattern similar to skill routing" --mode analogy --json
  task_type 'analogy'; no 'graph evidence / provider unavailable' in omitted;
  degraded reasons only (index-missing, memory-unavailable, no-match) — worktree has no index.

vitest run (full suite, wave-boundary regression net)
  Test Files 3 failed | 163 passed · Tests 5 failed | 2671 passed
  — the 5 failures (contextDocsParity/instructionRender render drift ×3, packageVersion) are
    identical on the untouched main repo baseline; unrelated to this change.
```

### Files changed

- `src/core/codeintel/analogy.js` (new)
- `src/core/codeintel/compiler.js` (modified)
- `tests/core/analogy.test.js` (new)
- `tests/core/codeintel.test.js` (modified)
- `docs/AI_HANDOFF/tasks/TASK-219.md`, `docs/AI_HANDOFF/INDEX.md` (status/report)

### Deviations / notes

- Worktree lacks gitignored runtime dirs (`.claude/`, `.ukit/`, `node_modules`, generated `CLAUDE.md`/`AGENTS.md`/`docs/WORKLOG_ARCHIVE.md`/`.codex`/`.omp`); copied/symlinked them in to run the full suite. `node_modules` had to be a real dir of per-package symlinks — Node ESM does not resolve through a symlink-to-symlink `node_modules`.
- `fingerprintText` also emits camelCase/punctuation sub-features (e.g. `routeTaskFiles` → `route`,`files`) so code fingerprints can share features with natural-language queries — consistent with spec's feature-set definition, noted for reviewer.
- No commits made, per task instructions.
