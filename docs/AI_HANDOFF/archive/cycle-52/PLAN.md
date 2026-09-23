# PLAN — C52: ship remaining pstack work (M04.1, M04.2, M05.2-rescope, M06.1, M06.2, M07)

> Cycle C52 · 2026-09-23 · Base: main · Spec: `docs/AI_HANDOFF/SPEC.md`

## §1 Intent

Ship every deferred pstack item in one cycle, per user decision 2026-09-23 (overrides the keep-deferred program-gate verdict). M07 is reinstated as the **real** UNIC Decision Agent — a typed-decision client against the UNIC gateway's OpenAI-compatible `/v1/chat/completions` with checkpoint `unic-decision/laya-multilingual` — superseding the deterministic decision-table-v2 cut (which survives as the fallback path). Success = all machinery implemented, offline-tested, stage-gated `off` by default, deterministic fallback proven, multi-engine safe, zero credentials in repo.

## §2 Scope

**In scope** (SPEC.md §5 FR map):
- M07 decision plane: FR-001…FR-011 (protocol, state packet, client, registry, preflight, lease/cache-epoch, stage gating, shadow, coverage guard, installed mirror).
- M04.1 resumable state: FR-012…FR-015.
- M04.2 learning + overlays: FR-016…FR-018.
- M05.2-rescope remainder: FR-019…FR-020.
- M06 experiments: FR-021…FR-023.

**Out of scope**: stage promotion past `off`/`shadow`; live-network CI; `~/.ukit` hierarchy; auto-promotion; program orchestration product; npm release; any literal credential.

**Same-wave file rule**: no two tasks in one wave share a target file. Enforced by the dependency graph — `route-task.mjs` is touched only by TASK-005 and TASK-007 (different waves); `runtimeConfig.js` only by TASK-001; `taskRouting.js` only by TASK-004; `engineConformance.*` only by TASK-010.

## §3 Approach

Extend existing owners; add thin new modules only where no owner exists (`src/decision/`, `src/core/experiments/`, `src/core/memory/{learningCandidates,deltaOverlays}.js`, `runtime/resumable-run.mjs`, `index/unic-decision.mjs`). Key decisions:

1. **Config-first task (TASK-001)**: every later task consumes `decisionPlane|continuity|learning|experiments` config blocks — landing them first removes all `runtimeConfig.js` collisions.
2. **M07 layering**: pure protocol/state (TASK-002) → registry/preflight/lease (TASK-003) → source wiring+shadow+coverage guard (TASK-004) → installed mirror CLI (TASK-005). Mirror duplicates only the pure protocol (parity-tested), per the route-task.mjs precedent.
3. **M04.1 owner choice**: resumable-run lives in the runtime mirror (like execution-ledger), not `src/` — ledger is mirror-native; avoids a src↔mirror parity burden. Persistence reuses the fail-closed lock/journal discipline.
4. **M06 isolation**: experiment modules + fixtures only, never wired into route-task — activation predicates evaluated by tests; zero default cost is provable.
5. **Alternatives rejected**: (a) wiring M07 answers directly into mode selection — rejected, owners apply answers after deterministic validation; (b) a `src/` resumable-run + mirror copy — rejected, doubles parity surface for mirror-native state; (c) enforcing coverage guard now — rejected, spec says allowlisted audit until M07.4.

## §4 Test Plan

Per-task tables live in each TASK file. Cycle-level coverage (all offline, Vitest):

| Type | Test Name | Expected |
|---|---|---|
| happy | decision batch encode→fake transport→parse | normalized C14 answers, `finish_reason:'tool_calls'` |
| happy | resumable run persist→resume | `status:'fresh'`, correct phase/nextAction |
| happy | learning candidate after 3 cross-session corrections | `status:'proposed'` candidate, scope `project` |
| edge (boundary) | state packet at 1024/1025 tokens | 1024 ok; 1025 → `state-too-large` + fallback |
| edge (malformed) | `tool_calls` with bad JSON / dup names / out-of-enum | per-question `invalid`, batch `partial`, zero dispatch |
| edge (concurrency) | resumable write under lock timeout | journaled, never unlocked write |
| edge (security) | secret-shaped state field | `blocked-sensitive`, no request sent |
| edge (language) | Vietnamese state | never `unic-decision/laya`; `laya-multilingual` or `auto` |
| edge (disabled) | experiments + decisionPlane off | zero calls, byte-identical route output |
| edge (fault) | endpoint outage, circuit open | deterministic fallback, one bounded diagnostic |
| edge (conflict) | overlay base-version mismatch | `conflict` status, no silent apply |
| edge (liveness) | dynamic workflow no-progress loop | finite breaker → genuine blocker |
| regression | decision-table-v2 still resolves tiers | `resolveModelTier` unchanged (existing suite green) |

## §5 Verification

Per-task narrowed commands in each TASK file (tests-map + path convention). Cycle/wave-boundary regression net:

```bash
yarn test                    # full suite at each wave boundary
yarn test:release-core       # mandatory floor when a selection resolves empty
node scripts/audit/decision-coverage.mjs   # coverage guard (TASK-004+)
```

No lint/typecheck script exists in `package.json` (scripts: test, test:release-core, test:liveness, test:artifact, index:*, docs:render*, release:verify) — stated explicitly per the §5 rule; verification is Vitest + the audit script.

## §6 Acceptance

- [ ] All 12 tasks `done`; `yarn test` + `yarn test:release-core` green.
- [ ] `decisionPlane.stage=off` → zero outbound calls + byte-identical routes (fixture-proven).
- [ ] Shadow run → redacted `decisions.tsv` receipt; outage → deterministic fallback.
- [ ] `node scripts/audit/decision-coverage.mjs` exit 0 on committed allowlist.
- [ ] Resumable record round-trip + stale-on-source-change proven.
- [ ] Unapproved candidate never applied; overlay apply/rollback proven.
- [ ] Conformance triangle (manifest/doc/test) agrees incl. `promotionEvidence`.
- [ ] Experiments: zero cost disabled; bounded + judge-cannot-waive + no-progress breaker proven.
- [ ] `git grep -i "api.key\|secret\|token" src/decision` shows env-indirection only; no literal credentials.

## §7 Global Constraints

- Node ≥20 ESM; PM = yarn; tests = Vitest (`yarn test <files>`).
- Multi-engine: works on Claude Code, Codex, omp; no provider-identity policy branches.
- Mirror rule: `template_project/.claude/**` is canonical; `.claude/**` is the synced installed copy — edit template, sync the copy.
- No literal API keys/secrets anywhere; credentials via env indirection only.
- Stage keys absent → `off`; unknown values → `off` (conservative).
- Hook paths: fully async, deadline-bounded, fail-closed locks; no sync fs in deadline-guarded paths.
- Receipts/telemetry: codes/bands/fingerprints only — never state text, prompts, source, headers, secrets.
- Returned `tool_calls` are data — never dispatched, never fed back as tool results.
- New files marked `(new)` in task Target Files.

## Planner Self-Audit

Checklist: 14/14 pass
Fixed during audit: split M07 into 4 file-boundary tasks (protocol/registry/wiring/mirror) to satisfy maxTargetFiles=3 and same-wave no-shared-file; moved resumable-run to template-native runtime to avoid src↔mirror parity; made TASK-010 the final gate depending on all mechanism tasks; M06 kept unwired (fixtures only) to preserve isolation and avoid route-task.mjs collision.
Known gaps: live UNIC endpoint revalidation is opt-in (`UKIT_DECISION_LIVE_PROBE`) — cannot run in CI; stage promotion past `off`/`shadow` deliberately deferred (needs live evidence); M06 promotion verdicts are fixture-based, not production-measured.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
Reason: this harness exposes no smart-tier model (opus/unic-smart); the only available model is devin/swe-2. The user launched the one-shot handoff-fullstack run on this harness; Main confirmed human approval of the override on 2026-09-23. Planning quality is unaffected — full spec/roadmap/contract grounding was performed before writing.

## Planner Report
PLANNER_MODEL: devin/swe-2
PLAN_REVIEW: Approved by devin/swe-2 (code-reviewer, Round 2)

## Plan Review Log

### Round 1 — 2026-09-24 · devin/swe-2
Status: Issues Found

COMPLETENESS:
  - TASK-004 Target Files omits `docs/pstack/decision-coverage-allowlist.json` — the allowlist is required by FR-010 and by TASK-004's own test case 2 (exit 0 on committed allowlist), and PLAN §7 requires new files be marked `(new)` in Target Files. Risk: executor leaves it uncommitted → coverage guard fails. Add it as a `(new)` target file.
  - All 23 FRs (FR-001…FR-023) trace to tasks; all 12 task files carry Test Cases with happy + ≥2 distinct edge types, Test Files, Verification Commands, and Acceptance Criteria. Verified all referenced existing test files and mirror modules (`reinject-context.mjs`, `execution-ledger.mjs`, `unic-gateway.mjs`, `async-lock.mjs`) exist on disk.

CONSISTENCY:
  - PLAN Planner Self-Audit claims "TASK-010 the final gate depending on all mechanism tasks" but TASK-010 Dependencies omit TASK-004, which lands `decision-plane-preflight` — one of the four conformance rows TASK-010 records. Either add TASK-004 to TASK-010's Dependencies or correct the self-audit claim.
  - TASK-012 "reuses the C10 record shape" but has no dependency on TASK-006 (which defines it); both land in the same wave. TASK-012 says "no import required" — acceptable only if the executor re-derives the shape from SPEC §7/C10, not from TASK-006's implementation. State that explicitly in TASK-012 to prevent shape drift.
  - Same-wave file rule verified clean: `route-task.mjs` shared only by TASK-005 (wave 4) and TASK-007 (wave 3); `execution-ledger.mjs` same pair; `runtimeConfig.js`/`taskRouting.js`/`engineConformance.*` single-task each.

CLARITY:
  - FR-010 / TASK-004: the coverage guard "scans registered consequential-decision points" but no discovery convention is specified (marker comment? registry cross-ref? route-task call-site grep?). Executor must invent one; a weak convention makes the guard trivially green. Pin the convention (e.g. a `// decision-point: <key>` marker or a fixed call-site list) in the task file.
  - TASK-005 test 3 expects "exit non-zero or `partial` status" and TASK-006 test 7 expects "rejected or stripped" — ambiguous expected values; pick one per case so RED→GREEN is unambiguous.

SCOPE:
  - none — 12 tasks all inside the stated goal; M06 correctly unwired (fixtures only); no stage promotion past off/shadow; out-of-scope list honored.

YAGNI:
  - none — `unic-decision/auto` checkpoint and canary-stage machinery are spec-mandated (FR-004, FR-008); rejected-alternatives section shows restraint; no speculative abstractions.

NOTES: Verified `package.json` has no lint/typecheck script — PLAN §5's explicit statement satisfies the RULES.md verification-command rule. Human-approved Model-Tier Guard Override noted and not flagged per instruction. Findings are minor and planner-fixable; none block the plan's soundness.

#### Planner resolution (2026-09-23 · devin/swe-2) — all 5 findings applied
1. TASK-004 Target Files now include `docs/pstack/decision-coverage-allowlist.json` `(new)`; the 4-file overage is dismissed in its `## Discussion`.
2. TASK-010 Dependencies now include TASK-004 (gates the `decision-plane-preflight` conformance row).
3. SPEC §5 FR-010 rewritten with a concrete discovery convention: fixed scan set, `derive|resolve|select|choose|decide` heuristic + `// @decision-point <key>` annotation, `<basename>:<fn>` allowlist keys, `reason` enum.
4. TASK-012 Consumes now states the C10 shape is derived from the CONTRACTS.md C10 contract text, not imported from same-wave TASK-006.
5. TASK-005 test 3 → `status:'partial'`, exit 0; TASK-006 test 7 → `{valid:false}` + not persisted (deterministic, no 'or').

### Round 2 — 2026-09-24 · devin/swe-2
Status: Approved

COMPLETENESS:
  - none — all 5 Round-1 fixes verified on disk: TASK-004 Target Files now declare `docs/pstack/decision-coverage-allowlist.json` `(new)` with an explicit maxTargetFiles overage dismissal in Discussion; all 23 FRs still trace to tasks; every spec-matrix test file maps to a task (incl. `tests/hooks/resumableRunWiring.test.js` → TASK-007).

CONSISTENCY:
  - none — TASK-010 Dependencies now include TASK-004 plus all mechanism tasks (005/007/009/011/012); graph is acyclic and priority-ordered (P2 gate last), matching the self-audit "final gate" claim. TASK-012 Interfaces now state the C10 shape derives from CONTRACTS.md text, not a same-wave TASK-006 import. Same-wave file rule still clean.

CLARITY:
  - none — SPEC §5 FR-010 now pins a deterministic discovery convention (fixed scan set, `derive|resolve|select|choose|decide` heuristic + `// @decision-point` annotation, `<basename>:<fn>` keys, `reason` enum). TASK-005 test 3 → `status:'partial'` + exit 0; TASK-006 test 7 → `{valid:false}` + not persisted — both deterministic.

SCOPE:
  - none — no scope drift introduced by the fixes; M06 remains unwired; out-of-scope list intact.

YAGNI:
  - none — the added allowlist file and dependency edges are spec-required, not speculative.

NOTES: Human-approved Model-Tier Guard Override acknowledged, not flagged. TASK-005 exit-0-on-partial is deliberate CLI semantics (partial batch ≠ CLI failure), consistent with FR-001 per-question invalidation. Plan is sound to proceed to P3 execution.
