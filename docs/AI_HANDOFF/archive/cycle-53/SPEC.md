# SPEC — C53 full source audit + defect fixes + release

<!--
Written by the planner at handoff-create (Step 2, before PLAN.md tasks).
Rule: cụ thể đến mức executor implement KHÔNG cần đoán — exact paths, module names,
API methods, statuses, schemas, validation rules, permissions, empty/error states,
migration behavior, test expectations. Section nào không áp dụng thì ghi "N/A — <lý do>",
không xóa heading. Open question nào cũng phải chốt 1 default và ghi vào §14.
-->

## 1. Problem and context

UKit v3.0.3 (`@ngockhoale/ukit`, ESM Node CLI, yarn PM, Node ≥20) has accumulated ~35k lines
of `src/`, 18 `scripts/*.mjs`, 27 shipped hook files, a 63-file shipped engine payload
(`template_project/.claude/ukit/**` 49 + `.omp` 11 + `.codex` 2 + `.ukit` 1), 52
shipped skills, and 300+ test files across 52
handoff cycles. Recent cycles (C49–C52) shipped large feature surfaces (decision plane,
resumable runs, learning candidates, deliberation experiments) at high velocity; the last
three commits alone fixed import-time `process.exit` timers, silent-exit races, mirror
drift, and store flag bugs — evidence that real defects remain latent.

Two doc defects are already known from the P1 sweep:
- `docs/AI_HANDOFF/INDEX.md` header comment lists `done` twice and omits `pending_review`
  from the status enum (fixed by planner during the C53 INDEX rewrite — recorded here for
  traceability).
- `docs/AI_HANDOFF/RULES.md` line ~161 says "AI split `PLAN.md §7`" but the enforced plan
  format (`src/core/handoffDocValidator.js` `PLAN_SECTIONS`) is `§1`–`§6` — the `§7`
  reference is undefined.

Goal of this cycle: audit **every** source area for real defects, fix what is found, and
ship a new version (version bump + git tag + GitHub Release + `npm publish`) per
`PROJECT_IMPORTANT.md` §4.

## 2. Goals

- Every in-scope area (§6) audited by a dedicated task; each task lands either fixes +
  regression tests, or an explicit "no defects found" report with the audit evidence.
- All fixes verified by fresh `yarn vitest run <files>` runs; wave-boundary full
  `yarn test` stays green.
- Cycle ends with `package.json` bumped to `3.0.4`, CHANGELOG entry, git tag `v3.0.4`,
  GitHub Release, `npm publish`, and `npm view @ngockhoale/ukit version` == `3.0.4`.

## 3. Non-goals

- No refactors, renames, reformatting, or "improvements" without a defect attached.
- No new features, no behavior changes beyond bug fixes.
- No dependency upgrades (except a defect fix that strictly requires one — none expected).
- No changes to `docs/AI_HANDOFF/{INDEX,ACTIVE,RUN}.md` task rows by executors — those are
  orchestrator-owned state files.
- No edits to `CHANGELOG.md`, `docs/WORKLOG.md`, `docs/STATUS.md` by audit tasks — the
  release task (TASK-015) owns CHANGELOG; WORKLOG/STATUS are Phase F docs-sync surface.
- No deletion of tests, fixtures, or archived handoff material.
- `.cache/**`, `.ukit/storage/**`, `.claude/ukit/*.json*` runtime state — generated, not
  audited as source (drift there is a symptom, not a defect).

## 4. User journeys

- **End user** runs `npm i -g @ngockhoale/ukit@3.0.4` / `ukit install|update|doctor` —
  every audited path must behave identically or better; a regression in install/update/
  uninstall is a release blocker.
- **Hook consumer** (Claude Code/Codex/omp session) — hooks must not hang, must not
  silently `exit 0` on error, must not leak secrets, must stay within their budgets.
- **Unhappy paths to audit explicitly**: corrupt/missing `package.json` or config JSON,
  wedged filesystem (EAGAIN/ENOENT mid-pipeline), concurrent invocations (lock files),
  empty/malformed index cache, missing mirror files, non-zero exits from spawned children,
  oversized hook payloads, unicode/CRLF in edited files, permission-denied paths.

## 5. Functional requirements

- FR-001: **Audit coverage.** Each audit task reads every file in its assigned scope
  (§6 table) and records per-area findings in its task file `## Executor Report`
  (defects found + fixed, or "clean" with what was checked).
  - Given: a task's scope list. When: executor completes audit. Then: every file in
    scope is accounted for in the report — no silent skips.
- FR-002: **Defect classes.** Audit looks for, at minimum:
  (a) crash/hang paths — unhandled promise rejections, missing timeouts, `process.exit`
      at import time in library modules (BUG-C23-04 class), unbounded awaits;
  (b) logic errors — wrong conditionals, off-by-one, inverted flags, stale/masked errors,
      incorrect defaults, dead branches that can never run;
  (c) concurrency — lock-file races, non-atomic writes, TOCTOU on state files;
  (d) security — secret leakage into logs/state, unsafe `exec`/`spawn` input, path
      traversal in file operations, world-writable artifacts;
  (e) drift — installed mirror vs `template_project/`, docs vs code, manifest vs files,
      stale version strings, dead config keys;
  (f) dead code — unreachable exports, orphaned scripts/tests, unused imports that mask
      missing wiring.
- FR-003: **Fix policy.** Fix real defects only. Each fix gets a regression test that
  fails on the pre-fix code and passes after (RED→GREEN evidence pasted in the report).
  If a defect is found but out of the task's scope/files, record it in `## Discussion`
  addressed to @planner — do not fix across task boundaries.
- FR-004: **Known doc defects.** `RULES.md` `§7` reference corrected to the real plan
  section (task-splitting step, i.e. the plan as a whole → `PLAN.md`); `INDEX.md` header
  enum corrected (planner-applied during C53 rewrite).
- FR-005: **Release.** After all audit tasks are `done`: bump `package.json` to `3.0.4`,
  prepend CHANGELOG `## 3.0.4 - 2026-09-24` entry summarizing fixes, run
  `yarn release:verify` (artifact smoke + doc contracts + release-core + `npm pack
  --dry-run`), commit, `git tag v3.0.4`, push branch + tag, `gh release create v3.0.4`,
  `npm publish --dry-run` then `npm publish`, then
  `node scripts/release/verify-release.mjs --post-publish` must print parity.
- FR-006: **Engine compatibility.** Any fix touching hooks, mirror `.mjs`, agents, or
  settings must keep Claude Code + Codex + omp behavior working (PROJECT_IMPORTANT §3);
  parity tests (`tests/consistency/*Parity*`, `tests/manifest/`) must stay green.

## 6. Fullstack scope

Audit areas → task mapping (each task owns its files exclusively):

| Task | Scope (read every file) | Fix surface |
|------|------------------------|-------------|
| TASK-001 | `bin/ukit`, `src/cli/index.js`, `src/cli/adapters.js`, `src/cli/commands/*.js` (13) | same |
| TASK-002 | `src/core/{runInstallPipeline,update,uninstall,applyPlan,buildPlan,diffPlan,migrateLegacy,ensureGitignore,packageManager,paths,runtimePaths,userPaths,metadata,fileOps,report,status,ompConfigMerge,userPlaybooks,runtimeConfig}.js` (19) | same |
| TASK-003 | `src/core/{hookChainDoctor,permissionDoctor,permissionPolicy,unattendedDoctor,repairBrokenHooks,sensitiveValueScanner,projectImportant,gatewayProbe,gatewayResilienceEnv,opencodeSteer,skillProfile}.js` (11) | same |
| TASK-004 | `src/core/{docContracts,handoffDocValidator,taskBudgetValidator,taskProgressGuard,executionContracts,reviewPanelAggregate}.js`, `src/core/compact/**` (3), `src/core/experiments/**` (2) | same |
| TASK-005 | `src/core/codeintel/*.js` (16), `src/core/output/index.js`, `src/core/token/index.js` | same |
| TASK-006 | `src/core/memory/*.js` (11) | same |
| TASK-007 | `src/index/*.js` (13) | same |
| TASK-008 | `src/decision/*.js` (7) | same |
| TASK-009 | `src/{diagnostics,render,skill,learning,stack,context,bug,manifest}/**` (20 files) | same |
| TASK-010 | `scripts/**/*.mjs` (15) + `scripts/bench/goldTasks.json`, `scripts/perf/{perf-findings.json,perf-measure.md}` | same |
| TASK-011 | `template_project/.claude/hooks/*` (27 files incl. `session-start.md`) | same |
| TASK-012 | `template_project/.claude/ukit/**` (49), `template_project/.omp/**` (11), `template_project/.codex/**` (2), `template_project/.ukit/**` (1); installed surfaces audit-only: `.claude/ukit/**`, `.claude/settings.json`, `.claude/{hooks,skills,agents,commands,config}/**`, `.codex/{settings.json,README.md}` | template payload only |
| TASK-013 | `template_project/.claude/{skills,agents,commands,config}/**`, `template_project/.claude/settings.json`, `template_project/{docs,instructions,adapter-presets,ukit}/**`, `template_project/*.md`, `template_project/{.gitignore,.npmignore}`, `template_user/**`, root `.{gitignore,npmignore}`, `LICENSE`, root `.omp/**`, `manifests/*.yaml`, `docs/AI_HANDOFF/RULES.md` (§7 fix), root docs (`README.md`, `QUICK_START.md`, `AGENTS.md`, `CLAUDE.md`, `PROJECT_IMPORTANT.md`, top-level `docs/*.md`); `docs/{pstack,plans,research,archive,_baseline,AI_REPORT}/**` reference-drift only | same |
| TASK-014 | `tests/**` EXCLUDING `tests/audit/**` (owned by TASK-001..013): orphaned suites not wired into any script, stale fixtures, tests-map coverage gaps, `vitest.config.js` excludes, `package.json` test scripts | `tests/**` excl. `tests/audit/**`, `vitest.config.js`, `package.json` scripts only |
| TASK-015 | Release: `package.json` version, `CHANGELOG.md`, git tag/push, GitHub Release, npm publish | `package.json`, `CHANGELOG.md` |

### Backend
All of `src/` + `scripts/` per the table — this is a CLI/library repo; "backend" = the
whole runtime.

### Database / schema / migrations
N/A — no database. JSON state files under `.ukit/storage/` and `.cache/index/` are
covered by the owning module's audit (corrupt-state handling is a defect class).

### API contract
N/A — no network API. The CLI surface (`ukit <command>`) and hook stdin/stdout contracts
are the API; TASK-001/011/012 cover them.

### Frontend UI and state
N/A — CLI output only; covered by TASK-001 (exit codes, error text) and TASK-009
(`src/render`, `src/diagnostics`).

### Integration
Mirror↔template parity (TASK-012), manifest↔file parity (TASK-013), tests-map↔suite
parity (TASK-014), engine parity across Claude/Codex/omp (all tasks, FR-006).

### Security and permissions
Defect class (d) in FR-002. `sensitive-data-guard`, `protect-files`, `block-dangerous`,
`auto-allow-bash`, `permissionPolicy` are the highest-risk files (TASK-003/011).

### Performance
Audit for unbounded loops/sync I/O on hot paths (hook chain, index query, skill-router).
No perf budgets change; regressions found are defects.

### Observability / logging
Hooks must surface errors (not swallow to exit-0); `hook-telemetry`, `execution-ledger`,
`report.js` paths audited in their owning tasks.

### Deployment and rollback
Release = TASK-015. Rollback path: `npm deprecate` / patch re-release; git revert per
wave commit (1 commit per wave per RULES.md §Git).

## 7. Data model

N/A — no schema changes. Invariants that already exist and must not regress:
`autoCompactWindow < hardCapTokens` (RULES.md), version triple parity
(package.json = git tag = npm), mirror files byte-equal to template sources.

## 8. API contract

N/A — covered in §6 API contract.

## 9. UI behavior

N/A — no UI. CLI error contract: failures print `[UKit] <message>` to stderr and exit
non-zero (see `bin/ukit`); audit verifies no path swallows this.

## 10. Edge cases

- Corrupt `package.json` / config JSON → graceful degradation, not crash (precedent:
  `detectProjectContext` fix in HEAD).
- Wedged filesystem → CLI watchdog deadline (120s) fires; hooks have per-step budgets.
- Concurrent `ukit` invocations → lock files (`async-lock`, `fileOps` spin) hold.
- Empty/missing `.cache/index/*.json` → query/route paths degrade, not throw.
- Hook stdin oversized/malformed → bounded read + salvage path, no hang.
- CRLF/BOM in edited files → safe-patch preserves them.
- `npm publish` without prior dry-run → forbidden by FR-005 ordering.

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| Per-task regression | each fixed defect → 1 failing-before test | `tests/audit/<area>.test.js` (new, per task) or the existing suite file for the module |
| CLI | exit codes, deadline, bad args | `tests/cli/*.test.js` (existing) + `tests/audit/cli.test.js` |
| Lifecycle | install/update/uninstall plans | `tests/core/{applyPlan,buildPlan,diffPlan,update,uninstall,...}.test.js` + `tests/audit/lifecycle.test.js` |
| Hooks/policy | guard decisions, budgets | `tests/hooks/*`, `tests/core/{permissionPolicy,sensitiveValueScanner,...}.test.js` + `tests/audit/hooksPolicy.test.js` |
| Handoff contracts | validators, budgets, compact | `tests/core/{handoffDocValidator,taskBudgetValidator,taskProgressGuard,...}.test.js` + `tests/audit/handoffContracts.test.js` |
| codeintel | router/retriever/graph/impact | `tests/core/*` + `tests/audit/codeintel.test.js` |
| memory | store/records/retrieval/overlays | `tests/core/{memory*,deltaOverlays,learningCandidates}.test.js` + `tests/audit/memory.test.js` |
| index | routing/catalog/impact/verification | `tests/index/*.test.js` + `tests/audit/indexRouting.test.js` |
| decision | protocol/lease/preflight/shadow | `tests/decision/*.test.js` + `tests/audit/decisionPlane.test.js` |
| diagnostics/render | render + classify | `tests/{render,stack,context,scripts}/*` + `tests/audit/diagnosticsRender.test.js` |
| scripts | timeouts, coverage, bench | `tests/scripts/*.test.js` + `tests/audit/scriptsToolchain.test.js` |
| template hooks | guard hooks, routers | `tests/hooks/*` subset + `tests/audit/templateHooks.test.js` |
| mirror/payload | parity, references | `tests/consistency/{installedMirrorSync,templateParity,omp*Parity,instructionRender}.test.js` + `tests/audit/mirrorPayload.test.js` |
| test health | orphan detection, map coverage | `tests/audit/testHealth.test.js` |
| release | artifact + parity | `yarn release:verify`, `verify-release.mjs --post-publish` |

## 12. Acceptance criteria

- [ ] 14 audit tasks `done`, each with Executor Report listing per-file findings.
- [ ] Every fixed defect has a regression test (RED output pasted, GREEN after).
- [ ] `RULES.md` no longer references `PLAN.md §7`; `INDEX.md` header enum correct.
- [ ] `yarn test` green at each wave boundary; `yarn test:handoff` green.
- [ ] `package.json` = `3.0.4`, tag `v3.0.4` pushed, GitHub Release exists,
      `npm view @ngockhoale/ukit version` = `3.0.4`,
      `verify-release.mjs --post-publish` exits 0.

## 13. Migration / upgrade steps

N/A — patch release; `ukit update` on user side picks up 3.0.4 normally. If an audit fix
changes an installed-mirror file, `ukit update` re-syncs it (existing behavior).

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| Bump to 3.0.4 or 3.1.0? | `3.0.4` (patch) | Defect fixes only, no features — semver patch. |
| Fix scope when audit finds many defects in one file? | Fix all real defects in owned files; defer only what needs cross-task files | Contract forbids half-solved work; boundaries prevent collisions. |
| New test files location? | `tests/audit/` (new dir, vitest auto-collects) | Keeps audit tests disjoint per task; no same-wave file sharing. |
| Audit tasks editing CHANGELOG/WORKLOG? | Forbidden — TASK-015 owns CHANGELOG, Phase F owns WORKLOG | Single-writer rule for shared files. |
| Defect found outside task's files? | Record in `## Discussion` → @planner; do not fix | Cross-task edits collide; planner routes it. |
| `needs_breakdown` allowed? | Only if a task genuinely cannot name concrete test cases | RULES.md gate; expected: none. |
| Mirror `.claude/ukit` extra runtime files (`detectProjectContext.js`, caches)? | Audit decides: source file missing from template = drift defect (fix via sync script or template add); `*.json*` runtime state = not a defect | `installedMirrorSync.test.js` is the arbiter. |

## 15. Review checklist

- [x] Mọi FR testable (command or observable state).
- [x] Mọi layer cover hoặc N/A có lý do (DB/API/UI = N/A, stated).
- [x] Không instruction mơ hồ — scope table lists every file group per task.
- [x] Dependencies ghi rõ — TASK-015 depends on all; audits independent.
- [x] Phase 0 sweep tính vào: INDEX clean (12/12 C52 done), no stale tasks, no
      docs/TASKS.md, git clean except orchestrator RUN.md write; 2 known doc defects
      folded into FR-004.
