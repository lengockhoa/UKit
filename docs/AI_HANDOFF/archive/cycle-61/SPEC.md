# SPEC — C61 ukit-memory W5: MemoryHit provenance API, freshness resolver, dual-score ranking

Cycle C61 · 2026-09-25 · Baseline: UKit `3.0.8` @ `62705a87` (main).
Blueprint: `docs/AI_HANDOFF/queued/ukit-memory/PLAN.md` §W5 (M05-01..M05-03).
M05-04 (decision advice) and M05-05 (graph/vectors) are EXP and **deferred** —
not bounded without a dedicated gate; see §3.
W1 delivered (C57): `projectIdentity.js`, `policy.js` (w1-2), typed loader.
W2 delivered (C58): `mutateMemory.js`, `writeGuard.js`, `writeClassification.js`,
tombstones, lifecycle purge. W3 (C59): bench harness `scripts/bench/`.
W4 delivered (C60): `recordIndex.js`, `storeBackup.js`, `migrateMapping.js`,
RMW hardening, G3 correctness floor met on medium tier.

## 1. Problem and context

Retrieval today returns a thin result `{id, summary, relevanceScore, source,
timestamp, sourcePath}` — no citation, no as-of, no freshness, no reason the
record was retrieved. The blueprint's W5 goal is evidence-aware recall: a
caller (CLI, route-task mirror, reinject mirror) must be able to see *where* a
memory claim came from, *whether its source still exists*, and *why it was
ranked* — without ever upgrading memory into an instruction or letting a stale
source masquerade as a current fact.

Current state (verified on main @ `62705a87`):

- `records.js` already validates the full provenance schema: `evidence[]`
  `{kind: file|command|ledger|manual|import, locator, observed_at,
  fingerprint?, trust_tier}` (≤8 entries, locator ≤512 chars), `valid_from`,
  `revision`, `supersedes`/`superseded_by`, `trust_tier`, `reason`,
  `source_fingerprint`. The read path never surfaces any of it.
- `retrieval.js` `search()`/`expand()`/`getContextInjection()` run
  eligibility-first (`eligible()` from `policy.js`) then a single lexical
  score (`scoreRecordTokens`) + created_at tiebreak. No evidence/recency
  signal, no why-retrieved, no freshness.
- Shipped mirrors `route-task.mjs` and `reinject-context.mjs` each keep their
  own v2 record pool (`MEMORY_V2_RECORD_POOL_LIMIT = 20`, status/valid_until
  prefilter + `memoryRecordEligible`) and render `[recordType] text` snippets
  with no provenance label.
- `codeintel/freshness.js` provides `getHeadSha`/`getBranchKey` (bounded git
  spawns, never-throw) — reusable as a revision/watermark source, NOT a memory
  graph.
- Bench harness (`memory-corpus.mjs`, `memory-bench.mjs`, `memory-metrics.mjs`)
  measures precision@k, scopeLeak, falseAuthority, staleHit, p50/p95/p99 over
  inproc/cli/route/reinject surfaces.

## 2. Goals

- G1: `search`/`recall`/`expand` return `MemoryHit` objects carrying record
  ID, type, effective scope, citation locator (when valid), observed/valid
  as-of, freshness, and reason codes — on the v2 lane, with the legacy lane
  unchanged. Snippet rendering stays bounded and data-labeled; no raw
  meta/secret in output.
- G2: a freshness resolver derives `fresh|stale|unknown` per record from
  source fingerprint + revision/watermark; file evidence is invalidated on
  file change/delete; forget/purge/migration invalidation is already enforced
  by `eligible()`/tombstones and must stay so. Unknown freshness is labeled or
  omitted — never auto-promoted to active/current.
- G3: dual-score ranking — `eligible()` gate first, then a composite
  lexical/type/evidence/recency score with explicit dedup and budget;
  `confidence` never becomes authority; every hit can display why it was
  retrieved. No correctness regression vs the W0 corpus floor
  (scopeLeak=0, falseAuthority=0, stale=0, p@5 ≥ 0.9, p95 ≤ 150ms medium).
- G4: CLI and both shipped mirrors render the same provenance contract
  (freshness label + citation hint) through a self-contained mirror module —
  no `src/` import in shipped code, parity-tested.

## 3. Non-goals

- **M05-04 EXP (decision-plane write advice)** — deferred. It needs the
  decisionPlane stage machinery, sanitized bounded state, shadow→canary
  protocol, and a human-approved canary gate; none of that is bounded inside
  this slice. Revisit in W6 or a dedicated cycle.
- **M05-05 EXP (memory relation graph / embeddings)** — deferred. Ablation
  evidence for lexical+typed-evidence insufficiency does not exist; building
  graph/vector indexes without it violates the blueprint's own gate.
- No W6 rollout machinery (flags off/shadow/canary/default, canary review,
  release prep).
- No SQLite — G3 verdict is `json`; no storage change, no new dependency.
- No v2 doc shape change — `evidence`, `revision`, `valid_from`,
  `source_fingerprint` fields already exist; this cycle only *reads* them.
- No change to `eligible()` semantics — freshness is a *label/rank* signal,
  not an eligibility verdict (stale ≠ ineligible; it is displayed as stale).
  `memory-policy.mjs` stays at `w1-2`; parity test untouched.
- No unbounded filesystem scan on the hook path — freshness checks only the
  ≤8 evidence locators of records already in the candidate pool.
- Legacy lane (`listMemoryItems` items) keeps its current result shape;
  MemoryHit applies to v2 records only.

## 4. User journeys

- `ukit memory search <q>` → one line per hit:
  `mem_ab12cd — <text> [fresh] (file:src/x.js)`; stale evidence shows
  `[stale]`; unverifiable shows `[unknown]` or no label per tier.
- `ukit memory recall <task>` → `## Previous Context` block where each record
  line carries a compact freshness tag (`[stale]` only when stale — unknown
  stays unlabeled to save tokens); token budget 320 / maxRecords 8 unchanged.
- `ukit memory expand <id>` → target hit with citation + freshness plus
  related hit ids (existing shape extended, not replaced).
- Claude/Codex/omp hooks (route-task, reinject) → previous-context lines for
  v2 records gain the same `[stale]`/`[unknown]` label via a shipped
  self-contained freshness mirror; no behavior change when evidence absent.
- Maintainer runs the medium-tier bench → correctness floor still met;
  `MemoryHit` fields present on inproc hits.

## 5. Functional requirements

- FR-001 (TASK-002): new pure module `src/core/memory/memoryHit.js` exports
  `buildMemoryHit(record, { freshness = null, score = 0, reasons = [] } = {})
  → MemoryHit` where
  `MemoryHit = { id, type, scope, projectId, snippet, citation, observedAt,
  validFrom, validUntil, revision, freshness, reasons, relevanceScore,
  source, timestamp }`. `citation = { kind, locator, observedAt } | null`
  taken from the first evidence entry with a non-empty locator; locator is
  passed through as an opaque string — never resolved to a body, never
  rendered as an instruction. `snippet` = record text truncated to 160 chars.
  `observedAt` = max `observed_at` over evidence, else `created_at`.
  Backward-compat fields `summary` (= snippet), `source` (= type),
  `timestamp` (= created_at) are kept so existing consumers don't break.
- FR-002 (TASK-002): `rankHits(records, { queryTokens, eligibleCtx, policy,
  scope = 'all', limit = 10, now } = {}) → MemoryHit[]` — pure, no I/O.
  Eligibility first (`eligible()` + requested-scope narrowing), then
  composite score `lexical + typeWeight + evidenceBonus + recencyBonus`:
  lexical = `scoreRecordTokens`; typeWeight = existing
  `RECORD_TYPE_WEIGHTS` (project_rule 7, derived_fact 5, procedure 5,
  episode 3) scaled to a bounded bonus; evidenceBonus = +1 when the record
  has ≥1 evidence entry with locator; recencyBonus = bounded decay on
  `created_at`. `confidence` is NEVER read for ranking. Dedup by record id.
  Each hit's `reasons` lists the contributing signals
  (`'lexical'`, `'type:project_rule'`, `'evidence'`, `'recency'`).
- FR-003 (TASK-001): new module `src/core/memory/memoryFreshness.js` exports
  `resolveRecordFreshness(record, { projectRoot, watermarks = {}, now } = {})
  → Promise<{ state: 'fresh'|'stale'|'unknown', detail: string }>` and
  `fileFingerprint(absPath) → Promise<string|null>` returning
  `'fs:<mtimeMs>:<size>'`. Rules: (a) `kind:'file'` evidence — locator
  resolved against `projectRoot` (absolute locators used as-is; `..`/absolute
  escapes outside projectRoot are treated as unverifiable → `unknown`, never
  followed); missing file → `stale` (`file-missing`); fingerprint present and
  mismatched → `stale` (`file-changed`); matched → `fresh`; no fingerprint →
  `unknown` (`file-unverified`). (b) non-file evidence — `watermarks[kind]`
  (e.g. `ledger` → ledger generation, `command` → head sha) compared to
  `entry.observed_at`/record `revision` when a watermark is supplied; absent
  watermark → `unknown`. (c) record with no evidence → `unknown`
  (`no-evidence`). Aggregate: any `stale` → `stale`; else any `unknown` →
  `unknown`; else `fresh`. Unknown NEVER upgrades a record — it is a label.
- FR-004 (TASK-001): bounded I/O — at most `MAX_EVIDENCE` (8) `stat` calls
  per record, each on an evidence locator only; no directory walks, no git
  spawns on the hot path (watermarks are supplied by the caller, which may
  reuse `codeintel/freshness.js` `getHeadSha`/`getBranchKey`). Total
  freshness work per search is O(hits × 8) stats.
- FR-005 (TASK-003): `retrieval.js` `search()` v2 lane returns `MemoryHit[]`
  via `rankHits` + `resolveRecordFreshness` on the ≤limit selected records
  (freshness resolved AFTER ranking — only for returned hits, keeping the
  hot path bounded). Both scan and index paths produce identical hits.
  `expand()` returns `{ id, hit: MemoryHit, fullContent, relatedItems }`
  (existing keys kept). `getContextInjection()` v2 lane appends ` [stale]`
  to a record line only when freshness resolves `stale`; unknown adds no
  token. Watermarks supplied: `{ ledger: <exec-ledger generation if cheaply
  available>, command: getHeadSha(projectRoot) }` — each behind a try/catch,
  absent → unknown.
- FR-006 (TASK-003): invalidation correctness — a record whose file evidence
  was deleted/modified between write and read reports `stale`; forget/purge
  keeps the record out of results entirely (tombstone/status, unchanged);
  migration-restored records keep `legacy-unverified` tier and resolve
  `unknown` when their evidence can't be checked. Prompt-cache key
  (`buildContextRequestKey`) gains a freshness-signature input so a stale
  transition busts the cached injection.
- FR-007 (TASK-004): CLI — `ukit memory search` prints
  `<id> — <snippet> [<freshness>] (<kind>:<locator>)` (freshness tag only
  when ≠ fresh; citation only when present); `ukit memory expand` prints the
  hit block including citation/freshness/reasons; `recall` output inherits
  the FR-005 label. No record meta, no evidence bodies, no secrets — ids,
  locators, labels only.
- FR-008 (TASK-004): shipped mirrors — new self-contained
  `template_project/.claude/ukit/runtime/memory-freshness.mjs` implementing
  the same `resolveRecordFreshness` contract (fs fingerprints only;
  watermarks omitted → non-file evidence `unknown`). `reinject-context.mjs`
  and `route-task.mjs` label v2 record snippets `[stale]`/`[unknown]` via the
  mirror; pool limit, eligibility, and dedup unchanged. Parity test asserts
  mirror verdicts match `src/core/memory/memoryFreshness.js` on shared
  fixtures.

## 6. Fullstack scope

### Backend
- `src/core/memory/`: `memoryFreshness.js` (new), `memoryHit.js` (new);
  edits to `retrieval.js` only.
- `src/cli/commands/memory.js` — search/expand output.
- `template_project/.claude/ukit/runtime/memory-freshness.mjs` (new);
  `reinject-context.mjs`, `index/route-task.mjs` — snippet labels.

### Database / schema / migrations
- None — v2 doc shape unchanged; all consumed fields already validated.

### API contract
- `resolveRecordFreshness`, `fileFingerprint`, `buildMemoryHit`, `rankHits`
  per §8; `search()`/`expand()` result shapes extended (additive keys only).

### Frontend UI and state
- N/A — CLI + library + shipped hook mirrors.

### Integration
- Mirrors cannot import `src/` → `memory-freshness.mjs` is a deliberate,
  parity-tested mirror (same pattern as `memory-policy.mjs`). Route/reinject
  keep their own pool/dedup; only the snippet label changes.

### Security and permissions
- Locators are opaque display strings; path traversal outside projectRoot is
  never followed (unverifiable → `unknown`). No record bodies/meta in CLI or
  hook output beyond the existing snippet. Evidence locators may point at
  sensitive paths — they are already user-authored data inside the user's own
  store; display shows the locator string only.

### Performance
- Freshness: ≤8 stats per returned hit, only on returned hits (post-limit).
  No git spawn inside `resolveRecordFreshness`; `getHeadSha` (3s timeout,
  cached per call site) is invoked once per `getContextInjection`, not per
  record. p95 ≤ 150ms medium tier must hold (G3 signed budget).

### Observability / logging
- `reasons` on each hit is the why-retrieved surface; `freshness.detail`
  carries the machine code (`file-missing`, `file-changed`,
  `file-unverified`, `no-evidence`, `watermark-missing`, `watermark-stale`).

### Deployment and rollback
- Additive modules + additive result fields; rollback = revert. Old builds
  ignore the new fields and read the same store.

## 7. Data model

- v2 doc unchanged: `{schemaVersion:2, generation, tombstones, records}`.
- MemoryHit (returned, never persisted):
  `{ id, type, scope, projectId, snippet, summary, citation:
  {kind, locator, observedAt}|null, observedAt, validFrom, validUntil,
  revision, freshness: {state, detail}, reasons: string[], relevanceScore,
  source, timestamp }`.
- Fingerprint format: `'fs:<mtimeMs>:<size>'` (cheap, no content hash on the
  hot path; writers MAY also store `sha1:<hex>` — resolver accepts both,
  `sha1:` triggers a bounded single-file hash).

## 8. API contract

```
// src/core/memory/memoryFreshness.js
resolveRecordFreshness(record, { projectRoot, watermarks?, now? } = {})
  -> Promise<{ state: 'fresh'|'stale'|'unknown', detail: string }>
fileFingerprint(absPath) -> Promise<'fs:<mtimeMs>:<size>'|null>
  // sha1:<hex> evidence fingerprints verified via bounded content hash.

// src/core/memory/memoryHit.js (pure)
buildMemoryHit(record, { freshness?, score?, reasons? } = {}) -> MemoryHit
rankHits(records, { queryTokens, eligibleCtx, policy, scope?, limit?, now? })
  -> MemoryHit[]   // eligibility-first, composite score, id-dedup

// retrieval.js (existing, extended results)
search(query, scope, limit, opts) -> MemoryHit[]            // v2 lane
expand(id, opts) -> { id, hit, fullContent, relatedItems }  // v2 lane
getContextInjection(...) -> string   // ' [stale]' tag on stale records only
```

## 9. UI behavior

- `search`: `mem_ab12cd34ef — Use ESM only in src/ [stale] (file:src/core/x.js)`
  — tag omitted when fresh, `[unknown]` shown only for `legacy-unverified`
  trust tier (verified-but-unverifiable shows `[unknown]` too; fresh shows
  nothing).
- `recall`/`getContextInjection`: `- project_rule=Use ESM only... [stale]`.
- `expand`: prints `hit` JSON block (citation/freshness/reasons) + related ids.
- Mirrors: `[project_rule] Use ESM only... [stale]` inside previous-context
  lines; `[unknown]` rendered only when the record carries evidence that
  failed verification (no-evidence records stay unlabeled — token cost).

## 10. Edge cases

- Evidence locator is absolute or escapes projectRoot → `unknown`, never
  followed, never rendered as a path the resolver read.
- File deleted after write → `stale`/`file-missing`; modified →
  `stale`/`file-changed`; touched but same mtime+size → `fresh` (documented
  fingerprint granularity limit).
- `sha1:` fingerprint on a large file → bounded single-file hash; read error
  → `unknown`.
- Record with `evidence: []` → `unknown`/`no-evidence`; never blocks the hit.
- All evidence fresh but `valid_until` passed → `eligible()` already denies;
  freshness never resurrects.
- Purged record in a restored backup → tombstone precedence (W4) — never
  reaches ranking.
- Branch switch: `command` watermark (head sha) differs from observed →
  `stale`/`watermark-stale` for command-evidence records only; file evidence
  still verified by fingerprint.
- Freshness resolver throws (EACCES, ENAMETOOLONG) → caught per-entry →
  `unknown`; never breaks search.
- Index path vs scan path → identical MemoryHit sets (parity test).
- Prompt cache: stale transition changes the request key → no cached
  "fresh" block served after the file changed.

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| freshness | file missing/changed/matched/unverified, escape locator, no-evidence, watermark stale/missing, aggregate precedence, bounded stats | tests/core/memoryFreshness.test.js (new) |
| hit/rank | MemoryHit shape, citation pick, observedAt, composite score order, evidence bonus, recency, dedup, confidence-ignored, reasons | tests/core/memoryHit.test.js (new) |
| retrieval | search returns MemoryHit, expand hit block, stale label in injection, cache-key bust, index≡scan parity | tests/core/memoryRetrieval.test.js |
| CLI | search/expand output shape, no meta/secret | tests/cli/memoryCommand.test.js |
| mirror | mirror≡src freshness parity, reinject/route label | tests/consistency/memoryFreshnessParity.test.js (new) |
| bench | medium-tier floor holds with MemoryHit path | scripts/bench re-run (TASK-003) |

## 12. Acceptance criteria

- [ ] `yarn test` green at each wave boundary; all new test files green.
- [ ] `search`/`expand`/`recall` return/render MemoryHit contract on the v2
      lane; legacy lane unchanged.
- [ ] Freshness: deleted/modified file → `stale`; unverifiable → `unknown`;
      unknown never auto-active; ≤8 stats per hit; no unbounded scan.
- [ ] Dual score: eligibility-first; confidence never read; reasons present;
      dedup by id; index path ≡ scan path.
- [ ] Golden snippets: source removed → `[stale]`; renamed → `[stale]`
      (old locator missing); stale cache → label not silent; owner
      contradiction → `contradicted` status still denied by `eligible()`.
- [ ] Token budget 320 / maxRecords 8 respected — injection label adds ≤8
      chars per stale line; no config change without benchmark evidence.
- [ ] Mirrors render identical freshness labels; parity test green; no
      `src/` import in shipped files.
- [ ] Medium-tier bench: scopeLeak=0, falseAuthority=0, stale=0, p@5 ≥ 0.9,
      p95 ≤ 150ms — no regression vs C60 baseline.
- [ ] No new dependency, no SQLite, no doc-shape change; `npm pack
      --dry-run` passes; `git diff --check` clean.

## 13. Migration / upgrade steps

None — additive result fields and additive modules. Stores written by older
builds are read identically; records without evidence simply report
`unknown` freshness.

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| Fingerprint scheme | `fs:<mtimeMs>:<size>` default, `sha1:` honored | content hash per hit is too costly on hook path; mtime+size catches edit/delete/rename |
| Unknown freshness display | label only when evidence exists but unverifiable or tier is `legacy-unverified` | no-evidence records are the common case — labeling all of them wastes tokens |
| Freshness as eligibility? | No — label/rank only | `eligible()` stays the single authority gate; stale is information, not a verdict (blueprint: "label/omit theo tier, không tự nâng active") |
| Watermark sources | `{command: getHeadSha, ledger: generation}` supplied by caller | keeps resolver pure of git spawns; bounded 3s timeout already in codeintel |
| M05-04/05 | deferred to W6/later | EXP tasks need their own gates (canary approval, ablation) — not bounded here |
| Mirror duplication | `memory-freshness.mjs` self-contained + parity test | same proven pattern as `memory-policy.mjs`; shipped code can't import `src/` |

## 15. Review checklist

- [ ] Every FR testable via command or unit test — see §11.
- [ ] No eligibility semantics change (`policy.js`/`memory-policy.mjs`
      untouched; parity test still green).
- [ ] Freshness I/O bounded: evidence locators only, ≤8 per record,
      post-limit hits only.
- [ ] `confidence` never read in ranking; reasons explain every hit.
- [ ] Mirror parity proven on shared fixtures; no `src/` import shipped.
- [ ] CLI/hook output: ids/locators/labels only — no bodies, meta, secrets.
- [ ] Multi-engine: changes in shared `src/` + CLI + self-contained mirror —
      works on Claude/Codex/omp identically.
