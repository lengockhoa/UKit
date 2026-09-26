# STATUS

## Freshness
- Last meaningful update: 2026-09-25
- Updated by: docs cleanup — AI_HANDOFF deep-clean + all pending work drained (C77)
- Status confidence: high
- Stale after: 72h

## Archive pointer

The full historical body of this file (previous work, shipped-version debug
threads, autonomy preferences, handoff notes) was moved **verbatim** — not
summarized — to `docs/archive/status/STATUS-2026-09-19.md` on 2026-09-19.
That archive is frozen history; the sections below are the only live state.

**2026-09-26 — UNIC_DECISION_MIGRATION slices S1–S4 executed** (plan
`docs/plans/UNIC_DECISION_MIGRATION.md`): registry +9 keys (review.* owner
handoffReview, workflow.* owner smallTaskMaintainer, all stage `off`);
`src/decision/reviewVerdict.js` + `review-verdict.mjs`/`sidecar-decision.mjs`
stage-gated adapters (deterministic fallback authoritative); verdict wiring in
handoff-review/code-reviewer docs; `.codex` settings + maintainer-agent bounded
decisions consult unic-decision; isMainModule realpath fix across index CLIs;
197 decision/index tests green; commits 57b84539..05971158. S5 shadow-enable
remains owner-gated; optional backlog items in plan §"Optional backlog".
**2026-09-26 (later) — Optional backlog drained**: injection-point contract
comments (deliberation.runArena, vmEngine.classifyFn, completionGate
.modelJudgment — deterministic defaults verified), memoryV2.decision plane
documented-as-reserved for learn.candidate-class.v1 (namespace pointer:
decisionPlane.families.learn.stage), resume.next-action.v1 +
verify.depth.v1 shadow questions wired in route-task.mjs, gatewayProbe
documented as diagnostic-only migration-exempt. capability.impact.v1 and
learn.candidate-class.v1 intentionally NOT wired (no baseline / reserved).
Commit e91e64f3, pushed. Open threads remaining: S5 shadow measurement
(owner-gated) + Agent VM/Language-Compiled Runtime plan draft (no blueprint
exists — DR-06..10 blueprints consumed in C76).
**2026-09-26 (v3.1.2) — decision plane live on UNIC**: dedicated endpoint
chain `~/.ukit/storage/gateway.json` → `UKIT_DECISION_*` env →
`openai.unicjsc.com` default + shared UNIC token fallback; bare
`unic-decision` model (credential-safe alias); live-verified fixes — glued
SSE `data: [DONE]` trailer, native arg names (`choice`/`noul`/`score`),
`model_not_found` → bare-alias retry. `decisionPlane.stage` set to `default`
in repo dev config (model authoritative, deterministic fallback on
unavailable). Pushed `6bf38a8e`, tagged v3.1.2, GitHub release created.
**2026-09-26 (v3.1.4–v3.1.5) — decision-lane setup UX**: `ukit decision` CLI
writes `~/.ukit/storage/gatewayDecision.json` (per-lane `gateway<X>.json`
pattern, fields named `UKIT_DECISION_BASE_URL/API_KEY/SCHEME` mirroring env).
Resolution: env → lane file → `config.json decisionGateway` → UNIC default +
shared token. Install/update seeds both files (`mergeStrategy: skip` — user
values never overwritten) and prints a bold-red warning with setup
instructions when no key resolves. Pilot slice run: F09+F10 GREEN first pass;
F11 needed a clarified prompt ("keep API" → agent kept throwing stubs; retry
with "make them work" → 5/5). Recorded as a prompt-clarity finding in the
pilot corpus, not an agent defect. Agent VM phase-2 plan drafted at
`docs/plans/AGENT_VM_RUNTIME_PLAN.md` (owner review pending).
**2026-09-26 (v3.1.6–v3.1.8) — URL fix, record-everything, IR v2**: `/v1`
baseUrl normalization; `observability.stage='default'` + `episodes.autoWrite`
+ `candidates='shadow'` shipped as install defaults (record-everything, all
privacy gates intact); install seeds `.ukit/storage/observability/` (first
emit previously ENOENT'd); `planLibrary` + 3 reference plans; IR v2
`PARALLEL`/`TIMEOUT` opcodes landed (290 agentRuntime tests). One known
flaky: `tests/hooks/transientFsRetry.test.js` deadline test (passes solo).





## Active work

**2026-09-25 — docs cleanup done; everything implementable drained.** Deleted
7 `.smbdelete` SMB artifacts + 2 `.gitkeep`; moved `AI_REPORT/2026-09-21` →
archive/; folded consumed `AI_HANDOFF/queued/` → `archive/blueprints/`
(35 blueprint files: ukit-memory W0–W6, decision-first-runtime DR-00..10,
data-foundation DF-00..13 — all executed C55–C77); rotated WORKLOG 686→599
lines. AI_HANDOFF now: 5 cursor files + tasks/_TEMPLATE + benchmark/ +
inventory/ + archive/. Consistency tests 60/60 green; main @ 7d7d5b60 clean.

**Externally-gated only** (recorded `AI_HANDOFF/inventory/c18-gated-items.md`):
L01–L04 lifecycle fixtures, live RED→GREEN validation, PT-06/PT-09 pilot →
blocked on funded pilot/spending cap (decision: human); C17 context-runtime →
blocked on UNIC contract (decision: external). C54 full-audit history preserved.

**2026-09-24 — cycle-54 handoff run CLOSED: data-foundation blueprint (DF-00..13)
 unic-decision docs/code emphasis shipped.** 15/15 tasks approved after 1 fix
round; npm 3.0.8 published, tags + GitHub releases created; archived
`archive/cycle-54/`. All roadmaps since drained (C55–C77).
## Next candidates

DOCUMENTATION_IMPROVEMENT_ROADMAP first slice (DOC-001..006) shipped as
2.6.6 in C24. Follow-up slice DOC-101..107 (canonical core, rule IDs,
parity→semantic tests, root shrink ≥25%, WORKLOG rotation, PI_SPEC archive,
README refactor) shipped as 2.6.7 in C25 — `docs/AI_HANDOFF/HISTORY.md` row 025.

1. **Pilot benchmark (PT-06/PT-09 + fixtures)** — still gated on a user-approved
   spending cap; no billable model call until then. Queue:
   `docs/AI_HANDOFF/archive/PROPOSAL-C18-benchmark-fixtures.md`.
2. **Runtime lifecycle (PT-07/PT-08)** — deferred unless the pilot returns
   GO-LIFECYCLE-EXPERIMENT or real drift evidence appears.
3. **Context-runtime layer (C17 queue)** —
   `docs/AI_HANDOFF/archive/PROPOSAL-C17-context-runtime.md`; revisit only when UNIC
   publishes a cache/usage/billing contract.

## Notes

- **Persist-before-compact discipline:** whenever a context-cap hook fires
  mid-task, write remaining/in-flight work into Active work / Next *before*
  doing anything else, so `/compact` or a fresh session can resume without
  re-deriving state. Read this file first at the start of any continuation.
- Priority for this repo's threads: quality first; speed via parallel agents,
  never by cutting quality/testing rigor.
- Active/template file pairs must stay byte-identical after edits (verify via
  `diff` after each change).
- Budget: this file is capped at 150 lines with `enforcement: error` in
  `manifests/documentation.yaml`. When it next grows past the cap, rotate the
  oldest live body into a new `docs/archive/status/STATUS-<date>.md` rather
  than deleting it.
