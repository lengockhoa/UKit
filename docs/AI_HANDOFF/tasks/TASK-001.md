# TASK-001 — Reduce omp/opencode approval-prompt surface under YOLO

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 item 1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1.2, §1.3, FR-002, FR-006
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Stop omp/opencode from prompting approve/confirm under YOLO/auto-bypass for
routine dev commands: make `tools.approval.eval` YOLO-compatible and widen the
opencode bash allowlist — without removing any destructive-command deny rule.

## Target Files

- `.omp/config.yml` — `tools.approval.eval: prompt` → `tools.approval.eval:
  allow` (target value; executor must verify omp v17.4.2 accepts `allow` — if
  not, record the probe and pick the least-prompting accepted value; `eval` is
  still gated by the hook bridge's Bash chain — document that in a comment).
- `templates/.omp/config.yml` — identical change (parity).
- `opencode.json` — widen `agent.build.permission.bash` allowlist. Explicit
  additions to `allow`: `git add *`, `git commit *`, `git push`, `git push *`
  (push already unattended per RULES.md §Git — parity with
  `.claude/settings.json` allow rules; force-push remains covered by existing
  `deny` patterns in `.omp/config.yml` and the hook chain), `git checkout *`,
  `git switch *`, `git restore *`, `git mv *`, `mv *`, `node *` (bare
  `node <script>`), `npm test *`, `yarn build`, `yarn build *`, `npx *` —
  extend, don't shrink; executor may add further routine commands but MUST NOT
  remove any entry or any `deny`/`doom_loop` rule.
- `templates/adapter-presets/opencode/opencode.template.json` — identical change
  (parity; preserve `{{runtime.packageManager}}` placeholders).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `eval` approval is not `prompt` in both config.yml copies | no `eval: prompt` remains; value parses | fixture: parse both yml files |
| 2 | edge | every pre-change `deny` entry survives | deny set ⊆ post-change deny set (rm -rf, push -f, reset --hard, clean -fd…) | diff deny lists old/new |
| 3 | regression | routine commands no longer `ask` | `git add`, `git commit`, test/build cmds resolve `allow` in opencode.json + template | permission-rule resolution on fixture commands |
| 4 | edge | template placeholders intact | `{{runtime.packageManager}}` etc. still present after edit | raw template text |

## Test Files

- `tests/manifest/c33ApprovalSurface.test.js` — new; covers the 4 cases above.

## Verification Commands

```bash
yarn test tests/manifest/c33ApprovalSurface.test.js
yarn test tests/manifest tests/consistency
# fallback floor if the above resolve empty: yarn test:release-core
```

## Acceptance Criteria

- [ ] `eval: allow` (or documented nearest accepted value) in place — verified against installed omp's accepted settings.
- [ ] opencode allowlist widened to the named set in Target Files (git add/commit/push/checkout/switch/restore/mv, mv, node, npm test, yarn build, npx); zero deny rules removed (incl. `rm *`, `git clean`, `git reset`, force-push, `doom_loop`).
- [ ] Installed + template copies byte-equivalent in intent (template placeholders preserved).
- [ ] Mọi test ở §Test Cases PASS; reviewer verdict APPROVED/APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: the prompt-free approval contract TASK-005 audits; the `deny` set
  enumerated in this task's test is the regression boundary for future edits.

---

## Discussion

### 2026-09-20 · planner · unic-smart (orchestrator lane)
Verified candidates: `approval.eval: prompt` fires under any approvalMode;
opencode `"*":"ask"` catch-all is the widest prompt surface. Executor: if a
config value turns out unsupported by the installed omp/opencode version, record
the probe output in Executor Report and pick the least-prompting accepted value.

---

<!--
Executor Report / Reviewer Verdict appended below.
-->

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-4-5
EXECUTOR_SUBAGENT: -
RED_OUTPUT: tests/manifest/c33ApprovalSurface.test.js — 31 failed / 3 passed before changes. All 4 case groups red: "omp approval.eval ... does not set eval: prompt" (expected 'allow', received 'prompt'), and all 15 routine commands resolved 'ask' instead of 'allow' in both the opencode template keyspace and the rendered keyspace ("AssertionError: expected 'ask' to be 'allow'").
Verification Output:
  yarn test tests/manifest/c33ApprovalSurface.test.js → Test Files 1 passed (1) · Tests 35 passed (35)
  yarn test tests/manifest tests/consistency → Test Files 34 passed (34) · Tests 570 passed (570)
  omp probe (omp/18.2.6, `omp config list`): tools.approval record ships `"eval":"allow"` in its own defaults — `allow` is an accepted value and the least-prompting one; `omp config get tools.approval.eval` errors "Unknown setting" because approval is a record key, not a leaf.
Status: PASS
Note: Applied identical edits to installed copies (main repo .omp/config.yml + opencode.json — both gitignored, not committed). Updated tests/consistency/ompContextLayer.test.js test 4 accepted-value set to include 'allow' (stale contract, probe above). Added manifests/documentation.yaml dir entry for docs/AI_REPORT/ (pre-existing orphan .md blocked docRegistry coverage/dead-docs; file committed with milestone). Copied gitignored live mirrors (CLAUDE.md, AGENTS.md, .claude/, .omp/, .ukit/, .codex/, opencode.json, docs/WORKLOG_ARCHIVE.md) into the worktree so mirror-parity tests could resolve — none committed (all gitignored).
