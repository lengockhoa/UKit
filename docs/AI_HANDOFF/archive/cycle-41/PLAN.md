# Handoff Plan — cycle-41: omp permission posture parity with Claude Code

Status: `planned`

## 1. Intent / Goal

Loosen omp permission prompts to match Claude Code posture: routine commands
(file edits, npm/yarn build/test/install, git non-destructive, `rm -rf` of
allowlisted cleanup dirs) must run without prompts; gates stay ONLY for
data-destruction/mass-deletion/secrets classes.

User verbatim (binding): "thường tôi chỉ lo lắng về xoá sạch data hay xoá
nhiều thứ thôi. chứ cũng chưa quan tâm mấy tới mấy cái lệnh edit hay npm
build này nọ đâu"

### Single-question window — answered by planner (unattended run, no human)

| Question | Chosen answer | Reasoning |
|----------|---------------|-----------|
| Q1: Does generic `rm -rf <non-allowlisted-dir>` stay gated? | **Yes** | "xoá nhiều thứ" = mass deletion — exactly the user's stated worry. The hook (`block-dangerous.mjs`) keeps gating it (ask→block on omp, deny on claude). Only allowlisted regenerable dirs (dist/build/coverage/.next/.nuxt/.turbo/tmp/temp/.cache/node_modules, realpath-contained in project root) auto-pass. |
| Q2: Does `tools.approval.eval` move to `allow`? | **No — keep `deny`** | eval payloads are code, not `tool_input.command` text — `bash.patterns` never sees them and `block-dangerous` extracts `command` (empty for eval) so the bridge cannot inspect them either. `allow` would be an ungated code-execution channel, violating the destructive-op bar. Knob `orchestration.allowUnsafeEval` stays the explicit opt-in. |
| Q3: Do protected-file guards (.env, yarn.lock, package-lock.json, node_modules/, .git/, settings.local.json, .ukit/storage/security/) stay gated? | **Yes** | Secrets + lockfile integrity are inside the user's "data" worry class; identical on claude (deny). Not a routine-edit surface. |
| Q4: Preserved user `bash.patterns` entries with `approval: prompt` — coerce to `deny` (current) or `allow`? | **`allow`** | Under `approvalMode: yolo` every command not explicitly denied already runs — coercing to `deny` silently makes a broad user pattern (worst case `*`) a global brick, which is the over-blocking the user reports. `allow` is behavior-identical to the trailing `*` allow; deny coercion only adds false blocks. |
| Q5: Should doctor verify `approvalMode` is actually pinned? | **Yes** | Today doctor only flags literal `prompt`/`ask` values; `approvalMode: write` or a missing pin slips through under `unattended` and reproduces C34's "every write/edit + compound command prompts" bug silently. |

## 2. Scope

- In scope:
  - `templates/.omp/config.yml` — remove `rm -rf *` catch-all deny (keep the
    four hard-deny rm entries), refresh comments.
  - `templates/.claude/settings.json` — remove `Bash(rm -rf:*)` (parity).
  - `src/core/permissionPolicy.js` — drop `rm-rf-any` from `CANONICAL_DENY`
    (non-hardDeny tier; the hook now owns generic rm gating).
  - `src/core/ompConfigMerge.js` — coerce preserved `prompt` patterns to
    `allow` instead of `deny`; keep reporting the coercion.
  - `src/core/permissionDoctor.js` — new check: under `unattended`, rendered
    `tools.approvalMode` must be `yolo` (FAIL `omp-approval-mode-not-pinned`);
    surface preserved/coerced patterns as warning detail.
  - Tests: `tests/manifest/c38ApprovalInvariants.test.js` (canonical list
    update), `tests/core/ompConfigMerge.test.js`, new
    `tests/core/permissionDoctor.test.js`, new
    `tests/manifest/c41OmpPosture.test.js`, extend
    `tests/hooks/blockDangerous*.test.js` if coverage gaps exist.
- Out of scope:
  - `eval` approval change (kept `deny` — Q2), protected-file guard changes,
    `handoff-model-guard`, `context-hardcap-gate`, `sensitive-data-guard`,
    bridge ask→block mechanics, omp-version detection, codex surfaces.
  - No new commands, no CLI surface changes.
- Risk surface (shared): `templates/.omp/config.yml` bash.patterns comment
  block; `CANONICAL_DENY` is asserted by `c38ApprovalInvariants.test.js` +
  doctor deny-loss check — all three must move together.
  `ompConfigMerge.js` prompt-coercion change touches the C35 unattended
  migration contract.

## 3. Approach

Root-cause finding (P2 verification of P1 suspects): the config surface is
already allow-by-default (`approvalMode: yolo` + all-allow tool map + `*`
allow pattern — C34/C35 fixed that). Remaining prompt/block sources on omp:

1. `rm -rf *` catch-all deny on both static surfaces fires BEFORE the
   hook's allowlist — `rm -rf dist`/`node_modules` is denied even though
   `block-dangerous` would allow it. This is the main "routine command
   blocked" class that also matches "edit/npm build" complaints when the
   model's cleanup step is refused. Fix: remove the catch-all; the
   fail-closed hook keeps gating every other `rm -rf`.
2. `ompConfigMerge` coerces preserved user `prompt` patterns to `deny` — a
   stale `*`-prompt in a user's `.omp/config.yml` becomes a global deny
   after `ukit update`. Fix: coerce to `allow`.
3. `eval: deny` — deliberate, kept (Q2).
4. Bridge `ask`→block on protected files / generic rm / model-guard /
   hard-cap — deliberate gates, kept (Q1/Q3).
5. Doctor blind spot: `approvalMode: write`/unpinned slips under
   `unattended`. Fix: pin-check.

## 4. Test Plan (REQUIRED — TDD-style)

| # | Loại | Tên test | File | Expect | Pre-state |
|---|------|----------|------|--------|-----------|
| 1 | invariant | routine commands resolve to allow on omp surface | `tests/manifest/c41OmpPosture.test.js` | `yarn test`, `npm run build`, `git commit -m x` → no deny/prompt pattern match; falls to `*` allow | rendered template |
| 2 | invariant | destructive commands still denied on omp surface | same | `rm -rf /`, `rm -rf ~`, `rm -rf .`, `rm -rf ..`, `git push --force`, `git reset --hard`, `git clean -fd`, `git checkout .`, `git restore .`, `dd if=/dev/`, `mkfs.`, fork bomb → deny | rendered template |
| 3 | edge (boundary) | `rm -rf *` catch-all absent; safe cleanup passes surface AND hook | same + `tests/hooks/blockDangerousModule.test.js` | surface: `rm -rf dist`/`rm -rf node_modules` matches no deny; hook `evaluate()` → code 0 inside project root | realpath-able fixture root |
| 4 | edge (compound) | compound non-destructive command not denied | `tests/manifest/c41OmpPosture.test.js` | `yarn build && git status` matches no deny entry → approvalMode fallback | rendered template |
| 5 | regression | generic `rm -rf <non-allowlisted>` still gated by hook | `tests/hooks/blockDangerousModule.test.js` | `rm -rf some-dir` → ask (chain) / deny (direct), never code-0 pass | chain env + direct env |
| 6 | unit | merge coerces `prompt` → `allow`, records it | `tests/core/ompConfigMerge.test.js` | preserved `docker *: prompt` → `allow` + `coercedPromptPatterns` (or renamed report field) contains it; `*`-prompt does not become global deny | fixture config with legacy patterns |
| 7 | edge (null/absent) | merge with no preserved patterns unchanged | same | report fields empty, rendered surface byte-stable | template-only existing config |
| 8 | unit | doctor FAILs unpinned approvalMode under unattended | `tests/core/permissionDoctor.test.js` | rendered `approvalMode: write`/missing → `omp-approval-mode-not-pinned` failure; `yolo` → pass | fixture `.omp/config.yml` + `.ukit/storage/config.json` |
| 9 | invariant | `CANONICAL_DENY` minus `rm-rf-any` still satisfies deny-loss | `tests/manifest/c38ApprovalInvariants.test.js` + doctor | all remaining canonical entries present on claude + omp surfaces | rendered surfaces |

Edge-case type coverage: boundary (allowlist edge) + compound parsing +
null/absent fixture + regression (generic rm gate). 

## 5. Verification Commands

```bash
yarn test tests/manifest/c41OmpPosture.test.js
yarn test tests/manifest/c38ApprovalInvariants.test.js
yarn test tests/core/ompConfigMerge.test.js tests/core/permissionDoctor.test.js
yarn test tests/hooks/blockDangerousModule.test.js tests/hooks/blockDangerous.test.js tests/hooks/ompHookBridge.test.js
yarn test:release-core   # floor — run at wave boundary
```

## 6. Acceptance Criteria

- [ ] `rm -rf dist|build|node_modules|…` (allowlist, in-root) passes both
      surfaces + hook; `rm -rf <other>` still gated by hook; `rm -rf /|~|.|..`
      still hard-denied on both surfaces.
- [ ] Routine commands (edit/write/npm/yarn/git-non-destructive/compound) have
      no prompt/ask/deny surface path under unattended.
- [ ] Preserved user `prompt` patterns coerce to `allow` (never `deny`) and
      are reported.
- [ ] `ukit doctor` FAILs when rendered `approvalMode` ≠ `yolo` under
      `unattended`.
- [ ] All tests in §4 PASS fresh; `yarn test:release-core` green at wave end.
- [ ] Docs: WORKLOG entry; `docs/UKIT_INTERNALS.md` permission section updated
      if posture text mentions the `rm -rf *` catch-all.

## 7. Task Split (Phase 2 — TDD-embedded, MANDATORY)

| ID | Title | Size | Deps |
|----|-------|------|------|
| TASK-001 | Narrow generic `rm -rf` static deny to hard-deny set (both surfaces + canonical) | M | — |
| TASK-002 | ompConfigMerge: coerce preserved `prompt` patterns → `allow` | S | — |
| TASK-003 | permissionDoctor: approvalMode pin-check under unattended + coercion surface audit | M | TASK-002 |
| TASK-004 | c41 posture invariant suite + prompt-source audit findings | M | TASK-001 |

Wave plan: wave 1 = TASK-001 + TASK-002 (independent files); wave 2 =
TASK-003 + TASK-004.

## Planner Report

- PLANNER_MODEL: claude-opus-4-6 (unic-smart)
- PLANNER_TOOL: claude-code
- Date: 2026-09-20
- Notes: P1 suspects verified against source. Root cause is NOT the approval
  map/mode (already yolo+allow); it is (a) the `rm -rf *` static catch-all
  outranking the hook allowlist, (b) merge prompt→deny coercion of preserved
  user patterns, (c) a doctor blind spot on unpinned approvalMode. `eval`
  stays `deny` — its payload is invisible to the text-level gates.
