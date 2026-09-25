# PLAN — C61 ukit-memory W5: MemoryHit provenance API, freshness resolver, dual-score ranking

Cycle C61 · 2026-09-25 · Base: `main` @ `62705a87` · UKit 3.0.8
Source spec: `docs/AI_HANDOFF/SPEC.md` · Blueprint: `docs/AI_HANDOFF/queued/ukit-memory/PLAN.md` §W5 (M05-01..M05-03) · W1–W4 delivered: C57–C60 (archived)

## §1 Intent

Execute wave W5 of the queued ukit-memory blueprint — evidence-aware recall
on the JSON branch: (a) `MemoryHit` provenance API on `search`/`recall`/
`expand` (record ID, type, effective scope, citation locator, observed/valid
as-of, freshness, reason codes); (b) a freshness resolver driven by source
fingerprint + revision/watermark with safe invalidation on file
change/delete/forget/purge/migration — unknown labeled, never auto-active;
(c) dual-score eligibility-first ranking (lexical/type/evidence/recency,
confidence never authority, why-retrieved displayed). M05-04 (decision
advice) and M05-05 (graph/vectors) are EXP and **deferred** — neither is
bounded without its own gate (canary approval / ablation evidence). Success
= MemoryHit contract live on CLI + both shipped mirrors, correctness floor
(scopeLeak=0, falseAuthority=0, stale=0, p@5 ≥ 0.9, p95 ≤ 150ms medium)
unchanged.

## §2 Scope

In scope: M05-01 (MemoryHit API + schema on search/recall/expand, CLI +
route/reinject rendering, bounded data-labeled snippets), M05-02 (freshness
resolver: fingerprint + revision/watermark, invalidation on file
change/edit/forget/purge/migration, unknown→label/omit), M05-03 (dual-score
eligibility-first ranking, dedup/coverage/budget, why-retrieved, bench
comparison vs baseline).

Out of scope: M05-04 EXP (decision-plane write advice — needs stage
machinery + canary gate), M05-05 EXP (memory graph/embeddings — needs
ablation evidence), W6 flags/canary/release, SQLite, storage/doc-shape
changes, `eligible()` semantics changes, legacy-lane result shape.

CONSTRAINT: same-wave tasks must not share files — waves below are
disjoint by file ownership; ≤2 tasks parallel per wave.

Phase 0 sweep: INDEX clean (C60 archived 6/6 done); `tasks/` holds only
`_TEMPLATE.md` + inventory/bench artifacts; queued remainder W6 stays
queued.

## §3 Approach

- TASK-001 (wave 1): `memoryFreshness.js` — `resolveRecordFreshness(record,
  {projectRoot, watermarks, now})` + `fileFingerprint` (`fs:<mtime>:<size>`,
  `sha1:` honored via bounded hash). File evidence: missing→stale,
  fingerprint mismatch→stale, match→fresh, no fingerprint→unknown;
  locator escaping projectRoot→unknown, never followed. Non-file evidence:
  caller-supplied watermarks (`command`→head sha, `ledger`→generation);
  absent→unknown. Aggregate stale>unknown>fresh. ≤8 stats/record, no git
  spawn inside.
- TASK-002 (wave 1, parallel — disjoint files): `memoryHit.js` — pure
  `buildMemoryHit` (citation from first locator-bearing evidence,
  observedAt, validFrom/Until, revision, backward-compat summary/source/
  timestamp) + `rankHits` (eligible() gate → composite
  lexical+type+evidence+recency, id-dedup, reasons per hit, confidence
  never read).
- TASK-003 (wave 2): `retrieval.js` integration — v2 `search()` returns
  MemoryHit[] via rankHits + post-limit freshness; `expand()` gains `hit`;
  `getContextInjection()` tags ` [stale]` lines and busts prompt-cache on
  freshness transitions; watermarks supplied via `getHeadSha` (bounded).
  Index≡scan parity + medium-tier bench re-run.
- TASK-004 (wave 3): CLI (`search`/`expand` output: freshness tag +
  citation) + shipped mirrors — new self-contained
  `runtime/memory-freshness.mjs`, `[stale]`/`[unknown]` labels in
  reinject-context.mjs and route-task.mjs snippets; parity test vs src
  resolver.

Alternatives rejected: making freshness an `eligible()` verdict (blueprint
says label/omit, never auto-active — and it would force a policy-version
bump + mirror sync for zero safety gain); resolving freshness for the whole
pool pre-rank (unbounded stats on the hot path — post-limit keeps it ≤
limit×8); importing `src/` from mirrors (breaks shipped-runtime contract —
mirror module + parity test is the established pattern); folding CLI/mirror
into TASK-003 (file ownership: `memory.js`/`.mjs` mirrors stay disjoint
from `retrieval.js`, and mirror work needs the frozen resolver contract);
persisting freshness (derived signal — recompute per read, never stored).

## §4 Test Plan

| Type | Test Name | Expected |
|---|---|---|
| happy | file evidence, fingerprint match | `fresh` |
| edge (missing) | file evidence, file deleted | `stale`/`file-missing` |
| edge (changed) | file evidence, mtime/size changed | `stale`/`file-changed` |
| edge (unverified) | file evidence, no fingerprint | `unknown`/`file-unverified` |
| edge (escape) | locator `../outside` or absolute | `unknown`, never stat'ed outside root |
| edge (no-evidence) | record without evidence | `unknown`/`no-evidence` |
| edge (watermark) | command evidence, head sha moved | `stale`/`watermark-stale`; absent watermark → `unknown` |
| edge (aggregate) | mixed fresh+stale+unknown evidence | stale wins; else unknown |
| edge (bounded) | record with 8 evidence | ≤8 stats, no dir walk, no git spawn |
| happy | buildMemoryHit on evidenced record | citation {kind,locator,observedAt}; observedAt=max observed_at |
| edge (no-citation) | record without evidence | citation null; compat fields present |
| happy | rankHits ordering | eligible-only; composite order; reasons list signals |
| edge (confidence) | high-confidence ineligible vs low eligible | confidence never promotes; eligible wins |
| edge (dedup) | duplicate ids in input | one hit per id |
| happy | search v2 returns MemoryHit | shape per SPEC §8; legacy lane unchanged |
| edge (index≡scan) | same corpus, index on/off | identical hit id sets + freshness |
| edge (stale label) | injection with stale file evidence | ` [stale]` tag; unknown adds no token |
| edge (cache bust) | file changes between recalls | new request key, no stale cached block |
| happy | CLI search output | `id — snippet [tag] (kind:locator)`; no meta/secret |
| happy | mirror parity | mirror ≡ src verdicts on shared fixtures |
| regression | medium-tier bench | scopeLeak=0, falseAuth=0, stale=0, p@5≥0.9, p95≤150ms |

## §5 Verification

```bash
yarn vitest run tests/core/memoryFreshness.test.js
yarn vitest run tests/core/memoryHit.test.js
yarn vitest run tests/core/memoryRetrieval.test.js
yarn vitest run tests/cli/memoryCommand.test.js
yarn vitest run tests/consistency/memoryFreshnessParity.test.js tests/consistency/memoryPolicyParity.test.js
node scripts/bench/memory-corpus.mjs --tier medium --out /tmp/c61-corpus
node scripts/bench/memory-bench.mjs --fixture-root /tmp/c61-corpus --variants lexical,inverted --runs 9 --out /tmp/c61-bench.json
yarn test            # wave boundary regression net (RULES.md)
npm pack --dry-run --json
git diff --check
```

Lint/typecheck: **N/A** — `package.json` defines no lint/typecheck script
(verified C58–C60: scripts are test*/release:verify/docs:render*/index:*).

## §6 Acceptance

- [ ] All task test cases PASS (RED→GREEN per task).
- [ ] `search`/`expand`/`recall` emit the MemoryHit contract on the v2 lane;
      legacy lane byte-identical behavior.
- [ ] Freshness: file missing/changed → `stale`; unverifiable → `unknown`;
      unknown never auto-active; ≤8 stats per hit, evidence locators only,
      no unbounded scan, no git spawn inside resolver.
- [ ] Dual score: eligibility-first; `confidence` never read; `reasons`
      non-empty per hit; id-dedup; index path ≡ scan path.
- [ ] Golden snippets: removed/renamed source → `[stale]`; stale cache →
      labeled; contradicted record still denied by `eligible()`.
- [ ] Token budget 320 / maxRecords 8 respected (stale tag ≤8 chars/line;
      no config change).
- [ ] Mirrors label identically via `memory-freshness.mjs`; parity test
      green; no `src/` import in shipped files.
- [ ] Medium-tier bench floor holds (scopeLeak=0, falseAuth=0, stale=0,
      p@5 ≥ 0.9, p95 ≤ 150ms).
- [ ] No new dependency, no SQLite, no doc-shape change; `npm pack
      --dry-run` passes; `git diff --check` clean.

## §7 Global Constraints

- Node >=20; ESM only; vitest. No new runtime dependencies.
- v2 doc shape `{schemaVersion:2, generation, tombstones, records}`
  unchanged — old builds read stores written by this cycle.
- `eligible()`/`memory-policy.mjs` untouched — freshness is a label/rank
  signal, never an eligibility verdict; POLICY_VERSION stays `w1-2`.
- Tombstone precedence absolute: purged records never reach ranking.
- Freshness I/O bounded: ≤MAX_EVIDENCE stats per returned hit, post-limit;
  locators escaping projectRoot never followed.
- `confidence` is a quality signal only — never ranking authority.
- Multi-engine: shared `src/` + CLI + self-contained `.mjs` mirror —
  identical behavior on Claude/Codex/omp.
- ≤5 target files per task; same-wave file sets disjoint; new files marked
  `(new)`.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Host offers a single model (devin/swe-2) — planner/reviewer/executor
tier separation is structurally unavailable; standing human-approved override
on record for C52–C60 (same host). Reviewer must still independently re-run
Verification Commands and refuse rubber-stamping.

## Planner Report
PLANNER_MODEL: devin/swe-2

## Planner Self-Audit
Checklist: 14/14 pass
Fixed during audit: freshness resolver (TASK-001) and MemoryHit/rank
(TASK-002) scheduled wave 1 in parallel — disjoint new files; retrieval
integration (TASK-003) wave 2 consumes both contracts frozen in SPEC §8;
CLI+mirrors (TASK-004) wave 3 needs the frozen resolver verdict strings for
the parity test. M05-04/05 explicitly deferred — EXP tasks require their own
gates, recorded in SPEC §3.
Known gaps: `fs:` fingerprint granularity (mtime+size) documented — a
same-size same-mtime edit is a known limit, `sha1:` available for writers
that need stronger proof; ledger watermark source left to executor's cheap
lookup (absent → unknown, safe default).

## Plan Review Log

(pending — Phase 2.5)

## Plan Review

REVIEWER: code-reviewer (plan review, REVIEW_TARGET_TYPE=plan) · 2026-09-25
VERDICT: APPROVED-WITH-MINOR

Checked: coverage M05-01..03, EXP deferral, wave/dependency consistency,
acceptance testability, verification runnability, policy non-weakening,
Model-Tier Guard Override.

Findings:
- Coverage: M05-01 (TASK-002/003/004), M05-02 (TASK-001/003/004), M05-03
  (TASK-002/003) all mapped; every FR-001..008 has an owning task and test
  cases. No orphan requirements.
- EXP deferral (M05-04/05) justified in SPEC §3/§14 — unbounded without
  dedicated canary/ablation gates; correctly excluded from scope.
- Waves consistent: W1 TASK-001 ∥ TASK-002 disjoint new files; W2 TASK-003
  depends on both frozen contracts; W3 TASK-004 depends on 001+003. INDEX
  wave map matches task Dependencies blocks.
- Acceptance criteria testable; verification commands runnable (vitest
  files named, bench scripts exist per W3, `yarn test` wave-boundary net).
- Policy preserved: freshness is label/rank signal, `eligible()` and
  POLICY_VERSION `w1-2` untouched; tombstone precedence absolute;
  `confidence` never read for ranking — all stated in SPEC §3/§7 and
  enforced by test cases (TASK-002 #5).
- Model-Tier Guard Override present with human approval + reviewer
  re-verification duty.

Minor (non-blocking, executor should resolve):
- Unknown-label rendering is inconsistent across surfaces: FR-005 says
  `getContextInjection` adds no token for `unknown`, while FR-008/TASK-004
  render ` [unknown]` in mirrors and SPEC §9 limits `[unknown]` to
  evidence-present-but-unverifiable / `legacy-unverified`. Executor should
  apply the SPEC §9 rule uniformly (unknown labeled only when evidence
  exists but can't be verified; no-evidence stays unlabeled) and note the
  choice in the Executor Report.
- TASK-002 allows duplicating `LEGACY_SCOPE_MATCH`/`RECORD_TYPE_WEIGHTS`
  "under a sync test" — prefer extracting a shared export over a synced
  copy; duplication is the fallback, not the default.
