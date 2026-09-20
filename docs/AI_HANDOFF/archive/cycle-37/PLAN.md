# Handoff Plan

Status: `planning_done`

## 1. Intent / Goal

Xóa toàn bộ OpenCode support khỏi ukit (adapter, preset, manifest item, opencode.json
generated, docs); khi phát hiện `opencode.json` trên máy user thì khuyến khích xóa —
tuyệt đối không reinstall/repair. Release 2.7.2 kèm npm publish trong cùng cycle.

User request (verbatim): "ukit chính thức ngừng support opencode lâu lắm rồi mà nhỉ.
review lại cho tôi sao ép xài opencode.js nữa. remove ra toàn bộ, update lại luôn cả
document nữa, thậm chí nếu check có file đó phải khuyến khích user remove ra, sao mà
còn tự cài lại nữa chứ"

## 2. Scope

- In scope: `src/cli/adapters.js`, `src/manifest/selectItems.js`,
  `manifests/{platform.full,hostCapabilities,instructionRules}.yaml`,
  `src/core/{runtimeConfig,projectImportant,status,uninstall}.js`,
  `src/cli/{index.js,commands/doctor.js}`, new `src/core/opencodeSteer.js`,
  `templates/adapter-presets/opencode/` (delete), all shipped template files with refs
  (instructions core/overlays/layout, .claude+.omp agents ×3 each, 4 handoff command
  templates, update-status SKILL, templates/docs ×3, .codex README+settings, route-task,
  ukit/storage/config.json), `tests/fixtures/doc-benchmark/` (opencode.yaml + BMK-09 +
  corpus.yaml hosts + EXPECTED_HOSTS), ~21 test files, root `opencode.json`,
  `.ukit/storage/config.json`, rendered `CLAUDE.md`/`AGENTS.md`,
  live `docs/` + `README.md`/`QUICK_START.md` (docs-sweep, below),
  `package.json` (:4 desc, :12 keyword, :41 files entry, version 2.7.2) + `.npmignore`
  dead un-ignore lines + CHANGELOG + WORKLOG + npm publish.
- Docs-sweep scope (declared): UPDATE in place — `docs/{HOST_CAPABILITY_MATRIX,INSTALL,
  PROJECT,UKIT_INTERNALS,MEMORY,PROJECT_DESCRIPTION,PROJECT_IMPORTANT_SPEC,
  DOCUMENTATION_IMPROVEMENT_ROADMAP}.md`,
  `README.md`, `QUICK_START.md`. NON-GOAL (historical record, no edits) —
  `docs/archive/`, `docs/research/`, `docs/plans/`, `docs/AI_REPORT/`,
  `docs/_baseline/`, `docs/WORKLOG*.md` old entries, `docs/AI_HANDOFF/` cycle artifacts.
- Out of scope: `.gitignore`/`templates/.gitignore`/`ensureGitignore.js` entries (kept,
  SPEC §14); archive/cache/backups history; `scripts/perf/` (peer-session files);
  `templates/adapter-presets/claude/settings.local.json:34` `WebFetch(domain:
  opencodedocs.com)` — KEEP, it is a domain permission not adapter config.
- Risk surface (shared): `manifests/platform.full.yaml` (hostCapabilityMatrix test),
  `src/core/runtimeConfig.js` (config validation — normalization must not brick stale
  configs), `templates/ukit/storage/config.json` ↔ live `.ukit/storage/config.json`
  parity, `tests/consistency/c33FreezeAudit.test.js` (frozen surface snapshot).

## 3. Approach

Remove-first-then-steer: W1 strips the registry/manifest lane so nothing can select or
emit `opencode.json`; W2 adds the shared `opencodeSteer.js` helper and rewires
projectImportant/status/doctor from "install/repair" to "warn and advise rm"; W3 sweeps
templates/manifests/fixtures/live files + re-renders docs; W4 sweeps remaining tests,
releases 2.7.2 with real `npm publish`. Sequential waves — consistency tests
(hostCapabilityMatrix, c33FreezeAudit) make parallel edits to manifests+src flaky.

## 4. Test Plan (REQUIRED — TDD-style)

| # | Loại | Tên test | File | Expect | Pre-state |
|---|------|----------|------|--------|-----------|
| 1 | unit | adapters registry has no `opencode` key/alias/help | `tests/cli/adapters.test.js` | `getAdapter('opencode')` undefined | registry loaded |
| 2 | unit | `--tools=opencode` warns + ignored, exit 0 | `tests/cli/index.test.js` | stderr warn, no throw | CLI parse |
| 3 | unit | `multi-opencode-config` absent from OPTIONAL ids + platform.full.yaml | `tests/manifest/selectItems.test.js`, `c37OpencodeRemoval.test.js` | zero hits | manifests loaded |
| 4 | edge | stale config with `opencode` in agent list → normalized + warn, no throw | `tests/core/runtimeConfig.test.js` | load succeeds, value stripped | fixture config |
| 5 | unit | `findOpencodeArtifacts` detects present file, `[]` when absent | `tests/core/opencodeSteer.test.js` | exact paths / empty | tmp dirs |
| 6 | edge | malformed/unreadable `opencode.json` → still detected, no parse, no crash | `tests/core/opencodeSteer.test.js` | path returned, no throw | tmp dir + bad file |
| 7 | integration | status prints steer warning when file present; silent when absent | `tests/cli/statusCommand.test.js` | warning line contains `rm opencode.json` | tmp project ± file |
| 8 | integration | doctor reports WARN (not FAIL, no repair) | `tests/cli/doctorCommand.test.js` | WARN row, file untouched | tmp project + file |
| 9 | regression | install with pre-existing `opencode.json` → file untouched + warned; install never writes it | `tests/integration/installPipeline.test.js`, `tests/cli/install-prune.test.js` | mtime/content unchanged | tmp project |
| 10 | unit | uninstall still deletes `opencode.json` | `tests/core/uninstall.test.js` | file gone | fixture |
| 11 | consistency | hostCapabilities has no opencode; matrix consistent | `tests/consistency/hostCapabilityMatrix.test.js`, `c33FreezeAudit.test.js` | PASS | manifests |
| 12 | regression | package tarball contains no `adapter-presets/opencode` | `tests/integration/packageArtifact.test.js` | zero entries | packed artifact |

## 5. Verification Commands

```bash
yarn test tests/cli/adapters.test.js tests/cli/index.test.js          # TASK-001
yarn test tests/manifest/selectItems.test.js tests/manifest/c37OpencodeRemoval.test.js tests/core/runtimeConfig.test.js tests/core/runtimeConfigCompactDefault.test.js tests/core/uninstall.test.js
yarn test tests/core/opencodeSteer.test.js tests/cli/statusCommand.test.js tests/cli/doctorCommand.test.js tests/cli/install-prune.test.js tests/integration/installPipeline.test.js  # TASK-002 (sole owner of installPipeline.test.js)
yarn test tests/consistency/hostCapabilityMatrix.test.js tests/consistency/c33FreezeAudit.test.js tests/consistency/contextDocsParity.test.js tests/manifest/c33ApprovalSurface.test.js tests/benchmarks/docBenchmarkCorpus.test.js  # TASK-003
yarn test                                                            # wave/cycle boundary regression net (RULES.md)
npm publish --dry-run && npm publish                                 # TASK-004
```

## 6. Acceptance Criteria

- [ ] Tất cả test ở Test Plan PASS (kèm output trong report).
- [ ] `grep -rni opencode src/ manifests/ templates/ tests/ package.json .npmignore README.md QUICK_START.md` chỉ còn intentional keepers (SPEC §12); `grep -rni opencode docs/ --exclude-dir=archive --exclude-dir=research --exclude-dir=plans --exclude-dir=AI_REPORT --exclude-dir=_baseline --exclude-dir=AI_HANDOFF` → zero hits ngoài `docs/WORKLOG*.md` lịch sử.
- [ ] Full `yarn test` green tại mỗi wave boundary.
- [ ] Reviewer (model riêng) `APPROVED`/`APPROVED-WITH-MINOR`.
- [ ] `npm view @ngockhoale/ukit version` = 2.7.2; CHANGELOG + WORKLOG updated.

## 7. Task Split

| Task | Wave | Slice |
|------|------|-------|
| TASK-001 | 1 | Core removal: adapters/selectItems/platform.full.yaml (item + stray comment)/runtimeConfig/cli help/uninstall + unit tests + c37 manifest test |
| TASK-002 | 2 | Detection-steer: opencodeSteer.js + projectImportant (incl. stray JSDoc/comments)/status/doctor/install rewiring + tests — sole owner of `installPipeline.test.js` |
| TASK-003 | 3 | Templates+docs+fixtures sweep: presets dir, instructionRules, instructions (core/overlays/layout), .claude+.omp agents ×3, 4 handoff commands, update-status SKILL, templates/docs ×3, .codex ×2, route-task, hostCapabilities + `docs/HOST_CAPABILITY_MATRIX.md`, benchmark fixture + corpus + consuming tests (contextDocsParity, c33ApprovalSurface, docBenchmarkCorpus), root opencode.json, live config, docs:render, live docs/ + README/QUICK_START sweep |
| TASK-004 | 4 | Remaining test sweep (packageArtifact; installPipeline is TASK-002's) + `package.json` metadata+version + `.npmignore` dead lines + release 2.7.2 + CHANGELOG/WORKLOG + publish |

## Planner Report

PLANNER_MODEL: unic-smart — reported under the UNIC gateway alias per
`.omp/config.yml` modelRoles (stable provider-neutral name; hidden backend ID
not exposed to the agent). Authored by the main-session orchestrator lane
acting as handoff-planner.

PLAN_REVIEW: Approved by Claude (main-session orchestrator lane)

## Plan Review Log

### Round 1

Verdict: **Issues Found**

Blocking findings:

1. **FR-010/TASK-003 sweep misses ≥13 shipped files that keep the §12 acceptance grep red**: `manifests/instructionRules.yaml` (4 refs), `templates/instructions/overlays/agents.md` (4), `templates/instructions/layout.yaml` (4), `templates/.claude/agents/ukit-small-task-maintainer.md` (2), `templates/.omp/agents/ukit-small-task-maintainer.md` (2), `templates/.claude/commands/ukit/handoff-{fullstack,implement,review,create}.md` (11), `templates/.claude/skills/update-status/SKILL.md` (1), `templates/docs/{AI_HANDOFF/RULES.md,PROJECT.md,UKIT_INTERNALS.md}` (4), `templates/.codex/{README.md,settings.json}` (2 — incl. `preserveOpenCodeCompaction` key), `src/core/projectImportant.js:341,346,400` comments/JSDoc outside FR-005's :428-432, `manifests/platform.full.yaml:128` comment outside :1810-1813, `package.json:4,12,41` (description, keyword, `files` entry for the deleted template — FR-015 covers version only).
2. **Unowned test files that break at W3**: `tests/consistency/contextDocsParity.test.js` (10 refs; asserts AGENTS.md contains "Session Start — OpenCode" / "Codex and OpenCode" sourced from the overlays+layout+instructionRules being swept — absent from §11 matrix and PLAN §5 verify commands) and `tests/manifest/c33ApprovalSurface.test.js` (11 refs; hard `readFileSync` on `templates/adapter-presets/opencode/opencode.template.json` + root `opencode.json`, both deleted in W3 — listed in §11 but no task owns rewriting/removing it). Also `tests/benchmarks/docBenchmarkCorpus.test.js` `EXPECTED_HOSTS` and `corpus.yaml:18` hosts entry are only loosely covered by "expectations in the consuming test".
3. **`docs/HOST_CAPABILITY_MATRIX.md` must be edited in W3 but is owned by no task**: `hostCapabilityMatrix.test.js` parses the doc table cell-for-cell against the manifest (4-column order, comment :81); deleting the opencode host without updating this doc fails the test. Wider: user asked "update lại luôn cả document" — `docs/{INSTALL,PROJECT,UKIT_INTERNALS,MEMORY}.md` still mention OpenCode; either sweep them or declare an explicit non-goal.
4. **Ambiguous single-owner violation**: `tests/integration/installPipeline.test.js` (21 refs) is claimed by TASK-002 ("install rewiring + tests") and again by TASK-004 ("installPipeline … if not in T2") — conditional ownership means it can land in neither.

Non-blocking observations:

- FR-003 wording covers `VALID_AGENTS`+normalization but not the default-config `opencode:` block at `runtimeConfig.js:93` — §12 grep requires removing it too.
- `templates/adapter-presets/claude/settings.local.json:34` is `WebFetch(domain:opencodedocs.com)` — a domain permission, not adapter config; FR-010 should state keep-vs-strip explicitly.
- Warn-not-write semantics are unambiguous (FR-004 canonical message, §10 existence-only, §14 defaults — OK). VALID_AGENTS stale-config path correctly specified as normalize+warn, never hard-fail (OK). Sequential waves justified; W1 manifest edit does not break W1-owned consistency tests.

Checked OK: no same-wave Target File conflicts among listed tasks; deps T2←T1/T4←all consistent; FRs testable; INDEX empty, RUN.md Phase=implement is this run, no legacy carry-in.

### Round 1 — Resolutions Applied

1. Full re-grep done (60 shipped files). Missing files folded in: instructionRules.yaml,
   overlays/agents.md, layout.yaml, small-task-maintainer ×2, 4 handoff commands,
   update-status SKILL, templates/docs ×3, .codex ×2 → TASK-003; projectImportant.js
   stray comments (:341,:346,:400) → TASK-002; platform.full.yaml:128 comment → TASK-001;
   package.json:4,12,41 + .npmignore:23-24 → TASK-004; corpus.yaml + BMK-09.yaml +
   docBenchmarkCorpus.test.js EXPECTED_HOSTS → TASK-003. §2/§5/§6/§7 updated.
2. `contextDocsParity.test.js` + `c33ApprovalSurface.test.js` → owned by TASK-003
   (removed from TASK-001 Target Files; breaks only when W3 deletes templates).
3. `docs/HOST_CAPABILITY_MATRIX.md` → TASK-003; docs-sweep update-vs-non-goal declared
   in §2.
4. `installPipeline.test.js` → sole owner TASK-002; TASK-004 conditional claim removed.

### Round 2

Verdict: **Issues Found**

Round-1 blocking findings 1-4: all resolved and verified in tasks (T1 stray comment :128;
T2 projectImportant :341/:346/:400 + sole installPipeline ownership; T3 full template/fixture
sweep incl. instructionRules/layout/overlays/.codex/handoff commands/contextDocsParity/
c33ApprovalSurface/docBenchmarkCorpus/HOST_CAPABILITY_MATRIX + declared docs non-goals;
T4 package.json + .npmignore). Spot-checks confirm refs exist as claimed. No same-wave
conflicts (sequential waves); deps T2<-T1, T3<-T1, T4<-all consistent.

Blocking finding (new):
1. **`docs/DOCUMENTATION_IMPROVEMENT_ROADMAP.md` unowned, breaks §6 docs grep gate**: 10+
   opencode refs (:12,:70,:191,:250,:277,:305,:359,:712); absent from TASK-003 docs-sweep
   list AND from §2 non-goal dirs. Same class as R1 finding #3 — either add to T3 sweep
   or declare explicit non-goal in PLAN §2.

Non-blocking: `runtimeConfig.js:93` anchor is the default-config `opencode:` targets block
(not VALID_AGENTS) — TASK-001 wording slightly off but its zero-hit grep gate covers it.
`tests/core/ensureGitignore.test.js` refs are intentional keepers (SPEC §14) — no change.

### Round 3 — findings applied without re-review

Loop cap reached; Round-2 blocking finding applied directly by orchestrator:

- `docs/DOCUMENTATION_IMPROVEMENT_ROADMAP.md` → folded into TASK-003 docs sweep
  (live doc, not in any declared non-goal dir). TASK-003 Target Files docs-sweep
  line + PLAN §2 docs-sweep list updated; verified 8 opencode refs at
  :12,:70,:191,:250,:277,:305,:359,:712 (case-insensitive).
- Non-goal dirs unchanged; §6 docs grep gate now covers the doc via T3 sweep.
