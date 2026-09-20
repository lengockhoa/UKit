# SPEC — C34: omp approval prompts persist under user bypass/yolo

## 0. Problem

User report (verbatim): "Khi xài omp, tôi bị hỏi nhiều lắm kiểu này nè. Có cách
nào set auto approve không. Tôi đã set bypass omp rồi nhé, mà vẫn hiện ra" —
omp keeps showing approval prompts even though the user already set a global /
runtime bypass (yolo) mode. Screenshot showed the omp approval-prompt UI.

Root cause (verified): this repo's `.omp/config.yml` pins
`tools.approvalMode: write`. omp precedence is defaults < global < project <
runtime — the **project-level key wins inside this repo**, so write/edit tool
calls and every compound bash command (`&&`, `;`, `|` — they fall through
`bash.patterns` to `approvalMode` per the in-file comments) still prompt.
Evidence: `docs/archive/status/STATUS-2026-09-19.md:1040-1041` records the same
finding ("this repo's .omp/config.yml (approvalMode: write) always wins inside
this project, which is why yolo never applies").

User decision (P0, recorded in PLAN.md §1): **"yolo here + template yields"** —
installed `.omp/config.yml` → `approvalMode: yolo`; `templates/.omp/config.yml`
→ remove the `approvalMode` key entirely so a fresh `ukit install` lets the end
user's own global/runtime approvalMode win (omission = user choice wins;
**review-verified against the installed omp binary**: an absent `approvalMode`
resolves to schema default `yolo` — NOT a prompting floor — so unconfigured
installs also run prompt-free, gated only by the deny set + bridge; that
permissive floor is the recorded residual risk).

## 1. Verified evidence (planner code reads, 2026-09-20)

### 1.1 The pinned key — CONFIRMED root cause

Both `.omp/config.yml:18` and `templates/.omp/config.yml:18` carry
`tools.approvalMode: write`, byte-identical files otherwise. The in-file
comments (:30-37) document that any compound command not caught by a
`deny`/`prompt` entry "falls through to `tools.approvalMode`" — i.e. `write`
prompts on every `a && b`, on every write/edit tool call, and on any tool
without an explicit `tools.approval.<tool>` key.

### 1.2 Other omp prompt-capable surfaces — enumerated

| Surface | State | Prompts under yolo? |
|---|---|---|
| `tools.approvalMode: write` | the bug | yes — fixed by this cycle |
| `tools.approval.{bash,eval}` | both `allow` | no |
| `bash.patterns` | 15 `deny` + trailing `*` `allow`; **no `prompt` entries** | no (deny = block, not prompt) |
| bridge `ask` verdicts | `templates/.omp/hooks/pre/ukit-bridge.js:296-308` converts `ask` → `block:false + ask:true` surfaced as a **block with reason + display note** — omp has no native ask | no — produces a block, never an interactive prompt |
| hooks emitting `permissionDecision:"ask"` | `block-dangerous.sh:163`, `protect-files.sh:151` (omp chain only, behind `UKIT_HOOK_CHAIN_RUNNER`) | no — routed through the bridge conversion above |

Conclusion: `approvalMode` is the ONLY remaining omp-side interactive-prompt
surface. Setting it to `yolo` closes the class.

### 1.3 Template install semantics

`src/core/buildPlan.js`/`applyPlan.js`: `.omp/config.yml` is a managedPath
(`src/cli/adapters.js:51`) installed with `overwrite_with_backup`. Removing
`approvalMode` from the template means: fresh installs ship no project-level
mode → the user's global/runtime mode applies when set; otherwise omp's
schema default `yolo` applies (review-verified: settings schema
`default: "yolo"`, resolver `AGi(s) ? s : "yolo"`). **Residual risk**: an end
user with NO global/runtime mode silently goes from `write` to effective
`yolo` — auto-approving everything except the 15 `bash.patterns` deny entries,
`tools.approval` overrides (honored in every mode), and the bridge deny chain.
Omission remains the only mechanism that lets user choice win; the risk is
recorded in FR-004 and flagged for user re-confirmation in PLAN §1.
**Trade-off to
document**: after any future `ukit update` *inside this repo*, the managed
overwrite will drop the repo's `yolo` pin again (template has no key) — the pin
is a maintainer-local convenience, re-pinnable or covered by runtime/global
yolo. Accepted per the user's P0 decision.

### 1.4 Adjacent-host surfaces (context, not all in scope)

- `opencode.json` / `templates/adapter-presets/opencode/opencode.template.json`:
  `agent.build.permission.bash."*": "ask"` catch-all retained by C33 TASK-001
  as documented safe default (deny set there is thin: only `git clean`,
  `git reset`, `rm *` — flipping to allow needs a deny-set expansion decision,
  out of scope, recorded as follow-up). `agent.plan.permission.{edit,bash}: "ask"`
  is the read-only plan agent — intentional.
- `.claude/settings.json`: `defaultMode: bypassPermissions`; only 3 deliberate
  `ask` entries (`gh pr create`, `gh pr comment`, `gh issue comment`) — human
  gates by design, keep.
- `tests/consistency/c33FreezeAudit.test.js` requires `fixed`-verdict rows in
  `AI_FREEZE_AUDIT.md` to cite `/TASK-00[1-4]/` — hardcoded to C33 ids; a C34
  `fixed` row requires widening that regex (traceability intent preserved).
- Live `.omp/config.yml:100` still carries the literal
  `{{compact.autoCompactWindow}}` placeholder (file was copied unrendered) —
  pre-existing wrinkle; audit task must note whether omp tolerates it, NOT fix
  it in this cycle.

## 2. Requirements

- **FR-001** — `.omp/config.yml` (installed): `tools.approvalMode: write` →
  `yolo`, with a comment explaining: project key wins over global/runtime, yolo
  = no interactive approval prompts, deny patterns + bridge deny chain still
  gate dangerous ops, and the pin may be dropped by a future `ukit update`
  (managed file, `overwrite_with_backup`) — re-pin or rely on global/runtime.
- **FR-002** — `templates/.omp/config.yml`: remove the `approvalMode` key
  entirely; add a comment documenting that omission is deliberate — the end
  user's global/runtime approvalMode wins after install; **when the user set
  nothing, omp's schema default `yolo` applies** (verified against the
  installed binary — absent key resolves to `yolo`, not a prompting floor), so
  unconfigured installs auto-approve everything except the `bash.patterns`
  deny entries, `tools.approval` overrides, and the bridge deny chain, which
  gate dangerous operations regardless of mode.
- **FR-003** — new test `tests/manifest/c34ApprovalMode.test.js`: asserts
  (a) `.omp/config.yml` has `tools.approvalMode === 'yolo'` (unconditional —
  the file is repo-committed),
  (b) `templates/.omp/config.yml` has **no** `tools.approvalMode` key,
  (c) no `approval: prompt` / `prompt`-valued entries anywhere in either file's
  tools/bash surfaces, (d) the 15-pattern deny set is unchanged.
- **FR-004** — residual prompt-surface audit: update
  `docs/AI_REPORT/AI_FREEZE_AUDIT.md` — refresh the stale `.omp/config.yml` row
  (it still claims fallthrough to `approvalMode: write` is the deliberate
  posture), add a C34 row recording the approvalMode fix + the enumerated
  residual surfaces with verdicts (bridge ask→block verified non-prompting;
  opencode `"*":"ask"` recorded as `needs_breakdown` follow-up — flipping it
  needs a deny-set expansion decision that is a new P0 question; opencode plan
  agent + claude gh-ask entries verified intentional). **The C34 row's Notes
  must record the review-verified residual risk**: template omission yields
  effective `yolo` for end users with no global/runtime mode — fresh installs
  auto-approve everything but the 15 deny patterns + bridge chain.
- **FR-005** — widen `tests/consistency/c33FreezeAudit.test.js` citation regex
  from `/TASK-00[1-4]/` to `/TASK-\d+/` (or C34-inclusive equivalent) so C34
  `fixed` rows keep traceability.

## 3. Constraints

- Do NOT touch the 15 `bash.patterns` deny entries or the trailing `*` allow.
- Do NOT touch `tools.approval.{bash: allow, eval: allow}`.
- Do NOT change `modelRoles`, `memory.backend: off`, `compaction` block.
- Do NOT touch lane-B rows in INDEX.md (TASK-233..236 — peer session).
- Do NOT flip opencode `bash."*":"ask"` in this cycle — separate decision.
- `AI_FREEZE_AUDIT.md` verdict labels restricted to the four ALLOWED values.
- Keep template↔installed `eval`/deny surfaces consistent with
  `c33ApprovalSurface.test.js` (it iterates live+template).

## 4. Out of scope

- opencode `bash."*":"ask"` → `allow` flip + deny-set expansion (needs its own
  P0 decision — recorded as follow-up).
- Rendering `{{compact.autoCompactWindow}}` in the live file (pre-existing;
  audit notes it only).
- Changing install `overwrite_with_backup` semantics for `.omp/config.yml`.
- Any hook script or bridge code changes — verified non-prompting already.
- `docs/AI_REPORT/AI_FREEZE_AUDIT.md` wholesale rewrite — only the stale
  `.omp/config.yml` row + one new C34 row + regex support.

## 5. Task split

- **TASK-006** (S): FR-001 + FR-002 + FR-003 — both config files + new test.
- **TASK-007** (S): FR-004 + FR-005 — audit doc rows + freeze-audit regex.

Waves: W1 = TASK-006 · W2 = TASK-007 (depends on post-006 state for accurate
audit evidence).
