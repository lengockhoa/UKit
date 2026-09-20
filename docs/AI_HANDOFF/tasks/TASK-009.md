# TASK-009 — omp unattended approval map + manifest tests

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 D1-D3
- Spec references: `docs/AI_HANDOFF/SPEC.md` FR-003, FR-004, FR-005, §11
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Pin the full unattended approval surface in both omp config files —
`tools.approvalMode: yolo` + all ten `tools.approval.*: allow`, zero
`prompt` — with the supersession comment, then lock the invariant with the
rewritten c34 test and the new c35 manifest test.

## Target Files

- `templates/.omp/config.yml` — replace the TASK-006 omission comment +
  `tools.approval` block with the FR-003 map + supersession comment
- `.omp/config.yml` — replace the stale `approvalMode: write` /
  `eval: prompt` block (lines 17-20) with the same map + comment
- `tests/manifest/c34ApprovalMode.test.js` — rewrite for the reversed
  expectation (template HAS `approvalMode: yolo`)
- `tests/manifest/c35UnattendedMap.test.js` — NEW: full map + permissionMode
  + zero-prompt + presets scan
- `tests/manifest/c33ApprovalSurface.test.js` — touch ONLY if it asserts an
  exact `tools.approval` key set that the 10-key map breaks (verify first)

## Progress

<!-- executor appends milestone entries here per the fixed format -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (regression) | `templates/.omp/config.yml` parsed `tools.approvalMode === 'yolo'` AND raw text retains `approvalMode` in the supersession comment | RED now (key absent), GREEN after | template file |
| 2 | unit | `.omp/config.yml` parsed `tools.approvalMode === 'yolo'` | RED now (`write`) | live file |
| 3 | unit | both files: `tools.approval` = allow for all of bash/eval/task/read/grep/write/edit/lsp/browser/computer | RED now | both files |
| 4 | edge — boundary sweep | zero `prompt`: `tools.approvalMode`, every `tools.approval.*`, every `bash.patterns[*].approval` ∈ {allow,deny} in both files | RED now (live `eval: prompt`) | both files |
| 5 | edge — presets scan | every `templates/adapter-presets/**/*.template.json` permission surface has no `prompt` value; `ask` occurrences counted as info, not failure | PASS | preset files |
| 6 | regression | all 15 `OMP_DENY_PATTERNS` + trailing `*` allow byte-identical in both files (reuse list from c34/c33) | PASS | both files |
| 7 | unit | `orchestration.permissionMode === 'unattended'` in `templates/ukit/storage/config.json` + `.ukit/storage/config.json` | RED until TASK-008 lands; if run in parallel, keep this case in c35 file and note the W1 race — TASK-008 owns the key | both configs |

## Test Files

- `tests/manifest/c34ApprovalMode.test.js` — cases 1, 2, 4, 6 (rewritten).
- `tests/manifest/c35UnattendedMap.test.js` — cases 3, 5, 7 (+ shared
  zero-prompt sweep import pattern).

## Verification Commands

```bash
yarn test tests/manifest/c34ApprovalMode.test.js tests/manifest/c35UnattendedMap.test.js
yarn test tests/manifest/c33ApprovalSurface.test.js tests/hooks/ompHookBridge.test.js
yarn test tests/consistency/mappingFingerprint.test.js tests/consistency/ompContextLayer.test.js
```

## Acceptance Criteria

- [ ] Both files' `tools` block matches SPEC §FR-003 exactly (yolo + 10×allow).
- [ ] Template comment records: (a) `orchestration.permissionMode:
  unattended` as product source of truth, (b) this SUPERSEDES the C34
  omission decision and why, (c) a `VERIFIED against omp v<ver>` citation
  (docContracts allowlist), (d) deny set + bridge chain still gate under
  yolo, (e) eval residual risk — "dangerously autonomous, user-chosen" +
  eval→Bash bridge coverage note.
- [ ] Live `.omp/config.yml` carries an equivalent comment (may reference
  the template comment instead of duplicating prose).
- [ ] Zero `prompt` value in either file; deny set byte-identical.
- [ ] All cases PASS fresh; c33/bridge/fingerprint/context tests stay green.
- [ ] Reviewer verdict approved / approved_minor.

## Dependencies

- (none) — file-disjoint from TASK-008; case 7 only asserts the key TASK-008
  writes, so if run in the same wave executor should run its own suite last.

## Interfaces

- Consumes: `orchestration.permissionMode` key contract from TASK-008
  (assertion target only, no code import).
- Produces: file-state invariant consumed by TASK-010 (`mergeOmpConfig`
  rendered target = this map) and TASK-011 (doctor expected state);
  canonical approval map: `tools.approvalMode: 'yolo'` +
  `tools.approval.{bash,eval,task,read,grep,write,edit,lsp,browser,computer}: 'allow'`.

---

## Discussion

### 2026-09-20 · planner · unic-smart

@executor — the live `.omp/config.yml` still has the PRE-C34 shape
(`write`/`prompt` — the C34 worktree copy-back never landed). Do not
preserve its stale comment; write the new map + comment fresh. Keep every
other block (modelRoles/memory/compaction/deny list + all their comments)
byte-identical. `.omp/` is gitignored — if you work in a worktree, note in
the Executor Report that the live file needs orchestrator copy-back, same
as TASK-006.

---
