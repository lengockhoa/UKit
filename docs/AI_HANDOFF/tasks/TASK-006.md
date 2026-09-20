# TASK-006 — omp approvalMode: repo pins yolo, template omits the key

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 D1-D4
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1.1, §1.3, FR-001, FR-002, FR-003
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Remove the last omp interactive-prompt surface: pin
`tools.approvalMode: yolo` in the installed `.omp/config.yml` and delete the
`approvalMode` key from `templates/.omp/config.yml` so end-user global/runtime
mode wins after install — with comments documenting both decisions, and a new
manifest test locking the asymmetric invariant.

## Target Files

- `.omp/config.yml` — line 18 `approvalMode: write` → `yolo` + comment
- `templates/.omp/config.yml` — remove `approvalMode` key (line 18) + comment
- `tests/manifest/c34ApprovalMode.test.js` — NEW test file

## Progress

<!-- executor appends milestone entries here per the fixed format -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (regression) | `.omp/config.yml` `tools.approvalMode === 'yolo'` — unconditional, the file is repo-committed | RED now (`write`), GREEN after | current file |
| 2 | unit (regression) | `templates/.omp/config.yml` parsed `tools` has NO `approvalMode` own property | RED now, GREEN after | current file |
| 3 | edge — comment-vs-key | `approvalMode` survives in the template ONLY as comment prose: parsed `tools` lacks the key AND raw text still contains the token `approvalMode` (inside the mandated comment) — catches silent key re-add AND missing documentation | PASS | template file |
| 4 | edge — boundary sweep | no `prompt` value anywhere: parsed `tools.approvalMode`, every `tools.approval.*`, every `bash.patterns[*].approval` in BOTH files ∈ {allow, deny} or absent | PASS | both files |
| 5 | regression | all 15 `OMP_DENY_PATTERNS` + trailing `*` allow preserved byte-for-byte in both files (reuse the deny list from `c33ApprovalSurface.test.js`) | PASS | both files |

## Test Files

- `tests/manifest/c34ApprovalMode.test.js` — all 5 cases (import `yaml`,
  same loader helpers as `c33ApprovalSurface.test.js`).

## Verification Commands

```bash
yarn test tests/manifest/c34ApprovalMode.test.js
yarn test tests/manifest/c33ApprovalSurface.test.js
yarn test tests/consistency/mappingFingerprint.test.js tests/consistency/ompContextLayer.test.js
```

## Acceptance Criteria

- [ ] `.omp/config.yml`: `approvalMode: yolo` + comment stating (a) project key
  overrides global/runtime — this is why bypass didn't apply, (b) deny
  patterns + bridge deny chain still gate dangerous ops, (c) a future
  `ukit update` overwrites this managed file and drops the pin — re-pin or set
  global/runtime yolo.
- [ ] `templates/.omp/config.yml`: `approvalMode` key absent + comment stating
  (a) omission is deliberate — end user's global/runtime approvalMode wins,
  (b) **when the user set nothing, omp's schema default `yolo` applies**
  (verified against the installed binary — absent key resolves to `yolo`, not
  a prompting floor), so unconfigured installs run prompt-free; that is a
  deliberate residual risk, (c) deny patterns + `tools.approval` overrides +
  bridge chain gate dangerous ops regardless of mode.
- [ ] `tools.approval.{bash: allow, eval: allow}` unchanged; deny set
  unchanged; `modelRoles`/`memory`/`compaction` blocks untouched.
- [ ] All 5 test cases PASS fresh; c33ApprovalSurface stays green.
- [ ] Reviewer verdict approved / approved_minor.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: file-state invariant consumed by TASK-007's audit row —
  `tools.approvalMode` present-and-`yolo` in `.omp/config.yml`, absent in
  `templates/.omp/config.yml`; test file path
  `tests/manifest/c34ApprovalMode.test.js` cited as audit evidence.

---

## Discussion

### 2026-09-20 · planner · unic-smart

@executor — the two files are currently byte-identical; after this task they
must differ by exactly the `approvalMode` line + its comment. Do NOT
"fix" that divergence — it is the spec (PLAN §3 D2). Also do NOT render or
touch the `{{compact.autoCompactWindow}}` literal at line ~100 — pre-existing,
noted in SPEC §1.4, owned by no task this cycle.
