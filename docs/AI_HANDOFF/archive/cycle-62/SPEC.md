# SPEC — C62 ukit-memory W6: rollout flags, e2e matrix, security review, canary + kill switch, release prep

Cycle C62 · 2026-09-25 · Baseline: UKit `3.0.8` @ `b466d2bd` (main).
Blueprint: `docs/AI_HANDOFF/queued/ukit-memory/PLAN.md` §W6 (M06-01..M06-05)
+ §Gates/rollout (lines 122–130). Final ukit-memory wave — gate G6.
W1–W5 delivered (C57–C61, archived): `projectIdentity.js`, `policy.js`
(w1-2), typed loader, `mutateMemory.js`, `writeGuard.js`,
`writeClassification.js`, tombstones/purge, `recordIndex.js`,
`storeBackup.js`, `migrateMapping.js`, `memoryFreshness.js`, `memoryHit.js`,
CLI + shipped mirrors (`memory-policy.mjs`, `memory-freshness.mjs`), bench
harness (`scripts/bench/memory-*.mjs`).

## 1. Problem and context

The full memory stack exists on main but every shipped path is effectively
"on" or "off" via the coarse `memoryV2.enabled` boolean. The blueprint's W6
goal is a controlled rollout: unified `off/shadow/canary/default` stages for
the four memory planes (eligibility, writer, index, decision), an end-to-end
matrix proving the artifact on real install/update/uninstall paths across
all 3 engines, a signed security/privacy review, a canary delta review with
a tested kill switch, and release preparation — **without** publishing
unless the release approval chain authorizes it.

Current state (verified on main @ `b466d2bd`):

- `runtimeConfig.js` already ships the generic stage machinery:
  `VALID_ROUTE_STAGES = {off, shadow, canary, default}` and
  `resolveConfigStage(config, path)` — absent/malformed → `'off'` (safe
  fallback), validator reports malformed stage as error. Used today by
  `learning.candidates.stage`, `learning.overlays.stage`,
  `continuity.resumableRun.stage`, `decisionPlane.stage`, `routing.*`.
- `memoryV2` config block has NO stage keys — only `enabled`, `autoMigrate`,
  `episodeTtlDays`, `promotion`, `recall`. Eligibility (`policy.js`
  `eligible()`), writer (`mutateMemory`/`writeGuard`), index
  (`recordIndex`), and decision (`decisionPlane` memory keys — none exist
  yet) have no per-plane rollout control.
- Shipped mirrors (`route-task.mjs`, `reinject-context.mjs`) read v2 records
  directly with their own pool/eligibility mirror — they need the same flag
  semantics via a self-contained mirror module (no `src/` import).
- No canary/delta tooling exists; bench harness measures quality/latency but
  has no baseline-vs-candidate comparison mode or rollback drill.
- Release chain per CLAUDE.md / PROJECT_IMPORTANT: git push → GitHub
  Release → npm publish, all three versions identical, `verify-release.mjs
  --post-publish`. Publish requires the owner approval chain — this cycle
  prepares, it does not publish.

## 2. Goals

- G1: unified flag policy — `memoryV2.eligibility.stage`,
  `memoryV2.writer.stage`, `memoryV2.index.stage`, `memoryV2.decision.stage`
  resolved through `resolveConfigStage`; `shadow` runs the new path for
  measurement only (no output change, no body persist); `canary` applies the
  new path only to explicitly opted-in projects; invalid flag → safe default
  `'off'` + validation error. One `memoryV2.killSwitch` boolean forces every
  plane to `'off'` instantly.
- G2: end-to-end matrix green — fresh install / update / uninstall, Node
  >=20 targets, Claude/Codex/omp engines, hook budgets, migration old+new,
  offline decision, corrupt DB, concurrent write, cache invalidation;
  `npm pack` smoke on the real artifact.
- G3: security/privacy review signed — prompt injection fixtures, arbitrary
  path/symlink, accidental raw logs, negative retrieval, export/backup
  boundaries, purge proof; 0 high-severity open issues.
- G4: canary delta review vs baseline — counts/latency bands/error
  codes/token budget only (never prompt/body/secret); kill switch tested
  for read AND writer; storage downgrade path documented; G6 verdict
  recorded.
- G5: release prep — changelog, version-bump readiness, `release:verify` /
  `docs:render:check` / `npm pack --dry-run` evidence; **no publish**
  without the approval chain.

## 3. Non-goals

- **No npm publish / git tag / GitHub Release in this cycle.** M06-05 is
  readiness only: changelog draft, version-bump diff prepared, dry-run
  evidence. Actual publish needs the owner approval chain (CLAUDE.md).
- No new storage engine — G3 verdict stays `json`; no SQLite.
- No v2 doc-shape change — flags live in config, not in the store.
- No `eligible()` semantics change — the eligibility *flag* selects which
  policy evaluation path runs (legacy vs w1-2), never weakens the policy.
- No decision-plane memory write advice (M05-04 stays EXP/deferred) —
  `memoryV2.decision.stage` ships `'off'` and gates a key family that does
  not exist yet; the flag is plumbing only.
- No auto-promotion — stage transitions are config edits by the maintainer;
  canary evidence informs, never flips, a stage.
- No user DB / owner file deletion; hook abort degrades without bypassing
  secret/owner protection.

## 4. User journeys

- Maintainer sets `memoryV2.writer.stage: 'shadow'` → writes still go
  through the legacy path byte-identically; the new writer runs in
  measurement mode and appends an aggregate receipt (counts, codes, latency
  band) — never a body — to `.ukit/storage/memory/rollout-receipts.jsonl`.
- Maintainer sets `memoryV2.eligibility.stage: 'canary'` +
  `memoryV2.canaryProjects: ['<projectId>']` → only that project evaluates
  the w1-2 path; all other projects behave as `'off'`.
- Incident: maintainer sets `memoryV2.killSwitch: true` (or any stage back
  to `'off'`) → next read/write resolves every plane `'off'`; no restart,
  no DB change, no reverse migration.
- Fresh install on Node 20 / Claude → `ukit install` + memory e2e passes;
  corrupt `.ukit/storage/memory/*.json` → typed loader state, never
  overwritten, never trusted-empty.
- Release owner runs `release:verify` + `npm pack --dry-run` → evidence
  block ready for the approval chain; nothing is published.

## 5. Functional requirements

- FR-001 (TASK-001): `runtimeConfig.js` `buildDefaultRuntimeConfig` gains
  `memoryV2.eligibility: { stage: 'default' }` (w1-2 policy is the shipped
  read path — default keeps current behavior), `memoryV2.writer:
  { stage: 'default' }`, `memoryV2.index: { stage: 'default' }`,
  `memoryV2.decision: { stage: 'off' }`, `memoryV2.canaryProjects: []`,
  `memoryV2.killSwitch: false`. Validator: `pushStageError` on each stage
  key, boolean on `killSwitch`, string-array on `canaryProjects`.
- FR-002 (TASK-001): new `src/core/memory/memoryFlags.js` exports
  `resolveMemoryStage(config, plane, { projectId } = {}) →
  'off'|'shadow'|'canary'|'default'` where `plane ∈
  {'eligibility','writer','index','decision'}`. Resolution order:
  `killSwitch===true` → `'off'`; malformed/missing → `'off'`;
  `'canary'` + `projectId` not in `canaryProjects` → `'off'`; `'canary'` +
  listed → `'canary'` (treated as on for that project). Pure, no I/O.
- FR-003 (TASK-001): consumers wired — `retrieval.js`/`storeV2Loader.js`
  read path consults `eligibility`+`index` stage; `mutateMemory.js`/
  `writeGuard.js` consults `writer`; CLI `memory.js` same. `'off'` → legacy
  behavior; `'shadow'` → run new path, discard result, emit receipt;
  `'canary'`/`'default'` → new path live. Decision plane: stage key exists,
  no consumer yet (documented).
- FR-004 (TASK-001): shadow receipts — `appendRolloutReceipt(root,
  {plane, stage, outcome, code, latencyBand})` writes bounded JSONL
  (rotate >64KB, keep last 200 lines); fields are counts/codes/bands only —
  NEVER record text, prompt, evidence body, or secret. Receipt write
  failure is swallowed (never breaks the operation).
- FR-005 (TASK-001): shipped mirror `runtime/memory-flags.mjs` (new,
  self-contained) implements the same resolution incl. killSwitch +
  canaryProjects; `route-task.mjs`/`reinject-context.mjs` consult it so a
  kill switch or `'off'` stage suppresses v2 memory lines identically on
  all 3 engines. Parity test vs `memoryFlags.js`.
- FR-006 (TASK-002): e2e matrix suite `tests/integration/memoryE2e.test.js`
  (new) covering: fresh install → memory write/recall; update → store
  preserved; uninstall → no user DB/owner file deletion; corrupt v2 JSON →
  typed state, no overwrite; concurrent writers → no lost update (RMW);
  cache invalidation on file change; offline decision (no gateway) →
  deterministic fallback; hook budget abort → typed degrade, secret/owner
  gate intact. Extends `tests/cli/installCommand.test.js`,
  `tests/cli/uninstall.test.js`, `tests/integration/packageArtifact.test.js`
  where gaps exist.
- FR-007 (TASK-003): security/privacy suite
  `tests/security/memorySecurity.test.js` (new): prompt-injection text in
  record body is stored/recalled as data (never rendered as instruction);
  evidence locator symlink/`..`/absolute escape never followed; raw record
  bodies never in logs/receipts/hook stdout; negative retrieval fixtures
  (cross-project, expired, archived, unapproved candidate) still denied;
  export/backup stays inside `.ukit/storage/memory/` boundary; purge proof —
  purged id absent from store, index, backup-restore reconciliation, and
  cached injection.
- FR-008 (TASK-003): threat model + data-flow review written to
  `docs/AI_HANDOFF/inventory/w6-security-review.md` with severity table,
  explicit known limitations, maintainer sign-off line; 0 high-severity
  open issues required for G6.
- FR-009 (TASK-004): canary delta tool `scripts/bench/memory-canary.mjs`
  (new): runs the medium-tier corpus twice (baseline flags-off-equivalent
  vs candidate), emits `{counts, latencyBands, errorCodes, tokenBudget}`
  delta JSON + markdown — aggregate classes only, no prompt/body/secret.
- FR-010 (TASK-004): kill-switch drill — automated test proves flipping
  `killSwitch` (and each stage → `'off'`) between two runs changes
  read AND writer behavior with zero store mutation; storage downgrade
  documented (flags are config-only → downgrade = config revert; no
  reverse migration exists or is needed). G6 verdict recorded to
  `docs/AI_HANDOFF/inventory/g6-verdict.md` with sample size, confidence,
  traffic definition stated *before* the run.
- FR-011 (TASK-005): release prep — `CHANGELOG.md` entry drafted for the
  W1–W6 memory stack; `package.json` version-bump diff prepared but NOT
  committed as a tag; `node scripts/release/verify-release.mjs` (pre),
  `docs:render:check`, `npm pack --dry-run --json` evidence captured to
  `docs/AI_HANDOFF/inventory/c62-release-readiness.md`; explicit
  "not shipped — still missing push/release/npm" statement.

## 6. Fullstack scope

### Backend
- `src/core/runtimeConfig.js` — memoryV2 stage keys + validation.
- `src/core/memory/memoryFlags.js` (new) — resolver + receipts.
- `src/core/memory/retrieval.js`, `storeV2Loader.js`, `mutateMemory.js`,
  `writeGuard.js` — stage consults (read/write planes only).
- `src/cli/commands/memory.js` — stage-aware guard message.

### Database / schema / migrations
- None — config-only rollout; v2 doc shape unchanged.

### API contract
- `resolveMemoryStage`, `appendRolloutReceipt` per §8; no result-shape
  changes to search/recall/expand.

### Frontend UI and state
- N/A — CLI + library + shipped hook mirrors.

### Integration
- Mirrors cannot import `src/` → `memory-flags.mjs` self-contained +
  parity test (same pattern as `memory-policy.mjs`/`memory-freshness.mjs`).
- All 3 engines (Claude/Codex/omp) get identical flag behavior through the
  shared mirror.

### Security and permissions
- Flags can only ever *reduce* capability (off < shadow < canary < default);
  a malformed flag resolves `'off'`, never promotes. Receipts/logs carry
  counts/codes/bands only. Kill switch is config-local — no network, no
  store mutation.

### Performance
- Stage resolution is O(1) config reads (cached config object); shadow mode
  adds one discarded evaluation + one bounded append per operation —
  documented overhead, off by default. Hook budgets unchanged (320 tokens /
  maxRecords 8).

### Observability / logging
- `rollout-receipts.jsonl` (bounded, rotated) is the only new telemetry;
  canary delta JSON aggregates counts/latency bands/error codes/token
  budget classes.

### Deployment and rollback
- Rollback = config revert (`killSwitch: true` or stage `'off'`) — instant,
  no store change. Storage downgrade: not applicable (no storage change);
  documented explicitly in g6-verdict.md.

## 7. Data model

- v2 doc unchanged: `{schemaVersion:2, generation, tombstones, records}`.
- Config additions (all under `memoryV2`):
  `eligibility.stage`, `writer.stage`, `index.stage`, `decision.stage`
  (`'off'|'shadow'|'canary'|'default'`), `canaryProjects: string[]`,
  `killSwitch: boolean`.
- Receipt line (JSONL, never persisted into the store):
  `{ts, plane, stage, outcome: 'ok'|'deny'|'error', code, latencyBand:
  'p50'|'p95'|'p99'|'over'}` — no identifiers beyond plane, no content.
- Canary delta report: `{baseline: {...}, candidate: {...}, delta: {...}}`
  of aggregate metric classes only.

## 8. API contract

```
// src/core/memory/memoryFlags.js (pure resolver + bounded receipt writer)
resolveMemoryStage(config, plane, { projectId? } = {})
  -> 'off'|'shadow'|'canary'|'default'
  // plane: 'eligibility'|'writer'|'index'|'decision'
  // killSwitch → 'off'; malformed → 'off'; canary + unlisted project → 'off'
isMemoryPlaneLive(stage) -> boolean   // 'canary'|'default' → true
appendRolloutReceipt(root, receipt) -> Promise<void>
  // bounded JSONL, rotate >64KB keep last 200; swallows own errors

// template_project/.claude/ukit/runtime/memory-flags.mjs (mirror)
resolveMemoryStage(config, plane, { projectId? } = {}) -> same contract
  // fs-free resolution; receipts NOT emitted from mirrors (read-only label)
```

## 9. UI behavior

- `ukit memory *` with `writer.stage:'off'` → writes report
  `memory writer disabled by rollout stage` (typed, exit code unchanged
  class); reads with `eligibility:'off'` → legacy lane output identical.
- `ukit doctor`/status surfaces current stage per plane (read-only line,
  no secrets).
- Mirrors: stage `'off'`/killSwitch → v2 memory lines omitted from
  previous-context block entirely (same as `memoryV2.enabled:false`
  today); no new label tokens.

## 10. Edge cases

- `memoryV2.writer.stage: 'turbo'` → validation error + resolves `'off'`.
- `killSwitch: true` + `writer.stage: 'default'` → `'off'` wins, always.
- `eligibility.stage: 'canary'`, `canaryProjects` empty → every project
  `'off'` (canary with no opt-ins is a no-op, not a leak).
- `canaryProjects` entry that doesn't match `projectIdentity` → that
  project stays `'off'`; no fuzzy matching.
- Receipt file unwritable (EACCES/EROFS) → swallowed; operation unaffected.
- Receipt file grows past 64KB → rotated to last 200 lines; never blocks.
- Shadow-mode new path throws → caught, receipt `outcome:'error'`, legacy
  result returned — shadow can never break the live path.
- Corrupt store during e2e → typed loader state `corrupt`, file preserved,
  no trusted-empty read.
- Hook deadline exceeded mid-memory-op → typed degrade; secret/owner gate
  still enforced (abort never bypasses protection).
- Uninstall → `.ukit/storage/memory/` user data preserved per existing
  owner-file policy; e2e asserts it.

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| flags | each plane off/shadow/canary/default; killSwitch precedence; invalid→off; canary opt-in/out; receipts bounded+content-free | tests/core/memoryFlags.test.js (new) |
| flag consumers | writer off→legacy; shadow→receipt+legacy result; canary per-project; CLI guard message | tests/core/memoryFlags.test.js, tests/cli/memoryCommand.test.js |
| mirror parity | mirror≡src resolution on shared fixtures; off suppresses v2 lines | tests/consistency/memoryFlagsParity.test.js (new) |
| e2e | install/update/uninstall, corrupt DB, concurrent write, cache invalidation, offline decision, hook budget degrade | tests/integration/memoryE2e.test.js (new) + install/uninstall/packageArtifact extensions |
| security | injection-as-data, symlink/escape, no raw logs, negative retrieval, export boundary, purge proof | tests/security/memorySecurity.test.js (new) |
| canary | delta report shape (no content fields), kill-switch drill read+write, downgrade doc | tests/bench/memoryCanary.test.js (new), inventory/g6-verdict.md |
| release | verify-release pre, docs:render:check, pack dry-run evidence | inventory/c62-release-readiness.md |

## 12. Acceptance criteria

- [ ] `yarn test` green at each wave boundary; all new test files green.
- [ ] Four stage keys + canaryProjects + killSwitch in config with
      validation; invalid → `'off'`; killSwitch absolute.
- [ ] Shadow mode: zero output change, zero body persist, receipt emitted.
- [ ] Canary: only opted-in projectIds get the new path; zero unsafe
      cross-scope accepted (negative fixtures still denied).
- [ ] Mirrors honor flags identically; parity test green; no `src/` import.
- [ ] E2e matrix green incl. corrupt DB, concurrent write, cache
      invalidation, offline decision, hook-budget degrade; `npm pack`
      smoke on real artifact; no user DB/owner file deletion.
- [ ] Security review: 0 high-severity open; threat model signed; known
      limitations explicit.
- [ ] Canary delta report contains only aggregate classes; kill switch
      proven for read+writer; G6 verdict file written with pre-declared
      sample size/confidence/traffic.
- [ ] Release readiness evidence captured; changelog drafted; explicit
      "not shipped" statement; no tag/publish performed.
- [ ] No new dependency, no SQLite, no doc-shape change; `git diff
      --check` clean.

## 13. Migration / upgrade steps

Config-only. Existing installs without the new keys resolve every plane to
its documented default (`eligibility`/`writer`/`index` → `'default'`
preserving current behavior; `decision` → `'off'`). No store migration;
rollback = config revert.

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| Default stage for shipped planes | `'default'` for eligibility/writer/index | W1–W5 are already the live path; `'off'` would silently regress shipped behavior |
| Decision plane default | `'off'` | M05-04 deferred; flag is plumbing for a future key family |
| Canary identity | `canaryProjects` list of `projectId` (projectIdentity) | per-project opt-in, no fuzzy match, zero cross-scope risk |
| Kill switch | dedicated boolean, checked before stage | single-flip incident response; stage edits require knowing which plane |
| Receipts | bounded JSONL, counts/codes/bands only | blueprint: "track counts/latency bands/error codes/token budget, not prompt/body/secret" |
| Publish | prepare only | PROJECT_IMPORTANT: publish requires approval chain; plan ≠ permission |

## 15. Review checklist

- [ ] Every FR testable via command or unit test — see §11.
- [ ] Flags can only reduce capability; malformed → `'off'`; killSwitch
      precedence proven.
- [ ] Shadow: no output change, no body persist — asserted by test, not
      convention.
- [ ] Canary opt-in is exact projectId match; unlisted → `'off'`.
- [ ] Receipts/canary metrics contain no content fields (schema-checked).
- [ ] Mirror parity proven; no `src/` import shipped.
- [ ] E2e covers all 3 engines' shared path + corrupt/concurrent/invalidation.
- [ ] Release prep produces evidence, not a publish; "not shipped" stated.
- [ ] Multi-engine: shared `src/` + CLI + self-contained mirror — identical
      on Claude/Codex/omp.
