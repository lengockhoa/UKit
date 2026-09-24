# PLAN — C54: Data Foundation & Flight Recorder + unic-decision first-class

## 1. Intent

Activate the queued data-foundation blueprint (DF-00..13) as cycle C54 on top of source **3.0.6** (post-C53, commit 7319c4da, tag v3.0.6, npm 3.0.6), plus a user-directed scope addition making `unic-decision` — the user's LOCAL JEV/Lava model (NOT an LLM) on the UNIC provider, OpenAI-compatible, extremely fast, near-zero cost — a first-class, documented capability for all future AI sessions. Success: a privacy-governed, versioned execution-evidence chain (schema → redaction → bounded recorder → segments → analytics → sanitized support view → evaluation) with every gate independently tested and default-off; and a maintainer/AI session can discover and call unic-decision from docs + config without archaeology. Excluded per user: decision-first-runtime DR-* blueprint (user will iterate separately); ukit-memory M00-* backlog (queued next cycle).

## 2. Scope

**In scope:** `src/core/observability/**` (new), `schemas/observability/v1/**` (new), `scripts/bench/data-foundation.mjs` (new), `tests/core/observability/**` + `tests/fixtures/observability/**` (new), `tests/consistency/{ompAgentParity,ompDocsSync,instructionRender,c33FreezeAudit,configDocsSync,staleVersionProse}.test.js` (UD task edits), `docs/pstack/UNIC_DECISION_GUIDE.md` (new), `docs/GATEWAY.md` + `manifests/documentation.yaml` notes (UD docs task), `.omp/config.yml` + `template_project/.omp/config.yml` (UD config task), `template_project/instructions/overlays/omp-rules.md` (UD config task), release gate task (package.json/CHANGELOG only at the end).

**Out of scope:** decision-first-runtime DR-00..11 (queued, user-owned); ukit-memory M00-*–M06-* implementation; installed-hook mirror instrumentation (`template_project/.claude/ukit/runtime/*` recorders — import/package research pending, deferred; existing mirrors untouched this cycle); SQLite derived store; cloud/upload of any kind; host-integration telemetry SDKs.

**File-ownership constraint:** no two same-wave tasks share a Target File. Waves are strictly sequential (each depends on the previous wave's interfaces), and within every wave the tasks own disjoint files — verified task-by-task below.

## 3. Approach

Strict gate chain from the queued plan, with exact signatures pinned in SPEC §8 before any code (the blueprint's own activation rule). Wave = gate, task→wave map (inferred from real interface Dependencies — data-only fixture reads and doc cross-references are NOT dependencies): W0 = TASK-001, TASK-002, TASK-003, TASK-004, TASK-005 (five-wide parallelism bulkhead, disjoint file owners). W1 = TASK-006 (segments — consumes schema/privacy interfaces). W2 = TASK-007 (recorder — imports TASK-006's retention/recovery APIs). W3 = TASK-008 (analytics+digest), TASK-010 (provenance adapters) — disjoint. W4 = TASK-009 (support projector), TASK-012 (opportunities) — disjoint. W5 = TASK-011 (bundle import). W6 = TASK-013 (optimization KB), TASK-014 (evaluation) — disjoint files under evaluation/ + fixtures. W7 = TASK-015 (release gate). The graph is gate-sequential after W0 by design (each wave consumes the previous wave's interfaces) — inherent to the DF gate chain, not an ordering preference; W0's five-wide wave is where the parallelism lives. Trade-offs kept from the queued plan: JSONL over binary (recovery/audit simplicity first), project-local storage over user-global (identity risk), stream aggregates over SQLite (no new DB until measured), plain Markdown/JSON support snapshot over compressed archives (AI-readability + privacy scan simplicity). Alternatives rejected: extending scattered JSONL owners (poor comparability), user-global store (uninstall/identity risk), always-on evaluator (cost/privacy). unic-decision is documented as a **capability lane** (like `vision`), not a generation cost tier — its typed `tool_calls` are data-only (M07 contract), and the `modelRoles.decision` key is additive: `ompConfigMerge.js` per-key union appends new rendered roles to existing installs without clobbering user overrides (verified `src/core/ompConfigMerge.js:168-204`). Redaction reuses `src/core/sensitiveValueScanner.js` as ONE input signal, never as proof (C53 hardened it, but default-deny allowlist remains the boundary).

## 4. Test Plan (TDD — RED before GREEN on every task)

| Type | Test Name | Expected |
|---|---|---|
| happy (W1) | schema validates synthetic success/retry/failure fixture round-trip | `validateSemanticRecord` ok:true on all fixture records; malformed identity/units rejected with concrete error strings |
| edge (W1) | unknown optional field + incompatible major version | optional unknown field tolerated/preserved; `schema_version: 2` rejected explicitly (not silently dropped) |
| edge (W1) | duplicate writer sequence / orphan parent span | rejected or flagged `telemetry_complete=false`; causality never invented |
| happy (W1) | allowlisted metadata record passes `sanitizeObserved` | privacy_class stamped, redaction_version present, no body/absolute path in output |
| edge (W1) | leak corpus: secrets/paths/emails/multiline-injection in error/command/feedback | zero forbidden fixture strings survive in any returned record; match never echoed |
| edge (W1) | 5MB unicode payload + symlinked destination | truncated/rejected safely; no write outside root; no forged JSONL row |
| happy (W2) | seeded corpus → recorder emit → flush → readSegments | accepted count == persisted count == read count; ordering by (writer_id, sequence) |
| edge (W2) | queue overflow + process kill mid-append | bounded drop counter increments; complete JSONL prefix preserved; tail row quarantined/marked recovered |
| edge (W2) | unwritable root + clock jump + parallel writers | typed degraded state; no unbounded wait; sequence gaps visible; task never blocked |
| happy (W3) | rebuild twice from same retained segments | byte-identical derived summaries; metric_version + cohort/coverage stamped |
| edge (W3) | parallel spans 80ms+420ms on shared trace | critical path = 420ms branch (not 500ms additive sum) |
| edge (W3) | missing model usage + truncated tail | resource source=UNKNOWN (never 0); loss flags visible; no bogus p95 |
| happy (W4) | failure trace → support projection | README/SUMMARY/manifest/digest written atomically under cap; failure promoted |
| edge (W4) | Documents absent + symlink/foreign dir at target | typed `degraded` with reason; no overwrite, no traversal, no raw fallback |
| edge (W4) | hostile zip: traversal entry, zip bomb ratio, bad checksum, injected prose | rejected with reason; zero filesystem escape; prose treated as data |
| happy (W5) | repeated identical retry pattern in corpus | stable fingerprint; opportunity carries count/cohorts/evidence refs/method |
| edge (W5) | small cohort + sampled data | flagged inconclusive/coverage-limited; no improvement claim |
| happy (W6) | pre-registered experiment evaluated on golden corpus | Scorecard with quality floor pass/fail, provenance, fidelity tags |
| edge (W6) | AI packet with missing evidence ref | rejected/unsupported — never promotable to fact or policy |
| happy (UD) | guide + config consistency | `docs/pstack/UNIC_DECISION_GUIDE.md` exists, registry-covered; `modelRoles.decision: unic-decision` in both config copies; parity/render suites green |
| edge (UD) | stale-config fixture lacking `decision` role | merge appends rendered role without dropping existing roles (union semantics preserved) |
| regression (UD) | omp config render idempotency | re-render produces byte-identical output for template-matching installs (existing test invariant must not regress) |

Full `yarn test` at every wave boundary = the regression net for narrowed per-task selections.

## 5. Verification

Per-task narrowed: `yarn vitest run <task's Test Files>` (resolution per RULES: tests-map → convention → `yarn test:release-core` floor). Consistency tasks add their named suites. Wave boundaries: `yarn test` (full). Tasks touching shipped src additionally `yarn test:artifact` + `npm pack --dry-run --json`. Docs/config: `yarn docs:render:check`. Release task: `yarn test:release-core`, `yarn test:artifact`, `yarn docs:render:check`, `yarn release:verify`. **Lint/typecheck: N/A — package.json defines no lint or typecheck script** (verified: scripts = start/doctor/diff/index:*/bug:triage/skill:audit/docs:render*/test*/release:verify only).

## 6. Acceptance

- [ ] All 15 tasks `done` (approved by reviewer); INDEX has no non-done rows
- [ ] `validateSemanticRecord`/`sanitizeObserved`/`createRecorder`/`readSegments`/`summarizeTrace`/`renderTraceDigest`/`projectSupport`/`validateSupportBundle`/`detectOpportunities`/`evaluateVariant` exist with SPEC §8 signatures and pass their suites
- [ ] `docs/pstack/UNIC_DECISION_GUIDE.md` + `modelRoles.decision` present; consistency suites green
- [ ] PLAN self-audit appended; ExitPredicate `all(index:all-done, git:clean)` satisfiable

## 7. Global Constraints

- Node ≥20, ESM only; dependencies: only existing deps (`yaml` prod, `vitest` dev) — no new packages this cycle.
- Multi-engine compatibility mandatory: every change must stay correct on Claude Code, Codex, omp (PROJECT_IMPORTANT §3).
- No literal API keys anywhere; auth via env indirection (`ANTHROPIC_AUTH_TOKEN`/`ANTHROPIC_API_KEY`) only.
- `modelRoles` edits must keep the three cost tiers + `vision` untouched; `decision` is additive.
- Never claim unknown = 0; every metric carries provenance + denominator.
- No writes outside project/storage/support roots; no daemon processes.
- Quality > speed > tokens (PROJECT_IMPORTANT §2): redaction fail-closed beats convenience.
- Fixture data only — never real user content in tests/corpus.
- Release only via full ship chain (git push → GitHub Release → npm publish, parity verified).

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Host offers a single model (devin/swe-2) — reviewer==executor is structurally unavoidable; precedent from C52/C53 (human-approved override on record). Reviewer must still independently re-run Verification Commands and refuse rubber-stamping.

## Plan Review Log

### Round 1 — 2026-09-24 · unic/unic-smart (devin/swe-2)
Status: Issues Found

COMPLETENESS:
  - docs/AI_HANDOFF/tasks/TASK-015.md:20 — release task targets "version bump (3.0.6)" but 3.0.6 is already released and published (git tag v3.0.6 == HEAD 7319c4da; package.json 3.0.6; npm view @ngockhoale/ukit = 3.0.6). As written the cycle's release gate is a no-op bump / registry-parity violation per PROJECT_IMPORTANT §4. Fix: TASK-015 targets the next free version (3.0.7), and PLAN §1 + SPEC header baseline refresh from "3.0.5 @ 05f70bbb" to 3.0.6 @ 7319c4da (content anchors like src/decision/client.js DEFAULT_CHECKPOINTS still verify — file-existence claims all confirmed).
CONSISTENCY:
  - docs/AI_HANDOFF/SPEC.md:28-29 — DF-FR04 (emit/recorder) maps to TASK-006 and DF-FR05 (segments/rotation/retention) maps to TASK-007; both arrows are swapped. Task titles + SPEC §8 paths + PLAN §3 wave map prove recorder=TASK-007, segments=TASK-006. Fix the two arrows in §5.
  - docs/AI_HANDOFF/SPEC.md:77 — §11 parenthetical task numbers are stale from a pre-renumber draft; 7 of 13 wrong: recorder.test.js (005)→007, analytics (007)→008, adapters+digest (008)→010/008, import (010)→011, opportunities (011)→012, evaluation (012)→014, rollout (014)→015. Each task file's own §Test Files is correct and self-consistent; fix only the SPEC line.
CLARITY:
  - none — signatures pinned (SPEC §8), acceptance criteria testable; PLAN §5 "no lint/typecheck script" claim re-verified against package.json scripts (indeed absent).
SCOPE:
  - none — backend-only cycle, explicit out-of-scope (DR-*, ukit-memory, installed-hook mirrors); UD tasks are user-directed.
YAGNI:
  - none — no new dependencies; every bench subcommand is consumed by a task; no speculative abstractions.

NOTES: Reviewer and planner share unic/unic-smart (single-model host); the PLAN's human-signed Model-Tier Guard Override (2026-09-24) covers this at plan stage — no executor-report model check applies yet. Blocking item is the TASK-015 version target; the two SPEC numbering drifts are mechanical doc fixes required before P3 to prevent executor mis-attribution.

### Round 1 revision — 2026-09-24 · P2Revise (planner)
All three findings applied: (1) TASK-015 now targets **3.0.7** (3.0.6 verified shipped: tag v3.0.6 = HEAD 7319c4da, npm = 3.0.6) and PLAN §1 + SPEC header baselines refreshed to source **3.0.6 @ 7319c4da**; (2) SPEC §5 DF-FR04→TASK-007, DF-FR05→TASK-006 (arrows corrected); (3) SPEC §11 task numbers corrected per each task file's own Test Files (recorder 007, analytics 008, adapters 010 + digest 008, import 011, opportunities 012, evaluation 014, rollout 015; cross-refs TASK-010 decision receipts + packageArtifact→TASK-015).


### Round 2 — 2026-09-24 · unic/unic-smart (devin/swe-2)
Status: Issues Found

COMPLETENESS:
  - none
CONSISTENCY:
  - docs/AI_HANDOFF/SPEC.md:85 — residual stale task ref from the same pre-renumber draft as Round-1 finding 3: "Release (TASK-014) follows repo policy..." but release is TASK-015 everywhere else (SPEC:37 DF-FR13→TASK-015, SPEC:77 rollout.test.js (015), TASK-015.md owns the ship chain; TASK-014 is evaluation only). One-word fix: TASK-014 → TASK-015 on SPEC:85.
CLARITY:
  - none
SCOPE:
  - none
YAGNI:
  - none

NOTES: Round-1 findings 1-3 verified resolved: TASK-015.md:20,51,58 targets 3.0.7 with 3.0.6 shipped-parity rationale; PLAN §1 + SPEC header baseline = 3.0.6 @ 7319c4da; SPEC §5 arrows corrected (DF-FR04→TASK-007, DF-FR05→TASK-006); SPEC §11 mapping cross-checked against all 9 task files' own Test Files sections — fully aligned. The one residual §13 ref is mechanical and does not change task scope or the wave map; planner applies one-word fix, no re-plan needed.

## Planner Report

PLANNER_MODEL: @slow (devin/swe-2 via unic/unic-smart)

## Planner Self-Audit
Checklist: 14/14 pass
Fixed during audit: merged blueprint DF-00 (docs-only inventory) into SPEC/PLAN grounding rather than a docs-only task with no verifiable behavior — its deliverable is this SPEC's §6/§8 grounding + TASK-002's inventory-anchored baseline; pinned exact API signatures in SPEC §8 to eliminate blueprint "proposed signature" ambiguity; verified every Target File parent dir exists and every verification command against package.json scripts; ran task-budget-validator on all 15 tasks — 11 initially flagged target-file-count>3, fixed by consolidating module-dir targets and moving test files to §Test Files; re-derived wave map from real interface dependencies (data-only fixture reads and doc cross-references demoted to non-dependencies) giving 8 waves with the 5-wide W0 bulkhead; corrected TASK-015 release scope to execute the full ship chain per PROJECT_IMPORTANT §4.
Known gaps: installed-hook mirror instrumentation deliberately deferred (SPEC §3) — recorder ships source-library + CLI-side only this cycle; memory W0/W1 coordination implemented as opaque per-project refs, real cross-project identity waits on memory W1; thresholds (caps, retention days) are configurable prototypes, frozen only after measured baselines; TASK-011 zip parsing may hit the no-new-dependency constraint — validator falls back to stored-entry handling with the dependency question recorded in Discussion.

### Round 3 — findings applied without re-review
Loop cap reached (2 rounds). Residual Round-2 finding applied directly by orchestrator: SPEC.md:85 `Release (TASK-014)` → `Release (TASK-015)` (same pre-renumber drift class). All other Round-1/2 findings verified resolved by reviewer.
