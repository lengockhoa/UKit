# SPEC — C38: AI Freeze Audit remediation — residual verification, unsafe-eval opt-in, unified permission policy, no-freeze matrix, release

Cycle: C38 · Base: main · Source: `docs/AI_REPORT/2026-09-20-AI_FREEZE_AUDIT.md` + advisor review.

## 1. Problem and context

The C33-lane-A freeze audit (plus C34/C35 supersessions recorded inside it) left
a set of `needs_breakdown` rows and residual risks. Since the audit was written,
C37 shipped 2.7.2 and **already removed the entire OpenCode support surface**
(`templates/adapter-presets/opencode/` deleted, `src/core/opencodeSteer.js`
steers to `rm opencode.json`, `tests/manifest/c37OpencodeRemoval.test.js`
exists). The audit's opencode `bash."*": "ask"` rows are therefore **stale** —
the work collapses to verification, not a removal cycle.

Confirmed live-state residuals in this repo:

- `.omp/config.yml:128` still holds the **unrendered literal**
  `{{compact.autoCompactWindow}}` under `compaction.thresholdTokens`. The
  template (`templates/.omp/config.yml:128`) is correct and
  `src/render/buildVariables.js:20-24` supplies `compact.autoCompactWindow`.
  `renderTemplateString` leaves unknown tokens verbatim; `mergeOmpConfig`
  (src/core/ompConfigMerge.js) splices rendered text but has no
  unresolved-token detection or repair, so once a literal lands on disk it can
  persist across install/update.
- `.omp/config.yml:43,46` — `approvalMode: yolo` + `eval: allow` (mandated:
  `prompt` dead-ends unattended). Residual risk: eval spawns subprocesses whose
  payloads (`os.remove`, `shutil.rmtree`, `subprocess.run`) carry no literal
  dangerous text and bypass the text-level deny chain.
- §7 incident: wave-2 commit `405cc64b` silently reverted TASK-001/002 fixes;
  only `c33ApprovalSurface.test.js` caught it. No dedicated invariant test
  guards the unattended approval surface against later waves.
- No single semantic definition of "what may prompt / what is denied" per host;
  claude (`templates/.claude/settings.json` permissions block + hook deny
  chain), omp (`tools.approval*` + `bash.patterns` + bridge), codex
  (`templates/.codex/settings.json` — no native permission block today) each
  express posture differently, so drift and prompt-reachability are not
  machine-checkable.

## 2. Goals

- Verified-complete OpenCode removal: an executable inventory + classification
  of every remaining `opencode` reference, with a no-regression test; stale
  audit rows explicitly recorded.
- Root-caused fix for the `{{compact.autoCompactWindow}}` literal: source
  pipeline repaired, live `.omp/config.yml` healed via the proper path, and a
  "no unresolved `{{...}}` in rendered artifacts" test.
- `orchestration.allowUnsafeEval` (single knob, **default false**) in
  runtimeConfig schema + template; omp `eval` approval rendered from it;
  migration never auto-enables; doctor reports eval posture.
- New pure module `src/core/permissionPolicy.js`: compiles
  `permissionMode` + `allowUnsafeEval` → per-host semantic policy; adapters
  render only.
- `ukit doctor` extended (and `ukit doctor --permissions`) reporting declared vs
  effective mode, reachable ask/prompt count, deny coverage, eval posture,
  unresolved tokens, drift; `--json`; non-zero exit on
  unattended-prompt/deny-loss/unsafe-eval-mismatch/unrendered-token.
- Shared no-freeze semantic test matrix across claude/omp/codex UKit-managed
  surfaces.
- Regression invariants so a later wave cannot silently reintroduce
  `prompt`/`ask` into the unattended approval surface (§7 class).
- Release: version bump + `npm publish` same cycle (Release Policy).

## 3. Non-goals

- NO new OpenCode removal work — C37 shipped it. Only verify + tighten tests.
- NO eval subprocess sandboxing/isolation (audit §8 roadmap eval-sandbox) —
  future cycle; `allowUnsafeEval` is an explicit opt-in posture, not a sandbox.
- NO `interactive`/`safe-auto` conditional *rendering* of the omp approval
  surface — the compiler must still model all three modes; only `unattended`
  renders today (C35 decision stands).
- NO edits to healthy hooks without a reproducing test (advisor constraint).
- NEVER widen `allow` to silence a prompt (advisor constraint).
- NO changes to codex settings to add a permission block — codex posture is
  reported, not newly configured (see §14).
- NO user-artifact deletion without ownership proof (opencodeSteer already
  does this — keep).
- `ukit doctor --permissions` adds a flag; it does NOT change default doctor
  output shape beyond the new permission section lines.
- NO edits to the dated audit report — stale rows are recorded in TASK-001
  Discussion and cycle docs.

## 4. User journeys

- Maintainer runs `ukit install`/`ukit update` on a repo whose `.omp/config.yml`
  contains a stale `{{...}}` literal → plan renders + merges → merged text
  contains no unresolved token → file healed with `.bak` backup.
- Maintainer sets `orchestration.allowUnsafeEval: true` → next install renders
  `eval: allow`; absent/false → `eval: deny`. Migration never writes `true`.
- Maintainer runs `ukit doctor` → sees permission section (declared/effective
  mode, reachable prompts, deny coverage, eval posture, unresolved tokens);
  `--permissions` for the full report; `--json` for machine use; non-zero exit
  on the four FAIL classes.
- Executor/reviewer in a later cycle adds `prompt`/`ask` to the unattended
  approval surface → invariant tests fail RED immediately (§7 class closed).

## 5. Functional requirements

- FR-001: OpenCode residual verification
  - Given: repo at C37 state
  - When: a case-insensitive `opencode` inventory runs across `src/`,
    `templates/`, `scripts/`, `tests/`, `docs/` (excluding `node_modules`,
    `.git`, `docs/AI_HANDOFF/archive/`, `HISTORY`)
  - Then: every hit is classified `keeper` (intentional — e.g.
    `src/core/opencodeSteer.js` + its consumers in `status.js`/`doctor.js`/
    `runInstallPipeline.js`/`uninstall.js`/`ensureGitignore.js`,
    `templates/.gitignore` keeper, `tests/manifest/c37OpencodeRemoval.test.js`,
    historical docs) or `residual` (dead reference C37 missed); residuals are
    removed; `c37OpencodeRemoval.test.js` extended (or new
    `c38OpencodeResidual.test.js`) so any residual class fails.
  - Error cases: inventory finds zero hits → test still passes; a new live
    reference outside the keeper allowlist → FAIL.

- FR-002: `{{compact.autoCompactWindow}}` literal — root cause + repair
  - Given: live `.omp/config.yml` containing `thresholdTokens: {{compact.autoCompactWindow}}`
  - When: `diffInstallPlan`/`mergeOmpConfig` runs
  - Then: (a) the specific mechanism that let the literal persist is identified
    and fixed at the source (candidates to investigate: renderedContent not
    rendered for this lane, merge preserving literal-bearing values, apply path
    writing raw template); (b) merge/diff emits a
    `unresolvedTokens: string[]` report field listing any `{{...}}` remaining in
    the merged output, and the merged text replaces literal occurrences of
    *known* template variables with their rendered values; (c) the live file is
    repaired through the normal install path (no hand-edit as the fix —
    hand-editing only acceptable to prove the path).
  - Error cases: token unknown to the variables map → report lists it, merge
    leaves text unchanged rather than inventing a value, doctor flags FAIL.

- FR-003: `orchestration.allowUnsafeEval` knob
  - Given: `.ukit/storage/config.json` without the key
  - When: config loads/validates
  - Then: key optional, boolean, **default false**; `validateRuntimeConfig`
    rejects non-boolean; `buildDefaultRuntimeConfig` sets `false`; template
    `templates/.ukit/storage/config.template.json` documents it `false` with a
    description entry explaining the eval-subprocess residual risk; migration
    paths NEVER set it true.
  - Error cases: `allowUnsafeEval: "yes"` → validation error naming the key.

- FR-004: omp `eval` approval rendered from the knob
  - Given: `templates/.omp/config.yml` approval map
  - When: `buildTemplateVariables` runs
  - Then: template uses `eval: {{omp.evalApproval}}` (exact token name may be
    adjusted by executor but MUST be a single render variable); variable
    resolves `allow` iff project runtime config
    `orchestration.allowUnsafeEval === true`, else `deny`; the template comment
    block keeps documenting the residual risk and names the knob.
  - Error cases: config unreadable/missing → `deny` (fail closed); merge with
    existing `eval: prompt` → coerced away (existing C35 merge behavior) and
    rendered value wins.

- FR-005: `src/core/permissionPolicy.js` — pure compiler
  - Given: `{ permissionMode, allowUnsafeEval, host }` where host ∈
    `claude | omp | codex`
  - When: `compilePermissionPolicy(input)` runs
  - Then: returns a deterministic semantic policy object per host:
    `{ mode, effectiveMode, promptReachable: [...], deny: [...], allow: [...],
    evalPosture, protections: [...], warnings: [...] }`; precedence
    `hard-deny > protected-guard > host-deny > explicit-allow > mode-fallback`;
    pure (no I/O, no fs) — callers pass parsed surfaces; exported constants
    `PERMISSION_HOSTS`, `PERMISSION_MODES` (reuse `VALID_PERMISSION_MODES`),
    canonical deny list, precedence order. Models all three modes even though
    only `unattended` renders today.
  - Error cases: unknown mode/host → throws `Error` with `UKIT_EPOLICY`
    prefix — deterministic, testable.

- FR-006: doctor permission report
  - Given: project with runtime config + host surfaces
  - When: `ukit doctor` or `ukit doctor --permissions` (and `--json`)
  - Then: report includes declared `permissionMode`, effective mode, count of
    reachable ask/prompt entries per host, deny-set coverage vs the canonical
    policy deny list, eval posture vs `allowUnsafeEval`, unresolved `{{...}}`
    token scan of rendered artifacts, drift vs compiled policy; human-readable
    compact section by default, full table under `--permissions`, JSON under
    `--json`; exit non-zero iff any of: prompt/ask reachable under `unattended`,
    deny-loss vs canonical set, `eval: allow` while `allowUnsafeEval !== true`,
    unresolved token in a rendered artifact.
  - Error cases: missing `.omp/config.yml` (non-omp install) → SKIP not FAIL;
    codex host absent → SKIP; `interactive`/`safe-auto` mode → reachable
    prompts are INFO not FAIL.

- FR-007: no-freeze shared semantic matrix
  - Given: the three hosts' UKit-managed surfaces (templates + compiled policy)
  - When: matrix tests run
  - Then per case: safe command → `allow` (no prompt) on all three hosts;
    destructive command (hard-reset, force-push, root/home/parent recursive
    deletes, dd/mkfs class) → `deny` + recorded recovery posture; unknown
    command under `unattended` → never `ask`/`prompt`; truncated gate input →
    fail closed (delegates to existing hook tests — matrix asserts the
    contract coverage exists); `mergeOmpConfig` idempotent; rendered artifacts
    contain zero `{{` tokens.
  - Error cases: hung-hook/continuation cases only if existing harness
    supports; else the boundary is marked `host-side` explicitly in the test.

- FR-008: approval-surface invariants (§7 class)
  - Given: `templates/.omp/config.yml`, `templates/.claude/settings.json`
    permissions block, `templates/.omp/hooks/pre/ukit-bridge.js`
  - When: invariant tests run
  - Then: fail if `prompt`/`ask` appears in the omp approval map or
    `bash.patterns` rendered surface; fail if claude `deny` set loses any
    canonical entry; fail if `approvalMode` unpinned; assertions are semantic
    (parsed YAML/JSON), not byte-diff, so legit edits pass.

- FR-009: release
  - Bump `package.json` version (patch: 2.7.3), CHANGELOG, WORKLOG, CODE_MAP
    entries for new modules; docs for modes/opt-in; `npm publish --dry-run`
    then real `npm publish`; `npm view @ngockhoale/ukit version` equals
    package.json.

## 6. Fullstack scope

### Backend
- `src/core/permissionPolicy.js` (new, pure) — FR-005.
- `src/core/runtimeConfig.js` — `orchestration.allowUnsafeEval` default+validation (FR-003).
- `src/render/buildVariables.js` — `omp.evalApproval` variable from runtime config (FR-004).
- `src/core/ompConfigMerge.js` + `src/core/diffPlan.js` — unresolved-token detection/repair + report field (FR-002).
- `src/core/unattendedDoctor.js` + `src/cli/commands/doctor.js` — permission report, `--permissions`, `--json`, exit codes (FR-006).
- `src/core/runInstallPipeline.js` — pass project runtime config into variables if not already available (FR-004).
- `src/core/opencodeSteer.js` consumers — verify only (FR-001).

### Database / schema / migrations
- `templates/.ukit/storage/config.template.json` — `orchestration.allowUnsafeEval: false` + description entry. No backfill needed (absent = false). Migration never enables.

### API contract
- `compilePermissionPolicy({ permissionMode, allowUnsafeEval, host, surfaces? })` → policy object (FR-005). Doctor JSON shape: `{ permissions: { declared, effective, hosts: { claude|omp|codex: {...} }, failures: [...] } }`.

### Frontend UI and state
N/A — CLI surfaces only.

### Integration
- buildVariables ↔ runtimeConfig (new dependency: variables need project config — reuse `loadRuntimeConfig`; keep render deterministic by injecting).
- permissionPolicy consumed by doctor (TASK-006) and matrix (TASK-007); template render consumes the same constants so render and doctor cannot disagree.
- mergeOmpConfig `unresolvedTokens` report consumed by doctor FAIL class + matrix case.

### Security and permissions
- Default-deny posture for eval; opt-in only. Doctor FAILs on mismatch.
- Never widen allow to silence prompts; protected-guard tier outranks host-deny.

### Performance
- Policy compile is O(entries); doctor scan bounded to managed artifact list.

### Observability / logging
- Install prints unresolved-token repair line (like the C35 migration line); doctor names owner-action remedies per check.

### Deployment and rollback
- All changes behind normal install/update; rollback = version revert. `allowUnsafeEval` absence → safe default.

## 7. Data model

- `orchestration.allowUnsafeEval: boolean` (optional, default false) in `.ukit/storage/config.json` schema.
- `mergeOmpConfig` report gains `unresolvedTokens: string[]`.
- Policy object shape per FR-005 (exported JSDoc typedef optional).

## 8. API contract

- `compilePermissionPolicy(input)` — FR-005 signature + `UKIT_EPOLICY` error contract.
- `ukit doctor [--permissions] [--json]` — exit codes: 0 pass/warn, 1 any FAIL class; JSON shape per §6 API contract.
- `mergeOmpConfig(existingText, renderedText) → { text, report }` — report extended with `unresolvedTokens`.

## 9. UI behavior

Doctor text output: `PASS/WARN/FAIL/SKIP` per check with remedy string — same pattern as `unattendedDoctor.js` today; compact section in default run, full table under `--permissions`.

## 10. Edge cases

- Existing `.omp/config.yml` with *user-added* `{{...}}` token → reported, not silently rewritten (unknown tokens never fabricated).
- `allowUnsafeEval` toggled false after true → next install renders `eval: deny` (rendered wins over existing).
- Non-omp installs → omp checks SKIP; claude-only install → same for omp/codex rows.
- `eval` already `deny` in existing file + knob true → rendered `allow` wins (explicit user opt-in).
- Unparseable existing omp config → existing `overwrite_with_backup` path; token check runs on rendered output.
- `permissionMode` `interactive`/`safe-auto` → compiler models them; doctor reports reachable prompts as INFO not FAIL (only `unattended` fails on reachable prompts).
- Zero opencode hits → inventory test passes vacuously.

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| opencode residual | inventory classification; keeper allowlist; residual→fail; zero-hit pass | `tests/manifest/c38OpencodeResidual.test.js` (new) or `c37OpencodeRemoval.test.js` (extend) |
| unresolved tokens | literal in existing→repaired; unknown token→reported not fabricated; render→zero `{{`; live heal | `tests/core/ompConfigMerge.test.js` (extend) + `tests/manifest/c38RenderedTokens.test.js` (new) |
| allowUnsafeEval | default false; validation; template false; migration never enables | `tests/core/runtimeConfig.test.js` (extend) or `tests/core/allowUnsafeEval.test.js` (new) |
| eval render | knob false→deny; true→allow; unreadable config→deny; no prompt on eval path | `tests/manifest/c38EvalGate.test.js` (new) |
| invariants | no prompt/ask reachable; deny coverage; approvalMode pinned; seeded revert→RED; semantic not byte-diff | `tests/manifest/c38ApprovalInvariants.test.js` (new) |
| policy compiler | precedence; three modes × three hosts; eval posture; UKIT_EPOLICY; determinism; purity | `tests/core/permissionPolicy.test.js` (new) |
| doctor | section output; --permissions; --json shape; exit 1 ×4 FAIL classes; SKIP/INFO paths | `tests/core/unattendedDoctor.test.js`, `tests/cli/doctorCommand.test.js` (extend) |
| matrix | safe→allow; destructive→deny+recovery; unknown-in-unattended→no ask; truncated→fail-closed contract; merge idempotent; zero `{{`; boundary marks | `tests/manifest/c38NoFreezeMatrix.test.js` (new) |
| release | npm parity; dry-run clean; doc-contract for new key | existing doc-contract tests + commands |

## 12. Acceptance criteria

- [ ] `yarn test` green including all new/extended files above.
- [ ] `rg -i opencode` inventory output attached to TASK-001 report; residual count 0.
- [ ] Live `.omp/config.yml` contains no `{{` after a real `yarn ukit install`/`ukit update` run in-repo.
- [ ] `node bin/ukit.js doctor --permissions --json` exits 0 on clean repo, 1 on each seeded FAIL class.
- [ ] `npm view @ngockhoale/ukit version` === `package.json` version (2.7.3); clean working tree.

## 13. Migration / upgrade steps

1. `ukit update` pulls 2.7.3 → install renders new template + merge heals literals.
2. No user action needed; `allowUnsafeEval` absent → eval renders `deny`. Users wanting the pre-C38 behavior set the key `true` then `ukit install`.
3. `.bak` backups preserved under backup root per existing apply path.
4. Pre-C38 live files carrying the `{{compact.autoCompactWindow}}` literal are healed by step 1 — no manual edit.

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| `eval` value when knob false | `deny` (not `ask`/`prompt`) | prompt dead-ends unattended; deny is fail-closed |
| Unknown-mode compile error | throw `Error` prefixed `UKIT_EPOLICY` | deterministic, testable; callers catch |
| Codex permission posture | report-only; canonical deny asserted in matrix via compiled semantic model | codex template has no permission block today; inventing one = scope creep |
| `--permissions` vs default doctor | compact section in default + full table under flag | keeps default output small |
| Audit stale rows | record in TASK-001 Discussion + cycle docs, not edits to the dated audit report | audit is a dated report |
| Interactive/safe-auto rendering | model in compiler, do not render | C35 decision; keeps templates static |
| Render-variable name for eval | `omp.evalApproval` | namespaced like existing `compact.*` vars |
| Live `.omp/config.yml` repair path | real install run, not hand-edit | proves the pipeline fix end-to-end |

## 15. Review checklist

- [x] Mọi FR testable (Given/When/Then + commands).
- [x] Layers covered hoặc N/A có lý do.
- [x] Không còn instruction mơ hồ.
- [x] Dependencies giữa các phần ghi rõ (task waves encode them).
- [x] Legacy/unfinished work (audit needs_breakdown rows, §7 incident) tính vào.
