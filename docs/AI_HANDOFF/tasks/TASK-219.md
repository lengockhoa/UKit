# TASK-219 — Procedural fingerprints + real analogy lane (CI-302)

- Status: `ready`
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

<!-- append per RULES.md milestone format; start empty -->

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
