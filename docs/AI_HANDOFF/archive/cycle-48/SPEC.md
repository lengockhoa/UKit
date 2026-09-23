# SPEC — C48: v3 reshape remainder — M05.2 conformance rescope, stage-key shadow rollout, rename aftermath

<!--
Cycle C48 spec. Executor implements against this file + the task file, not the raw prompt.
Basis: docs/pstack/V3_RESHAPE.md §8 (program gate) + §5 (M05.2 rescope), C47 archive
(docs/AI_HANDOFF/archive/cycle-47/), rename commit bb3c7f44 (templates/ →
template_project/ + template_user/).
-->

## 1. Problem and context

C47 shipped the v3 core (riskFloor, Fast Path, escalation lite, corpus + ceremony
harness) behind three stage keys that all default `off`. Three leftovers remain:

1. **M05.2 rescope** — V3_RESHAPE §5 rescoped the "full conformance program" to:
   *same logical route + same completion semantics where the host supports blocking;
   documented degradation elsewhere*. Nothing in the repo yet records or checks that
   contract. `manifests/hostCapabilities.yaml` tracks capabilities but not the
   enforcement classes (host-enforced / state-checked / advisory) the rescope is
   about; several cells are stale (`omp.stop-gate: unknown` although
   `runSessionStop` + `evaluateCompletion` are implemented and tested in
   `template_project/.omp/hooks/pre/ukit-bridge.js`).
2. **Stage keys ship `off`** — `routing.rigor.stage`, `routing.fastPath.stage`,
   `routing.escalation.stage` are `off` in `template_project/ukit/storage/config.json`.
   Rolling them to `shadow` is the next gate step (MIGRATION_ROLLBACK §named keys:
   `off → shadow → canary → default`). But today `shadow` is treated identically to
   `canary`/`default` by every consumer — including the Stop-gate re-check
   (`requiredEvidence` adds `verification-evidence` on any persisted
   `riskEscalation.level === 'high'`, regardless of stage). Flipping to `shadow`
   without a semantic difference would silently activate enforcement — that is a
   canary, not a shadow. Shadow must compute + emit advisory output but suppress
   state-checked enforcement.
3. **Rename aftermath** — commit bb3c7f44 split `templates/` into
   `template_project/` + `template_user/`. Code and tests are updated (3635/3635
   green), but live docs still reference `templates/…` paths that no longer exist:
   `docs/PROJECT_DESCRIPTION.md` (11 hits), `docs/DOCUMENTATION_IMPROVEMENT_ROADMAP.md`
   (11), `docs/pstack/IMPLEMENTATION_MAP.md` (9), `docs/UKIT_INTERNALS.md` (3),
   `docs/pstack/SPEC-*.md` + `roadmaps/` + `STATUS.md` (~12), `docs/CONTEXT_BUDGET.md`,
   `docs/GATEWAY.md`, `docs/UKIT_USAGE_GUIDE.md`, `docs/UKIT_CODEV_PRINCIPLES.md`,
   `docs/AI_HANDOFF/RULES.md` (1 each). Historical records (WORKLOG*, docs/archive/,
   docs/research/, docs/plans/, AI_REPORT archives, AI_HANDOFF/archive/, dated
   decision-log entries) intentionally keep old paths.

Deferred per V3_RESHAPE §8 and confirmed this cycle: M04.1 (compact resumable state —
existing continuation machinery works), M04.2 (delta overlays — memoryV2 covers),
M06 (experiments — stays disabled-by-default).

## 2. Goals

- A machine-readable conformance contract (`manifests/engineConformance.yaml`) +
  human doc (`docs/ENGINE_CONFORMANCE.md`) + consistency test pin the rescoped
  M05.2 gate: same logical route on all 3 engines; same completion semantics where
  the host supports blocking; explicit degradation rows elsewhere.
- `ukit doctor --conformance` prints the matrix so the contract is inspectable, not
  just test-locked.
- `shadow` becomes a real stage: identical advisory output to `canary`/`default`,
  but the Stop gate does NOT add `verification-evidence` for a `riskEscalation`
  recorded under `shadow`.
- Shipped `template_project/ukit/storage/config.json` (and this repo's own
  `.ukit/storage/config.json`) roll `rigor`/`fastPath`/`escalation` to `shadow`;
  `routeSchema` stays `off`; code defaults stay `off`.
- No live doc references a `templates/` path that no longer exists; a consistency
  test guards the boundary (live docs vs historical records).

## 3. Non-goals

- M04.1, M04.2, M06 — deferred per V3_RESHAPE §8; no task this cycle.
- `routing.routeSchema.stage` rollout — stays `off`; not part of the named C48 keys.
- `canary`/`default` promotion — shadow only; promotion needs measured evidence.
- Changing mode selection, adding hooks/stores/network calls, new dependencies.
- Editing historical docs (WORKLOG*, docs/archive/, docs/research/, docs/plans/,
  docs/AI_REPORT/**, docs/AI_HANDOFF/archive/, dated log entries inside
  SPEC-decision-log.md).
- Real cross-engine runtime execution tests (cannot spawn Claude/Codex/omp in CI) —
  conformance is asserted at the artifact/manifest level, per rescope.

## 4. User journeys

- **Maintainer checks conformance**: `ukit doctor --conformance` prints the
  enforcement-class matrix per host (claude-code / codex / omp) with evidence
  pointers. Codex rows show `degraded` with a note instead of pretending
  parity.
- **New install / update**: `.ukit/storage/config.json` arrives with the three
  stage keys at `shadow`. Routes now carry `risk=`/`fastPath`/`escalate=` advisory
  segments and `routeSummary.riskFloor`/`fastPath`/`riskEscalation` fields, but the
  Stop gate behaves exactly as before (no new evidence demands) because shadow
  suppresses enforcement.
- **Operator promotes a key**: setting `routing.escalation.stage: "canary"` (or
  `default`) re-arms the Stop-gate re-check — persisted `riskEscalation` records
  carry their stage, and only non-shadow records enforce.
- **Unhappy path — malformed stage**: `stage: "loud"` still resolves `off`
  (unchanged FR-001/FR-002 contract); a persisted `riskEscalation` with a missing
  or malformed `stage` field is treated as enforcing (fail-closed — pre-C48
  records had no stage field).
- **Unhappy path — stage flips off mid-run**: unchanged C47 contract — `off`
  drops `riskEscalation` unconditionally; the Stop gate goes silent.

## 5. Functional requirements

### FR-001 — Engine conformance manifest

New file `manifests/engineConformance.yaml`, `version: 1`, shape:

```yaml
version: 1
# M05.2 rescope (V3_RESHAPE §5): same logical route + same completion semantics
# where the host supports blocking; documented degradation elsewhere.
routeParity:
  mechanism: shared-mirror   # all engines route through the same route-task.mjs
  evidence: tests/consistency/engineConformance.test.js
classes:
  host-enforced:
    description: hook can hard-block (PreToolUse deny, Stop gate, hook deadlines)
    hosts:
      claude-code: { support: enforced, evidence: tests/hooks/blockDangerous.test.js }
      codex:       { support: degraded, note: 'no PreToolUse hook surface; deny rules are advisory text in AGENTS.md/settings' }
      omp:         { support: enforced, evidence: tests/hooks/ompHookBridge.test.js }
  state-checked:
    description: persisted state a gate reads (completionEvidence, ledger counters, riskEscalation)
    hosts:
      claude-code: { support: enforced, evidence: tests/hooks/executionLedgerRiskGate.test.js }
      codex:       { support: degraded, note: 'no Stop hook; completionEvidence is advisory in .codex/README.md' }
      omp:         { support: enforced, evidence: tests/hooks/ompHookBridge.test.js }
  advisory:
    description: stdout/prompt text the model is asked to respect (routes, suppress, budgets)
    hosts:
      claude-code: { support: advisory }
      codex:       { support: advisory }
      omp:         { support: advisory }
```

- Given: the manifest exists → When: `tests/consistency/engineConformance.test.js`
  runs → Then: schema validates (version 1, exactly the 3 classes, exactly the 3
  hosts per class, `support` ∈ {enforced, degraded, advisory}, `evidence` required
  iff `enforced` and must name an existing test file, `note` required iff
  `degraded`).
- Error cases: unknown host/class/support → test fails; `enforced` without
  evidence path or with a nonexistent path → fails; `degraded` without `note` →
  fails.

### FR-002 — Conformance doc + doc/manifest sync

New file `docs/ENGINE_CONFORMANCE.md`: one markdown table per class
(`| Host | Support | Evidence / degradation |`), column order
`claude-code | codex | omp`, plus a prose section stating the rescope gate
verbatim-ish and the route-parity mechanism (single `route-task.mjs` mirror:
claude-code installs it at `.claude/ukit/index/route-task.mjs`; codex symlinks
`.codex/ukit → .claude/ukit` (manifest `multi-codex-ukit-link`); omp's bridge
imports `../../../.claude/ukit/runtime/execution-ledger.mjs` and instructs the
same helper). The consistency test parses both files and asserts every
host×class cell agrees on `support` between YAML and doc.

### FR-003 — `ukit doctor --conformance`

- `src/cli/commands/doctor.js`: add `--conformance` to `KNOWN_FLAGS`,
  `SUPPORTED_FLAGS_LIST`, and `printDoctorHelp`. When present, load
  `manifests/engineConformance.yaml` (via `yaml` package, already a dependency)
  and print one line per host×class:
  `[UKit]   <host> · <class>: <support> (<evidence|note>)`; exit code unchanged
  (advisory report, never fails the run).
- Given: flag absent → doctor output unchanged. Given: manifest missing/malformed
  → print `[UKit]   conformance: unavailable (<reason>)` and continue (never
  throw).

### FR-004 — Shadow-suppressed escalation enforcement

- `computeRiskEscalation` (`.claude/ukit/index/route-task.mjs` +
  `template_project/.claude/ukit/index/route-task.mjs`, byte-identical pair):
  return `{ level, sources, stage }` where `stage` is the resolved
  `resolveRouteStage(config, 'escalation')` value (`shadow|canary|default` —
  `off` still returns `null` before this point).
- `requiredEvidence` (`template_project/.claude/ukit/runtime/execution-ledger.mjs`
  + `.claude/ukit/runtime/execution-ledger.mjs`, byte-identical pair): add
  `verification-evidence` iff `routeSummary.riskEscalation?.level === 'high'`
  AND `routeSummary.riskEscalation?.stage !== 'shadow'`. Missing/malformed
  `stage` → treated as enforcing (fail-closed backward compat with pre-C48
  persisted state).
- Advisory surface unchanged: `escalate=<level>(<sources>)` segment and
  `escalatedTier`/`tierLane` still emit under `shadow` (advisory text is not
  enforcement — MIGRATION_ROLLBACK line 20 semantics).
- `compactRouteSummary` already spreads `riskEscalation` wholesale — `stage`
  rides along; no whitelist change needed (verify by test).

### FR-005 — Stage-key shadow rollout (config flip)

- `template_project/ukit/storage/config.json`: `routing.rigor.stage`,
  `routing.fastPath.stage`, `routing.escalation.stage` → `"shadow"`;
  `routing.routeSchema.stage` stays `"off"`.
- `.ukit/storage/config.json` (this repo's own install): add the same `routing`
  block with the three keys at `shadow` (file currently has no `routing` block).
- `buildDefaultRuntimeConfig()` code defaults stay `off` — the rollout lever is
  the shipped config, not the code floor; an install that deletes the keys
  reverts to `off`.
- `docs/pstack/MIGRATION_ROLLBACK.md` named-keys table: update the three rows'
  default column to `"shadow"` (shipped) with a note that code default remains
  `off`.
- Error cases: `validateRuntimeConfig` accepts `shadow` (already does);
  `runtimeConfigParity`/`configDocsSync`/`runtimeConfigCompactDefault` tests do
  not assert `routing.*` — verified during planning; executor re-verifies.

### FR-006 — Rename leftover sweep + stale-path guard

- Update every `templates/` reference in LIVE docs to the correct new path
  (`template_project/` for shipped project assets incl. `.claude/`, `ukit/`,
  `instructions/`, `adapter-presets/`; `template_user/` for user-layer
  `playbooks/`, `storage/`). Known files (line counts from 2026-09-23 sweep):
  `docs/PROJECT_DESCRIPTION.md`, `docs/DOCUMENTATION_IMPROVEMENT_ROADMAP.md`,
  `docs/UKIT_INTERNALS.md`, `docs/CONTEXT_BUDGET.md`, `docs/GATEWAY.md`,
  `docs/UKIT_USAGE_GUIDE.md`, `docs/UKIT_CODEV_PRINCIPLES.md`,
  `docs/AI_HANDOFF/RULES.md` (line 173 `templates/.claude/**` →
  `template_project/.claude/**`), `docs/pstack/IMPLEMENTATION_MAP.md`,
  `docs/pstack/STATUS.md`, `docs/pstack/SPEC-model-roles.md`,
  `docs/pstack/SPEC-principle-index.md`, `docs/pstack/SPEC-playbook-todo.md`,
  `docs/pstack/SPEC-typed-verdicts.md`,
  `docs/pstack/roadmaps/M01-unified-route-rigor-fast-path.md`.
- Exclusions (historical record — do NOT touch): `docs/WORKLOG.md`,
  `docs/WORKLOG_ARCHIVE.md`, `docs/archive/**`, `docs/research/**`,
  `docs/plans/**`, `docs/AI_REPORT/**`, `docs/AI_HANDOFF/archive/**`, and the
  dated TSV log rows inside `docs/pstack/SPEC-decision-log.md` (its prose/spec
  sections DO get fixed if they reference `templates/`).
- New guard `tests/consistency/templatePathStaleness.test.js`: scans the live-doc
  set (explicit allowlist of directories/files, same exclusion list above) and
  fails on any `templates/` path token that is not `templates/` inside a
  historical-exclusion path. Assertion is on the token `(?<![\w/])templates/`
  appearing in live docs.

## 6. Fullstack scope

### Backend
- `src/cli/commands/doctor.js` — `--conformance` flag (FR-003).
- `.claude/ukit/index/route-task.mjs` + `template_project/.claude/ukit/index/route-task.mjs`
  — `computeRiskEscalation` stage stamp (FR-004). Mirror pair, byte-identical.
- `.claude/ukit/runtime/execution-ledger.mjs` + `template_project/.claude/ukit/runtime/execution-ledger.mjs`
  — `requiredEvidence` shadow check (FR-004). Mirror pair, byte-identical.
- `manifests/engineConformance.yaml` (new), `docs/ENGINE_CONFORMANCE.md` (new).

### Database / schema / migrations
N/A — no database.

### API contract
N/A — no network API. CLI surface: `ukit doctor --conformance` (FR-003).

### Frontend UI and state
N/A — CLI/hook product.

### Integration
- `route-task.mjs` persists `riskEscalation.stage` into
  `.claude/ukit/skill-router-state.json` via `compactRouteSummary`; the ledger's
  Stop evaluation reads it back (FR-004). No new I/O — the ledger already loads
  route state.
- Config flip flows through the existing `readMergedRuntimeConfig` merge —
  shipped config overrides code defaults per key (FR-005).

### Security and permissions
- Conformance manifest/doc/test are read-only metadata; doctor flag prints
  existing file contents — no new permissions.
- Shadow semantics REDUCE enforcement surface (Stop gate quieter under shadow) —
  fail-closed preserved: absent/malformed `stage` enforces.

### Performance
- No new I/O on hot paths: stage stamp is one field on an already-persisted
  object; ledger check is one property read; doctor flag is off the route path.

### Observability / logging
- `routeSummary.riskEscalation.stage` is itself the telemetry — persisted route
  state now records which stage produced the escalation.
- `ukit doctor --conformance` is the inspection surface.

### Deployment and rollback
- Rollback per key: set `routing.<key>.stage = "off"` or delete the key
  (MIGRATION_ROLLBACK contract, unchanged).
- Shadow rollout is reversible by config edit; `overwrite_with_backup` install
  strategy already backs up the previous config.json.

## 7. Data model

- `manifests/engineConformance.yaml`: `version: 1`; `routeParity{mechanism,evidence}`;
  `classes.<class>.hosts.<host>{support, evidence?, note?}`. Enums:
  class ∈ {host-enforced, state-checked, advisory}; host ∈ {claude-code, codex, omp};
  support ∈ {enforced, degraded, advisory}.
- `routeSummary.riskEscalation` gains `stage: 'shadow'|'canary'|'default'`
  (persisted via existing `compactRouteSummary` spread).
- `template_project/ukit/storage/config.json` + `.ukit/storage/config.json`:
  `routing.{rigor,fastPath,escalation}.stage = "shadow"`.

## 8. API contract

N/A — no endpoints. CLI: `ukit doctor --conformance` → human-readable matrix
lines; malformed/missing manifest → `conformance: unavailable (<reason>)`, exit 0.
`--json` combination is out of scope — doctor's `--json` emits only the
permission report (unchanged).

## 9. UI behavior

N/A — no UI. Doctor output format pinned in FR-003.

## 10. Edge cases

- Persisted `riskEscalation` from a pre-C48 route (no `stage` field) + `high`
  level → Stop gate still demands `verification-evidence` (fail-closed).
- `riskEscalation.stage` malformed (`'loud'`, `42`, object) → treated as
  enforcing (anything not exactly `'shadow'` enforces when level is `high`).
- Stage flips `shadow → off` mid-run → `computeRiskEscalation` returns `null`,
  field dropped, gate silent (C47 contract, unchanged).
- Stage flips `shadow → canary` mid-run → next route re-stamps `stage: 'canary'`;
  the persisted record now enforces. Monotonic level merge unchanged.
- Config flip + user had customized `routing.*` → `overwrite_with_backup` keeps
  a backup; user keys not named in the shipped file are preserved by the file
  overwrite only if they were in the file — same semantics as every prior
  config update (existing behavior, not new risk).
- Conformance manifest lists an evidence test file that gets renamed →
  consistency test fails (path-existence check) — intended.
- Doc sweep: `templates/` inside a code-span describing history (e.g. "renamed
  from templates/") → allowed only in excluded historical files; live docs must
  name current paths.

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| Conformance manifest+doc | schema valid; 3 classes × 3 hosts; enforced⇒existing evidence file; degraded⇒note; doc table matches YAML; route-parity mechanism asserted (codex link entry + omp bridge import + claude target path exist in manifest/files) | `tests/consistency/engineConformance.test.js` (new) |
| Doctor flag | `--conformance` prints 9 host×class lines; absent flag → output unchanged; missing manifest → `unavailable` line, no throw | `tests/cli/doctorCommand.test.js` (extend) |
| Shadow semantics | `computeRiskEscalation` under `shadow` returns `stage:'shadow'`; ledger `requiredEvidence` skips `verification-evidence` on `stage:'shadow'`+high; enforces on `stage:'canary'`/`'default'`/absent/malformed; `escalate=` segment still emitted under shadow; `compactRouteSummary` preserves `stage` | `tests/index/routeTaskRiskEscalation.test.js` + `tests/hooks/executionLedgerRiskGate.test.js` (extend) |
| Config flip | shipped config has 3 keys at `shadow`, `routeSchema` `off`; repo `.ukit` config matches; `validateRuntimeConfig` clean; code defaults still `off` | `tests/manifest/stageRollout.test.js` (new) + `tests/core/runtimeConfig.test.js` |
| Rename sweep | live docs contain no `templates/` token; exclusion list honored (guard does not scan archives) | `tests/consistency/templatePathStaleness.test.js` (new) |

## 12. Acceptance criteria

- [ ] `yarn vitest run tests/consistency/engineConformance.test.js` green; manifest+doc exist and agree.
- [ ] `node bin/ukit doctor --conformance` prints the matrix; `--help` lists the flag.
- [ ] `yarn vitest run tests/index/routeTaskRiskEscalation.test.js tests/hooks/executionLedgerRiskGate.test.js` green incl. new shadow cases.
- [ ] Mirror pairs byte-identical after edits (`diff .claude/ukit/index/route-task.mjs template_project/.claude/ukit/index/route-task.mjs`; same for execution-ledger.mjs).
- [ ] `yarn vitest run tests/manifest/stageRollout.test.js tests/core/runtimeConfig.test.js tests/consistency/runtimeConfigParity.test.js` green.
- [ ] `yarn vitest run tests/consistency/templatePathStaleness.test.js` green; `grep -rn "templates/" <live docs>` returns only excluded paths.
- [ ] `yarn test` green at cycle end (wave-boundary regression net).

## 13. Migration / upgrade steps

- Existing installs: `ukit install`/update overwrites `.ukit/storage/config.json`
  with backup (`overwrite_with_backup`) → three keys become `shadow`. To stay at
  `off`, re-add `"stage": "off"` after update or delete the `routing` block.
- No data migration: persisted `riskEscalation` without `stage` keeps enforcing
  (fail-closed) until the next route re-stamps it.

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|---|---|---|
| Does `shadow` suppress advisory route-line segments? | No — `risk=`/`suppress:`/`escalate=` still emit; only state-checked enforcement (Stop-gate evidence demand) is suppressed | MIGRATION_ROLLBACK: shadow "computes redacted decisions without changing execution" — execution = mode selection + gates; advisory text is the observation surface. Suppressing it would make shadow invisible and break the M05.1 ceremony-delta measurement. |
| Where does `stage` live for the ledger check? | Persisted on `riskEscalation.stage` | Ledger has no config layer (C47 §14); route state is the carrier. |
| Missing/malformed persisted `stage`? | Enforce (fail-closed) | Pre-C48 records have no field; silently dropping enforcement on upgrade would weaken the gate. |
| `routeSchema` in the flip? | Stays `off` | C48 names rigor/fastPath/escalation; routeSchema is the M01.1 additive-fields gate, a separate rollout decision. |
| Code defaults or shipped config? | Shipped config flips; `buildDefaultRuntimeConfig` stays `off` | Rollback = delete key → `off`; code floor unchanged keeps the safety default. |
| Repo `.ukit/storage/config.json` too? | Yes — same three keys at `shadow` | UKit dogfoods its own rollout; also keeps the two config copies semantically aligned. |
| Conformance as doctor flag vs standalone script? | `ukit doctor --conformance` | `--permissions` precedent; conformance is a diagnostic surface, not a bench. |
| Codex stop-gate cell? | `degraded` | Codex has no hook surface at all (manifest `hooks: unknown`, no PreToolUse); completionEvidence is advisory text in `.codex/README.md`. |
| omp stop-gate cell? | `enforced`, evidence `tests/hooks/ompHookBridge.test.js` | `runSessionStop` → `evaluateCompletion` implemented + tested; also fixes the stale `hostCapabilities.yaml` `unknown` cell — that file's `stop-gate` row for omp is updated to `tested` with the same evidence as part of FR-001's sweep. |
| `escalatedTier`/`tierLane` under shadow? | Still emitted | Advisory instruction, same class as route-line segments; suppressing it would make shadow diverge from canary in text, not just enforcement. |

## 15. Review checklist

- [x] Every FR testable (Given/When/Then or command).
- [x] Every layer covered or N/A with reason.
- [x] No vague instruction — manifest schema, stage semantics, file lists literal.
- [x] Dependencies explicit (TASK-004 ← TASK-003; TASK-002-doctor ← TASK-001).
- [x] Phase 0 sweep: INDEX empty (C47 archived), no stale task files, no
  `docs/TASKS.md`, `git status` clean except RUN.md cursor — nothing to fold in.
