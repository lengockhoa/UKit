# PLAN — C81 UKit Data Foundation & Flight Recorder (ship 3.1.0)

## §1 Intent

The C54 cycle built the entire observability library (~7.5k LOC, 23 test
files: schema/privacy/recorder/segments/analytics/adapters/support/
evaluation/rollout) but left it a dead library — only bench scripts and
tests call it. C81 turns it into the shipped product: live instrumentation
across execution/tool/model/memory/decision lanes, crash capture,
sampling, `.zst` sealed segments, install-time + scheduled `Documents/
UKit Support`, a `ukit telemetry` CLI, deterministic anomaly detection,
an evaluator runner feeding the optimization KB, expanded regression
corpus, docs — shipped as 3.1.0 through the full release chain.

Success = `ukit telemetry status` shows real records from a real session,
a fresh install leaves a working support folder, anomalies/evaluator run
behind the existing stage gates, and 3.1.0 is verified on npm.

## §2 Scope

**In scope (delta plan — no greenfield):**

- Schema v1.1 additive fields + semantic names (memory/retrieval/
  outcome/anomaly/crash), recorder sampling, `.zst` sealed compression,
  crash capture, recorder lifecycle/health.
- Ingest lane + agentRuntime + memory/retrieval instrumentation.
- `ukit telemetry` CLI, install-time support provisioning, projection
  scheduling, anomaly detection + surfacing, outcome signals, evaluator
  runner, corpus expansion, doctor section, user docs, release 3.1.0.

**Out of scope (explicit):**

- SQLite/embedded index — ADR `inventory/adr-storage-analytics.md`
  stands; reversal requires a measured bottleneck number.
- Hook-side live emit inside `template_project/.claude/ukit/runtime/*.mjs`
  — mirrors cannot import `src/`; ingestion-collect model chosen (§14).
- P3 adaptive actuation (auto-applying optimizations) — interface only.
- Any rewrite of C54 modules; frozen vocabularies stay append-only.
- Multi-scope decomposition: not needed — this is one subsystem.

**File-collision constraint honored:** each wave pairs at most 2 tasks
with disjoint target-file sets (waves listed per task below).

**Wave map** (maxParallelAgents=2; `Wave:` field is set on every task):

| Wave | Tasks | Shared-file notes |
|---|---|---|
| 1 | TASK-001, TASK-004 | disjoint (schema/* vs emit/crash.js) |
| 2 | TASK-002, TASK-003 | 002 edits registry.js REASON_CODES — held off wave 1 to avoid TASK-001 same-file collision |
| 3 | TASK-005, TASK-006 | disjoint (emit/lifecycle.js vs adapters/ingest.js) |
| 4 | TASK-007, TASK-008 | disjoint (memory/* vs agentRuntime/*) |
| 5 | TASK-009, TASK-010 | disjoint (cli telemetry vs provision+install) |
| 6 | TASK-011, TASK-015 | disjoint (anomalies/projector vs fixtures/bench) |
| 7 | TASK-012, TASK-013 | disjoint (schedule+telemetry+ lifecycle vs outcomes+feedback) |
| 8 | TASK-014, TASK-016 | 012→014 serialized: both edit telemetry.js + telemetryCommand.test.js |
| 9 | TASK-017 | docs-only (none deps, parked to keep ≤2/wave) |
| 10 | TASK-018 | release, after all |

The registry.js wave-1/2 split and the telemetry.js wave-7/8 split are
the two real file collisions; every other pairing is dependency-free.

## §3 Approach

Delta-over-greenfield: every task extends an existing C54 module along
its established pattern (typed results, never-throw emit path, stage
gate first, injected clocks, allowlist boundary). Choices:

- **Collect-don't-emit in hooks:** `.mjs` runtime mirrors can't import
  `src/` and must stay inside the hook deadline — hooks keep writing
  rows; `ukit telemetry collect` adapts+emits them. Matches the adapter
  seam C54 designed (pure transforms, callers own IO).
- **Compression at seal time only:** `zlib.zstdCompressSync` gated on
  availability with `compression:'none'` fallback — never on hot path.
- **Envelope stays frozen:** spec-name `event_id`≡`record_id`, numeric
  importance≡enum — mapping recorded in SPEC §14 instead of aliasing.
- **Evaluator is a lane, not a requirement:** `runEvaluation` degrades
  to `skipped` without a configured provider; deterministic analytics
  (fingerprints→anomalies→opportunities) runs first, always.
- Rejected alternatives: live .mjs emit (deadline + import impossibility),
  SQLite index (ADR), in-place envelope rename (frozen), auto-rollout of
  optimizations (spec forbids without evidence chain).

## §4 Test Plan

| Type | Test Name | Expected |
|---|---|---|
| happy | schema v1.1 optional fields validate + round-trip | `ok:true`, fields preserved |
| edge-A (malformed) | unknown envelope field | `ok:false` reject |
| edge-B (boundary) | below-floor privacy_class on new names | reject |
| happy | sampling at rate R drops deterministically (seeded) | drop rate ≈ R ± tolerance, `telemetry.dropped{SAMPLED_OUT}` counted |
| edge (malformed) | `sampling:{rates:'x'}` | sampling off, CONFIG_INVALID counted once |
| happy | seal→`.zst`→readSegments round-trip | byte-identical records |
| edge (capability) | no zstd on old Node | `compression:'none'`, readers still serve |
| edge (corrupt) | truncated `.zst` | quarantine + coverage counter |
| happy | uncaughtException → `crashes/crash-*.json` | valid crash record written |
| edge (boundary) | >10 crashes | FIFO cap keeps 10 newest |
| happy | lifecycle emits+flushes on interval/exit | health counters move; flush inside deadline |
| happy | ingest adapts ledger+receipts+context rows | coverage counts match fixture inputs |
| edge (empty) | missing `.ukit/storage` sources | zero-count coverage, no error |
| edge (deadline) | slow reader past deadlineMs | `partial` result |
| happy | agentRuntime run → execution/tool/model spans | parent links resolve in one trace_id |
| edge (host-blind) | no provider usage fields | `resource.source:'UNKNOWN'`, never 0 |
| happy | memory write/read → memory.write/memory.retrieved | metadata only — no content field in payload |
| happy | `ukit telemetry status --json` | valid JSON shape, exit 0 |
| edge | telemetry on unwritable root | typed degrade, exit 2 |
| happy | install → `Documents/UKit Support` exists | README+manifest skeleton present |
| edge (permission) | Documents unwritable | install warning, no failure |
| happy | injected anomaly case → `anomaly.detected` | detector fires with evidence_refs |
| edge (clean) | clean corpus | zero anomalies, `## anomalies: none` |
| happy | support refresh includes crashes+anomalies | SUMMARY/manifest reflect them |
| happy | evaluator with stub provider → findings→KB | KB gains `evaluation` record |
| edge (absent) | no provider configured | `{status:'skipped',reason:'no-provider'}` |
| edge (invalid) | findings fail schema | degraded; KB untouched |
| happy | `ukit feedback` → `outcome.observed` | record emitted with verdict enum |
| regression | full C54 observability suite | all 23 files green (baseline guard) |

Different edge kinds covered: malformed input, boundary, capability
absence, corrupt data, empty, deadline, permission, clean-negative.

## §5 Verification

```bash
npx vitest run tests/core/observability            # module suites
npx vitest run tests/cli/telemetryCommand.test.js  # new CLI
npx vitest run tests/cli/doctorCommand.test.js     # doctor section
npx vitest run tests/core/agentRuntime             # instrumentation
npx vitest run tests/consistency                   # parity/contracts
yarn test:release-core                             # pre-release gate
node scripts/bench/data-foundation.mjs --recorder --analytics --evaluate
node scripts/bench/recorder-overhead.mjs           # emit overhead bound
node scripts/release/verify-release.mjs --post-publish   # release task
```

No lint script exists in package.json (`test`, `test:release-core`,
`test:handoff`, `test:liveness`, bench/release scripts only) — vitest
suites above are the defined gates; consistency tests double as the
structural check. Stated explicitly per the §5 rule.

## §6 Acceptance

- [ ] `npx vitest run tests/core/observability` green incl. all new files.
- [ ] `ukit telemetry collect` ingests real rows → `status` shows counts.
- [ ] Fresh install creates `Documents/UKit Support` (README+manifest).
- [ ] `export-support` produces a zip-ready AI-readable folder; `import`
      validates it.
- [ ] `doctor` shows recorder/support/crash health with `unknown`s safe.
- [ ] `.zst` sealing + transparent read + `none` fallback proven by test.
- [ ] Anomaly detectors fire on fixture, silent on clean corpus.
- [ ] Evaluator skips cleanly without provider; with stub → KB record.
- [ ] Recorder p50 emit overhead within C54 bound (bench).
- [ ] 3.1.0: package.json = tag = GitHub Release = npm (verify-release PASS).
- [ ] CHANGELOG + docs/OBSERVABILITY.md shipped.

## §7 Global Constraints

- Node ≥ repo floor; `zlib.zstdCompressSync` only behind a presence
  check — never assumed.
- No new runtime dependencies; Node built-ins only.
- Frozen vocabularies (constants/registry): additive only; new entries
  carry `introduced_version:'1.1'`; SCHEMA_VERSION stays 1.
- Emit path: synchronous, non-blocking, never throws; stage gate first;
  sanitizeObserved before queue; deadline-bounded flushes.
- Mirrors: `template_project/.claude/**` changes must keep installed
  `.claude/` twin byte-identical (templateParity) — this plan avoids
  touching them entirely; ingest lane replaces live hook emit.
- PM is yarn; tests are vitest (`npx vitest run <file>`); maxParallelAgents=2.
- No DB/new persistence layer; segments remain canonical source of truth.
- Version floor: 3.0.12 → ship 3.1.0 only via release chain in TASK-018.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-26
REASON: Host offers a single model (devin/swe-2) — planner/executor/reviewer tier separation is structurally unavailable; standing human-approved override on record since C52 (see archive/cycle-78/PLAN.md, cycle-79/PLAN.md). Executor==reviewer model is expected on this host; separation is preserved via independent subagent + fresh verification rerun — reviewer must re-run Verification Commands and refuse rubber-stamping; reviewer≠executor identity holds by subagent, not model.

## Planner Report
PLANNER_MODEL: devin/swe-2

## Planner Self-Audit
Checklist: 14/14 pass
Fixed during audit: removed same-wave file conflicts (anomaly surfacing in
projector folded into TASK-011; scheduling kept separate in TASK-012);
dropped live hook-emit task (architecturally impossible for .mjs mirrors);
documented spec-name deviations in SPEC §14.
Known gaps: P3 adaptive loop spec'd at interface level only (out of scope
by owner priority); zst unavailable on Node <22.15 → 'none' fallback is
the shipped behavior there.

## Plan Review Log

### Round 1 — 2026-09-26 · devin/swe-2 (independent reviewer; single-model host, override per §Model-Tier Guard)

Status: Issues Found

COMPLETENESS:
  - No wave assignments exist anywhere: PLAN §2 promises "waves listed per task below" but the task files carry no Wave field and PLAN/INDEX contain no wave table. The ≤2/wave + disjoint-target-files constraint is therefore unenforceable in P3. Add a `Wave:` field per task or a wave table in PLAN.
  - TASK-012 cannot deliver DF2-FR12 fully: it promises refresh "on lifecycle interval ≥15min" but its Target Files omit `src/core/observability/emit/lifecycle.js` (TASK-005's file), and telemetry.js/lifecycle are the only places a timer could live. Either add lifecycle.js to TASK-012 targets or declare lifecycle-interval wiring out of scope.
  - TASK-015 test gate: only 1 `edge-*` row (`edge-ordering`); `regression` is a distinct type but the ≥1 happy + ≥2 different-type-edge requirement is borderline — add one more edge (e.g. malformed case file) or justify.

CONSISTENCY:

  - SPEC §10 + TASK-002 planner note claim `SAMPLED` exists in registry REASON_CODES ("verified per grep line 211"). Verified false: registry.js:210 has `SAMPLED_OUT`, and `QUEUE_OVERFLOW` — no `SAMPLED`, no `CONFIG_INVALID`. TASK-002 must edit registry.js (same file as TASK-001 — sequence them, different waves) and decide whether SAMPLED_OUT is reused or SAMPLED appended (frozen-vocabulary rule favors reusing SAMPLED_OUT + appending CONFIG_INVALID only); SPEC §10 reason codes (`SAMPLED|QUEUE_FULL`) also need correcting.
  - TASK-014 Interfaces name `buildAiPacket`; actual export is `buildEvaluatorPacket` (evaluation/aiPacket.js). Task hedges, but fix the interface line.
  - TASK-006 says feedback rows adapt "through its existing C54 adapter" — no feedback adapter exists; either name the transform or drop the claim.
  - Feedback double-count: TASK-006 ingests `cache/feedback-manual.jsonl` as `outcome.observed` while TASK-013 emits `outcome.observed` directly on `ukit feedback` — same logical event lands twice unless ingest dedups. Add dedup rule (cursor/record-id) to one task.

CLARITY:
  - Missing hard dependencies that create false wave-1 freedom: TASK-002 needs TASK-001's `sampling` envelope field (stamped records fail validateSemanticRecord otherwise); TASK-008 needs TASK-001 (agent_id emission) — currently deps list only TASK-005; TASK-009 imports `readCrashReports` from TASK-004 undeclared (file won't exist if 004 hasn't landed — add dep or defensive import note like TASK-016 has).
  - Declared same-file collision risk: TASK-012 and TASK-014 both edit `src/cli/commands/telemetry.js` + `tests/cli/telemetryCommand.test.js`, both depend only on {009,011} — could be scheduled same wave. Once waves are assigned, pin 012/014 to different waves (or merge the telemetry.js edits into one task).

SCOPE:
  - TASK-014 adds `ukit telemetry evaluate` subcommand not in SPEC §8/§9 CLI contract — reasonable inference from DF2-FR14; record it in SPEC §8 so contract and task agree.
  - Otherwise focused; no unrelated work; P3 actuation correctly interface-only.

YAGNI:
  - none — every task traces to a DF2-FR.

NOTES: 18/18 FRs mapped; 15/18 tasks have full happy+≥2-edge tables; all verification commands reference real scripts/files (checked). Blockers are sequencing artifacts, not design flaws — fix waves + the TASK-002/001 registry premise and the plan is executable.

### Round 2 — revision · 2026-09-26 · devin/swe-2

Applied all Round-1 findings:

1. **Waves assigned** — `Wave:` field added to all 18 task files; wave map
   table added to §2. Two real file collisions pinned to different waves:
   registry.js (001 w1 / 002 w2) and telemetry.js+telemetryCommand.test.js
   (012 w7 / 014 w8). Wave count 10 (was implicit); wide parallelism
   capped by ≤2/wave + dependency chains (009→012→014 telemetry.js chain,
   001→002 registry chain).
2. **TASK-002 premise corrected** — registry.js:210 verified:
   `SAMPLED_OUT` exists, `SAMPLED`/`CONFIG_INVALID`/`QUEUE_FULL` do not.
   Task now reuses `SAMPLED_OUT`, appends only `CONFIG_INVALID`, edits
   registry.js, and depends on TASK-001 (same file + `sampling` field).
   SPEC §5 FR02, §6 Observability, §10 + PLAN §4 updated to match.
3. **TASK-012 lifecycle wiring** — `emit/lifecycle.js` added to Target
   Files (unref'd ≥15min refresh timer calling `maybeRefreshSupport`),
   dep on TASK-005 declared, test row added.
4. **Deps declared** — TASK-002→001, TASK-008→001 (agent_id),
   TASK-009→004 (readCrashReports import), TASK-012→005.
5. **Feedback ownership resolved** — TASK-013 solely emits
   `outcome.observed` at `ukit feedback` write-time; TASK-006 drops
   `feedback-manual.jsonl` from its source list (coverage loses the
   `feedback` key). No dedup machinery needed — one logical event lands
   once. Recorded in SPEC §14.
6. **TASK-015 edge coverage** — added edge-malformed row (corrupt case
   JSON → typed load reject, corpus stable).
7. **Interface drift** — TASK-014 goal/interfaces now name
   `buildEvaluatorPacket` (aiPacket.js:199), not `buildAiPacket`. SPEC §8
   CLI row updated with `evaluate` subcommand (was missing from contract).

INDEX.md footer now lists the wave→task mapping; per-task Wave fields are
authoritative.
