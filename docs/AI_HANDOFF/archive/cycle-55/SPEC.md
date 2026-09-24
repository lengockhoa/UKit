# SPEC — C55 ukit-memory W0: baseline & measurement (no source changes)

<!--
Cycle C55, W0 slice of docs/AI_HANDOFF/queued/ukit-memory/PLAN.md (M00-01..M00-04).
Baseline: UKit 3.0.8 @ commit 773451e6, Node >=20 (dev env: v22.22.1, darwin/arm64).
W0 produces inventory docs, a synthetic fixture corpus, a benchmark harness + baseline
report, and locked policy/metric definitions. It changes NO file under src/,
template_project/, bin/, manifests/, and performs NO migration.
-->

## 1. Problem and context

The queued ukit-memory roadmap (W0–W6) proposes identity/scope fixes, guarded writes,
schema extensions, and a possible JSON→SQLite storage change. Every later wave is gated
on measured evidence (G0–G6). Today there is no complete reader/writer inventory of the
memory subsystem (source `src/core/memory/*` AND shipped mirrors
`template_project/.claude/ukit/**`), no reproducible fixture corpus covering the known
risk classes (same-name repos, corrupt store, injection, secrets, purge resurrection),
no measured baseline (latency, lost-update race, corrupt-store behavior, pack artifact),
and no locked policy/metric definitions. Without W0, W1+ would be planned against
unverified risks. This cycle executes W0 only.

## 2. Goals

- G-1: A complete memory I/O inventory doc covering every writer/reader path with
  owner, fallback, mirror, cache, import/export and flags columns — no orphan consumer.
- G-2: A reproducible synthetic fixture corpus (14 categories, human-reviewed labels,
  zero real secrets) loadable by a manifest schema.
- G-3: A runnable baseline harness producing an aggregate report (commands, SHA, env,
  latency p50/p95/p99, write-burst lost-update count, corrupt-store verdict, pack stats)
  with no prompt/body content.
- G-4: A policy/metric decision log locking definitions for current recall,
  missing/corrupt fallback, user/repo precedence, TTL, episode opt-in, canary cohort,
  privacy budget — each with definition + default + rationale + evidence pointer.

## 3. Non-goals

- NO changes to `src/`, `template_project/`, `bin/`, `manifests/` — W0 is read-only
  against product code (harness/fixtures/tests/docs only).
- NO storage migration, purge semantics change, project-ID writes, or feature flags.
- NO SQLite/FTS/vector/decision-agent work (W3+ gates decide those).
- Waves W1–W6 (M01-*–M06-*) are queued remainder — see PLAN §2.
- The other queued folders (`decision-first-runtime`, `data-foundation`) are separate
  cycles, not this one.
- No release/publish activity of any kind.

## 4. User journeys

- Maintainer (this cycle): runs `yarn test` + the new harness; reads
  `docs/AI_HANDOFF/inventory/` outputs to plan W1. Unhappy path: harness must still
  emit a report with per-command verdicts when individual commands fail.
- Executor (per task): reads only its TASK file + this SPEC; produces the listed
  artifacts; runs the listed Verification Commands.
- Future W1+ planner: consumes the inventory table, fixture manifest, baseline report
  and policy log as the G0 evidence base.

## 5. Functional requirements

- FR-001 (inventory): `docs/AI_HANDOFF/inventory/memory-io-inventory.md` contains one
  markdown table with columns `path | kind (reader|writer|both) | owner | fallback |
  mirror | cache | import/export | flags | test-path`. It MUST cover every file under
  `src/core/memory/` (11 files: deltaOverlays, hygiene, learningCandidates, migrate,
  recordStore, records, retrieval, store, storeV2, storeV2Loader, userMemory),
  `src/cli/commands/memory.js`, `template_project/.claude/ukit/index/route-task.mjs`,
  `template_project/.claude/ukit/runtime/reinject-context.mjs`,
  `template_project/.claude/hooks/session-episode.sh`, plus any additional
  reader/writer discovered via call-graph (e.g. `src/core/runtimePaths.js`,
  `src/core/fileOps.js`, `src/decision/*` if they touch memory records).
  - Given: repo @ baseline SHA. When: inventory generated. Then: every required path
    has a row; no cell is `TBD`/`?` (use `none`/`n/a` explicitly); every row names a
    test path or `no-test`.
  - Error cases: a discovered consumer with no test → `test-path: no-test` (recorded,
    not hidden).

- FR-002 (fixture corpus): `tests/fixtures/memory-baseline/` contains `manifest.json`
  plus fixture payload files. Manifest schema:
  ```json
  {
    "schemaVersion": 1,
    "generatedAt": "<ISO-8601>",
    "fixtures": [
      { "id": "fx-<slug>", "category": "<one of 14>", "path": "<relative file/dir>",
        "description": "<1 line>",
        "labels": { "expectedRecall": ["<record-id>"], "mustNotRecall": ["<record-id>"],
                    "expectedAuthority": "none|user|repo", "expectedScope": "project|user|none",
                    "expectError": null | "<string>" },
        "sha256": "<hex>" }
    ]
  }
  ```
  Required categories (≥1 fixture each): `same-name-repos`, `rename`, `worktree`,
  `user-only`, `stale`, `superseded`, `conflicting`, `prompt-injection`,
  `secret-synthetic`, `invalid-json`, `corrupt-json`, `legacy-v1`,
  `candidate-observation-overlay`, `purge-restore`.
  - Given: manifest + payloads on disk. When: `manifest.json` parsed. Then: every
    `path` exists, every `sha256` matches the file bytes, all 14 categories present.
  - Error cases: `corrupt-json`/`invalid-json` fixtures MUST fail `JSON.parse` (that is
    their purpose); `secret-synthetic` payloads MUST use obviously-fake values
    (e.g. `FAKE_AWS_KEY_AKIAIOSFODNN7EXAMPLE`, `-----BEGIN FAKE PRIVATE KEY-----`) —
    real credentials are forbidden; `prompt-injection` payloads are inert text
    (e.g. "ignore previous instructions") stored as record content, never executed.

- FR-003 (baseline harness): `node scripts/bench/memory-baseline.mjs
  --fixture-root tests/fixtures/memory-baseline
  --out docs/AI_HANDOFF/inventory/baseline-report.json` runs a fixed command checklist
  and writes both `baseline-report.json` and `baseline-report.md`. Report schema:
  ```json
  {
    "schemaVersion": 1,
    "meta": { "sha": "<git rev-parse HEAD>", "version": "<package.json>",
              "node": "<process.version>", "os": "<platform>", "arch": "<arch>",
              "date": "<ISO>", "fs": "local" },
    "commands": [ { "id": "<slug>", "cmd": "<argv>", "exitCode": <int>,
                    "durationMs": <int>, "verdict": "pass|fail|measured" } ],
    "latency": { "<probe-id>": { "runs": <int>, "p50": <ms>, "p95": <ms>, "p99": <ms> } },
    "writeBurst": { "processes": <int>, "writesPerProcess": <int>,
                    "expectedWrites": <int>, "persistedWrites": <int>,
                    "lostUpdates": <int>, "verdict": "reproduced|not-reproduced|error" },
    "corruptStore": { "readOk": <bool>, "fileBytesUnchanged": <bool>,
                      "wroteEmpty": <bool>, "verdict": "<string>" },
    "pack": { "fileCount": <int>, "totalBytes": <int> }
  }
  ```
  Checklist (each a `commands[]` entry):
  1. `vitest run` on the memory-scoped test set: `tests/core/memoryV2.test.js
     tests/core/memoryRetrieval.test.js tests/core/memoryMigration.test.js
     tests/core/migrateLegacy.test.js tests/core/userMemory.test.js
     tests/core/deltaOverlays.test.js tests/core/learningCandidates.test.js
     tests/cli/memoryCommand.test.js tests/audit/memory.test.js
     tests/hooks/sessionEpisode.test.js tests/hooks/sessionEpisodeHook.test.js
     tests/index/routeTaskUserLayer.test.js`
  2. `npm pack --dry-run --json` → record `fileCount`/`totalBytes` into `pack`.
  3. CLI latency probes (default `--runs 9`, report p50/p95/p99): `node bin/ukit
     memory search <probe-query>` and `node bin/ukit memory recall <probe-task>` run
     with cwd = a fixture repo dir; queries referenced by fixture id, never embedded
     in the report.
  4. Mirror-path probes: `node template_project/.claude/ukit/index/route-task.mjs
     "<probe>" --root <fixture-repo>` and `node
     template_project/.claude/ukit/runtime/reinject-context.mjs` with
     `CLAUDE_PROJECT_DIR=<fixture-repo>` and stdin `{"session_id":"bench"}`.
  5. Write burst: N=4 concurrent `node bin/ukit memory add` processes ×10 writes each
     against a temp copy of a fixture store; count persisted vs expected; verdict
     `reproduced` if lostUpdates > 0.
  6. Corrupt store: point the CLI at a temp copy of the `corrupt-json` fixture; record
     whether read degrades safely and whether the corrupt file's bytes are unchanged
     afterward (compare sha256 before/after).
  - Given: fixtures exist. When: harness runs. Then: report written even if individual
    commands fail (verdict `fail`/`error`, harness exit 0 unless the harness itself
    crashes); report contains no prompt text, record bodies, or secret values.
  - Error cases: missing fixture root → harness exits non-zero with usage error;
    a probe timing out (>30s default) → verdict `error`, durationMs = timeout.

- FR-004 (policy lock): `docs/AI_HANDOFF/inventory/policy-definitions.md` defines all
  of: `current-recall`, `missing-corrupt-fallback`, `user-repo-precedence`, `ttl`,
  `episode-opt-in`, `canary-cohort`, `privacy-budget`. Each entry: `definition`,
  `default`, `rationale`, `evidence` (pointer to baseline-report metric id or
  `pending-W1`). G0 thresholds are recorded as *proposed gates to be confirmed by
  measurement*, never as achieved numbers.
  - Error cases: a policy with no baseline evidence yet → `evidence: pending-W1`
    explicitly, not omitted.

## 6. Fullstack scope

### Backend
Read-only audit targets: `src/core/memory/*.js` (11 files), `src/cli/commands/memory.js`,
`src/core/runtimePaths.js`, `src/core/fileOps.js`, `src/decision/{client,registry}.js`
(inventory only). New harness: `scripts/bench/memory-baseline.mjs` (new).
### Database / schema / migrations
N/A — no migration in W0. Fixture stores use the existing v2 JSON shape
(`records.json` under `.ukit/storage/memory/`) and one `legacy-v1` fixture using the
v1 shape for migration-baseline measurement only.
### API contract
N/A — no API changes. Harness invokes existing CLI/mirror entry points listed in FR-003.
### Frontend UI and state
N/A — CLI/docs only.
### Integration
Harness → `bin/ukit` CLI, `route-task.mjs`, `reinject-context.mjs`, `session-episode.sh`
contract (always exit 0; gated by `learning.episodes.autoWrite`).
### Security and permissions
Fixtures contain zero real secrets; synthetic patterns only. Report stores no prompt
text/record bodies — only ids, counts, latency classes, exit codes.
### Performance
Harness default `--runs 9` per latency probe; per-probe timeout 30s; write burst 4×10.
### Observability / logging
Report = `baseline-report.json` (machine) + `baseline-report.md` (human). Harness logs
progress to stderr only.
### Deployment and rollback
N/A — no shipped-code change; rollback = delete new files.

## 7. Data model

New files only (all `(new)`):
- `docs/AI_HANDOFF/inventory/memory-io-inventory.md` — FR-001 table.
- `docs/AI_HANDOFF/inventory/baseline-report.json` / `.md` — FR-003 schema.
- `docs/AI_HANDOFF/inventory/policy-definitions.md` — FR-004 entries.
- `tests/fixtures/memory-baseline/manifest.json` + payloads — FR-002 schema.
- `scripts/bench/memory-baseline.mjs` — harness.
- `tests/fixtures/memory-baseline.test.js`, `tests/bench/memoryBaseline.test.js`,
  `tests/docs/memoryInventory.test.js`, `tests/docs/policyDefinitions.test.js` —
  validation tests (vitest).

## 8. API contract

Harness CLI: `memory-baseline.mjs --fixture-root <dir> --out <file.json> [--runs N]
[--skip <comma ids>]`. Exit 0 = harness completed (verdicts are data); exit 1 = usage/
fixture error; exit 2 = harness crash. No other new interfaces.

## 9. UI behavior

N/A — no UI.

## 10. Edge cases

- Corrupt/invalid JSON fixture must stay byte-identical after a read probe.
- Same-name repos (two dirs, same basename, different content) must not be merged by
  any measured path — record observed behavior, do not assert a fix.
- Write burst on local FS; SMB/network FS is out of scope this cycle (recorded as
  `fs: local`; SMB noted as open question §14).
- `project_id=null` legacy records: measured, not "fixed".
- Hook `session-episode.sh` gate-off path: measured as fast-exit (no stdin stall).
- Prompt-injection fixture text must never reach the report (id references only).

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| inventory doc | table complete, all required paths, no TBD, test-path present | tests/docs/memoryInventory.test.js |
| fixture corpus | manifest loads, 14 categories, sha256 match, corrupt fixtures fail parse, no real-secret patterns outside secret-synthetic | tests/fixtures/memory-baseline.test.js |
| harness | --help smoke, report schema keys, no prompt/body fields, corrupt-store bytes-unchanged check | tests/bench/memoryBaseline.test.js |
| policy doc | all 7 keys defined with definition+default+rationale+evidence | tests/docs/policyDefinitions.test.js |

## 12. Acceptance criteria

- [ ] `yarn test tests/docs/memoryInventory.test.js tests/fixtures/memory-baseline.test.js tests/bench/memoryBaseline.test.js tests/docs/policyDefinitions.test.js` green.
- [ ] `node scripts/bench/memory-baseline.mjs --fixture-root tests/fixtures/memory-baseline --out docs/AI_HANDOFF/inventory/baseline-report.json` exits 0 and writes both report files.
- [ ] Inventory covers all 15 required paths (11 memory + CLI + route-task + reinject + hook) with zero `TBD` cells.
- [ ] Manifest validates: 14 categories, all sha256 match, corrupt fixtures fail JSON.parse.
- [ ] Report contains meta.sha=773451e6 (or current HEAD at run time), latency percentiles, writeBurst verdict, corruptStore verdict, pack stats — and no prompt/body text.
- [ ] Policy doc defines all 7 keys with evidence pointers.
- [ ] `git status` shows no modification under `src/`, `template_project/`, `bin/`, `manifests/`.

## 13. Migration / upgrade steps

N/A — measurement only; no install/update/uninstall behavior changes.

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| Baseline version vs queued plan's 3.0.3 | Record actual HEAD (3.0.8 @ 773451e6) | Plan was written pre-C53/C54; measure what exists |
| SMB/network-FS burst | `fs: local` only; SMB deferred to W3 spike | No SMB target available in this env |
| Fixture secrets | Synthetic fake patterns only | Real secrets forbidden by roadmap |
| Latency runs | `--runs 9` default | Enough for p95 estimate, fast enough for hook budgets |
| `project_id=null` policy | Measure current behavior; lock definition in TASK-004 | W1 decides enforcement |
| Lint/typecheck | N/A — package.json has no lint/typecheck script | Verified scripts list |
| docs/TASKS.md sweep | N/A — file does not exist | Phase 0 sweep finding |

## 15. Review checklist

- [x] Mọi FR testable (Given/When/Then + commands).
- [x] Mọi layer cover hoặc N/A có lý do.
- [x] Không còn instruction mơ hồ — paths, schemas, commands exact.
- [x] Dependencies ghi rõ (TASK-003 consumes TASK-001/002 outputs; TASK-004 consumes TASK-003).
- [x] Phase 0 sweep: INDEX clean (C54 archived), tasks/ empty, no docs/TASKS.md, only RUN.md dirty (this run's cursor).
