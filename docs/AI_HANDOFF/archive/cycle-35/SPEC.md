# SPEC — C35: OMP Fully Autonomous / Unattended Mode

## 0. Problem

UKit's omp integration still ships an interactive-permission posture: omp can
prompt for tool approval (`approvalMode: write`, `eval: prompt` in old configs),
and agents can dead-end waiting on a human in what is now a user-mandated
**unattended** product mode. The user requires a first-class
`orchestration.permissionMode` product knob whose `unattended` value renders a
fully autonomous omp surface — `approvalMode: yolo`, every
`tools.approval.<tool>` = `allow`, zero `prompt` policies anywhere — gated only
by the bash deny set, the hook-bridge deny chain, and the sensitive-data /
protect-files guards. This **supersedes the C34 TASK-006 decision** to omit
`approvalMode` from the template: unattended is now an *explicit declared
product mode*, not a residual default, so the template pins `yolo`.

## 1. Verified evidence (planner code reads, 2026-09-20)

### 1.1 Current file state

- `templates/.omp/config.yml:17-33` — `tools` block has NO `approvalMode` key
  (C34 decision); `tools.approval.{bash,eval}: allow` present.
- `.omp/config.yml:17-20` — **live repo file still carries the OLD shape**:
  `approvalMode: write`, `eval: prompt`. C34's worktree edit was never copied
  back to the main checkout (`.omp/` is gitignored; TASK-006 report flagged
  manual copy-back). This cycle's migration path covers it either way.
- `templates/ukit/storage/config.json:92` — `orchestration` block exists;
  `permissionMode` goes inside it.
- `.ukit/storage/config.json` — repo-local runtime config; same `orchestration`
  block (line ~92), gitignored, gets `permissionMode: "unattended"`.
- `manifests/platform.full.yaml:55-68` — `runtime-config` item:
  `ukit/storage/config.json` → `.ukit/storage/config.json`,
  `mergeStrategy: overwrite_with_backup`, variable `ukit.version`. Template
  edit auto-ships to installs.
- `templates/.omp/hooks/pre/ukit-bridge.js:71-74` — `TOOL_NAME_MAP` maps
  `eval`/`bash`/`shell` → `Bash`; eval payloads therefore run the full Bash
  deny chain (`block-dangerous.sh` et al.).
- `templates/.claude/hooks/block-dangerous.sh:125-140` — `DANGEROUS_PATTERNS`
  is a TEXT scan of the command payload (13 patterns); an eval payload
  containing `rm -rf /` text is caught, but `os.remove`/`shutil.rmtree`-style
  deletions with no literal dangerous text are NOT — recorded residual risk.
- `block-dangerous.sh:180-250` — safe-cleanup allowlist is **name-based**
  (`dist|build|coverage|.next|.nuxt|.turbo|tmp|temp|.cache|node_modules`);
  no canonical-path containment — a `dist` symlink pointing outside the
  project root currently allowlists. Spec §3 requires the realpath check.
- `src/core/diffPlan.js:102-133` — `resolveFileAction` is where existing vs
  rendered content is compared; the `.omp/config.yml` merge migration hooks
  in here (existing content is already read at line 179-183).
- `src/core/applyPlan.js:137-156` — `overwrite_with_backup` already writes a
  timestamped `.bak` before overwrite → the "back up" half of migration is
  free; the merge produces the preserved-sections half.
- `src/core/runtimeConfig.js` — `buildDefaultRuntimeConfig` (line ~62) has the
  `orchestration` object; `validateRuntimeConfig` (line ~294) validates
  `orchestration` is an object — add `permissionMode` enum validation.
- `src/cli/commands/doctor.js` — check arrays `checks`/`projectChecks` +
  print loop; new unattended section follows `projectChecks` pattern.
- `templates/instructions/core.md` — 165 lines, sections marked with
  `<!-- RULE: XXX-NN -->` comments; renders into CLAUDE.md/AGENTS.md via
  `yarn docs:render` (`src/render/instructionRenderer.js:176` `core:` entry).
- `src/core/docContracts.js:60-61` — `templates/.omp/config.yml` is on the
  stale-version allowlist *because* it carries a "verified against omp vX.Y.Z"
  comment; the rewritten `tools` comment must keep such a citation.
- `templates/adapter-presets/opencode/opencode.template.json` —
  `agent.build.permission.bash."*": "ask"` catch-all + `agent.plan` `ask`
  entries; uses `ask` vocabulary (not `prompt`); audit-only this cycle (see
  §4 out of scope — the flip needs a deny-set expansion decision, the same
  P0 deferral recorded in C34).
- Tests are vitest (`yarn test` = `vitest run`);
  `yarn test:release-core` = full suite minus packageArtifact.
- `.cache/index/tests-map.json` — effectively empty for `src/` targets
  (4 items, none relevant) → per RULES.md test-selection step 3, src-touching
  tasks carry the `yarn test:release-core` fallback only when their narrowed
  selection is empty; every task below names explicit test files instead.

### 1.2 Design decisions inherited

- omp precedence: defaults < global < project < runtime — the project-level
  `.omp/config.yml` wins, which is exactly why pinning `yolo` + full `allow`
  map there produces unattended behavior regardless of the user's global
  settings. `unattended` is a product decision: the project config is the
  delivery vehicle.
- `tools.approval.*` overrides are honored in EVERY approvalMode (verified C34
  against the installed binary) — `deny` entries and `bash.patterns` keeps
  working under `yolo`.
- `permissionMode` is declared statically (`"unattended"` in the shipped
  template), NOT a `{{var}}` — the approval surface in
  `templates/.omp/config.yml` is pinned literally. Conditional rendering for
  `interactive`/`safe-auto` is reserved for later cycles (only `unattended` is
  required now).

## 2. Requirements

- **FR-001 — product key.** `templates/ukit/storage/config.json` AND
  `.ukit/storage/config.json`: add `orchestration.permissionMode: "unattended"`
  (sibling of `enabled`/`orchestratorModel`). Add matching
  `_help.orchestration.permissionMode` entry (Vietnamese help convention).
- **FR-002 — runtime validation + default.** `src/core/runtimeConfig.js`:
  add `permissionMode: 'unattended'` to the `orchestration` object in
  `buildDefaultRuntimeConfig`; add
  `const VALID_PERMISSION_MODES = new Set(['interactive', 'safe-auto', 'unattended'])`
  and validation in `validateRuntimeConfig`: when `orchestration.permissionMode`
  is present it MUST be in the set (absent = tolerated for pre-C35 configs).
- **FR-003 — omp approval map.** `templates/.omp/config.yml` AND
  `.omp/config.yml` `tools` block becomes exactly:

  ```yaml
  tools:
    approvalMode: yolo
    approval:
      bash: allow
      eval: allow
      task: allow
      read: allow
      grep: allow
      write: allow
      edit: allow
      lsp: allow
      browser: allow
      computer: allow
  ```

  preceded by a comment that (a) names `orchestration.permissionMode:
  unattended` as the product source of truth, (b) records that this SUPERSEDES
  the C34 omission decision, (c) retains a `VERIFIED against omp v<ver>`
  citation (docContracts allowlist justification), (d) states the deny set +
  bridge chain still gate dangerous ops under yolo.
- **FR-004 — zero prompt sweep.** No `prompt` value anywhere in either omp
  config file: `tools.approvalMode`, every `tools.approval.*`, every
  `bash.patterns[*].approval` ∈ {allow, deny}. The 15-pattern deny list +
  trailing `*` allow stay byte-identical.
- **FR-005 — manifest tests.** Rewrite `tests/manifest/c34ApprovalMode.test.js`
  (reversed expectation: template HAS `approvalMode: yolo`; keep the
  comment-token check now asserting the superseded-decision comment) and add
  `tests/manifest/c35UnattendedMap.test.js` (full 10-tool approval map in both
  files; `orchestration.permissionMode === 'unattended'` in template config +
  repo config; zero-prompt sweep incl. `templates/adapter-presets/**` scan
  asserting no literal `prompt` approval value — `ask` recorded, not failed).
- **FR-006 — merge migration.** New `src/core/ompConfigMerge.js` exporting
  `mergeOmpConfig(existingText, renderedText) → { text, report }` (§7) wired
  into `src/core/diffPlan.js` for `targetPath` ending `.omp/config.yml`, plus
  a report line emitted from the install path. Idempotent; backs up via
  existing `overwrite_with_backup` `.bak` flow.
- **FR-007 — doctor checks.** New `src/core/unattendedDoctor.js` exporting
  `async function inspectUnattendedMode({ projectRoot })` returning
  `{ checks: [...], summary }`; `src/cli/commands/doctor.js` prints an
  `[UKit] Unattended-mode checks:` section (§8).
- **FR-008 — completion loop.** `templates/instructions/core.md` gains a
  `## Unattended Completion Loop` section (RULE markers `UNATTENDED-NN`),
  then `yarn docs:render` regenerates repo `CLAUDE.md`/`AGENTS.md` (§9).
- **FR-009 — canonical-path safe cleanup.** `templates/.claude/hooks/
  block-dangerous.sh`: before the name-based allowlist accepts a target,
  resolve `realpath` and require containment inside `realpath(projectRoot)`
  (§10).
- **FR-010 — audit + docs.** `docs/AI_REPORT/AI_FREEZE_AUDIT.md` C35 row
  (superseded decision, residual surfaces, eval residual risk, roadmap eval
  sandbox note); `CHANGELOG.md` + `docs/WORKLOG.md` entries.
- **FR-011 — release.** Version bump + `npm publish` per the repo Release
  Policy (CLAUDE.md top section): `npm publish --dry-run` then real publish;
  `npm view @ngockhoale/ukit version` must equal `package.json`.

## 3. Constraints

- 15 `bash.patterns` deny entries + trailing `*` allow: byte-identical.
- `modelRoles`, `memory.backend: off`, `compaction.thresholdTokens` blocks in
  the omp config: values governed by template/merge rules — no semantic change.
- NO `eval: prompt` or any `prompt` policy may return — under unattended there
  is no human; a prompt dead-ends.
- Do NOT touch Lane-B INDEX rows / task files (TASK-233..236).
- Do NOT touch `templates/.omp/hooks/pre/ukit-bridge.js` (eval→Bash mapping
  already verified); only verify in tests.
- Do NOT flip opencode `bash."*": "ask"` or `agent.plan` `ask` — deferred
  decision, audit row only.
- Migration must never write when parse of existing file fails (unparseable →
  fall back to plain `overwrite_with_backup` of the rendered template, report
  `parseError`).
- `autoCompactWindow < hardCapTokens` invariant untouched; no new `{{vars}}`.
- Preserve UTF-8/no-BOM + LF in edited files (Safe Patch Protocol).

## 4. Out of scope

- opencode `"ask"` catch-alls flip (needs deny-set expansion P0 decision —
  same deferral as C34, re-recorded in the audit).
- Conditional rendering of the approval map for `interactive`/`safe-auto`
  modes (values are reserved; only `unattended` is implemented).
- Eval sandboxing (subprocess isolation beyond text-level deny chain) —
  roadmap note only.
- `.claude/settings.json` `ask` entries (`gh pr/comment` human gates —
  intentional) and `defaultMode: bypassPermissions`.
- Claude/Codex approval surfaces — verified non-prompting in C33/C34.
- `.ukit/storage/config.json` user-edit preservation semantics
  (`overwrite_with_backup` clobbers edits today — pre-existing behavior,
  unchanged this cycle).
- `{{compact.autoCompactWindow}}` literal in live `.omp/config.yml` —
  still unrendered pre-existing wrinkle; C34 audit noted it. The C35 merge
  keeps the rendered template's compaction block; audit notes resolution
  only if observed.

## 5. Data shapes

### 5.1 `orchestration.permissionMode` (source of truth)

```jsonc
// .ukit/storage/config.json + templates/ukit/storage/config.json
"orchestration": {
  "enabled": true,
  "orchestratorModel": "claude-sonnet-5",
  "advisorEnabled": true,
  "permissionMode": "unattended",   // NEW — reserved: interactive | safe-auto | unattended
  ...
}
```

### 5.2 `mergeOmpConfig` report object

```js
{
  text: '<merged yaml text>',
  report: {
    migrated: boolean,              // any change applied vs plain rendered
    legacyApprovalMode: string|null,// value seen in existing ('write'|'always-ask'|'yolo'|null)
    strippedPromptApprovals: string[],  // tools.approval keys dropped for 'prompt'
    coercedPromptPatterns: string[],    // bash.patterns match strings prompt→deny
    preservedModelRoles: boolean,
    preservedTopLevelKeys: string[],    // user keys absent from template
    preservedPatterns: string[],        // user bash.patterns not in template
    parseError: string|null,            // set when existing YAML unparseable
  }
}
```

### 5.3 `inspectUnattendedMode` return

```js
{
  checks: [
    { label, passed, applicable, failed, remediationClass, remedy, detail? }
    // remediationClass ∈ install-repairable | owner-action | advisory
  ],
  summary: { permissionMode, effectiveApprovalMode, promptPolicyCount, guardState }
}
```

## 6. Validation rules

- `permissionMode` present → `∈ {'interactive','safe-auto','unattended'}`;
  absent → no error (pre-C35 configs), doctor reports `unattended (default)`.
- omp YAML `tools.approvalMode` must equal `yolo` when
  `permissionMode === 'unattended'`.
- Every `tools.approval.*` and `bash.patterns[*].approval` ∈ {allow, deny} —
  `prompt` is invalid output of the merge by construction.
- `mergeOmpConfig` output MUST re-parse as YAML; if the existing file fails
  `yaml.parse`, report `parseError` and return rendered text unchanged.
- Idempotency: `mergeOmpConfig(mergeOmpConfig(x, r).text, r).text ===
  mergeOmpConfig(x, r).text` and a migrated file diffs `unchanged` on the
  next `diffInstallPlan`.

## 7. Migration behavior (FR-006 detail)

`mergeOmpConfig(existingText, renderedText)` — semantic merge, comment-safe:

1. Parse both with `yaml`. Existing parse failure → `{text: renderedText,
   report: {parseError}}` (plain overwrite, still backed up by applyPlan).
2. `tools` block: rendered wins verbatim, EXCEPT user-defined
   `tools.approval.<k>` keys absent from the canonical 10-key map are
   preserved only when their value ∈ {allow, deny}; `prompt` values are
   dropped and recorded in `strippedPromptApprovals`.
3. `modelRoles`: the file comment explicitly documents maintainer edits for
   non-UNIC providers → preserve the existing `modelRoles` block (block
   splice: replace the rendered `modelRoles:`..next-top-level-key text span
   with the existing span). `preservedModelRoles: true`.
4. `bash.patterns`: rendered list + existing-only entries appended before
   the trailing `- match: "*"` allow (dedupe by `match`); existing entries
   with `approval: prompt` are re-emitted as `deny` (protective intent kept,
   stall removed under unattended) and recorded in `coercedPromptPatterns`.
5. `memory`, `compaction`: rendered wins (UKit-owned, derived values).
6. Any other existing top-level key absent from rendered → appended under a
   `# Preserved by UKit unattended migration (C35):` comment via
   `yaml.stringify` fragment. Recorded in `preservedTopLevelKeys`.
7. `legacyApprovalMode` = existing `tools.approvalMode` ?? null.
8. Result `text` = rendered template text with the §3/§4/§6 splices applied
   (comments in the rendered template survive; spliced user regions are
   marked). MUST re-parse cleanly.
9. `diffPlan.resolveFileAction`: for `targetPath` ending `.omp/config.yml`
   with string existing+rendered content → `merged = mergeOmpConfig(...)`;
   `action = merged.text === existingContent ? 'unchanged' : 'update'`;
   `entry.renderedContent = merged.text`; attach `entry.migrationReport`.
   `runInstallPipeline`/`applyDiffResults` prints
   `[UKit] .omp/config.yml: migrated approval surface (prompt→removed: N, preserved: modelRoles+N keys+N patterns)` when `migrated`.

## 8. Doctor checks (FR-007 detail)

`inspectUnattendedMode({ projectRoot })`:

| # | Label | Logic | Fail class |
|---|-------|-------|------------|
| 1 | `permissionMode` declared | read `.ukit/storage/config.json` `orchestration.permissionMode`; absent → pass with `detail: 'unattended (default)'`; invalid value → fail | owner-action |
| 2 | effective approvalMode is `yolo` | try `omp config get tools.approvalMode` (`child_process.execFile('omp', ...)`, 5s timeout); on ENOENT/timeout parse `.omp/config.yml` `tools.approvalMode`; `write`/`always-ask`/`prompt` → fail | install-repairable |
| 3 | eval/bash policy `allow` | parsed `.omp/config.yml` `tools.approval.{eval,bash}` === `allow` | install-repairable |
| 4 | zero `prompt` policies | count `prompt` values across `tools.approval.*` + `bash.patterns[*].approval` + `tools.approvalMode` | install-repairable |
| 5 | project override active | `.omp/config.yml` exists → pass (it IS the override); absent → `applicable: false` | advisory |
| 6 | completion loop guidance installed | grep `CLAUDE.md` or `AGENTS.md` for `## Unattended Completion Loop` header | install-repairable |
| 7 | safety guard enabled | `templates→installed` `.omp/hooks/pre/ukit-bridge.js` exists AND `.omp/config.yml` carries all 15 deny patterns; missing bridge → `degraded` fail | advisory |

Warnings (write/always-ask/prompt>0) also print a remedy line. The section
prints `[UKit] Unattended-mode checks:` after `Project rules checks:` and
feeds `failedProjectChecks`-style blocking only for `install-repairable` /
`owner-action` failures (same `blockingFailures` logic — reuse the shape,
keep exit-code semantics: repairable/owner-action → exitCode 1, advisory →
never).

## 9. Completion loop guidance (FR-008 detail)

New section in `templates/instructions/core.md` after `## Adaptive Autonomy`
(before `## 3-Tier Model Routing`):

```
## Unattended Completion Loop
<!-- RULE: UNATTENDED-01 -->
- Under `orchestration.permissionMode: unattended` there is no human in the
  loop — the loop is UNDERSTAND → PLAN → IMPLEMENT → VERIFY → FIX → REVERIFY
  → COMPLETE. A turn ends only on COMPLETE evidence, a real external blocker,
  or a deny decision.
<!-- RULE: UNATTENDED-02 -->
- `maxAttemptsPerFailure: 5` per failing verification, `maxRecoveryStrategies:
  3` distinct fix strategies before reassessing — retry the same edit, fix the
  cause differently, then reduce scope/approach; do not loop one strategy.
<!-- RULE: UNATTENDED-03 -->
- BLOCKED only on true external blockers: missing credentials, dead service,
  unreachable network/API. Test failures, lint errors, review findings, and
  ambiguity are NOT blockers — they feed FIX.
<!-- RULE: UNATTENDED-04 -->
- A deny (hook/gate/permission) never becomes a question: pick the next safer
  alternative that satisfies the intent and record the substitution. Never
  emit "do you want me to…" — decide and proceed.
```

Rendered to repo `CLAUDE.md`/`AGENTS.md` via `yarn docs:render` (renderer is
deterministic; diff should show only the new section + stable regen).

## 10. Canonical-path safe cleanup (FR-009 detail)

In `block-dangerous.sh`'s `rm` segment loop, after `SAFE_ONE_TARGET_REGEX`
matches a target and before counting it safe: resolve canonical path —
`realpath -m -- "$target" 2>/dev/null` (fallback `realpath`); require the
resolved path to be inside `realpath -m "${CLAUDE_PROJECT_DIR:-$PWD}"`.
Symlinked/parent-escaping allowlist names (`dist` → `/outside`) downgrade
the segment to the generic verdict (defer → deny on direct host / ask→block
via omp bridge) — never silently allow. Guard against `realpath` absence:
if the command is unavailable, treat the target as unresolved-generic (fail
closed, not open). Keep the existing name-allowlist for the common case;
this adds the containment check, it does not replace the allowlist.

## 11. Test expectations (all vitest, `yarn test`)

- `tests/manifest/c34ApprovalMode.test.js` (rewritten): template parsed
  `tools.approvalMode === 'yolo'`; raw text still contains `approvalMode`
  token inside the supersession comment; live file `yolo`; no `prompt`
  sweep; 15-deny preservation.
- `tests/manifest/c35UnattendedMap.test.js` (new): 10-key approval map in
  template + live; `orchestration.permissionMode === 'unattended'` in
  `templates/ukit/storage/config.json` + `.ukit/storage/config.json`; zero
  `prompt` across both omp files; adapter-presets scan → no `prompt` value
  in any `*.template.json` permission surfaces (record `ask` count as info,
  not failure).
- `tests/core/ompConfigMerge.test.js` (new): legacy write/prompt → new map;
  idempotent; modelRoles preserved; extra top-level keys + patterns
  preserved; `prompt` approval dropped / pattern coerced; unparseable →
  rendered + parseError.
- `tests/core/unattendedDoctor.test.js` (new): fixture project with correct
  config → all pass; `eval: prompt` → check 3/4 fail; missing config →
  applicable flags; invalid permissionMode → owner-action fail.
- `tests/cli/doctorCommand.test.js` (extend): doctor output includes the
  `Unattended-mode checks:` section line.
- `tests/core/runtimeConfig.test.js` (extend): `permissionMode` invalid →
  validation error; valid values pass; absent tolerated.
- `tests/manifest/c35CompletionLoop.test.js` (new): core.md contains the
  `## Unattended Completion Loop` section + all four RULE markers; rendered
  `CLAUDE.md`/`AGENTS.md` contain it (post `docs:render`).
- `tests/hooks/blockDangerous.test.js` (extend): `rm -rf dist` inside
  project → allowed; `dist` symlink → outside → blocked; `rm -rf ./dist`
  unchanged; realpath-missing fallback fails closed.
- `tests/manifest/c33ApprovalSurface.test.js` must stay green (add the new
  approval keys only if it asserts an exact key set — else untouched).
- Wave-boundary + cycle-end: full `yarn test` per RULES.md regression net.

## 12. Task split

- **TASK-008** (M): FR-001 + FR-002 — permissionMode source of truth +
  runtime validation (+ `tests/core/runtimeConfig.test.js` cases).
- **TASK-009** (M): FR-003 + FR-004 + FR-005 — omp config files + manifest
  tests (c34 rewrite + c35 new file; keep c33 green).
- **TASK-010** (L): FR-006 — `ompConfigMerge.js` + diffPlan wiring +
  install report + `tests/core/ompConfigMerge.test.js`.
- **TASK-011** (M): FR-007 — `unattendedDoctor.js` + doctor.js section +
  `tests/core/unattendedDoctor.test.js` + `tests/cli/doctorCommand.test.js`.
- **TASK-012** (S): FR-008 — core.md completion loop + `docs:render` +
  `tests/manifest/c35CompletionLoop.test.js`.
- **TASK-013** (M): FR-009 — block-dangerous.sh canonical check +
  `tests/hooks/blockDangerous.test.js` cases (+ verify bridge eval→Bash
  coverage stays intact — no bridge edit).
- **TASK-014** (S): FR-010 — audit row + CHANGELOG + WORKLOG.
- **TASK-015** (S): FR-011 — version bump + publish.

Waves: W1 = 008, 009, 012, 013 (disjoint files) · W2 = 010 (dep 009), 011
(dep 009) · W3 = 014 (dep all) · W4 = 015 (dep all incl. review).
