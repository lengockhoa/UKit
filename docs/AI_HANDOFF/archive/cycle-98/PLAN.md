# C98 — Token usage measurement slice: record + report provider categories (honestly)

## §1 Intent
The user reported ~700M tokens / ~6.5K requests and asked to investigate. That figure is **unverified**: the local flight recorder holds 12,173 records in the active segment, with no `model.*` and no `subagent.usage`, no token categories, no provider/model identity. `emitModelAttempt` (`src/core/agentRuntime/diagnostics.js:278`) and `recordSubagentUsage` (`src/core/agentRuntime/telemetry.js:307`) have **zero production callers**, and nothing writes `ledger.model`. `routeAdapter.modelResource()` only reads aggregate `usage.totalTokens|tokens|estimatedTokens`. `outcome.observed.cost` is latency/rounds, and `cache.hit` is UKit's own cache, not a provider prompt cache.

Success of this cycle (user-approved P0 "record + report categories"):
1. The schema/adapter can carry **typed per-category token resources** (fresh input / cache-read / cache-write / output / reasoning) on `model.completed|failed`, absent = `{value:null, source:'UNKNOWN'}`, never 0, never estimated.
2. `ukit telemetry usage [--json]` is a **read-only, deterministic** local report that states a readiness verdict `no_data | aggregate_only | categorized` and exposes every gap, with per-source totals only.
3. C97 leftovers (007/011/013) are carried deferred with corrected records. No revival, no false done.

Honesty constraint: because no production producer exists, schema/adapter/report work is **capability-building proven with synthetic schema-contract fixtures**. No test or doc may claim producer evidence, historical usage, cost, cache ratios, or confirm/refute the 700M figure. On today's real store the report must say `no_data`.

## §2 Scope
Scope complexity: HIGH (record schema + privacy + parity mirror + adapter + reader + report + CLI + handoff hygiene). Decomposition: one module, 7 tasks; producer wiring queued.

**In scope (task -> files, same-wave tasks are file-disjoint):**
Source/doc targets (<=3 per task, per the task-budget validator); test files are listed separately in each task's `## Test Files`:
- TASK-C98-001 `src/core/observability/segments/readSegments.js` | tests: `tests/core/observability/segments.test.js`
- TASK-C98-002 `src/core/observability/schema/constants.js`, `.../schema/registry.js`, `.../schema/validate.js` | tests: `tests/core/observability/schema.test.js`, `tests/core/observability/compatibility.test.js`
- TASK-C98-005 `src/core/observability/analytics/usageReadiness.js` (new) | tests: `tests/core/observability/usageReadiness.test.js` (new)
- TASK-C98-007 `docs/AI_HANDOFF/tasks/TASK-C97-007.md`, `-011.md`, `-013.md` | tests: none (grep verification)
- TASK-C98-003 (after 002) `src/core/observability/privacy/allowlist.js`, `template_project/.claude/ukit/runtime/observability-emit.mjs`, `schemas/observability/v1/envelope.schema.json` | tests: `tests/core/observability/privacy.test.js`, `tests/hooks/observabilityEmit.test.js`
- TASK-C98-004 (after 002) `src/core/observability/adapters/routeAdapter.js` | tests: `tests/core/observability/adapters.test.js`
- TASK-C98-006 (after 001, 002, 005) `src/cli/commands/telemetry.js`, `src/cli/index.js`, `docs/OBSERVABILITY.md` | tests: `tests/cli/telemetryCommand.test.js`

**Out of scope (recorded, queued as INDEX rows `queued`, not executable this cycle):**
- C98-Q1 producer contract: a host/transcript usage reader that actually calls `emitModelAttempt`/writes `ledger.model` with provider categories. Prerequisite: evidence the host exposes usage to a hook. Until then the report says `no_data`.
- C98-Q2 caller for `recordSubagentUsage` with provider usage.
- C98-Q3 any cost/price model, prompt-cache ratio, or provider/model identity fields (no identity schema exists; adding fields is a separate privacy review).
- Raw prompt/response content in any record (forbidden by `docs/OBSERVABILITY.md`).

**Phase 0 sweep disposition:**
- INDEX rows: all C97 rows `done` or `cancelled_superseded`; `ACTIVE.md` was stale (said C97 `in_progress`; RUN C97 closed `done`, INDEX records ship of 3.4.23 on 2026-10-08). The planner rewrites `ACTIVE.md` for C98 and appends C98 rows to `INDEX.md` while keeping every C97 row and the close-out disposition intact (state files, not a task).
- **TASK-C97-007 (shell create-scope), TASK-C97-011 (counted patch-hunk, depends 007), TASK-C97-013 (decision-header race, stale-claim recovery TOCTOU)**: stay `cancelled_superseded` in INDEX, carried as future work; their code was reverted to base and tests parked in `docs/AI_HANDOFF/blocked-tests/`. Not revived. Any future attempt must be a new `TASK-C97-007-R1`-style record. TASK-C98-007 only fixes their stale per-task `Status:` lines (007/011 say `ready`, 013 says `pending_review`) and adds a Discussion note.
- Legacy evidence-gated rows already cancelled/deferred in C97 (SO-008, SO-009, GO-MEASURE, PLANNER-PARITY) stay deferred; unchanged.
- `git status`: `.omp/agents/handoff-planner.md` (user WIP) was checkpoint-committed by the orchestrator in fed7a84d with working-tree bytes unchanged. Cycle tasks must not touch it. The tree is clean at cycle start, so git:clean is reachable.
- Pre-existing `.claude/worktrees/*` are untouched.
- `docs/TASKS.md`: absent. `queued/` holds only README. `archive/cycle-97/` already holds the C97 snapshot (its task files still carry the stale status; left as an immutable archive snapshot, noted in TASK-C98-007).

## §3 Approach
**Key names and shape** (final, SPEC §7): `payload.usage_categories` on `model.completed|failed` = object with exactly five keys `fresh_input_tokens`, `cache_read_tokens`, `cache_write_tokens`, `output_tokens`, `reasoning_tokens`, each a typed `{value, source}` resource. Names were chosen against the privacy gate: `DENIED_PAYLOAD_FIELDS` exact-matches case-insensitively at every depth (`sanitizeObserved.js`), so `token` and `output` are denied but `output_tokens`, `*_tokens`, `usage_categories` pass. Support projection is a second default-deny allowlist, so the six new keys are added to `ALLOWED_SUPPORT_PAYLOAD_FIELDS` deliberately and `REDACTION_VERSION` bumps `df-redact-6` -> `df-redact-7` (allowlist header contract); `support.test.js` already expects support material invalidation on a bump.

**"Schema v1.3" without mutating entries**: `registry.js` is append-only (`checkRegistryCompatibility` flags `meaning_changed`), and `model.completed`'s definition cannot change. So v1.3 is expressed as a NEW exported frozen map `PAYLOAD_EXTENSIONS` (`{ 'model.completed': {...}, 'model.failed': {...} }`, `introduced_version: '1.3'`) plus `USAGE_CATEGORY_KEYS` in `constants.js`; `SCHEMA_VERSION` (major 1) is unchanged and no existing registry entry is edited. The validator enforces the shape only when `usage_categories` is present (additive, old records stay valid).

**Honesty rules**: absent -> `{null, UNKNOWN}`, never 0; numeric+UNKNOWN rejected (existing rule reused per category); in the adapter a numeric category is accepted only when `usage.source` is a valid non-UNKNOWN source, otherwise it is dropped to UNKNOWN (stricter than the legacy aggregate path, which defaults to PROVIDER; the legacy path is **not changed**). Provider-reported categories only; no estimation, no deriving one category from another.

**Reader mutates today**: `readSegments.js` quarantines segments on checksum/decode failure (lines ~125-161). A "read-only" report must not do that. Alternative rejected: a separate reader module (duplicates ~200 lines of integrity logic). Chosen: additive option `readOnly: true`: no `quarantineSegment`, corrupt segment is skipped with `degraded` reason `checksum_mismatch_unquarantined` / `decode_failed_unquarantined`, new `coverage.unquarantined_segments` counter; default behavior byte-for-byte unchanged. The report path must also never call `getRecorder`, `mkdir`, `collect`, or support refresh (the existing `status` command calls `getRecorder`; `usage` must not copy that).

**Report** is a pure function (style of `analytics/summary.js`: no IO, clock, random), fed records + the reader coverage by the CLI. Verdict rules (SPEC §5 FR-06): `categorized` = at least one `model.*` record whose `usage_categories` has a numeric PROVIDER category; `aggregate_only` = no categorized evidence but at least one `model.*`/`subagent.usage` record with numeric PROVIDER `resource`; else `no_data` (ESTIMATED/LOCAL_TOKENIZER/UNKNOWN-only never upgrade it). Totals are per source, never summed across sources. Counts are record counts, not unique runs (ingest can duplicate; stated in output). `cache.hit|miss` is labelled internal UKit cache, never provider prompt cache. Byte caps with explicit truncation markers.

**Alternatives rejected**: inventing a transcript usage reader now (needs host evidence we don't have; producer-contract change, queued Q1); writing categories into the existing `resource` object (would change a validated shape); adding provider/model identity (new privacy surface); estimating tokens from bytes (user forbade).

**Waves** (dependencies are real import/behavior ones only): wave 1 = 001, 002, 005, 007 (file-disjoint); wave 2 = 003 (mirrors 002's validator shape; parity test imports it), 004 (imports `USAGE_CATEGORY_KEYS` from 002), 006 (calls 001's `readOnly`, 005's report, and its fixtures need 002's validator to admit `usage_categories`). Waves: wave 1 = 4 tasks, wave 2 = 3 tasks. Max parallelism 2 per C97 run config; ordering within a wave is the orchestrator's. Two-level graph, not a chain.

**Parity risk** (why 003 owns the privacy+mirror surface together): the allowlist `REDACTION_VERSION` bump and the template mirror must change in the same landing or `tests/hooks/observabilityEmit.test.js`, `installedMirrorSync`, and `c91Observability` parity tests go red. The gitignored live copy `.claude/ukit/runtime/observability-emit.mjs` is byte-parity tested when present: executor refreshes it by `node ./bin/ukit install` or an explicit copy after editing the template. Taxonomy/capability honesty: no new semantic name is added, so `w1-field-taxonomy.md` and `w0-df-capabilities.yaml` are deliberately NOT edited (nothing is observed or tested for the new fields; adding cells waits for a real producer, Q1). `tests/consistency/w1Taxonomy.test.js` and `registryParity.test.js` must still pass unchanged, which proves the registry key set is untouched.

## §4 Test Plan
| Type | Test Name | Expected |
|---|---|---|
| happy | readOnly reader serves valid sealed+active segments | same records as default mode, `unquarantined_segments: 0` |
| edge (corruption) | corrupt sealed segment under `readOnly` | segment dir byte-identical (sha256 of every file) before/after; no `quarantine/` dir; degraded reason `checksum_mismatch_unquarantined` |
| regression | default mode still quarantines | existing quarantine tests still pass unchanged |
| happy | validator accepts `usage_categories` all five typed | `validateSemanticRecord(...).ok === true` |
| edge (malformed) | numeric value with `source:'UNKNOWN'` in a category | rejected, error names the category key |
| edge (unknown key) | `usage_categories.total_tokens` | rejected (closed key set) |
| edge (type) | negative / non-integer / string value | rejected |
| compat | `checkRegistryCompatibility(prevRegistry, SEMANTIC_REGISTRY)` | `{ok:true}`; no existing entry mutated |
| privacy | sanitizeObserved + sanitizeForSupport keep categories | five keys survive both gates; bare `token`/`output` key still dropped |
| parity | mirror validator == src validator on the same fixtures | identical ok/errors for valid and each invalid fixture |
| happy | adapter maps PROVIDER categories | `usage_categories.cache_read_tokens == {value:N, source:'PROVIDER'}` |
| edge (absent) | adapter, `usage.categories` missing | no `usage_categories` field; aggregate path output unchanged |
| edge (partial) | only `cacheRead` supplied | other four are `{null,'UNKNOWN'}`, never 0 |
| edge (no source) | numeric categories without valid `usage.source` | all `{null,'UNKNOWN'}` (not defaulted to PROVIDER) |
| happy | report verdict `categorized` | PROVIDER category totals per category, record counts |
| edge (empty) | zero records | `no_data`, all totals `null`, human output says `unknown`, never 0 |
| edge (mixed sources) | PROVIDER 512 + ESTIMATED 100 | separate per-source totals, no combined total field |
| edge (aggregate only) | PROVIDER aggregate, no categories | `aggregate_only` |
| edge (estimated only) | only ESTIMATED/UNKNOWN | `no_data` with reason, not upgraded |
| edge (truncation) | records over cap / output over byte cap | explicit `truncated: true` marker, deterministic |
| determinism | shuffled input order | byte-identical JSON |
| CLI | `usage --json` on empty tmp project | exit 0, valid JSON, verdict `no_data`, no `.ukit/storage/observability` created |
| CLI edge | corrupt sealed segment | exit 0, `coverage.unquarantined_segments: 1`, directory byte-identical |
| CLI usage error | `usage --bogus` | exit 1 |
| CLI failure | unreadable store | exit 2 typed message |
| docs | w3Measurement/w1Taxonomy/consistency | no forbidden vocabulary; yaml==taxonomy |
| C97 hygiene | the three task files | `Status:` is `cancelled_superseded`, Discussion note present, no other line changed |

## §5 Verification
Repo defines no `lint` or `typecheck` script (`package.json` scripts are `test*` only); this is stated, not omitted. Per-task targeted commands are in each task file. Cycle commands:
- `yarn vitest run tests/core/observability tests/cli/telemetryCommand.test.js tests/hooks/observabilityEmit.test.js tests/consistency/w1Taxonomy.test.js tests/consistency/w3Measurement.test.js tests/consistency/installedMirrorSync.test.js tests/consistency/registryParity.test.js tests/consistency/sessionBootEmitParity.test.js`
- Wave-boundary only (orchestrator): `yarn test:release-core`; and `yarn test:artifact` before any release because new files (`usageReadiness.js`) may be pinned by `tests/integration/packageArtifact.test.js`.
- Per-task: `node .claude/ukit/index/task-budget-validator.mjs docs/AI_HANDOFF/tasks/TASK-C98-00N.md` -> `VERDICT: ok` or documented dismissal.

## §6 Acceptance
- [ ] `readSegments(root,{readOnly:true})` leaves a corrupt store byte-identical (TASK-C98-001; FR-01).
- [ ] `usage_categories` validated, registry append-only check passes, `SCHEMA_VERSION` still 1 (TASK-C98-002; FR-02).
- [ ] Categories survive observed+support gates, `REDACTION_VERSION == 'df-redact-7'`, mirror/schema JSON in parity; w1Taxonomy/registryParity pass unchanged (no taxonomy edit) (TASK-C98-003; FR-03, FR-04).
- [ ] routeAdapter maps provider categories only, absent -> UNKNOWN, legacy aggregate unchanged (TASK-C98-004; FR-05).
- [ ] Pure `buildUsageReadiness` with verdict rules and per-source totals (TASK-C98-005; FR-06).
- [ ] `ukit telemetry usage [--json]` read-only, exit codes 0/2/1, help line, `docs/OBSERVABILITY.md` section (TASK-C98-006; FR-07).
- [ ] 007/011/013 task files read `cancelled_superseded` + Discussion note (TASK-C98-007; FR-08).
- [ ] On the real project store the report prints `no_data` (no fabricated numbers) and no doc claims producer evidence, cost, or the 700M figure (FR-06, FR-07).
- [ ] `.omp/agents/handoff-planner.md` untouched since fed7a84d; no commit/release made by the cycle's planner.

## Plan Review Log
### Round 1 — 2026-10-08 · independent reviewer unic-opus · Issues Found
1. Applied: duplicate live-mirror refresh sentence removed (§3 Parity risk).
2. Applied: §6 taxonomy parity wording corrected — no taxonomy edit; w1Taxonomy/registryParity pass unchanged.
3. Applied: §2/§6/Known-gap(3) .omp WIP state corrected — checkpoint-committed fed7a84d, bytes preserved; git:clean reachable.
4. Applied: SPEC §15 dependency line corrected to '006 after 001, 002, 005'.

### Round 2 — 2026-10-08 · independent reviewer unic-opus · Approved
All five Round 1 items verified in the committed revision (690a9a03); no further findings. Known-gap (4) and the TASK-C98-003 executor copy step confirmed correct as left. Plan approved for implementation.

## Planner Report
PLANNER_MODEL: unic-opus

## Planner Self-Audit
Checklist: 14/14 pass
Coverage: FR-01->TASK-C98-001; FR-02->002; FR-03/FR-04->003; FR-05->004; FR-06->005; FR-07->006; FR-08->007. Every PLAN §6 criterion names its task; every task carries Spec references; no SPEC FR is untasked. Unhappy paths planned: corrupt/missing-meta/decode-failed segments, empty/missing store, root-is-a-file (exit 2), unknown flag (exit 1), mixed sources, partial/invalid category values, non-PROVIDER source.
Grounding done: every Target File exists or is marked (new); line anchors re-read (`routeAdapter.js:64-80`, `telemetry.js:46-47`, `observability-emit.mjs` ~148/~388-402, `readSegments.js` quarantine branches); verification scripts are real `package.json` scripts (`yarn test`, `yarn test:release-core`, `yarn test:artifact`); no `lint`/`typecheck` script exists (stated in §5 and each task). Task-budget validator: `VERDICT: ok` for TASK-C98-001..007 (target files <=3 each; tests listed under Test Files).
Fixed during audit: first draft listed test files inside Target Files (would exceed the 3-file budget) -> split into source/doc targets vs `## Test Files`; dropped a planned taxonomy/yaml edit (no new semantic name, no producer -> cells would be speculative; `w1Taxonomy`/`registryParity` stay green untouched); TASK-C98-006 dependency list extended with 002 (reader drops records the validator rejects).
Known gaps: (1) No producer exists, so every usage-bearing record in tests is a synthetic schema-contract fixture and the real-store verdict stays `no_data`; the 700M tokens / ~6.5K requests claim is neither confirmed nor refuted (queued Q-C98-1..3). (2) TASK-C98-005 keeps a local copy of the five category key names (to stay parallel with 002); drift is guarded by TASK-C98-006 case 1 feeding a validator-accepted fixture through the report. (3) resolved during P2.5 prep: the user's `.omp/agents/handoff-planner.md` WIP was checkpoint-committed in fed7a84d (working-tree bytes unchanged); `git:clean` is reachable without relaxing the predicate. (4) The gitignored live mirror `.claude/ukit/runtime/observability-emit.mjs` is refreshed by copy inside TASK-C98-003 and is not part of any commit. (5) `docs/WORKLOG.md` entry and the `tests/integration/packageArtifact.test.js` lane (new file `usageReadiness.js`) are left to the orchestrator wave-boundary/close-out (`yarn test:artifact`). (6) Unit semantics of C97-007/011/013 remain unresolved by design (deferred, no revival).
