# PLAN — C33: AI freezes mid-task (stalls, YOLO prompts, silent API waits)

## 1. Intent

User reports the AI "đứng im" mid-task across three surfaces: (a) Claude Code
stops mid-task needing repeated "tiếp tục", (b) omp prompts approve/confirm
despite YOLO/auto-bypass, (c) API waits are silent with no user-facing status.
Success = every failure surface audited with a verdict, the confirmed defects
fixed without weakening fail-closed posture, and shipped guidance that makes
waits/errors visible and harness-agnostic.

## 2. Scope

In scope (verified evidence in SPEC §1):
- omp bridge `ask`→`block` dead-end (`.omp/hooks/pre/ukit-bridge.js` + template).
- `.omp/config.yml` approval surface (`approvalMode`, `approval.eval`) + template.
- `opencode.json` bash ask catch-all + `adapter-presets` template.
- Truncated-payload `ask` policy: salvage-parse in `hook-input.sh` + the four
  gated hooks (block-dangerous, protect-files, sensitive-data-guard,
  context-hardcap-gate) — installed + template copies.
- Guidance additions in `templates/CLAUDE.md` + `templates/AGENTS.md`
  (wait-announce, error-verbatim, one-tool-call-per-message).
- Full failure-surface audit → `docs/AI_REPORT/AI_FREEZE_AUDIT.md`.

Out of scope: host harness internals (concatenation bug root fix), omp/opencode
approval-engine internals, gate semantic changes, npm release mechanics.

## 3. Approach

Evidence-first already done at plan time (SPEC §1 lists per-file verified
causes; stop/ledger machinery verified healthy — documented so the audit does
not re-churn it). Fixes land in four independent fix tasks plus one audit lane:

1. TASK-001 — approval surfaces (omp config + opencode template): drop
   `eval: prompt` to a YOLO-compatible setting, widen the routine-command
   allowlist, keep every deny rule. Pure config; smallest blast radius.
2. TASK-002 — omp bridge ask handling: make `ask` verdicts surface as a loud,
   actionable, user-visible outcome instead of a dead-end block; add a
   recovery hint ("re-send the command" / "payload too large") to the reason.
3. TASK-003 — truncated-payload salvage: `hook-input.sh` gains a bounded prefix
   salvage helper; the four gated hooks salvage `tool_name`/`tool_input` and
   run normal verdicts ONLY on complete field values (a partially-recovered
   `command`/`file_path` never reaches a verdict — a truncated dangerous string
   could parse benign → fail-open). DECISION (review R1-1): unrecoverable or
   incomplete decision field → `deny`, not `ask` — under Claude Code
   `bypassPermissions` an `ask` auto-approves (SPEC §1.1), so `deny` is the
   only verdict both hosts treat as closed. This fixes BOTH the omp freeze
   AND the Claude-side under-verification hole; under omp the deny surfaces
   visibly per TASK-002's actionable-reason contract.
4. TASK-004 — guidance: waiting/error/one-tool-call rules in shipped templates.
5. TASK-005 — audit report covering ALL surfaces (hooks, ledger, bridge,
   permission configs, harness bug) with per-surface verdicts; runs last,
   consumes verdicts from TASK-001..004.

Alternatives rejected: removing `ask` posture entirely (breaks fail-closed);
disabling hooks (user wants surfaces fixed, not bypassed); retry-loops inside
hooks (host owns API retry; hooks can't observe it).

## 4. Test Plan

- Happy path: truncated-but-salvageable payload → gate runs normal verdict;
  normal payload paths unchanged (`yarn test` green).
- Edge 1 (unrecoverable): payload truncated inside `tool_input.command` →
  `deny` (fail-closed on BOTH hosts — `ask` would auto-approve under
  `bypassPermissions`); omp surfaces it visibly per TASK-002. A partial
  `command`/`file_path` value must never reach a verdict.
- Edge 2 (boundary): payload exactly at 2MB cap / staged-pre-EOF-stall flag →
  salvage attempted, verdict consistent with COMPLETE recoverable fields only
  (partial values → deny path per Edge 1).
- Edge 3 (concurrency/dedup): parallel Stop invocations and chain asks keep
  single-decision semantics (existing stopCoordinator tests must stay green).
- Regression: truncated-dangerous command that IS salvageable → deny still
  emitted (security posture check, not just liveness).
- Full `yarn test` at wave boundary = regression net per RULES.md.

## 5. Verification Commands

```bash
yarn test tests/hooks/permissionDecisionEmit.test.mjs tests/hooks/ompHookBridge.test.js \
  tests/hooks/blockDangerous.test.js tests/hooks/protectFiles.test.js \
  tests/hooks/sensitiveDataGuard.test.js tests/hooks/contextHardcapGate.test.js \
  tests/hooks/hookInputBounds.test.js
yarn test   # wave boundary
# manual: staged-payload fixture replay per gate (scripts in test files)
```

## 6. Acceptance

- [ ] omp `ask` verdicts no longer dead-end: visible + actionable, YOLO-safe.
- [ ] `.omp/config.yml` + `opencode.json`(+template) prompt surface reduced to
      documented-safe set; all deny rules intact.
- [ ] Salvage-parse: complete-field truncated payloads get real gate verdicts;
      unrecoverable/incomplete → `deny` on fail-closed gates (never `ask` —
      `bypassPermissions` would auto-approve it); no fail-open on
      block-dangerous; partial `command`/`file_path` never reaches a verdict.
- [ ] Guidance shipped in templates (wait/error rules + conditional one-call
      workaround present).
- [ ] `docs/AI_REPORT/AI_FREEZE_AUDIT.md` lists every surface + verdict.
- [ ] `yarn test` green; template/installed parity tests pass.
- [ ] Reviewer (model ≠ executor) approves each task.

## Plan Review Log

### Round 1 — 2026-09-20 · unic/unic-smart (P25PlanReview)
Status: Issues Found

COMPLETENESS:
  - none — problem, measured evidence, audit scope, fix contract (FR-002/FR-003), report contract (FR-004), verification (FR-005) and out-of-scope all present; acceptance criteria are measurable; test plan carries happy path + 3 edges + regression.
CONSISTENCY:
  - SPEC §1.2 says Edit|Write PreToolUse "(7 hooks)" but lists 6 names, and both templates/.claude/settings.json:63-97 and .claude/settings.json:68-97 contain exactly 6 — correct the count so report baseline spawn counts are computed from the real chain.
  - PLAN §2 "7–10 process spawns per Edit/Bash call" vs measured reality: Edit 6+3=9, Bash 6+2=8 — report should use 8–9 so before/after deltas are honest.
CLARITY:
  - BLOCKING: settings.json sets per-script timeouts (skill-router 20s at templates/.claude/settings.json:86 and .claude/settings.json:86; auto-allow-bash 15s; stale-spec-guard 11s; vision-router/compress-output/auto-prune-bash/reset-compact-pressure 12s; context-window-guard 10s) while hook-chain-runner.mjs enforces ONE per-child budget (fallback 12000ms, templates/.claude/ukit/runtime/hook-chain-budget.mjs:32). Consolidation therefore silently shortens those scripts' deadlines — a wedged skill-router would be killed at 12s instead of 20s (real risk here: repo runs off /Volumes, and BUG-C21-04/BUG-C22-25 document stalled-mount kills of fail-closed hooks). FR-002's "extend the runner minimally" example names only matcher semantics; per-script timeout→child-budget mapping must be stated explicitly (per-script child budgets derived from settings.json, or a documented env override), and the FR-005 parity matrix must include a script whose settings timeout exceeds the 12s child fallback. Without this, the fix contract "verdicts identical / no hook silently skipped" is not verifiable.
SCOPE:
  - none — audit → fixes → report decomposition covers the problem; SessionStart chains not consolidated by FR-002 remain reachable through audit fixTask (SPEC §2.6), so no silent gap; same-wave file sets of FR-002 and FR-003 are disjoint at plan level.
YAGNI:
  - none — rejected alternatives (remove hooks, parallel gates, language rewrite) are soundly argued; no speculative abstraction.

NOTES: One blocking clarity issue (timeout mapping); the two consistency items are evidence hygiene for the report's baseline numbers. Amending FR-002 wording suffices for re-review — no code change required.

### Round 1 — 2026-09-20 · independent reviewer (lane-A freeze spec/plan)
VERDICT: Issues Found

COMPLETENESS:
  - All SPEC FRs map to tasks (TASK-001→FR-002, 002→FR-001, 003→FR-003, 004→FR-004, 005→FR-005); FR-006 carried by test/parity acceptance. Confirmed root causes in SPEC §1 match the planned fixes; §1.5 healthy-verified stop/ledger machinery is correctly excluded from fix scope and deferred to the audit.
CONSISTENCY:
  - BLOCKING: PLAN §3 TASK-003 claims salvage "fixes BOTH the omp freeze and the Claude-Code under-verification hole" — not true for the unrecoverable case. Under bypassPermissions `ask` is AUTO-APPROVED (SPEC §1.1), so truncated-and-unrecoverable payloads still skip block-dangerous/protect-files on the Claude side — i.e. the residual fail-open sits exactly in the YOLO/bypass environment the user reported. Either emit `deny` for unrecoverable input on fail-closed gates (the only verdict both hosts treat as closed) or explicitly document the residual hole + acceptance in TASK-005's audit; SPEC FR-003's "unverifiable → still human decision" does not hold under bypass.
  - PLAN §3 says "three independent lanes plus one audit lane" but lists four fix tasks — wording only.
CLARITY:
  - Salvage contract must define "recoverable" as the field value being COMPLETE (closing quote/delimiter staged before truncation); a prefix parse must never run a gate verdict on a partially-recovered `command`/`file_path` — a truncated dangerous string can parse benign → fail-open. Edge 1 implies this; make it explicit in TASK-003/FR-003.
  - TASK-001 "drop eval: prompt to a YOLO-compatible setting" and "widen the routine-command allowlist" name no target value or command set; Acceptance's "documented-safe set" has no referent — name the set or cite the doc.
SCOPE:
  - TASK-004 ships "one tool call per assistant message" unconditionally to every installed project — a workaround for ONE observed harness bug (SPEC §1.6). On healthy hosts it needlessly serializes legitimate parallel calls and contradicts batching guidance. Scope it conditionally (e.g. "if malformed/concatenated tool-input errors appear, issue calls one at a time") or label it a known-workaround; as written it is over-broad though not unsafe.
YAGNI:
  - none — rejected alternatives are soundly argued; no speculative abstraction.

NOTES: 1 blocking item (residual Claude-side fail-open vs the "fixes BOTH" claim — minimum fix is documenting it in audit + acceptance); salvage-completeness rule and TASK-004 scoping need wording tightened before implementation.

### Round 2 — 2026-09-20 · independent reviewer (lane-A freeze spec/plan, final)
VERDICT: Approved

VERIFY R1-1 (unrecoverable → `deny`, not `ask`): PASS — SPEC FR-003 + SPEC §3
constraint + PLAN §3 TASK-003 DECISION + Test Plan Edge 1 + Acceptance all
specify `deny` for unrecoverable/incomplete decision fields; the
bypassPermissions auto-approve hole (SPEC §1.1) is closed on both hosts, and
under omp the deny surfaces visibly via TASK-002's actionable-reason contract.
VERIFY R1-2 (recoverable = complete field value only): PASS — explicit in SPEC
FR-003 and PLAN §3/Edge 2; a partial `command`/`file_path` never reaches a
verdict (fail-open via benign-parsing truncated dangerous string prevented).
VERIFY R1-3 (one-call-per-message conditional): PASS — SPEC FR-004 scopes the
workaround to observed malformed/concatenated tool-input errors or
known-affected harnesses; Acceptance requires the conditional form;
healthy-host parallel calls preserved.
VERIFY R1-4 (minors): PASS — "four independent fix tasks plus one audit lane"
wording corrected.

STANDARD PASS — Completeness: every FR maps to a task and measurable
acceptance. Consistency: deny contract uniform across SPEC FR-003/§3 and PLAN
§3/§4/§6. Clarity: salvage contract + verdict semantics unambiguous. Scope:
fix tasks bounded to verified surfaces; audit-only deferrals explicit.
YAGNI: no speculative work; rejected alternatives soundly argued.

RESIDUAL (non-blocking): TASK-001's "documented-safe set" is still unnamed in
PLAN; the referent is derivable from SPEC §1.2/§1.3 (eval prompt, compound
fall-through, enumerated routine dev commands) — implementer should cite the
chosen set in the task report.

## Planner Report

PLANNER_MODEL: unic-smart — reported under the UNIC gateway alias per
`.omp/config.yml` modelRoles (stable provider-neutral name; hidden backend ID
not exposed to the agent). Authored by the main-session orchestrator lane
acting as handoff-planner: this harness exposes no Agent/Task spawn tool, and a
prior cycle used the same orchestrator-fallback convention.
PLAN_REVIEW: Approved by claude (independent round-2 reviewer)
