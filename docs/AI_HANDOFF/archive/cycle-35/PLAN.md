# PLAN — C35: OMP Fully Autonomous / Unattended Mode

## 1. Intent

User-mandated feature (condensed spec, full text in the originating request):
implement **OMP Fully Autonomous / Unattended Mode** — a product-level
`orchestration.permissionMode: "unattended"` in `.ukit/storage/config.json`
(source of truth, reserved values `interactive | safe-auto | unattended`,
only `unattended` shipped) that renders a fully autonomous omp surface:
`tools.approvalMode: yolo` + `tools.approval.*: allow` for
bash/eval/task/read/grep/write/edit/lsp/browser/computer, **zero `prompt`
policies anywhere**, with the bash deny set + hook-bridge deny chain as the
safety guard, an unattended completion loop shipped as agent guidance, a
preserving migration for old configs, doctor checks, tests, and a release.

P0 note: this cycle runs inside `/ukit:handoff-fullstack` — the single ask
window was consumed at plan time by the user-supplied spec itself (it fixes
all contested points: supersession of the C34 decision, eval residual-risk
handling, opencode deferral). No open questions.

## 2. Scope

In:
- `templates/ukit/storage/config.json` + `.ukit/storage/config.json` —
  `orchestration.permissionMode: "unattended"` (+ `_help` entry).
- `src/core/runtimeConfig.js` — default + `VALID_PERMISSION_MODES` validation.
- `templates/.omp/config.yml` + `.omp/config.yml` — full unattended approval
  map (live file still carries the pre-C34 `write`/`prompt` shape — this
  cycle lands it directly on the new map).
- `tests/manifest/c34ApprovalMode.test.js` — rewrite (reversed expectation);
  `tests/manifest/c35UnattendedMap.test.js` — new.
- `src/core/ompConfigMerge.js` (new) + `src/core/diffPlan.js` wiring +
  install report — preserving, idempotent migration.
- `src/core/unattendedDoctor.js` (new) + `src/cli/commands/doctor.js` —
  unattended checks section.
- `templates/instructions/core.md` — `## Unattended Completion Loop` +
  `yarn docs:render` regen of `CLAUDE.md`/`AGENTS.md`.
- `templates/.claude/hooks/block-dangerous.sh` — realpath containment for
  the safe-cleanup allowlist.
- `docs/AI_REPORT/AI_FREEZE_AUDIT.md`, `CHANGELOG.md`, `docs/WORKLOG.md`.
- `package.json` version bump + `npm publish`.

Out (explicit):
- opencode `bash."*":"ask"` / `agent.plan` `ask` flip — needs deny-set
  expansion decision (audit row only, same deferral as C34).
- `interactive`/`safe-auto` conditional rendering — reserved values only.
- Eval sandboxing beyond the text-level deny chain — roadmap note only.
- `templates/.omp/hooks/pre/ukit-bridge.js` edits — eval→Bash mapping
  already correct.
- `.claude/settings.json` `ask` entries — intentional human gates.
- Lane-B files/rows (TASK-233..236 — peer-owned).

## 3. Approach

- **D1 — supersession recorded, not hidden.** C34 chose *template omits
  `approvalMode` so user global/runtime wins*. C35 reverses it: unattended
  is now an **explicit declared product mode**, so the template pins `yolo`
  — an end user who wants prompting overrides it at global/runtime level,
  but the shipped product behavior is "no prompts". The rewritten template
  comment must say this (and name the product source of truth
  `orchestration.permissionMode`), not just show the key. The audit row
  (FR-010) records the reversal and its rationale.
- **D2 — static pin, no render variable.** `permissionMode` is declared in
  the config template and mirrored literally into `templates/.omp/config.yml`
  — no `{{orchestration.permissionMode}}` indirection (only `unattended`
  exists; conditional maps land with `interactive`/`safe-auto` later). This
  keeps `buildVariables.js` untouched and the omp file self-describing.
- **D3 — safety posture is layered, unchanged in kind.** `bash.patterns`
  15-deny + trailing allow stays byte-identical; `tools.approval.*` overrides
  are honored in every mode so `deny` still blocks under `yolo`; the
  eval→Bash bridge mapping keeps eval inside the same deny chain.
  **Residual eval risk (recorded, accepted):** `eval: allow` is mandated;
  eval can spawn subprocesses whose payloads contain no literal dangerous
  text (`os.remove`, `shutil.rmtree`) and therefore bypass the text-level
  deny chain. Fallback per spec §6.3: document "dangerously autonomous,
  user-chosen" in the template comment + audit row + a roadmap note for an
  eval sandbox. Do NOT return to `eval: prompt` — under unattended a prompt
  dead-ends.
- **D4 — migration merges, doesn't clobber.** `.omp/config.yml` is
  `overwrite_with_backup`; backup is already free (`.bak`). The new part is
  `mergeOmpConfig` in diffPlan: rendered template wins the approval surface,
  user-owned content survives — `modelRoles` (file comment documents
  maintainer edits), extra top-level keys, extra `bash.patterns`. Legacy
  `prompt` values are stripped (`tools.approval.*` dropped; user
  `bash.patterns` prompt→deny — protective intent kept, unattended stall
  removed). Idempotent: a migrated file diffs `unchanged` next run.
  Unparseable existing file → plain overwrite + `parseError` report.
- **D5 — canonical path, hook layer.** `bash.patterns` cannot express
  realpath containment, so the safe-cleanup check lives where it already is:
  `block-dangerous.sh`. Name-allowlist hit now requires
  `realpath(target)` inside `realpath(projectRoot)`; escapes downgrade to
  generic verdict (defer), never allow. `realpath` absent → fail closed.
- **D6 — completion loop is guidance, not config.** The state machine ships
  as a RULE-marked section in `templates/instructions/core.md` (renders into
  CLAUDE.md/AGENTS.md/.omp instructions); doctor detects it via the section
  header — no new config keys beyond `permissionMode`.
- **D7 — doctor follows the existing pattern.** New `inspectUnattendedMode`
  core module returns check objects shaped like `projectChecks`; doctor.js
  prints a dedicated section and reuses the `blockingFailures`
  remediation-class logic (install-repairable/owner-action → exit 1;
  advisory → never).
- **D8 — TDD ownership.** Each task carries its own tests (no cross-task
  test handoff): TASK-009 owns the c34 rewrite + new c35 manifest file,
  TASK-010 owns merge tests, TASK-011 owns doctor tests, etc. Same-wave
  tasks share zero target files.

## 4. Test Plan (TDD)

| # | Type | Test | Expected |
|---|------|------|----------|
| 1 | regression | `templates/.omp/config.yml` parsed `tools.approvalMode === 'yolo'` (was: absent) | RED before, GREEN after |
| 2 | happy | both omp files carry all 10 `tools.approval.*: allow` | RED before |
| 3 | happy | `orchestration.permissionMode === 'unattended'` in template + repo config.json; invalid value → `validateRuntimeConfig` error; absent tolerated | RED before |
| 4 | edge | zero `prompt` anywhere: `tools.approvalMode`, `tools.approval.*`, `bash.patterns[*].approval` in both files; presets scan records `ask` but never `prompt` | GREEN after |
| 5 | regression | 15 deny patterns + trailing `*` allow byte-identical both files | PASS |
| 6 | happy | `mergeOmpConfig(legacy write/prompt file)` → new map, `strippedPromptApprovals` lists `eval`, `legacyApprovalMode === 'write'` | RED before |
| 7 | edge/idempotent | migrated output re-merged = identical; diffPlan returns `unchanged` on second pass | RED before |
| 8 | edge | merge preserves custom `modelRoles`, extra top-level key, extra `bash.patterns`; coerces user `prompt` pattern → `deny`; unparseable → rendered + `parseError` | RED before |
| 9 | happy | doctor fixture with correct config → all unattended checks pass; `eval: prompt` → policy + zero-prompt checks fail; invalid permissionMode → owner-action fail; doctor prints `Unattended-mode checks:` section | RED before |
| 10 | happy | `rm -rf dist` in project → allowed; `dist` symlink→outside → blocked/generic verdict; `realpath` missing → fail closed | RED before |
| 11 | happy | core.md has `## Unattended Completion Loop` + UNATTENDED-01..04 markers; rendered CLAUDE.md/AGENTS.md contain it | RED before |

Must-stay-green: `c33ApprovalSurface.test.js`, `ompHookBridge.test.js`,
`mappingFingerprint.test.js`, `ompContextLayer.test.js`,
`runtimeConfig*.test.js`, `blockDangerous.test.js` existing cases,
`doctorCommand.test.js` existing cases, `autoCompactWindow.test.js`.

## 5. Verification Commands

```bash
yarn test tests/manifest/c34ApprovalMode.test.js tests/manifest/c35UnattendedMap.test.js tests/manifest/c35CompletionLoop.test.js
yarn test tests/manifest/c33ApprovalSurface.test.js tests/hooks/ompHookBridge.test.js
yarn test tests/core/ompConfigMerge.test.js tests/core/unattendedDoctor.test.js tests/cli/doctorCommand.test.js tests/core/runtimeConfig.test.js
yarn test tests/hooks/blockDangerous.test.js tests/consistency/mappingFingerprint.test.js tests/consistency/ompContextLayer.test.js
yarn docs:render:check
# wave-boundary regression net per RULES.md:
yarn test
# release task additionally:
npm publish --dry-run && npm view @ngockhoale/ukit version
```

## 6. Acceptance

- `orchestration.permissionMode: "unattended"` in template + repo
  config.json; runtime validation accepts the 3 reserved values, rejects
  others, tolerates absence.
- Both omp config files: `approvalMode: yolo` + full 10-tool `allow` map +
  supersession comment citing verified omp version; zero `prompt`; deny set
  unchanged.
- `mergeOmpConfig` + diffPlan wiring: legacy configs migrate preserving
  modelRoles/user keys/user patterns, strip `prompt`, stay idempotent,
  back up via `.bak`, never clobber unparseable files.
- `ukit doctor` prints the unattended section with correct
  pass/fail/remediation classes.
- `## Unattended Completion Loop` shipped in core.md and rendered into
  repo CLAUDE.md/AGENTS.md.
- block-dangerous.sh: realpath containment on allowlisted `rm` targets,
  fail-closed without realpath.
- Audit row records the C34→C35 reversal, residual surfaces (incl. eval
  residual risk + roadmap note), deferred opencode `"ask"` flip; CHANGELOG
  + WORKLOG updated.
- Version bumped; `npm publish` done; `npm view` version == package.json.
- All listed tests green; full `yarn test` green at cycle end; Lane-B
  INDEX rows untouched.

## Plan Review Log

(pending — independent plan review runs after task creation per
RULES.md Phase 2 gate)

## Planner Report

PLANNER_MODEL: unic-smart — reported under the UNIC gateway alias per
`.omp/config.yml` modelRoles (stable provider-neutral name; hidden backend ID
not exposed to the agent). Authored by the main-session orchestrator lane
acting as handoff-planner.

### Round 1
- **Verdict: Approved** (independent plan review, spec+plan only; cheap repo verification of §1.1 claims — all confirmed).
- Completeness: FR-001..011 cover the feature end-to-end; task split maps 1:1 to FRs; waves disjoint (verified file ownership). Requirements are testable; §6 gives explicit invariants (enum validation, zero-prompt by construction, re-parse, idempotency).
- Consistency: live `.omp/config.yml` confirmed old shape (`approvalMode: write`, `eval: prompt`); template confirmed 15-deny + `*` allow and no `approvalMode` key; `overwrite_with_backup` `.bak` path exists in applyPlan.js:137; `resolveFileAction` (diffPlan.js:102) is the correct wiring point; `yaml` dep present; docContracts allowlist requires the VERIFIED-omp-version comment — FR-003(c) covers it; opencode `ask` catch-alls confirmed, correctly deferred.
- Non-blocking notes: (a) §7 step 6/§8 wording — appended preserved keys + comment markers are by-construction idempotent only because output is rebuilt from rendered text each pass; executor should encode that explicitly in the merge test. (b) `strippedPromptApprovals` for canonical keys hit by a legacy `prompt` value is implicit (dropped by "rendered wins") — executor should still record them in the report for observability. (c) `realpath -m` on macOS falls back to plain `realpath` — §10's fallback already mandates this; realpath absence must fail closed per spec. (d) Doctor check 2 treats absent `approvalMode` as fail — consistent with the whole-file `approvalMode === 'yolo'` test, no ambiguity for fresh installs.
- Scope/YAGNI: no scope creep; `interactive`/`safe-auto` correctly reserved-not-implemented; eval residual risk recorded not over-engineered; Lane-B untouched.
PLAN_REVIEW: Approved by claude-opus (independent plan review, C35 Round 1)
