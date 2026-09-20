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
