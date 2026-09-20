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
