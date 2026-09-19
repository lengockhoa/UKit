# PLAN — C30: Code Intelligence Plane — scale slice (CI-301..305)

## §1 Intent

Execute queued group **CI-301..305** from `INDEX.md` — the last queued group.
User instructions (locked, do not re-ask): run all queued cycles autonomously;
**no new runtime deps** (embeddings dep-free or optional-import degrade);
LSP/tree-sitter/SCIP/PDG stay contract-only; license rule (no GitNexus/Serena
code). Gate satisfied: 2.6.8 published post-C27, bench scorecard baseline
shipped in C29 (TASK-213).

## §2 Scope

In scope (5 tasks, 2 waves):

- CI-301 dep-free embeddings → `vectorProvider.js` (hashing-trick vectorizer +
  injectable loader seam) + `vector` retriever lane (TASK-218)
- CI-302 real analogy lane → `analogy.js` (fingerprints over memory `procedure`
  records + code symbols) + `compiler.js` analogy wiring (TASK-219)
- CI-303 co-change mining → `cochange.js` (bounded `git log` → `cochange.json`)
  + `impactSet` union of `kind:'cochange'` edges + `paths.js` artifact key
  (TASK-220)
- CI-304 deterministic summaries → `summaries.js` + compiler L3 depth tier +
  `packetToText` summary render (TASK-221)
- CI-305 graph contract + JSON store → `graph.js` (`JsonGraphStore`,
  `NullGraphProvider`, `createGraphProvider`, `buildGraphArtifact`) + `paths.js`
  `codegraph` key + ALL C30 `codeIntel.*` config defaults/validation in
  `runtimeConfig.js` + `templates/ukit/storage/config.json` (TASK-222)

Out of scope: real embedding models/deps, SCIP/PDG/LSP implementations, SQLite,
new `ukit` subcommands, `router.js` changes, gold-corpus changes.

## §3 Approach

- Every new lane follows the established degrade contract: absent artifact /
  provider / config → `omitted` reason, never throw, never fabricate anchors.
- Embedding decision: feature hashing (FNV-1a) over tokens+trigrams → L2-normalized
  dense vector; `createEmbeddingProvider` mirrors `createSemanticProvider`'s
  loader seam so a real model can register later without config breakage.
- Analogy fingerprints are extracted from **v2 `procedure` records** via
  `loadV2Records` (lazy import, memory-disabled → lane degrades) plus index
  symbols — read-only; no memory writes.
- Co-change uses the `freshness.js` `runGit` spawnSync discipline (timeout,
  maxBuffer, null-on-fail); mined artifact joins `.cache/index/` via
  `INDEX_ARTIFACTS`.
- Config batching per C27 pattern: all new `codeIntel.*` keys land in ONE task
  (TASK-222); earlier tasks read `config?.codeIntel?.*` defensively with
  in-code defaults so each wave is independently green.
- `deep_flow`/`analogy` leave `UNAVAILABLE_LANES` across two different waves
  (219 then 221) — no same-wave compiler.js conflict.

## §4 Test Plan (TDD)

| Task | Test file | Coverage |
|---|---|---|
| TASK-218 | `tests/core/vectorProvider.test.js` (new) + `tests/core/retrieverRrf.test.js` | hashVectorize determinism/dims/normalization, cosine bounds, provider resolve/degrade, vector lane in RRF + concat order |
| TASK-219 | `tests/core/analogy.test.js` (new) + `tests/core/codeintel.test.js` | fingerprint stability, procedure+code analogies ranked, memory-disabled degrade, compileContext analogy mode emits memory evidence not 'provider unavailable' |
| TASK-220 | `tests/core/cochange.test.js` (new) + `tests/core/impact.test.js` | mining parse/min-count/non-git-null/truncation, impactSet union of cochange edges, missing-artifact omit |
| TASK-221 | `tests/core/summaries.test.js` (new) + `tests/core/codeintel.test.js` + `tests/core/contextPacket.test.js` | extractive summary content/bounds/null cases, L3 evidence carries summary, packetToText renders it |
| TASK-222 | `tests/core/graphStore.test.js` (new) + `tests/core/runtimeConfig.test.js` + `tests/consistency/runtimeConfigParity.test.js` | artifact build from imports+calls, store queries, scip/pdg→null provider, config defaults+parity |

Wave boundaries: full `yarn test` per wave (regression net).

## §5 Verification Commands

- Per task: `./node_modules/.bin/vitest run <task test files>` (listed per task)
- Smoke: `node bin/ukit code context "find similar patterns to skill routing" --mode analogy --json` → memory/index evidence, no `provider unavailable`
- Smoke: `node bin/ukit code impact src/core/codeintel/retriever.js --depth 2 --json` → `kind:'cochange'` edges when history exists
- Wave boundary: `yarn test`

## §6 Acceptance Criteria

- 5 tasks `done` with Executor Report + Reviewer Verdict.
- `vector` lane active in `ukit code search` packets; config `embedding.provider:'auto'` degrades to hashed, never throws.
- Analogy mode returns ranked procedure+code analogies; `packet.memory` populated for procedure hits.
- `cochange.json` mined + consumed by impact; non-git repos degrade cleanly.
- `deep_flow`/`analogy` emit L3 evidence with `summary` fields; `packetToText` renders them.
- `codegraph.json` contract store works; `scip`/`pdg`/`lsp` → null provider.
- Zero new deps in `package.json`; INDEX updated; C30 archived at close; release 2.6.9 published.

## §7 Task split

| Wave | Task | CI | Target-file ownership |
|---|---|---|---|
| 0 | TASK-218 | CI-301 | `src/core/codeintel/vectorProvider.js` (new), `src/core/codeintel/retriever.js`, `tests/core/vectorProvider.test.js` (new), `tests/core/retrieverRrf.test.js` |
| 0 | TASK-219 | CI-302 | `src/core/codeintel/analogy.js` (new), `src/core/codeintel/compiler.js` (analogy wiring), `tests/core/analogy.test.js` (new), `tests/core/codeintel.test.js` |
| 0 | TASK-220 | CI-303 | `src/core/codeintel/cochange.js` (new), `src/core/codeintel/impact.js`, `src/index/paths.js` (cochange key), `tests/core/cochange.test.js` (new), `tests/core/impact.test.js` |
| 1 | TASK-221 | CI-304 | `src/core/codeintel/summaries.js` (new), `src/core/codeintel/compiler.js` (L3/summaries), `src/core/codeintel/packet.js`, `tests/core/summaries.test.js` (new), `tests/core/codeintel.test.js`, `tests/core/contextPacket.test.js` |
| 1 | TASK-222 | CI-305 | `src/core/codeintel/graph.js` (new), `src/index/paths.js` (codegraph key), `src/core/runtimeConfig.js`, `templates/ukit/storage/config.json`, `tests/core/graphStore.test.js` (new), `tests/core/runtimeConfig.test.js`, `tests/consistency/runtimeConfigParity.test.js` |

Deps: TASK-221 requires TASK-219 (same file `compiler.js`, sequential waves);
TASK-222 requires TASK-220 (same file `paths.js`) and is last by design (config
batch). Wave-0 tasks share no files; wave-1 tasks share no files.

## Plan Review Log

- 2026-09-19 planner self-audit: same-wave conflict check clean. `compiler.js` split across waves (219 analogy wiring → 221 L3); `paths.js` split (220 cochange key → 222 codegraph key). `retriever.js` single-owner (218) — co-change feeds impact only, per SPEC §6.
- `runtimeConfig.js` + `templates/ukit/storage/config.json` single-owner (222), C27 TASK-206 pattern; earlier tasks use in-code defaults.
- `tests/core/codeintel.test.js` touched by 219 (W0) and 221 (W1) — different waves, acceptable.
- SQLite rejected (SPEC §0.4): JSON artifact matches existing index pattern; revisit only on measured need.
- No `code.js` CLI changes needed — analogy/impact modes already routed.

## Planner Report

- PLANNER_MODEL: claude-opus-4-6 (unic-smart)
- Date: 2026-09-19 · Cycle: C30 · Base: main
- Tasks created: TASK-218..TASK-222 (waves W0/W1 above)
- Spec: `docs/AI_HANDOFF/SPEC.md` (15 sections, verified against current sources: retriever.js lanes+RRF, providers.js contracts, semanticProvider.js loader seam, compiler.js UNAVAILABLE_LANES+DEPTH_LEVEL, impact.js BFS, packet.js evidence enum, paths.js INDEX_ARTIFACTS, memory records.js/storeV2.js/storeV2Loader.js, freshness.js runGit, runtimeConfig.js codeIntel block, scripts/bench/runGold.mjs)
- Queued groups in `INDEX.md`: now empty (CI-301..305 was the last); carried C26 follow-ups listed as still-open notes.
- Deviations: SQLite deferred→JSON store (SPEC §0.4); co-change feeds impact.js only, not retriever.js (avoids cross-task retriever conflict; retrieval path gets co-change signal via impact mode); L3 summaries limited to deep_flow/analogy + read flag (targeted/explore unchanged to keep budgets honest).
- PLAN_REVIEW: Approved by claude-opus-4-6
