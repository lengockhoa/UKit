# SPEC — Cycle C28: documentation roadmap P2 slice (DOC-201..DOC-206)

Goal: execute the queued P2 group from `docs/DOCUMENTATION_IMPROVEMENT_ROADMAP.md` §9 — routing
context-layer metadata, host capability matrix, doc contract validator, doctor/release wiring,
bug-doc consolidation, and the PROMPT_CACHING shipped/internal split — plus carried C25/C26
follow-ups where they fit. Zero new runtime deps; quality first.

## 0. Locked decisions (carried + re-confirmed 2026-09-19)

1. No new runtime dependencies — validator/router code reuses `yaml` (already a dep) and node stdlib only.
2. No new user-facing `ukit` commands — DOC-204 wires checks into existing `ukit doctor` (new `--docs` flag) and `scripts/release/verify-release.mjs`.
3. `docs/BUG_INDEX.md` path is load-bearing (hotspots parser in `src/index/buildIndex.js` + `templates/.claude/ukit/index/lib/index-core.mjs`, tests in `tests/index/indexing.test.js`) — consolidation must preserve it as an input.
4. `core.md` 210-line overage is **deferred** to DOC-305 (budget revisit) — see §14.
5. Canonical source for routing lives in `src/index/taskRouting.js`; `templates/.claude/ukit/index/route-task.mjs` is the shipped mirror (byte-synced by hand, exercised by `tests/index/skillRouterLiveness.test.js`). The repo's live `.claude/ukit/` copy is gitignored — executors MUST also sync it so the repo's own router sees the change.

## 1. Problem and context

P1 (C25) shipped the doc registry (`manifests/documentation.yaml`), the deterministic instruction
renderer, and canonical/shipped doc splits. What remains at P2: (a) the registry's `load_policy`
metadata is not machine-visible in routing output — agents cannot see which docs a route selects;
(b) host capability claims are scattered prose (CLAUDE.md, UKIT_INTERNALS) with no evidence
states; (c) doc rules are prose + ad-hoc consistency tests, no single contract validator;
(d) nothing surfaces doc problems at `ukit doctor` or release time; (e) four `docs/BUG*` files
(SOP/intake-template/metrics/register) overlap; (f) `docs/PROMPT_CACHING.md` (378 lines) mixes
shipped invariants with vendor research evidence.

## 2. Goals

- Route trace (`route-task.mjs` summary `line`) carries a `docs=` segment derived from declared context-layer metadata.
- `manifests/hostCapabilities.yaml` + `docs/HOST_CAPABILITY_MATRIX.md`: every host capability is `tested`, `observed`, or `unknown`.
- `src/core/docContracts.js` `runDocContractChecks()` checks links, stale versions, render variables, command targets, budgets, and registry completeness — pure, machine-checkable.
- `ukit doctor --docs` prints the contract report (advisory, non-blocking on warnings); release verifier runs the doc-contract test.
- One canonical consolidated bug register (`docs/BUG_INDEX.md` absorbs BUGFIX SOP + intake template + metrics); the other three `BUG*` files shrink to stubs.
- `docs/PROMPT_CACHING.md` keeps only canonical ruleset + adoption matrix; vendor evidence moves to `docs/research/PROMPT_CACHING_VENDOR_EVIDENCE.md`.

## 3. Non-goals

- No `core.md` line-count shrink (deferred → DOC-305, see §14).
- No changes to hotspot parser behavior or `docs/BUG_INDEX.md` parser-facing file syntax.
- No changes to shipped `templates/docs/PROMPT_CACHING.md` content (already concise, 127 lines).
- No LSP/embedding work (CI-3xx stays queued); no new `ukit` subcommand; no new npm deps.
- No live host probes in DOC-202 — `tested` requires an existing automated test; otherwise `observed`/`unknown`.

## 4. User journeys

- Maintainer runs `ukit doctor --docs` in the dev repo → sees per-rule doc-contract report (pass/fail/advisory) with remediation hints; failures set exitCode=1 only for `error`-severity checks.
- Maintainer runs `yarn release:verify` → doc-contract test executes inside `test:release-core` step (no new step needed) — plus an explicit `docs:contracts` step for clarity (§DOC-204).
- Agent runs `route-task.mjs` → summary line includes `docs=[MEMORY.md,PROJECT.md,CODE_MAP.md]` for non-trivial tasks; registry metadata is the declared source and a consistency test proves parity.
- Future contributor files a bug → reads `docs/BUG_INDEX.md` only (register + SOP + intake format in one file); stubs redirect.

## 5. Functional requirements

- FR-001 (DOC-201): `manifests/documentation.yaml` gains a top-level `context_layers` map: `task_type → [doc paths]` for `trivial|simple|non-trivial` + `intent` keys `open-ended→STATUS.md`, `queued-task→TASKS.md`. Every listed path must exist as a registry `entry.path`. `docRegistry.test.js` validates the block (schema + referenced paths covered + ≤5 docs per layer).
- FR-002 (DOC-201): `taskRouting.js` `buildRouteSummary` adds `contextDocs` array + `docs=[...]` segment in `summaryLine` (after `targets`, bounded 4 names, basenames only); `route-task.mjs` mirror byte-synced; `.claude/ukit/` live copy synced.
- FR-003 (DOC-202): `manifests/hostCapabilities.yaml` schema: `version:1`, `hosts: {claude-code,codex,opencode,omp} → capability → {state, evidence}`. Capability list (v1): `skills`, `subagents`, `hooks`, `session-start-injection`, `stop-gate`, `slash-commands`, `owner-file-injection`, `settings-env`, `context-files`. States ∈ `{tested, observed, unknown}`; `tested` requires `evidence` naming a `tests/**` file.
- FR-004 (DOC-202): `docs/HOST_CAPABILITY_MATRIX.md` hand-authored table rendered from the same facts; `tests/consistency/hostCapabilityMatrix.test.js` enforces: manifest schema valid, every `tested` cell's evidence file exists, doc table cell states match manifest.
- FR-005 (DOC-203): `src/core/docContracts.js` exports `async function runDocContractChecks({ rootDir, scope? }) → { checks: [{id, label, severity:'error'|'warning', passed, detail?, remedy?}], summary:{errors,warnings,passed,skipped} }`. Rules v1: `links` (relative md links in canonical docs resolve), `stale-version` (no version strings ≠ package.json version in canonical docs — reuses staleVersionProse rules where sane), `render-vars` (no unresolved `{{var}}` in generated targets), `commands` (`.claude/commands/ukit/*.md` referenced in canonical docs exist), `budgets` (registry `budget.enforcement:'error'` obeyed; `warning`→severity warning), `registry` (validateRegistry problems surfaced), `templates` (`docs/AI_HANDOFF/tasks/_TEMPLATE.md` — repo + templates copies — declares `EXECUTOR_TOOL`/`EXECUTOR_MODEL`/`EXECUTOR_SUBAGENT`/`RED_OUTPUT` header fields).
- FR-006 (DOC-203): `tests/consistency/helpers/semanticParity.js` `ruleCoverageReport` stops silently skipping absent rendered targets — returns `{ missing, duplicate, missingTargets }`; `contextDocsParity.test.js` asserts `missingTargets` empty. Back-compat: existing callers keep working.
- FR-007 (DOC-204): `doctor.js` gains `--docs` flag: runs `runDocContractChecks` on the current project root when `manifests/documentation.yaml` exists there (maintainer-repo detection; otherwise prints "not a doc-governed project — skipped" advisory). Errors → exitCode 1; warnings → advisory only.
- FR-008 (DOC-204): `scripts/release/verify-release.mjs` gains a step `Doc contracts` running `yarn vitest run tests/consistency/docContracts.test.js`; `docs/RELEASE_CHECKLIST.md` gets a one-line mention.
- FR-009 (DOC-205): `docs/BUG_INDEX.md` gains `## Bugfix SOP`, `## Intake Template`, `## Metrics Baseline` sections (content moved verbatim-ish, register format first so the hotspot parser still sees `Files changed:` lines). `docs/BUGFIX.md`, `docs/BUG_TEMPLATE.md`, `docs/BUG_METRICS.md` become ≤6-line stubs: title + "Consolidated into `docs/BUG_INDEX.md` (DOC-205)". Same for `templates/docs/*`. `platform.full.yaml` items unchanged.
- FR-010 (DOC-205): `docArchiveLinks.test.js:64` unreachable `liveAlias` branch removed (simplify to existence check on candidate).
- FR-011 (DOC-206): `docs/PROMPT_CACHING.md` reduced to: header/provenance, Overview, Evidence-labels table (summary), CTX-01..10 MUST, SHOULD, never-do, history-boundary, correctness-over-prefix, runtime tool-call policy, adoption matrix, pointer to research file. Vendor sections (Anthropic/OpenAI/DeepSeek/GLM/MiniMax + non-items) move verbatim to `docs/research/PROMPT_CACHING_VENDOR_EVIDENCE.md` with a back-pointer.
- FR-012 (DOC-206): `instructionRender.test.js` hardcoded `>=120` PROMPT_CACHING floor replaced by a registry-derived budget check (or explicit comment-annotated floor tied to registry, not a bare magic number).
- FR-013: Executor Report header contract: `docs/AI_HANDOFF/tasks/_TEMPLATE.md` + `templates/docs/AI_HANDOFF/tasks/_TEMPLATE.md` footer comment adds a required header line contract: `- EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>`.

## 6. Fullstack scope

### Backend (src/)
- `src/index/taskRouting.js` — `contextDocs` + `docs=` segment (FR-002).
- `src/core/docContracts.js` — NEW, `runDocContractChecks` (FR-005). Imports `yaml`, `node:fs/promises`, `node:path` only.
- `src/cli/commands/doctor.js` — `--docs` flag + report block (FR-007).

### Runtime mirrors (templates/.claude/, .claude/)
- `templates/.claude/ukit/index/route-task.mjs` — mirror of taskRouting change (byte-synced region).
- `.claude/ukit/index/route-task.mjs` — live repo copy synced (gitignored, still required for in-repo routing).

### Manifests / data
- `manifests/documentation.yaml` — `context_layers` block (FR-001) + new entries: `docs/HOST_CAPABILITY_MATRIX.md`, `manifests/hostCapabilities.yaml`, `docs/research/PROMPT_CACHING_VENDOR_EVIDENCE.md`.
- `manifests/hostCapabilities.yaml` — NEW (FR-003).
- `manifests/platform.full.yaml` — unchanged this cycle (no new shipped files; BUG consolidation keeps all four items; research file is repo-only).

### Docs
- `docs/HOST_CAPABILITY_MATRIX.md` NEW; `docs/research/PROMPT_CACHING_VENDOR_EVIDENCE.md` NEW; `docs/PROMPT_CACHING.md`, `docs/BUG*.md`, `templates/docs/BUG*.md`, both `_TEMPLATE.md` footers, `docs/RELEASE_CHECKLIST.md`, `templates/docs/UKIT_INTERNALS.md` (context-layer pointer, DOC-201).

### Tests
- NEW: `tests/consistency/docContracts.test.js`, `tests/consistency/hostCapabilityMatrix.test.js`.
- MODIFIED: `tests/index/taskRouting.test.js`, `tests/consistency/docRegistry.test.js`, `tests/consistency/contextDocsParity.test.js`, `tests/consistency/helpers/semanticParity.js`, `tests/consistency/docArchiveLinks.test.js`, `tests/consistency/instructionRender.test.js`, `tests/cli/doctorCommand.test.js`, `tests/index/indexing.test.js` (only if register format lines change — keep `Files changed:` lines intact so no change needed).

## 7. Data model

`context_layers` (documentation.yaml):
```yaml
context_layers:
  task_types:
    trivial: []
    simple: [docs/MEMORY.md]
    non-trivial: [docs/MEMORY.md, docs/PROJECT.md, docs/CODE_MAP.md]
  intents:
    open-ended: [docs/STATUS.md]
    queued-task: [docs/TASKS.md]      # TASKS.md = docs/TASKS.md queue doc (if absent, layer omits it — see §14)
    handoff: [docs/AI_HANDOFF/INDEX.md]
```

`hostCapabilities.yaml`:
```yaml
version: 1
hosts:
  claude-code:
    skills:        { state: tested,    evidence: tests/consistency/instructionRender.test.js }
    hooks:         { state: tested,    evidence: tests/hooks/ }
    ...
  codex: { ... }
  opencode: { ... }
  omp: { ... }
```

Doc-contract report:
```js
{ checks: [{ id:'links', label:'...', severity:'error'|'warning', passed:true|false,
             detail:'docs/X.md:42 → docs/NOPE.md', remedy:'fix or remove link' }],
  summary: { errors: n, warnings: n, passed: n, skipped: n } }
```

## 8. API contract

```js
// src/core/docContracts.js
export async function runDocContractChecks({ rootDir, scope = 'repo' } = {})
// → Promise<{ checks: CheckResult[], summary: { errors, warnings, passed, skipped } }>
//   CheckResult = { id: string, label: string, severity: 'error'|'warning',
//                   passed: boolean, detail?: string, remedy?: string }
// Never throws on bad input — unreadable files → failed/skipped check with detail.

// src/index/taskRouting.js (existing, extended)
buildRouteSummary({ ..., contextDocs?: string[] })
// routeSummary gains: contextDocs: string[]  (repo-relative doc paths, ≤4)
// line gains: `docs=[MEM,PRO,MAP]` basename segment after `targets=`
```

## 9. UI behavior — file outlines

- `docs/HOST_CAPABILITY_MATRIX.md`: title, provenance line, one table `Capability | Claude Code | Codex | OpenCode | omp`, legend of states, evidence pointer sentence per row group. ≤80 lines.
- `docs/research/PROMPT_CACHING_VENDOR_EVIDENCE.md`: title + "extracted from docs/PROMPT_CACHING.md (DOC-206)" + vendor sections verbatim + sources + non-items note.
- BUG stubs: `# <Title>` + `Consolidated into \`docs/BUG_INDEX.md\` — see sections "Bugfix SOP" / "Intake Template" / "Metrics Baseline" (DOC-205).`

## 10. Edge cases

- `context_layers` lists a doc path not on disk → `docRegistry.test.js` schema check fails (paths must be registry-covered AND exist via existing `source_of_truth`/existence walk).
- Doctor `--docs` in a downstream project with no `manifests/documentation.yaml` → prints skip advisory, never fails.
- `docContracts` run against a project missing `docs/` entirely → each check reports `skipped`, not crash.
- BUG_INDEX stub consolidation must keep `Files changed:` syntax — `buildHotspots` regex relies on file paths; tests (`indexing.test.js`) keep passing because register entries retain their shape.
- `ruleCoverageReport` callers that pass all render targets present → identical `{missing, duplicate}` shape plus empty `missingTargets` (no break).
- PROMPT_CACHING split: `releaseDocs.test.js` assertions (once-per-epoch + no-overclaim strings) must still pass — those strings live in the UKit-application note which STAYS in `docs/PROMPT_CACHING.md`.

## 11. Test matrix

| Area | Cases | Test file |
|---|---|---|
| context-layer schema | valid block parses; bad path rejected; >5 docs rejected; layer↔registry path coverage | `tests/consistency/docRegistry.test.js` (extended) |
| route docs segment | trivial→no docs; simple→[MEMORY]; non-trivial→3 docs; handoff intent→INDEX | `tests/index/taskRouting.test.js` |
| capability matrix | schema valid; tested→evidence exists; doc table == manifest states; unknown allowed | `tests/consistency/hostCapabilityMatrix.test.js` |
| doc contracts | happy all-pass on repo; broken link → error; oversized error-budget → error; missing manifest → skipped; TEMPLATE header fields present | `tests/consistency/docContracts.test.js` |
| ruleCoverageReport | absent target → missingTargets populated; present target → unchanged behavior | `tests/consistency/contextDocsParity.test.js` |
| doctor --docs | repo → report printed; missing manifest → advisory skip; flag unknown-flags guard | `tests/cli/doctorCommand.test.js` |
| bug consolidation | BUG_INDEX contains SOP + intake + metrics sections; stubs redirect; hotspot fixture still parses | `tests/consistency/docContracts.test.js` (section presence) + existing `indexing.test.js` |
| prompt-caching split | canonical file has CTX-10 rows + pointer; research file exists w/ vendor headings; releaseDocs strings intact | `tests/core/releaseDocs.test.js` (existing) + `docContracts.test.js` |
| archive-links cleanup | unreachable branch gone; offenders list still computed | `tests/consistency/docArchiveLinks.test.js` |

## 12. Acceptance criteria

- [ ] `node .claude/ukit/index/route-task.mjs "refactor parser"` prints `docs=` in the summary line.
- [ ] `ukit doctor --docs` exits 0 on clean repo, non-zero when a doc contract is violated (error severity).
- [ ] `yarn release:verify` includes and passes the doc-contract step.
- [ ] `docs/BUG_INDEX.md` is the single consolidated bug doc; three stubs ≤6 lines each (repo + templates).
- [ ] `docs/PROMPT_CACHING.md` ≤ ~230 lines; vendor evidence searchable under `docs/research/`.
- [ ] No new deps; full `yarn test` green at each wave boundary.

## 13. Migration / upgrade steps

None user-facing. The gitignored `.claude/ukit/index/route-task.mjs` copy is synced in the same commit as the template mirror (maintainer convenience; `ukit install` in other repos is unaffected — they get the new mirror on next update).

## 14. Open questions and chosen defaults

- **core.md 210 vs 160 budget** → DEFERRED to DOC-305 (budget revisit). Rationale: shrinking the shared core mid-cycle risks rendering churn colliding with FR-001 metadata work; the warning-only budget already tracks it. Recorded as explicit deviation, not dropped.
- **`docs/TASKS.md` does not exist** in this repo → `queued-task` layer maps to `[docs/STATUS.md]` fallback is wrong; chosen default: include `docs/TASKS.md` in the declared layer but the router omits non-existent paths at runtime (filter by existence is out of scope — instead list only `docs/AI_HANDOFF/INDEX.md`? NO — keep it simple: `queued-task: [docs/STATUS.md]` omitted entirely; only `open-ended` + `handoff` intents declared v1). Final v1 intents: `open-ended`, `handoff`.
- **DOC-204 doctor scope** → doc checks run only when `manifests/documentation.yaml` exists in the checked root (maintainer repo). Downstream projects get a skipped-advisory, keeping `ukit doctor` fast and non-noisy for end users.
- **Validator severity** → registry `error`-budgets and broken links/stale versions/unresolved vars = `error`; warning-budgets and advisory rules = `warning` (never blocks doctor).
- **BUG doc direction** → consolidate INTO `BUG_INDEX.md` (not a new BUGS.md): preserves the load-bearing path, zero parser/manifest churn, index stays append-friendly.

## 15. Review checklist

- [ ] Same-wave target-file check: verified — W0 {209,211}, W1 {207,208,212}, W2 {210} share no files.
- [ ] All registry edits for new files batched into TASK-207 (wave 1) — files are created same wave by 208/212, so coverage test ordering inside wave boundary is satisfied (tests run at wave end).
- [ ] `platform.full.yaml` untouched (consolidation keeps all BUG items; research file repo-only).
- [ ] No same-wave edits to `documentation.yaml`, `docRegistry.test.js`, `semanticParity.js`, `_TEMPLATE.md` by two tasks — all assigned to single owners.
- [ ] Planner self-report: PLANNER_MODEL in PLAN.md ## Planner Report.
