# PLAN — C34: omp approval prompts persist under user bypass/yolo

## 1. Intent

User report (verbatim): "Khi xài omp, tôi bị hỏi nhiều lắm kiểu này nè. Có cách
nào set auto approve không. Tôi đã set bypass omp rồi nhé, mà vẫn hiện ra" —
omp approval prompts keep firing despite the user's global/runtime bypass.

P0 answer (recorded verbatim, the single ask window for this pipeline):
**"yolo here + template yields"** — set `approvalMode: yolo` in THIS repo's
installed `.omp/config.yml`; in `templates/.omp/config.yml` REMOVE the
`approvalMode` key entirely so the end user's own global/runtime approvalMode
wins after `ukit install`. Template comment must document: omission = user
choice wins; **review-verified correction** — an absent `approvalMode` resolves
to omp's schema default `yolo` (not a prompting floor), so unconfigured
installs also run prompt-free, gated only by the `bash.patterns` deny set,
`tools.approval` overrides, and the bridge deny chain.

*Premise note (Round-1 review): the P0 answer assumed "omission falls back to a
safe/prompting omp default". Verified against the installed binary the real
fallback is `yolo`. Design unchanged — omission is still the only mechanism
that lets user choice win (keeping `write` would reproduce this exact bug for
yolo users) — but the residual risk (fresh installs auto-approve everything
but the deny set) is recorded in SPEC §1.3/FR-004 and flagged here for user
re-confirmation at the cycle report.*

Intent: eliminate the last omp-side interactive-prompt surface for this repo
(the project-pinned `approvalMode: write` that overrides user bypass), without
weakening any deny chain, and without forcing yolo on end users of the
template.

## 2. Scope

In:
- `.omp/config.yml` — `tools.approvalMode: write` → `yolo` + explanatory comment.
- `templates/.omp/config.yml` — remove `approvalMode` key + explanatory comment.
- `tests/manifest/c34ApprovalMode.test.js` — new test file (FR-003).
- `docs/AI_REPORT/AI_FREEZE_AUDIT.md` — refresh stale `.omp/config.yml` row,
  add C34 residual-surface row (FR-004).
- `tests/consistency/c33FreezeAudit.test.js` — widen fixed-row citation regex
  to accept C34 task ids (FR-005).

Out (explicit):
- opencode `bash."*":"ask"` flip — needs deny-set expansion decision (new P0
  question); recorded as `needs_breakdown` follow-up row in the audit.
- Unrendered `{{compact.autoCompactWindow}}` literal in the live config —
  pre-existing; audit notes it, no fix this cycle.
- Install `overwrite_with_backup` semantics, hook scripts, bridge code — all
  verified non-prompting (SPEC §1.2).

## 3. Approach

- **D1 — repo pin, template omission.** The installed file is maintainer-local:
  pin `yolo` so this repo stops prompting immediately. The template must NOT
  ship a mode at all: any key there overrides the end user's global/runtime
  choice (omp precedence defaults < global < project < runtime). Omission is
  the only mechanism that lets user choice win — and its floor is permissive:
  review-verified against the installed binary, an absent `approvalMode`
  resolves to schema default `yolo`, so unconfigured installs get zero prompts
  (gated only by the deny set + bridge). Recorded as accepted residual risk,
  not a "safe default".
- **D2 — divergence is deliberate, and temporary.** Live and template configs
  will differ by exactly one key. That is the chosen design, not drift: the
  next `ukit update` inside this repo will overwrite `.omp/config.yml`
  (managedPath, `overwrite_with_backup`) and drop the pin — acceptable per P0
  (user's runtime/global yolo then governs; re-pinning is one line). The live
  file's comment must say this so a future maintainer isn't surprised.
- **D3 — safety posture unchanged.** `bash.patterns` 15-deny + trailing allow,
  `tools.approval.{bash,eval}: allow`, and the bridge `ask`→block conversion
  are untouched. Under yolo, `deny` still blocks; `ask` from chain scripts
  still becomes a reasoned block (bridge has no native ask) — it never becomes
  an interactive prompt. Verified at `ukit-bridge.js:296-308`.
- **D4 — tests encode the new invariant asymmetrically.** Repo = `yolo`;
  template = key absent. `c33ApprovalSurface.test.js` stays green untouched
  (it asserts eval≠prompt + deny set + opencode allowlist — none of which
  change); the new `c34ApprovalMode.test.js` owns the approvalMode assertions
  plus a "no `prompt` value anywhere in either file" sweep.
- **D5 — audit truthfulness.** `AI_FREEZE_AUDIT.md`'s existing `.omp/config.yml`
  row claims the `write` fallthrough is the deliberate posture — now stale;
  update it in place and add one C34 row covering: approvalMode fixed
  (`fixed (TASK-006)`), residual surfaces enumerated with verdicts, opencode
  catch-all flagged `needs_breakdown` follow-up. The freeze-audit test's
  citation regex (`/TASK-00[1-4]/`) widens to `/TASK-\d+/` — the contract is
  traceability, not those four ids.

## 4. Test Plan (TDD)

New file `tests/manifest/c34ApprovalMode.test.js`:

| # | Type | Test | Expected |
|---|------|------|----------|
| 1 | happy | `.omp/config.yml` pins `tools.approvalMode === 'yolo'` (unconditional — the file is repo-committed) | PASS after edit; RED before (currently `write`) |
| 2 | happy | parsed template `tools` object has NO `approvalMode` own-key | PASS after edit; RED before |
| 3 | edge | neither file contains any `prompt`-valued approval entry (parsed `tools.approval.*`, `bash.patterns[*].approval`, `tools.approvalMode`) | PASS — guards against reintroducing the prompt class |
| 4 | edge/boundary | `approvalMode` survives in the template ONLY as comment prose: parsed `tools` lacks the key AND the raw file still contains the token `approvalMode` (the FR-002 mandated comment naming the real `yolo` default) — catches both silent key re-add and missing documentation | PASS |
| 5 | regression | all 15 deny patterns + trailing `*` allow unchanged in both files (reuse OMP_DENY_PATTERNS set) | PASS — no safety shrink |

Existing suites that must stay green: `tests/manifest/c33ApprovalSurface.test.js`
(35 assertions — iterated live+template, untouched semantics),
`tests/consistency/c33FreezeAudit.test.js` (after regex widen),
`tests/hooks/ompHookBridge.test.js` (ask→block behavior),
`tests/consistency/mappingFingerprint.test.js` + `ompContextLayer.test.js`
(read template config — modelRoles block untouched).

## 5. Verification Commands

```bash
yarn test tests/manifest/c34ApprovalMode.test.js
yarn test tests/manifest/c33ApprovalSurface.test.js
yarn test tests/consistency/c33FreezeAudit.test.js
yarn test tests/hooks/ompHookBridge.test.js
yarn test tests/consistency/mappingFingerprint.test.js tests/consistency/ompContextLayer.test.js
# wave-boundary regression net per RULES.md: full yarn test at cycle end
yarn test
```

## 6. Acceptance

- `.omp/config.yml`: `approvalMode: yolo` with comment covering precedence win,
  deny-chain survival, and the update-overwrite caveat.
- `templates/.omp/config.yml`: no `approvalMode` key; comment covers
  omission-rationale (user choice wins; absent key = omp schema default
  `yolo`, so unconfigured installs are prompt-free — residual risk stated;
  deny chain intact).
- New test green; all listed existing tests green; no deny-set diff.
- Audit doc: stale row corrected, C34 row added, all verdicts in ALLOWED
  labels, `fixed` rows cite real task ids under the widened regex.
- INDEX shows C34 tasks reaching `done`; lane-B rows untouched.

## Plan Review Log

### Round 1 — Issues Found (independent plan review, 2026-09-20)

1. **Blocking — the "safe floor" claim is false.** Verified against the
   installed omp binary (`/Users/lenk/.local/bin/omp`): the settings schema
   declares `"tools.approvalMode": { values: [always-ask, write, yolo],
   default: "yolo" }` and the resolver returns `AGi(s) ? s : "yolo"` — i.e.,
   **when the key is absent, omp's own default is `yolo`, the most permissive
   mode** (only an entirely absent settings object yields `always-ask`, not a
   real-world case). PLAN §1/§3-D1 and SPEC §0/§1.3/FR-002 all claim "omp's own
   default remains the safe floor" — wrong. Consequence: for an end user with
   NO global/runtime approvalMode, template omission silently upgrades the
   install from `write` to effective `yolo`; the only remaining gates are the
   `bash.patterns` deny set, `deny`/`prompt` user policies, and the bridge
   (verified: `tools.approval` overrides "are honored in every approval mode",
   so deny still blocks and prompt entries would still prompt). Omission is
   still the only mechanism that lets user choice win — keeping `write` would
   reproduce this same bug for yolo users — so the design can stand, BUT:
   (a) the shipped template comment + FR-002 + SPEC §0 must state the true
   behavior ("absent → user global/runtime wins; if unset, omp default `yolo`
   applies, gated only by the deny set"), not "safe floor"; (b) the residual
   risk (fresh installs auto-approve everything but the 15 deny patterns)
   should be recorded explicitly in the FR-004 audit row and likely needs a
   one-line user re-confirmation, since the P0 decision was premised on a safe
   fallback.
2. **Test-table row 4 self-contradicts.** Its title asserts "raw template text
   has no `approvalMode` token at all" but the decided behavior is parsed-YAML
   key absence — and FR-002's mandated explanatory comment will itself contain
   the token `approvalMode`, so the title's version fails by construction.
   Reword the row (e.g. "parsed template `tools` has no `approvalMode` key;
   comments may name it") so the executor doesn't implement the title.
3. **Minor consistency nit:** FR-003(a) hedges live-file assertion with
   "(when present)" while PLAN test #1 asserts unconditionally — pick one
   (the file is repo-committed, so unconditional is fine).
4. Verified OK: root cause (`approvalMode: write` at both config :18),
   bridge ask→block conversion (`ukit-bridge.js:296-308`), regex at
   `c33FreezeAudit.test.js:83` `/TASK-00[1-4]/`, all cited test files exist,
   opencode/claude/codex surfaces enumerated with sound deferrals, wave
   dependency 006→007 correct, no deny-set shrink.

#### Planner resolution (2026-09-20)

1. "Safe floor" claim removed everywhere: SPEC §0/§1.3/FR-002, PLAN §1/§3-D1,
   §6, TASK-006 acceptance + test table now state the verified truth — absent
   `approvalMode` ⇒ schema default `yolo`; unconfigured installs run
   prompt-free gated only by the deny set + bridge. Residual risk recorded
   explicitly in SPEC §1.3, FR-004 (audit-row Notes requirement), and a
   premise note in PLAN §1 flagging it for user re-confirmation at cycle end.
   Design unchanged (omission is still the only way user choice wins).
2. Test-table row 4 rewritten to the consistent assertion: parsed `tools`
   lacks the key AND raw template retains the `approvalMode` token inside the
   mandated comment — same change applied in TASK-006 §Test Cases.
3. FR-003(a) and PLAN test #1 now both assert the live file unconditionally
   (repo-committed); the existsSync-guard edge case was dropped from
   TASK-006's table since the file cannot be absent here.

### Round 2 — Approved (independent plan review, 2026-09-20)

All Round-1 findings verified resolved; no new inconsistencies introduced.

1. "Safe floor" claim fully corrected and consistent across SPEC §0/§1.3/
   FR-002/FR-004, PLAN §1 (incl. premise note)/§3-D1/§6, TASK-006 acceptance +
   test table, TASK-007 acceptance: absent `approvalMode` ⇒ schema default
   `yolo`; residual risk (unconfigured installs auto-approve all but the 15
   deny patterns + bridge chain) explicitly recorded in SPEC §1.3, FR-004
   Notes requirement, TASK-007 acceptance, and flagged for user
   re-confirmation at cycle report (PLAN §1).
2. Test-table row 4 no longer self-contradicts — PLAN §4 row 4 and TASK-006
   row 3 both assert parsed-key absence AND raw-token presence in the
   mandated comment; catches both silent re-add and missing docs.
3. FR-003(a) consistent — unconditional live-file assertion in FR-003(a),
   PLAN test #1, TASK-006 row 1; "(when present)" hedge gone.
4. Full checklist re-run: Completeness (FR-001..005 mapped to TASK-006/007,
   scope in/out explicit), Consistency (regex widen `/TASK-\d+/` uniform;
   deny-set preservation asserted in both files; wave 006→007 sound),
   Clarity (executor-facing wording unambiguous), Scope/YAGNI (opencode flip
   and `{{compact.*}}` literal correctly deferred), spec quality OK. Minor
   non-blocking nit: PLAN §4 orders rows 3/4 opposite to TASK-006 rows 3/4 —
   same assertions, ordering only.

## Planner Report

PLANNER_MODEL: unic-smart — reported under the UNIC gateway alias per
`.omp/config.yml` modelRoles (stable provider-neutral name; hidden backend ID
not exposed to the agent). Authored by the main-session orchestrator lane
acting as handoff-planner.
