# TASK-001 — Narrow generic `rm -rf` static deny to hard-deny set (both surfaces + canonical)

- Status: `done`
- Size: `M`
- Owner: `-`
- Reviewer: `claude-opus-4-6 (unic-smart)` — planned
- EXECUTOR_MODEL: `claude-sonnet-4-6 (unic-code)` — planned
- REVIEWER_MODEL: `claude-opus-4-6 (unic-smart)` — planned
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3, §4
- Spec references: `docs/AI_HANDOFF/SPEC.md` §FR-001, §FR-002, §FR-003, §FR-007, §10, §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Remove the `rm -rf *` / `Bash(rm -rf:*)` static catch-all denies that outrank
the `block-dangerous` hook's safe-cleanup allowlist, so `rm -rf dist` /
`rm -rf node_modules` (and the other allowlisted regenerable dirs, realpath-
contained in project root) run without a gate on BOTH hosts — while every
other `rm -rf` stays gated by the fail-closed hook (ask→block on omp,
deny on claude) and all hard-deny entries (`/`, `~`, `.`, `..`) stay.

## Target Files

- `templates/.omp/config.yml` — delete the `- match: "rm -rf *" / approval: deny`
  entry; rewrite the comment block above it (lines ~101-106) to state the hook
  is the authority for generic `rm -rf` (defence-in-depth note becomes stale —
  say the safe-cleanup allowlist + realpath containment now decide).
- `templates/.claude/settings.json` — remove `"Bash(rm -rf:*)"` from
  `permissions.deny`; keep `Bash(rm -rf /:*)`, `Bash(rm -rf ~:*)`,
  `Bash(rm -rf ..:*)`, `Bash(rm -rf .:*)`.
- `src/core/permissionPolicy.js` — remove the `rm-rf-any` entry from
  `CANONICAL_DENY` (host-deny tier; no hardDeny flag). All other entries and
  `compilePermissionPolicy` behavior unchanged.
- `tests/manifest/c38ApprovalInvariants.test.js` — drop the `rm -rf *` /
  `Bash(rm -rf:*)` canonical expectations only; every other entry must still
  be asserted on both surfaces.
- `tests/manifest/c41RmDenyScope.test.js` — NEW, see Test Files.

## Progress

- 2026-09-21T00:22+07:00 · milestone: RED — new c41RmDenyScope.test.js + permissionPolicy case-7 extension fail as expected · last-green: n/a (pre-implementation RED) · files: tests/manifest/c41RmDenyScope.test.js, tests/core/permissionPolicy.test.js, tests/manifest/c33ApprovalSurface.test.js, tests/manifest/c34ApprovalMode.test.js, tests/hooks/blockDangerousModule.test.js, tests/manifest/c38NoFreezeMatrix.test.js · drift: c33/c34/c38NoFreezeMatrix + blockDangerousModule edits required — they asserted the removed `rm -rf *` / `rm-rf-any` entries (verification commands would otherwise go permanently RED)
- 2026-09-21T00:23+07:00 · milestone: GREEN — removed `rm -rf *` (omp), `Bash(rm -rf:*)` (claude), `rm-rf-any` (CANONICAL_DENY); comment rewritten to name hook as authority · last-green: c41RmDenyScope 12/12, c38ApprovalInvariants 11/11, c33 3/3, c34 7/7, permissionPolicy 9/9 · files: templates/.omp/config.yml, templates/.claude/settings.json, src/core/permissionPolicy.js, .omp/config.yml (gitignored live render artifact, mirrored) · drift: .omp/config.yml is the ignored live artifact — mirrored so live-surface tests assert the new deny set
- 2026-09-21T00:24+07:00 · milestone: verify — all task Verification Commands pass fresh + regression batch (c38NoFreezeMatrix, ompConfigMerge, unattendedDoctor, doctorCommand) · last-green: hooks 241/241, regression 108/108 · files: none since last entry · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | invariant | `rm -rf dist`, `rm -rf node_modules`, `rm -rf ./build`, `rm -rf dist/sub` match NO deny pattern on rendered omp `bash.patterns` | no `deny` entry matches; falls through to `*` allow | rendered `templates/.omp/config.yml` parsed YAML |
| 2 | invariant | `rm -rf /`, `rm -rf ~`, `rm -rf .`, `rm -rf ..` still match a `deny` entry | deny | same |
| 3 | edge — boundary | `rm -rf ..x` / `rm -rf .foo` (allowlist-adjacent strings) do NOT bypass: must not match safe-target expectation but also must not hard-deny — assert only that `rm -rf .`-style exact entries still deny and generic relies on hook | `rm -rf .` denied; `rm -rf .foo` has no surface deny (hook owns it) | same |
| 4 | edge — compound | `yarn build && rm -rf dist` segment-level: no deny segment; `echo ok && rm -rf ~` still hits `rm -rf ~*` deny | compound-safe passes; compound-destructive denied | same |
| 5 | invariant | claude `permissions.deny` loses `Bash(rm -rf:*)`, keeps the four hard rm entries + all git/dd/mkfs/fork-bomb entries | exact set match | rendered `templates/.claude/settings.json` |
| 6 | regression | hook still gates generic rm: `block-dangerous.mjs` `evaluate()` on `rm -rf random-dir` → ask (chain env `UKIT_HOOK_CHAIN_RUNNER=1`) / deny (direct); `rm -rf dist` inside realpath-able fixture root → code 0 | generic gated, allowlisted passes | existing `tests/hooks/blockDangerous*.test.js` — extend only if a case is missing |
| 7 | unit | `compilePermissionPolicy` deny array no longer contains `Bash(rm -rf:*)`/`rm -rf *`/`rm -rf` for any host; all other canonical ids present | deny list shrinks by exactly the rm-rf-any entries | direct import |

## Test Files

- `tests/manifest/c41RmDenyScope.test.js` — cases 1-5 (parse rendered YAML/JSON, semantic assertions not byte-diff).
- `tests/hooks/blockDangerousModule.test.js` — case 6 (extend; skip if already covered — verify first, do not duplicate).
- `tests/core/permissionPolicy.test.js` — case 7 (extend).

## Verification Commands

```bash
yarn test tests/manifest/c41RmDenyScope.test.js
yarn test tests/manifest/c38ApprovalInvariants.test.js tests/manifest/c33ApprovalSurface.test.js tests/manifest/c34ApprovalMode.test.js
yarn test tests/core/permissionPolicy.test.js
yarn test tests/hooks/blockDangerousModule.test.js tests/hooks/blockDangerous.test.js tests/hooks/ompHookBridge.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS fresh.
- [ ] Rendered surfaces contain zero generic-rm deny; four hard rm entries intact.
- [ ] `c38ApprovalInvariants` updated in the same commit (no stale expectation).
- [ ] No change to `eval` approval, protected-file guards, or hook verdict logic.
- [ ] Reviewer verdict APPROVED / APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: narrowed rendered surfaces + `CANONICAL_DENY` (16 → 15 entries)
  that TASK-003 (doctor deny-loss check) and TASK-004 (posture suite) assert
  against. Report field names unchanged.

---

## Discussion

### 2026-09-20 · planner · claude-opus-4-6 (unic-smart)
Rationale for removing the catch-all (C38 tension, recorded for reviewer):
the static deny was "defence in depth" but it outranked the hook's
allowlist, so it blocked routine cleanup — the user's exact complaint.
Post-change the generic-rm gate is the fail-closed hook (crash/timeout/
unparseable → deny), so no rm opens up; only the allowlisted regenerable
set passes. Non-allowlisted `rm -rf <dir>` stays gated — matches the
user's "xoá nhiều thứ" bar.

---

<!-- Phase 3 executor appends `## Executor Report` below this line. -->

## Executor Report

- EXECUTOR_TOOL: Claude Code (Agent tool, isolated worktree `.claude/worktrees/agent-a7612a4a886b91bd6`)
- EXECUTOR_MODEL: claude-sonnet-4-6 (unic-code)
- EXECUTOR_SUBAGENT: general-purpose fork lane (worktree isolation)
- RED_OUTPUT (fresh, pre-implementation, `yarn test tests/manifest/c41RmDenyScope.test.js`):

  ```
   FAIL  tests/manifest/c41RmDenyScope.test.js > case 1 — safe-cleanup rm targets hit no deny on rendered omp surface
  AssertionError: deny pattern still covers rm -rf dist — expected [] to equal ["rm -rf dist"]
   FAIL  tests/manifest/c41RmDenyScope.test.js > case 4 — compound commands
  AssertionError: expected ["rm -rf dist"] toEqual []
   FAIL  tests/manifest/c41RmDenyScope.test.js > case 5 — claude permissions.deny set
  AssertionError: generic rm catch-all must be gone: expected true to be false
   Test Files  1 failed (1)
        Tests  7 failed | 5 passed (12)
  ```

### What changed

- `templates/.omp/config.yml` — deleted `- match: "rm -rf *" / approval: deny`; rewrote the comment block to state the block-dangerous hook (via TASK-004's bridge) is the authority for generic `rm -rf`, its safe-cleanup allowlist + realpath containment decides, and the four hard rm denies stay.
- `templates/.claude/settings.json` — removed `"Bash(rm -rf:*)"` from `permissions.deny`; the four hard rm entries + all git/dd/mkfs/fork-bomb entries unchanged.
- `src/core/permissionPolicy.js` — removed `rm-rf-any` from `CANONICAL_DENY` (16 → 15 entries). `compilePermissionPolicy` untouched.
- `.omp/config.yml` (gitignored live render artifact) — mirrored the template edit so live-surface tests assert the new deny set.
- `tests/manifest/c41RmDenyScope.test.js` — NEW; cases 1–5 (segment-level glob matcher, compound splitting, claude exact-set assertion).
- `tests/manifest/c38ApprovalInvariants.test.js` — inspected: it never asserted `rm -rf *` / `Bash(rm -rf:*)` (CLAUDE_DENY_REQUIRED lists only hard entries); no stale expectation to drop.
- `tests/manifest/c33ApprovalSurface.test.js`, `tests/manifest/c34ApprovalMode.test.js` — dropped `'rm -rf *'` from `OMP_DENY_PATTERNS` (the only stale expectation; hard denies + all destructive patterns still asserted).
- `tests/manifest/c38NoFreezeMatrix.test.js` — removed the stale `rm-rf-any` key from `RECOVERY_POSTURE` (map is iterated over live `CANONICAL_DENY` ids; stale key kept would be dead expectation).
- `tests/hooks/blockDangerousModule.test.js` — added `rm -rf random-dir` to `DANGEROUS_CORPUS` (case 6 literal coverage: generic non-allowlisted dir still gated — ask under chain marker, deny direct).
- `tests/core/permissionPolicy.test.js` — case 7: no host deny contains `Bash(rm -rf:*)`/`rm -rf *`/`rm -rf`; frozen expected-id list of the remaining 15 canonical entries.

### Verification (all fresh this turn)

```
yarn test tests/manifest/c41RmDenyScope.test.js
  → 12/12 PASS
yarn test tests/manifest/c38ApprovalInvariants.test.js tests/manifest/c33ApprovalSurface.test.js tests/manifest/c34ApprovalMode.test.js
  → 33/33 PASS (4 files incl. c41 in same run)
yarn test tests/core/permissionPolicy.test.js
  → 9/9 PASS
yarn test tests/hooks/blockDangerousModule.test.js tests/hooks/blockDangerous.test.js tests/hooks/ompHookBridge.test.js
  → 241/241 PASS
# regression batch (files that referenced the removed pattern):
yarn test tests/manifest/c38NoFreezeMatrix.test.js tests/core/ompConfigMerge.test.js tests/core/unattendedDoctor.test.js tests/cli/doctorCommand.test.js
  → 108/108 PASS
```

### Notes for reviewer

- Worktree required live-artifact seeding: `.omp/config.yml` and `.omp/hooks/pre/ukit-bridge.js` are gitignored render artifacts absent in a fresh worktree; seeded from the main checkout, then `.omp/config.yml` edited to match the new template (exactly what a post-change `ukit install` render produces).
- Coverage not weakened: every non-allowlisted `rm -rf <dir>` still gated by the fail-closed hook (deny direct / ask→block via bridge); hook tests prove `rm -rf random-dir` still blocks.
- No change to eval approval, protected-file guards, or hook verdict logic.

## Reviewer Verdict

- Verdict: **approved**
- Reviewer: claude-opus-4-6 (unic-smart) — P4 review, cycle-41
- Date: 2026-09-20

### Findings

1. **No destructive pattern lost.** `CANONICAL_DENY` retains all 15 non-catch-all
   entries: `git-reset-hard`, `git-push-force`(+`-f` short, `with-lease`),
   `git-clean-fd`, `git-checkout-dot`, `git-restore-dot`, `rm-rf-root`,
   `rm-rf-home`, `rm-rf-parent`, `rm-rf-dot`, `dd-raw-device`,
   `write-raw-device`, `mkfs`, `fork-bomb`. Rendered surfaces match: omp
   `bash.patterns` keeps 14 deny entries incl. all four hard rm denies; claude
   `permissions.deny` drops only `Bash(rm -rf:*)`. Nothing else removed.
2. **Fail-closed hook is intact and is real authority for generic rm.**
   `block-dangerous.mjs` `evaluate()` → `emitDangerous(REASON_GENERIC_RM)` for
   non-allowlisted `rm -rf <dir>` (incl. `rm -rf random-dir`, `rm -rf .foo`,
   `rm -rf ..x`), emitting `deny` direct / `ask` under
   `UKIT_HOOK_CHAIN_RUNNER` (omp bridge then blocks). TIMEOUT_REFUSAL /
   CRASH_REFUSAL / salvage refusal all return blocking verdicts — no fail-open
   path. Containment gate (canonical path inside project root) prevents
   allowlist escape; `rm -rf dist`/`node_modules` pass only via that check.
3. **Compound segment semantics verified in tests** (c41 case 4): safe
   `&& rm -rf dist` ungated, `&& rm -rf ~` still denied at surface AND hook.
4. **Re-verified this review:** `yarn vitest run
   tests/manifest/c41RmDenyScope.test.js tests/core/ompConfigMerge.test.js
   tests/core/permissionPolicy.test.js
   tests/manifest/c38ApprovalInvariants.test.js` → 50/50 PASS;
   `tests/hooks/blockDangerous*.test.js + ompHookBridge` → 241/241 PASS.

### Minor observations (non-blocking)

- `rm -rf ~*` (omp) is a glob — `rm -rf ~user` also denies; stricter than
  before but only tighter, not a loss.
- `.omp/config.yml` live artifact was mirrored but is gitignored — correct;
  real installs re-render from template.
