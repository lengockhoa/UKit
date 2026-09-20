# TASK-003 — Templates, docs, fixtures sweep + live resync

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §FR-010, FR-011, FR-012, FR-013
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Purge every opencode reference from shipped templates, host capabilities, benchmark
fixtures, and live repo files; regenerate rendered docs.

## Target Files

- `templates/adapter-presets/opencode/` — DELETE directory
- `templates/instructions/core.md` — remove OpenCode from adapter/tool lists (feeds rendered CLAUDE.md/AGENTS.md)
- `templates/instructions/overlays/agents.md` — delete `Session Start — OpenCode` (:1-6) + `Project Owner Instructions — Codex and OpenCode` (:8+) sections; keep Codex-scoped fallback wording if still needed
- `templates/instructions/layout.yaml` — drop overlay refs for both deleted sections (:65-66, :140-141)
- `manifests/instructionRules.yaml` — remove OpenCode rules (:416-427: "OpenCode must explicitly read…", "Codex/OpenCode read the root owner instructions")
- `templates/ukit/storage/config.json` — remove opencode blocks (:56, :513)
- `templates/.omp/agents/{feature-implementer,bug-debugger,ukit-small-task-maintainer}.md` — remove refs (maintainer: :27, :48 compaction lanes)
- `templates/.claude/agents/{feature-implementer,bug-debugger,ukit-small-task-maintainer}.md` — remove refs (maintainer: :27, :48)
- `templates/.claude/commands/ukit/handoff-{create,fullstack,implement,review}.md` — remove OpenCode from tool lists (:4 each) + human-operator fallback notes (11 refs total)
- `templates/.claude/skills/update-status/SKILL.md` — fix `Updated by` line (:51)
- `templates/.claude/ukit/index/route-task.mjs` — drop `--adapter opencode` choice; unknown adapter → fallback `claude` + stderr warn
- `templates/docs/{AI_HANDOFF/INDEX.md,AI_HANDOFF/RULES.md,PROJECT.md,UKIT_INTERNALS.md}` — remove refs
- `templates/.codex/{README.md,settings.json}` — remove refs incl. `preserveOpenCodeCompaction` key (settings.json:236)
- `templates/adapter-presets/claude/settings.local.json` — remove opencode ref; KEEP `WebFetch(domain:opencodedocs.com)` (:34) — domain permission, not adapter config
- `manifests/hostCapabilities.yaml` — delete `opencode` block (:30-39)
- `docs/HOST_CAPABILITY_MATRIX.md` — drop OpenCode column + fix :27 note (parsed cell-for-cell by hostCapabilityMatrix.test.js)
- `tests/fixtures/doc-benchmark/hosts/opencode.yaml`, `tests/fixtures/doc-benchmark/tasks/BMK-09.yaml` — DELETE; `corpus.yaml:18` remove `opencode` hosts entry
- `tests/benchmarks/docBenchmarkCorpus.test.js` — drop `opencode` from `EXPECTED_HOSTS` (:17) + BMK-09 expectations
- `tests/consistency/{hostCapabilityMatrix,c33FreezeAudit,contextDocsParity}.test.js` — update (contextDocsParity asserts the deleted overlay sections exist in AGENTS.md — remove those cases)
- `tests/manifest/c33ApprovalSurface.test.js` — remove opencode template/live-file assertions (:18-19, :54, :90-132); it hard-reads the deleted preset dir + root opencode.json
- Root `opencode.json` — DELETE live file
- `.ukit/storage/config.json` — remove opencode blocks (:56, :570)
- `CLAUDE.md`, `AGENTS.md` — regenerate via `yarn docs:render`
- Docs sweep (update in place; archives/research/plans/AI_REPORT/_baseline/WORKLOG-history = declared non-goal): `docs/{INSTALL,PROJECT,UKIT_INTERNALS,MEMORY,PROJECT_DESCRIPTION,PROJECT_IMPORTANT_SPEC,DOCUMENTATION_IMPROVEMENT_ROADMAP}.md`, `README.md`, `QUICK_START.md` — roadmap doc folded in per Round-2 finding (live doc, 8 refs at :12,:70,:191,:250,:277,:305,:359,:712)

## Progress

(pending)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | consistency | hostCapabilities has no opencode block; host↔manifest matrix consistent | PASS | manifests loaded |
| 2 | edge | route-task `--adapter opencode` (unknown) | falls back `claude` + stderr warn, no throw | route-task.mjs run |
| 3 | regression | c33FreezeAudit / template-surface audit passes with presets dir removed | PASS, zero opencode hits in templates/ | repo tree |
| 4 | edge | benchmark corpus runs without BMK-09 host | consuming test green, no dangling ref | fixture dir |

## Test Files

- `tests/consistency/hostCapabilityMatrix.test.js` — case 1
- `tests/consistency/c33FreezeAudit.test.js` — case 3
- `tests/consistency/contextDocsParity.test.js` — update AGENTS.md overlay-section assertions (was unowned; breaks at W3)
- `tests/manifest/c33ApprovalSurface.test.js` — strip opencode template/live-file cases (was unowned; hard-reads deleted files)
- `tests/benchmarks/docBenchmarkCorpus.test.js` — case 4 (EXPECTED_HOSTS + BMK-09)
- route-task test if one exists (locate: `grep -rln "route-task" tests/`) — case 2; else cover via manual verify command

## Verification Commands

```bash
yarn test tests/consistency/hostCapabilityMatrix.test.js tests/consistency/c33FreezeAudit.test.js tests/consistency/contextDocsParity.test.js
yarn test tests/manifest/c33ApprovalSurface.test.js tests/benchmarks/docBenchmarkCorpus.test.js
grep -rni "opencode" templates/ manifests/   # expect zero hits
grep -rni "opencode" docs/ --exclude-dir=archive --exclude-dir=research --exclude-dir=plans --exclude-dir=AI_REPORT --exclude-dir=_baseline --exclude-dir=AI_HANDOFF | grep -v "WORKLOG"   # docs sweep clean
grep -ni "opencode" README.md QUICK_START.md   # expect zero hits
yarn docs:render && git diff --stat CLAUDE.md AGENTS.md
ls opencode.json 2>&1 | grep -q "No such"   # root file gone
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] `grep -rni opencode templates/ manifests/` → zero hits.
- [ ] `docs/HOST_CAPABILITY_MATRIX.md` table updated (hostCapabilityMatrix.test.js green).
- [ ] Docs sweep done per declared scope; non-goal dirs untouched.
- [ ] Root `opencode.json` + `.ukit/storage/config.json` blocks removed; rendered docs clean.
- [ ] `.gitignore` / `templates/.gitignore` / `ensureGitignore.js` entries KEPT (SPEC §14) — không đụng.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (host↔manifest matrix phải reflect platform.full.yaml sau khi item bị xóa)

## Interfaces

- Consumes: manifest without `multi-opencode-config` (TASK-001); canonical steer message (TASK-002) — chỉ để docs nhắc đúng copy, không code dep.
- Produces: `templates/` tree + `manifests/hostCapabilities.yaml` opencode-free — TASK-004 `packageArtifact.test.js` asserts tarball has no `adapter-presets/opencode`.

---

## Discussion

(chưa có comment)

---

## Executor Report

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: claude-sonnet-4-5
- EXECUTOR_SUBAGENT: feature-implementer (direct execution in-worktree; no subagent spawned)
- RED_OUTPUT:
  ```
  FAIL tests/consistency/contextDocsParity.test.js > checkRenderedInstructions reports zero drift against disk
  AssertionError: expected [ 'CLAUDE.md', 'AGENTS.md' ] to deeply equal []
  Test Files 1 failed | 4 passed (5) · Tests 1 failed | 70 passed (71)
  ```
  (Pre-implementation run: instruction/instructionRules/instructionRender suites additionally fail once OWN-01 marker is unreferenced — resolved by keeping the Codex-scoped owner-instructions overlay per "keep Codex-scoped fallback wording if still needed".)
- Verification Output:
  ```
  yarn test tests/consistency/hostCapabilityMatrix.test.js tests/consistency/c33FreezeAudit.test.js tests/consistency/contextDocsParity.test.js
    → Test Files 3 passed (3) · Tests 31 passed (31)
  yarn test tests/manifest/c33ApprovalSurface.test.js tests/benchmarks/docBenchmarkCorpus.test.js
    → Test Files 2 passed (2) · Tests 8 passed (8)
  (plus tests/consistency/{instructionRules,instructionRender}.test.js → 71/71 green across 7 files)
  grep -rni "opencode" templates/ manifests/ → 2 hits, both required keepers:
    templates/.gitignore:56 (SPEC §14 keep) + WebFetch(domain:opencodedocs.com) (task: keep)
  grep -rni "opencode" docs/ (non-goal dirs excluded) → zero hits
  grep -ni "opencode" README.md QUICK_START.md → zero hits
  yarn docs:render → 5 outputs written; CLAUDE.md/AGENTS.md regenerated opencode-free
  ls opencode.json → No such file or directory (gitignored; absent in worktree — orchestrator owns live file)
  route-task --adapter opencode → stderr warn "unknown --adapter" + claude fallback, exit 0
  ```
- Status: PASS
- Note: `overlays/agents.md` kept with a rescaled `## Project Owner Instructions — Codex` section (carries OWN-01 marker+anchor required by instructionRules contract); "Session Start — OpenCode" deleted. `.ukit/storage/config.json` and root `opencode.json` are gitignored/absent in worktree — live copies belong to orchestrator resync. `tests/consistency/instructionRules.test.js` updated (catalog list + BMK count 9→8) though not in §Test Files — it hard-references deleted rules. BMK-09 was sole `capability-degrade` task → kind dropped from corpus + EXPECTED lists.

## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: claude-opus-4-8 (unic-smart per handoff.reviewer.model)
EXECUTOR_MODEL: claude-sonnet-4-5
VERIFICATION_RERUN:
  command: yarn test tests/consistency/hostCapabilityMatrix.test.js tests/consistency/c33FreezeAudit.test.js tests/consistency/contextDocsParity.test.js
  result: 31 pass / 0 fail
  command: yarn test tests/manifest/c33ApprovalSurface.test.js tests/benchmarks/docBenchmarkCorpus.test.js
  result: 9 pass / 0 fail
  command: grep -rni "opencode" templates/ manifests/
  result: 2 hits — both required keepers (templates/.gitignore:56 SPEC §14; WebFetch domain opencodedocs.com, task-mandated keep)
  command: grep docs/ (non-goal dirs excluded) + README.md + QUICK_START.md
  result: zero hits; opencode.json absent; adapter-presets/opencode + fixture files deleted
  command: node .claude/ukit/index/route-task.mjs --task "fix bug" --adapter opencode
  result: stderr warn "unknown --adapter" + claude fallback, exit 0
  command: yarn docs:render → no drift in CLAUDE.md/AGENTS.md
TEST_PLAN_COVERAGE: all-followed — 4/4 cases verified; case 2 covered via manual verify command (no route-task test exists; task allowed this). RED_OUTPUT contains real AssertionError + test counts.
FINDINGS:
  critical:
    - none
  important:
    - none
  minor:
    - none
NEXT_STATUS_FOR_INDEX: approved
NOTES: Stale "Session Start — OpenCode" text survives only in gitignored .claude/ukit/.ukit/backups/*.bak snapshots — non-shipped, acceptable. Orchestrator note described 6628708f as "restoring" preserveOpenCodeCompaction; the commit actually removed the stale test assertion to match the key's intended removal (task line 31) — end state correct, description inverted. No lint/typecheck script in package.json — step-0 gate N/A.
