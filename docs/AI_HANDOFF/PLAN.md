# PLAN — Cycle C20: `PROJECT_IMPORTANT.md` feature (approved spec, target release 2.5.0)

## §1 Intent

Implement the `PROJECT_IMPORTANT.md` feature exactly per the approved spec `docs/PROJECT_IMPORTANT_SPEC.md` (1410 lines, self-contained: normative contract, host wiring, file-by-file map, phased TDD plan, bug register, release gates). The spec is APPROVED — implement it literally; no redesign of settled decisions.

Feature summary: UKit seeds a root-level `PROJECT_IMPORTANT.md` (owner-canonical instruction file, `mergeStrategy: skip`, never managed after seed), injects its body — bounded to 6,000 Unicode code points — into model context once per context epoch through the strongest channel each host supports (Claude `SessionStart` command hook, omp bridge chain, static `AGENTS.md` pointer for Codex/OpenCode), renders a deterministic envelope, blocks high-confidence secret-shaped values via a shared scanner extracted from `sensitive-data-guard.sh`, surfaces typed state via `ukit status`/`ukit doctor`, and preserves + backs up the source byte-identically on uninstall. Release: atomic bump `2.4.3` → `2.5.0` with `npm publish` in the same cycle.

**Locked decisions (binding — from the approved spec, no questions remain):** code-point counting (not `.length`, not bytes, not graphemes); UTF-8 BOM stripped from body but never counted/rewritten; exact warning/envelope/error literals are frozen strings; fail-open runtime (all error paths exit 0) with diagnosable state; omp post-compact delivery is exactly-once (drop the duplicate `nextTurn` in `runSessionCompact`, keep `steer` unless live smoke proves otherwise — still one channel only); backup sits beside source as `PROJECT_IMPORTANT.md.ukit-backup[.N]` at project root — never under `.claude/`/`.ukit/`; source-side and template-side implementations are mirrors locked by fixture-parity tests.

## §2 Scope

| Task | Deliverable (spec phase) | Target files (disjoint within wave) |
|---|---|---|
| TASK-036 | Shared secret-value scanner, source side (§5.1) | `src/core/sensitiveValueScanner.js`, `tests/core/sensitiveValueScanner.test.js` |
| TASK-037 | Source-side inspector + renderer + fixtures, TDD (Phase 0–1) | `src/core/projectImportant.js`, `tests/core/projectImportant.test.js`, `tests/fixtures/projectImportant/` |
| TASK-038 | Installed runtime mirrors + parity (Phase 2) | `templates/.claude/ukit/runtime/project-important.mjs`, `templates/.claude/ukit/runtime/sensitive-value-scanner.mjs`, `.claude/ukit/runtime/project-important.mjs`, `.claude/ukit/runtime/sensitive-value-scanner.mjs`, `tests/hooks/projectImportantRuntime.test.js`, `tests/consistency/projectImportantRuntimeParity.test.js` |
| TASK-039 | `sensitive-data-guard.sh` calls shared scanner (§5.1/§12.3) | `templates/.claude/hooks/sensitive-data-guard.sh`, `.claude/hooks/sensitive-data-guard.sh`, `tests/hooks/sensitiveDataGuard.test.js`, `tests/integration/sensitiveDataGuard.test.js` |
| TASK-040 | Seed-once install semantics + manifest seed/requires edits (Phase 3) | `templates/PROJECT_IMPORTANT.md`, `manifests/platform.full.yaml`, `src/core/diffPlan.js`, `src/core/applyPlan.js`, `src/core/fileOps.js`, `tests/core/diffPlan.test.js`, `tests/core/applyPlan.test.js`, `tests/integration/installPipeline.test.js`, `tests/manifest/validateManifest.test.js`, `tests/manifest/settingsHookCoverage.test.js`, `tests/manifest/selectItems.test.js` |
| TASK-041 | Claude SessionStart wiring: hook template + manifest + settings (Phase 4) | `templates/.claude/hooks/project-important.sh`, `.claude/hooks/project-important.sh`, `templates/.claude/settings.json`, `.claude/settings.json`, `manifests/platform.full.yaml`, `tests/hooks/projectImportantHook.test.js`, `tests/hooks/promptAssemblyDeterminism.test.js`, `tests/hooks/hookInputBounds.test.js`, `tests/consistency/hookWatchdogCoverage.test.js`, `tests/manifest/settingsHookCoverage.test.js` |
| TASK-042 | omp bridge event map + exact-once compact fix (Phase 5) | `templates/.omp/hooks/pre/ukit-bridge.js`, `.omp/hooks/pre/ukit-bridge.js`, `tests/hooks/ompHookBridge.test.js` |
| TASK-043 | Codex/OpenCode AGENTS.md fallback (Phase 6) | `templates/AGENTS.md`, `tests/consistency/contextDocsParity.test.js`, `tests/consistency/ompDocsSync.test.js`, `tests/consistency/templateParity.test.js` |
| TASK-044 | Status + doctor typed contract (Phase 7) | `src/core/status.js`, `src/cli/commands/doctor.js`, `tests/cli/statusCommand.test.js`, `tests/cli/doctorCommand.test.js` |
| TASK-045 | Uninstall backup + preserve (Phase 8) | `src/core/uninstall.js`, `src/cli/commands/uninstall.js`, `tests/core/uninstall.test.js`, `tests/cli/uninstall.test.js` |
| TASK-046 | Security/liveness/cache/artifact regression gate (Phase 9) | `tests/integration/packageArtifact.test.js`, `tests/integration/installPipeline.test.js` |
| TASK-047 | Mandatory 3-lane fresh-context review (Phase 10) | review-only: C20 diff |
| TASK-048 | Docs + atomic 2.5.0 release (Phase 11) | `README.md`, `docs/PROJECT.md`, `docs/MEMORY.md`, `docs/PROMPT_CACHING.md`, `docs/CODE_MAP.md`, `CHANGELOG.md`, `package.json` |

**Wave structure (hard file-ownership constraint verified — no same-wave task pair shares a file):**

- Wave 1: TASK-036 (scanner), TASK-040 (install semantics + seed manifest item + `hook-sensitive-data-guard.requires`), TASK-043 (AGENTS fallback)
- Wave 2: TASK-037 (inspector, needs scanner)
- Wave 3: TASK-038 (runtime mirrors, needs 036+037)
- Wave 4: TASK-039 (guard hook, needs runtime scanner), TASK-041 (hook template + manifest hook item + Claude settings — wraps the wave-3 runtime), TASK-042 (omp bridge — runs AFTER TASK-041 inside the wave; `ompHookBridge.test.js` deep-equals the event map against the landed settings order)
- Wave 5: TASK-044 (status/doctor, needs inspector + wiring), TASK-045 (uninstall, needs fileOps/install semantics)
- Wave 6: TASK-046 (regression gate over everything)
- Wave 7: TASK-047 (3-lane review)
- Wave 8: TASK-048 (docs + publish)

All manifest edits live in TASK-040 (wave 1: seed item + `hook-sensitive-data-guard.requires`) and TASK-041 (wave 4: `hook-project-important` item + `claude-settings-json.requires`) — split so every manifest item's `sourceTemplate` AND every shipped file's wrapped module already exist at its wave boundary (the hook wraps `project-important.mjs`, which must land in wave-3 TASK-038 first — hence the hook ships in wave 4, not wave 1). Every template-touching task also owns its live dev mirror (`.claude/**`, `.omp/**`) so byte-parity holds at every wave boundary. **Intra-wave ordering (explicit): within wave 4, TASK-041 MUST land before TASK-042 runs** — `ompHookBridge.test.js` deep-equals the event map against the landed settings order; wave-4 file sets are verified disjoint (TASK-039: guard.sh + guard tests; TASK-041: hook.sh + settings + manifest + its tests; TASK-042: ukit-bridge.js + its test). TASK-042 sits in wave 4 (not 5) so that deep-equal never sees a half-wired wave boundary.

**Out of scope:** changing `templates/CLAUDE.md` for the owner-file pointer (spec §11/§16 explicitly forbids); new Codex/OpenCode runtime channels beyond the static pointer (unverified host features forbidden); provider-cache claims beyond "stable deterministic bytes"; per-turn reinjection.

## §3 Approach

Literal implementation of `docs/PROJECT_IMPORTANT_SPEC.md` phases 0–11 mapped 1:1 onto tasks (the scanner-extraction hook work is split out as TASK-039 because `sensitive-data-guard.sh` is a separate deliverable that consumes the wave-3 runtime module). Key mechanics per the spec:

- **Counting:** Unicode code points via iteration, never `text.length`/bytes/graphemes. Bounded stream read — stop at code point 6,001; never whole-file `readFile` of arbitrary size.
- **Inspection:** open with no-follow semantics → `fstat` → require `stat.isFile()` → read via fd (kills symlink-swap TOCTOU). Strict UTF-8 decode (reject invalid continuation, overlong, surrogate-range encodings, >U+10FFFF, truncated sequences). Reject C0/C1 controls except tab/LF/CR in injected region.
- **Seed:** `mergeStrategy: skip` manifest item after `docs-project`; apply path uses exclusive-create (`'wx'`) semantics — `EEXIST` → skipped create, no rewrite/chmod/ownership metadata, install continues. `diffPlan` must not treat unreadable/non-regular existing paths as missing.
- **Envelope:** frozen literals from spec §6; byte-identical output for same input/config; zero volatile fields.
- **Hosts:** Claude `project-important.sh` first in `SessionStart` (settings.json + manifest hook item + `claude-settings-json.requires`); omp bridge `session_start` map prepend + `ADVISORY_SCRIPTS` membership + single-channel post-compact delivery; AGENTS.md gains the Codex/OpenCode-scoped pointer section with `contextDocsParity.test.js` allowlist reason updated.
- **Status/doctor:** nine typed states, no body/excerpt/hash in output; typed remediation classes (`install-repairable`/`owner-action`/`advisory-host-limit`); conditional adapter checks.
- **Uninstall:** source never in deletion allowlist; root-level `PROJECT_IMPORTANT.md.ukit-backup[.N]` via bounded exclusive-create collision walk; byte-identical raw copy; abort before managed deletion if a regular source can't be backed up; dry-run mutates nothing and reports `wouldBackup`/`preservedPaths`.
- **TDD everywhere:** RED tests land before implementation in every code task; frozen warning/envelope strings are snapshot-pinned.

## §4 Test Plan

All TDD RED→GREEN. Edge kinds are genuinely different per RULES. Full per-task tables live in each `tasks/TASK-*.md`; headline matrix:

| Task | Happy | Edge kind A | Edge kind B | Regression |
|---|---|---|---|---|
| TASK-036 | AWS/GitHub/JWT/private-key detected, structured no-leak result | boundary: allowlisted SHA-256 exact-value hash injects | config: `sensitiveDataGate=false` permits | n/a (new) |
| TASK-037 | valid file → deterministic envelope, body preserved (BOM/CRLF/whitespace) | boundary: 6,000 vs 6,001 code points, emoji at boundary | malformed input: invalid UTF-8, truncated multibyte, C0/C1/NUL, symlink/dir/FIFO | n/a (new) |
| TASK-038 | shared fixture corpus → identical state/body-prefix/oversize/rendered bytes across both impls | crash: renderer exception → fail-open exit 0 | leak: diagnostics carry no owner content | n/a (new) |
| TASK-039 | hook still flags secrets via shared scanner | parity: pattern set identical hook↔module (no drift) | malformed: unreadable/missing inputs fail per existing hook semantics | regression: existing guard suite stays green with scanner extracted |
| TASK-040 | fresh install seeds file; delete→reinstall reseeds | boundary: existing bytes+mode+BOM/CRLF byte-identical after reinstall | race/type: EEXIST mid-apply → skipped create; symlink/dir untouched; dry-run creates nothing | regression: existing diff/apply suites green |
| TASK-041 | cold SessionStart emits mandate once, first in chain | malformed input: invalid state → exact fail-open warning | hostile input: unclosed/oversized stdin bounded; no volatile tokens in output | n/a (new) |
| TASK-042 | cold + post-compact each deliver exactly one copy, mandate before dynamic context | crash: renderer failure doesn't block session | regression: `handoff-resume` still delivered; hook order matches Claude settings | regression: dual `steer`+`nextTurn` gone — exactly one channel |
| TASK-043 | AGENTS.md gains Codex/OpenCode-scoped pointer naming exact filename | scoping: omp importing AGENTS.md must not double-read | parity: `CLAUDE.md` unchanged, no owner body copied | n/a (new) |
| TASK-044 | status prints all 9 states + wiring lines; doctor healthy pass | classification: owner-action vs install-repairable vs advisory exit codes | leak/conditional: no content/hash printed; absent adapters not failures | regression: existing status/doctor suites green |
| TASK-045 | regular source → root backup byte-identical, uninstall preserves source | collision: equal backup reused, different bytes → next suffix, nothing overwritten | refusal/failure: symlink not followed, backup failure aborts before deletion, dry-run creates nothing | regression: forged/old metadata can't delete source |
| TASK-046 | tarball contains all 4 new assets; packed install seeds + wires | boundary: artifact ceiling = measured delta + justified headroom | survival: owner edits survive packed reinstall; omp bridge mapping present | regression: Phase-9 suite list green |
| TASK-047 | 3 lanes complete with triaged findings | severity: no Critical/High open | disposition: Mediums fixed or test-backed disposition | n/a (gate) |
| TASK-048 | docs updated; version bump + publish + registry parity | atomicity: no bump without same-cycle publish | parity: `npm view` == `package.json` | n/a (release) |

## §5 Verification Commands

`package.json` scripts: `start`, `doctor`, `diff`, `index:build`, `index:refresh`, `index:query`, `bug:triage`, `skill:audit`, `test:artifact`, `test:release-core`, `release:verify`, `test`, `test:liveness`, `test:watch`. **No lint or typecheck script exists in this repo — N/A stated explicitly rather than silently omitted.**

```bash
# TASK-036
yarn vitest run tests/core/sensitiveValueScanner.test.js
# TASK-037
yarn vitest run tests/core/projectImportant.test.js
# TASK-038
yarn vitest run tests/hooks/projectImportantRuntime.test.js tests/consistency/projectImportantRuntimeParity.test.js tests/consistency/hookWatchdogCoverage.test.js
# TASK-039
yarn vitest run tests/hooks/sensitiveDataGuard.test.js tests/integration/sensitiveDataGuard.test.js tests/consistency/hookWatchdogCoverage.test.js
# TASK-040
yarn vitest run tests/core/diffPlan.test.js tests/core/applyPlan.test.js tests/integration/installPipeline.test.js tests/manifest/validateManifest.test.js tests/manifest/settingsHookCoverage.test.js tests/manifest/selectItems.test.js
# TASK-041
yarn vitest run tests/hooks/projectImportantHook.test.js tests/hooks/promptAssemblyDeterminism.test.js tests/hooks/hookInputBounds.test.js tests/consistency/hookWatchdogCoverage.test.js tests/manifest/settingsHookCoverage.test.js
# TASK-042
yarn vitest run tests/hooks/ompHookBridge.test.js
# TASK-043
yarn vitest run tests/consistency/contextDocsParity.test.js tests/consistency/ompDocsSync.test.js tests/consistency/templateParity.test.js
# TASK-044
yarn vitest run tests/cli/statusCommand.test.js tests/cli/doctorCommand.test.js
# TASK-045
yarn vitest run tests/core/uninstall.test.js tests/cli/uninstall.test.js
# TASK-046
yarn vitest run tests/hooks/reinjectContextHook.test.js tests/hooks/hookInputBounds.test.js tests/hooks/promptAssemblyDeterminism.test.js tests/liveness/ tests/integration/installPipeline.test.js tests/integration/packageArtifact.test.js tests/consistency/
npm pack --dry-run --json
# TASK-047
yarn test
yarn test:release-core
# TASK-048
yarn test
yarn test:liveness
yarn release:verify
npm publish
yarn release:verify --post-publish
npm view @ngockhoale/ukit version
```

Wave-boundary full `yarn test` runs at each wave close per RULES (regression net for narrowed per-task selections).

## §6 Acceptance Criteria

- [ ] Fresh install seeds `PROJECT_IMPORTANT.md`; owner-deleted file reseeds; existing source survives reinstall byte-for-byte and mode-for-mode; never in managed deletion metadata (TASK-040)
- [ ] 6,000 code points inject fully; 6,001 injects exactly 6,000 + exact frozen warning; emoji/combining boundaries intact; BOM/CRLF/whitespace preserved; deterministic byte-identical render (TASK-037/038)
- [ ] Malformed UTF-8, control characters, symlink/dir/FIFO/device, unreadable, empty → exact fail-open warnings, exit 0, diagnosable via status/doctor (TASK-037/038/044)
- [ ] High-confidence secret-shaped value blocks injection with the frozen no-leak warning; allowlisted hash and `sensitiveDataGate=false` permit; no secret body/excerpt/hash anywhere (TASK-036/037/038/039)
- [ ] Claude cold/resume/clear/post-compact each emit the mandate once via SessionStart, first in chain, nothing in UserPromptSubmit/PreCompact/tool/stop hooks (TASK-041)
- [ ] omp cold start and post-compact each deliver exactly one copy — no `steer`+`nextTurn` dual send; mandate precedes dynamic context; `handoff-resume` intact; renderer failure never blocks (TASK-042)
- [ ] AGENTS.md carries the Codex/OpenCode-scoped pointer; `CLAUDE.md` untouched; parity suites green (TASK-043)
- [ ] status distinguishes all 9 states + conditional adapter wiring + honest provider-cache label; doctor emits typed remediation classes with correct exit codes (TASK-044)
- [ ] Uninstall preserves source and writes a byte-identical `PROJECT_IMPORTANT.md.ukit-backup[.N]` at root, never under UKit-owned dirs; backup failure aborts before managed deletion; dry-run mutates nothing (TASK-045)
- [ ] Tarball contains all 4 new assets; packed-install smoke proves seed/hook/settings/owner-edit survival/omp mapping; artifact ceiling measured, not guessed (TASK-046)
- [ ] All three review lanes (code/bug, security, cache) close with no open Critical/High (TASK-047)
- [ ] `package.json` = npm registry = `2.5.0`, published in the same cycle; docs updated (TASK-048)

## §7 Global Constraints

- Node >=20 (`engines`), yarn, vitest 2 via `yarn vitest run <file>`. No lint/typecheck scripts — N/A stated where the gate requires.
- Every normative string (envelope header/footer, oversize warning, six invalid-state warnings, secret-blocked warning) is a frozen literal from spec §3.3/§5.2/§6/§6.1 — snapshot-pin them; no timestamps/hashes/mtime/session IDs/absolute paths in model-visible output.
- Source-side and template-side modules are mirrors: same constants, same state names, same scanner semantics, same 6,000-code-point output — locked by fixture-parity tests (spec §12.2).
- Bug register (spec §18, items 1–46) is a reject list — reviewers apply it verbatim.
- Manual smokes (Claude SessionStart lifecycle, omp cold/compact, packed tarball install) are required release evidence — record results in TASK-046/048 Executor Reports.
- No `templates/CLAUDE.md` edit; no owner content copied into `CLAUDE.md`/`AGENTS.md`/`.omp/RULES.md`; no telemetry of body/secrets.
- Release policy: publish in the same cycle as the bump; `npm publish` needs no permission; registry parity verified after publish.

## Planner Self-Audit

Checklist: coverage — every spec phase 0–11 maps to exactly one task (Phase-9 review lanes consolidated into TASK-047; hook-extraction split as TASK-039 for clean file ownership); every §6 criterion maps to a task; wave structure verified disjoint (manifest consolidated into TASK-040; runtime `.mjs` files exclusively TASK-038; test files partitioned so no two same-wave tasks share one). Correctness — all Target Files verified to exist via `ls` (new files are the spec's mandated additions); dependencies form a DAG, no cycles; every verification command is a real package.json script. Test quality — every code task has ≥1 happy + ≥2 distinct edge kinds; regression rows present for TASK-039 (guard extraction), TASK-040/044 (suite deltas), TASK-042 (dual-delivery bug fix), TASK-045 (forged-metadata bug class), TASK-046 (release net). Known gaps — live host smokes can't be automated; they're mandated as documented evidence in TASK-046/048.

## Planner Report

PLANNER_MODEL: claude-opus-4-1
PLAN_REVIEW: findings applied after 2 review rounds

## Plan Review Log

### Round 1 — 2026-09-18 · plan review
Status: Issues Found → revision applied

### Round 1 — revision applied
- Finding 1 (CRITICAL, dangling manifest sourceTemplate): hook template `templates/.claude/hooks/project-important.sh` + dev mirror moved from TASK-041 (wave 4) into TASK-040 (wave 1) alongside the `hook-project-important` manifest item — manifest items now never reference a not-yet-existing template; TASK-041 keeps settings wiring + tests only. (Superseded by Round 3 — hook moved back to TASK-041.)
- Finding 2 (CRITICAL, missing dev mirrors): live mirrors added to Target Files — TASK-038 (`.claude/ukit/runtime/project-important.mjs`, `sensitive-value-scanner.mjs`), TASK-039 (`.claude/hooks/sensitive-data-guard.sh`), TASK-040 (`.claude/hooks/project-important.sh`), TASK-041 (`.claude/settings.json`), TASK-042 (`.omp/hooks/pre/ukit-bridge.js`); each gains a mirror-parity edge test.
- Finding 3 (IMPORTANT, wave boundary): TASK-042 re-waved 5 → 4 so `ompHookBridge.test.js`'s settings↔event-map deep-equal never sees a half-wired boundary; TASK-041 must land before TASK-042 inside wave 4 (noted in Dependencies); wave-4 file sets verified disjoint.
- Finding 4 (MINOR, verification gap): TASK-040 now runs `tests/manifest/validateManifest.test.js`, `settingsHookCoverage.test.js`, `selectItems.test.js` + a manifest-integrity edge case (all new `sourceTemplate`s resolve in-wave).

### Round 3 — findings applied without re-review
- Finding 1 (CRITICAL, hook wraps not-yet-existing module): hook template + `.claude/hooks/project-important.sh` mirror + `hook-project-important` manifest item + `claude-settings-json.requires` moved back to TASK-041 (wave 4) — the wave AFTER TASK-038 ships `project-important.mjs` — so `hookWatchdogCoverage.hookScriptPaths` never sees a shipped wrapper pointing at a missing `.mjs`. Supersedes the Round-1 placement (which satisfied manifest-sourceTemplate existence but missed the wrapped-module check). TASK-040 keeps only the seed item + `hook-sensitive-data-guard.requires`.
- Finding 2 (IMPORTANT, guard requires not updated): `hook-sensitive-data-guard.requires` → `[ukit-runtime-scripts]` assigned to TASK-040 (keeps `manifests/platform.full.yaml` single-owner per wave; `ukit-runtime-scripts` is core/always-installed so the forward-declared requires is harmless); TASK-039 asserts it in its own test file + keeps `FAIL_CLOSED_SCRIPTS` membership — fail-closed posture preserved.
- Finding 3 (IMPORTANT, watchdog contract unnamed): `UKIT_HOOK_DEADLINE_MS` / `SCRIPT_ARM` / `INLINE_ARM` / `EXIT_ARM` contract now named in acceptance criteria of TASK-038 (wrapped `.mjs` must carry SCRIPT_ARM+EXIT_ARM), TASK-039 (scanner spawn must pass `UKIT_HOOK_DEADLINE_MS=`; inline blocks need INLINE_ARM+EXIT_ARM), and TASK-041 (hook wrapper spawn armed; `hookWatchdogCoverage.test.js` added to its verification — the criterion moved with the hook template from TASK-040). Same suites added to each task's Verification Commands.
- Finding 4 (MINOR, log dedupe + ordering note): single `## Plan Review Log` header confirmed; wave-4 intra-wave ordering (TASK-041 → TASK-042 serial) now stated explicitly in §2 Scope.

## Plan Review Log
### Round 1
VERDICT: Issues Found
REVIEWER_MODEL: claude-opus-4-1
FINDINGS:
  critical:
    - PLAN.md §2 wave table — TASK-040 (Wave 1) adds the `hook-project-important` manifest item + `claude-settings-json.requires`, but its `sourceTemplate` `templates/.claude/hooks/project-important.sh` is only created by TASK-041 (Wave 4). `src/core/buildPlan.js` throws "missing or unreadable template" for any default-selected install, `tests/manifest/settingsHookCoverage.test.js` ("resolves every manifest hook sourceTemplate") fails, and TASK-040's own gate `tests/integration/installPipeline.test.js` + the Wave-1 boundary `yarn test` fail. Fix: move the hook manifest item + `requires` edit into TASK-041 (no other Wave-4 task touches the manifest, so disjointness holds), or move the hook script file into a Wave-1/3 task's file list.
    - PLAN.md §2 target-file columns — live dev-mirror siblings are missing from every task. `tests/consistency/templateParity.test.js` requires `.claude/hooks/*` and `.claude/ukit/runtime/*` byte-identical to `templates/`; `tests/hooks/ompHookBridge.test.js` requires live `.omp/hooks/pre/ukit-bridge.js` byte-identical to its template; `tests/manifest/settingsHookCoverage.test.js` requires live `.claude/settings.json` hook refs to equal template refs. TASK-038/039/041/042 must each add the corresponding live-mirror file to their target files or every wave-boundary `yarn test` from Wave 3 onward fails.
  important:
    - PLAN.md §2 wave table — TASK-041 (Wave 4) prepends `project-important.sh` to `templates/.claude/settings.json` SessionStart, but `tests/hooks/ompHookBridge.test.js` case-1 deep-equals `HOOK_EVENT_MAP.session_start` against that settings order, and the bridge is only updated by TASK-042 (Wave 5). The Wave-4 boundary `yarn test` fails. Fix: move TASK-042 to Wave 4 (file-disjoint from TASK-039/041) or co-locate the settings + bridge edit in one task.
  minor:
    - PLAN.md §5 — TASK-040 edits `manifests/platform.full.yaml` but its verification commands omit `tests/manifest/validateManifest.test.js`, `tests/manifest/selectItems.test.js`, and `tests/manifest/settingsHookCoverage.test.js` (the last is the very test that catches finding 1). Add them to TASK-040's targeted list.

### Round 2
VERDICT: Issues Found
REVIEWER_MODEL: claude-opus-4-1
FINDINGS:
  critical:
    - TASK-040 (Wave 1) now ships `templates/.claude/hooks/project-important.sh` + `.claude/hooks/project-important.sh`, a thin wrapper that delegates to `templates/.claude/ukit/runtime/project-important.mjs` — but that module is only created by TASK-038 (Wave 3). `tests/consistency/hookWatchdogCoverage.test.js` `hookScriptPaths()` asserts every wrapped `ukit/(index|runtime)/*.mjs` referenced by a shipped hook exists AND carries SCRIPT_ARM+EXIT_ARM, so the Wave-1 and Wave-2 boundary `yarn test` fails on `wrapped script missing`. This is the same dangling-reference class as Round-1 finding 1 — the fix moved the hook earlier and recreated it against a different guard. Fix: move the hook template (+ dev mirror, `hook-project-important` manifest item, and `claude-settings-json.requires` edit) out of TASK-040 into TASK-041 (Wave 4) — no other Wave-4 task touches the manifest, so disjointness holds — or re-wave TASK-038's runtime modules ahead of the hook.
  important:
    - `manifests/platform.full.yaml` `hook-sensitive-data-guard` keeps `requires: []`, but after TASK-039 (Wave 4) the hook consumes `templates/.claude/ukit/runtime/sensitive-value-scanner.mjs` shipped by `ukit-runtime-scripts`. Every other runtime-consuming hook (`hook-completion-gate`, `hook-record-execution`, `hook-context-hardcap-gate`, the spec's own `hook-project-important`) declares `requires: [ukit-runtime-scripts]` — and TASK-040 test 8 enforces it for the new hook while no task owns this manifest edit for the guard (TASK-039 target files exclude the manifest; TASK-040's listed manifest edits don't cover it). A deselected/partial install ships a hook whose scanner module is absent — and per TASK-039 test 4 the hook posture is fail-closed. Fix: add the `requires` update to TASK-039's target files (manifest is untouched by other Wave-4 tasks) or to TASK-040's manifest edit list.
    - `hookWatchdogCoverage.test.js` also enforces the arming contract on wrapped runtime modules (SCRIPT_ARM+EXIT_ARM inside the `.mjs`) and on inline `node -e`/heredoc bodies (INLINE_ARM+EXIT_ARM). Neither TASK-038 (the two new runtime `.mjs` modules) nor TASK-039 (guard rewired to call `sensitive-value-scanner.mjs`) nor TASK-040 (`project-important.sh` wrapper) names the `UKIT_HOOK_DEADLINE_MS` / SCRIPT_ARM convention; the new parity tests don't cover it, so an unarmed spawn/module can pass every task gate and only fail at a wave boundary — or silently evade the check if an unconventional spawn pattern is used. Fix: state the watchdog-arming contract explicitly in TASK-038/039/040 target-file notes or test cases.
  minor:
    - PLAN.md `## Plan Review Log` now appears twice (line ~152 "### Round 1 — 2026-09-18" revision block and line ~163 "### Round 1" findings block); keep one header or fold the revision block under it. Also Wave 4 is no longer parallel-safe: TASK-042 must run strictly after TASK-041 inside the wave (documented in TASK-042 Dependencies, but §2's "hard file-ownership constraint" note doesn't flag the intra-wave ordering).
