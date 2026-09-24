# PLAN — C55 ukit-memory W0: baseline & measurement

Cycle C55 · 2026-09-24 · Base: `main` @ 773451e6 · UKit 3.0.8
Source spec: `docs/AI_HANDOFF/SPEC.md` · Roadmap input: `docs/AI_HANDOFF/queued/ukit-memory/PLAN.md` (W0 rows M00-01..M00-04)

## §1 Intent

Execute the W0 slice of the queued ukit-memory roadmap: produce the measurement and
inventory foundation that gates all later waves (W1–W6). Success = (a) a complete
reader/writer inventory of the memory subsystem including shipped mirrors, (b) a
reproducible synthetic fixture corpus with human-reviewable labels, (c) a baseline
report with real commands/SHA/env/latency/race/corruption measurements, (d) a locked
policy/metric decision log. No product source changes, no migration, no release.

## §2 Scope

**In scope (this cycle):**
- TASK-001 (M00-01): memory I/O inventory → `docs/AI_HANDOFF/inventory/memory-io-inventory.md` + validation test.
- TASK-002 (M00-02): synthetic fixture corpus → `tests/fixtures/memory-baseline/` + validation test.
- TASK-003 (M00-03): baseline harness + report → `scripts/bench/memory-baseline.mjs`, `docs/AI_HANDOFF/inventory/baseline-report.{json,md}` + smoke test.
- TASK-004 (M00-04): policy/metric lock → `docs/AI_HANDOFF/inventory/policy-definitions.md` + validation test.

**Out of scope (queued remainder — recorded, not planned):**
- W1 identity/eligibility/read-path (M01-01..05) — needs G0 evidence from this cycle.
- W2 safe writes/schema/governance (M02-01..06) — depends W1.
- W3 storage/retrieval benchmark + JSON-vs-SQLite ADR (M03-01..04) — depends W0–W2.
- W4 store branch + migration (M04-*) — depends G3 decision.
- W5 evidence-aware recall (M05-*) — depends W4.
- W6 rollout/canary/release (M06-*) — depends W5.
- Other queued cycles: `queued/decision-first-runtime/`, `queued/data-foundation/` —
  separate cycles after C55, tracked in RUN.md goal.

**File-collision constraint:** all four tasks own disjoint paths (verified §5); no two
same-wave tasks share a file.

## §3 Approach

- Inventory is produced by call-graph inspection (read-only) and recorded as a fixed
  markdown table; a vitest doc-test enforces completeness so the table cannot silently
  drift from the required path list.
- Fixtures are data, not code: a `manifest.json` (schemaVersion 1) declares id,
  category, path, labels, sha256; the validation test re-hashes payloads so fixture
  corruption is caught. Secrets are synthetic patterns only.
- The baseline harness is a single Node ESM script spawning the real CLI/mirror entry
  points (`bin/ukit`, `route-task.mjs`, `reinject-context.mjs`) against temp copies of
  fixtures — never the repo's own `.ukit/` store. It emits JSON+MD reports and exits 0
  whenever it ran to completion, encoding per-command verdicts as data.
- Policy lock is a decision log, not code: each of the 7 keys gets
  definition/default/rationale/evidence; missing evidence is `pending-W1`, explicit.
- Alternatives rejected: (a) folding all four M00 items into one task — loses the
  parallel wave and independent review gates; (b) running baseline before fixtures —
  the report would measure the developer's own store (privacy + reproducibility risk);
  (c) asserting race/corruption outcomes — W0 measures, W1+ fixes.

## §4 Test Plan

| Type | Test Name | Expected |
|---|---|---|
| happy | inventory table covers all 15 required paths | every path has a row, zero `TBD`/`?` cells |
| edge (completeness) | every `src/core/memory/*.js` on disk appears in table | set equality, no orphan consumer |
| edge (field-integrity) | every row names test-path or `no-test` | no empty test-path cell |
| happy | fixture manifest loads, all paths exist, sha256 match | parse ok, 14/14 categories present |
| edge (malformed) | corrupt-json/invalid-json fixtures fail JSON.parse | parse throws; sha256 still matches |
| edge (security) | no real-secret regex hits outside `secret-synthetic` payloads | zero matches for real key patterns |
| happy | harness `--help` exits 0; report has meta/commands/latency/writeBurst/corruptStore/pack keys | schema keys present |
| edge (concurrency) | write-burst probe reports lostUpdates count + verdict | verdict ∈ {reproduced, not-reproduced, error} — measured, not asserted |
| edge (fault) | corrupt-store probe leaves file bytes unchanged | `fileBytesUnchanged` boolean recorded |
| edge (privacy) | report JSON contains no prompt text / record body fields | grep for fixture payload strings → 0 hits |
| happy | policy doc defines all 7 keys | each has definition+default+rationale+evidence |
| edge (honesty) | policy with no baseline evidence says `pending-W1` | no empty evidence field |

## §5 Verification

```bash
# Per-task narrowed selections (see each TASK file):
yarn test tests/docs/memoryInventory.test.js
yarn test tests/fixtures/memory-baseline.test.js
yarn test tests/bench/memoryBaseline.test.js
node scripts/bench/memory-baseline.mjs --fixture-root tests/fixtures/memory-baseline --out docs/AI_HANDOFF/inventory/baseline-report.json
yarn test tests/docs/policyDefinitions.test.js

# Wave/cycle boundary regression net (RULES.md):
yarn test

# Lint/typecheck: N/A — package.json defines no lint/typecheck script (verified).
# Artifact baseline (inside harness): npm pack --dry-run --json
```

## §6 Acceptance

- [ ] All four task test files green under `yarn test <files>`.
- [ ] Harness exits 0; `baseline-report.json` + `.md` written with meta.sha, latency
      percentiles, writeBurst verdict, corruptStore verdict, pack stats.
- [ ] Inventory covers 11 `src/core/memory/` files + CLI + route-task + reinject +
      session-episode hook; zero `TBD` cells; every row has test-path or `no-test`.
- [ ] Manifest: 14 categories, all sha256 verified, corrupt fixtures fail parse,
      zero real secrets.
- [ ] Policy doc: 7 keys locked with evidence pointers (`pending-W1` allowed).
- [ ] `git status` clean of modifications under `src/`, `template_project/`, `bin/`,
      `manifests/` — W0 touched none.
- [ ] Full `yarn test` green at cycle boundary.

## §7 Global Constraints

- Node >=20 (`engines`); ESM only (`"type": "module"`); vitest for tests.
- No new runtime dependencies — harness uses `node:` builtins + `child_process` only.
- No real secrets, prompts, or record bodies in fixtures, reports, or telemetry.
- No writes to `src/`, `template_project/`, `bin/`, `manifests/` this cycle.
- Reports reference fixture/query IDs, never raw text.
- All new files marked `(new)` in task Target Files.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Host offers a single model (devin/swe-2) — planner/reviewer/executor tier separation is structurally unavailable; standing human-approved override on record for C52/C53/C54 (same host, same day). Reviewer must still independently re-run Verification Commands and refuse rubber-stamping.

## Planner Report
PLANNER_MODEL: @slow (devin/swe-2 via unic/unic-smart)

## Planner Self-Audit
Checklist: 14/14 pass
Fixed during audit: baseline version corrected to actual HEAD (3.0.8 @ 773451e6, plan
input said 3.0.3); tests-map.json consulted — memory sources mapped, route-task.mjs has
no direct map so path-convention tests (tests/index/routeTaskUserLayer.test.js) used;
docs/TASKS.md absent — sweep recorded N/A; no lint/typecheck script — stated N/A.
Known gaps: SMB/network-FS write-burst deferred (no SMB target in env — recorded in
SPEC §14); baseline numbers are measured at executor run time, so §6 uses schema/verdict
checks rather than fixed numeric thresholds — intentional for a measurement cycle.

## Plan Review Log

### Round 1 — 2026-09-24 · devin/swe-2
Status: Approved

COMPLETENESS:
  - none — every section filled; open questions carry chosen defaults (SPEC §14); W1–W6 and the other queued folders recorded as out-of-scope, not silently dropped.
CONSISTENCY:
  - Verified against repo: all 15 required inventory paths exist; `src/core/memory/` holds exactly the 11 listed files; HEAD = 773451e6 matches the stated baseline; all 12 memory-scoped test files in the FR-003 checklist exist; package.json has no lint/typecheck script (N/A claim correct); deps form a valid DAG (TASK-001+002 → TASK-003 → TASK-004) with disjoint target files.
  - minor: SPEC §8 `--skip <comma ids>` never pins the command-id slugs; TASK-003 hardcodes `--skip pack,write-burst` while report keys are camelCase (`writeBurst`, `corruptStore`). Same executor writes harness + test so it self-resolves, but pinning ids in SPEC §5 FR-003 would remove the guess.
CLARITY:
  - minor: FR-003 does not name which fixture id supplies `<probe-query>`/`<probe-task>` for the CLI latency probes; executor must derive from manifest labels. Non-blocking.
SCOPE:
  - none — all target files sit under `docs/AI_HANDOFF/inventory/`, `tests/`, `scripts/bench/`; zero writes to `src/`, `template_project/`, `bin/`, `manifests/`; no migration; §6 acceptance includes a `git status` cleanliness gate.
YAGNI:
  - none — four tasks map 1:1 to roadmap rows M00-01..M00-04; no speculative abstraction or unrequested features.

NOTES: Reviewer model = devin/swe-2, identical to planner — tier separation is structurally unavailable on this single-model host; covered by the standing human-approved Model-Tier Guard Override recorded above. All plan claims independently re-verified against the repo (paths, HEAD, scripts, test files). Watch item for executor: the smoke run inside `yarn test tests/bench/memoryBaseline.test.js` does not skip the nested vitest checklist item; if it exceeds the 30s probe timeout the verdict records `error` — harness still exits 0, acceptable by design.
