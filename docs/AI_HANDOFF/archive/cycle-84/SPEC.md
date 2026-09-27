# SPEC — C84: C83 playbook backlog implementation (P1 measurement floor + P2 vertical slice)

Cycle: C84 · Base: `main` · Written 2026-09-27.
Implements `docs/pstack/c82/UKIT_PLAYBOOK_TASKS.md` rows **BL-001..BL-012** = roadmap
`docs/pstack/c82/UKIT_PLAYBOOK_ROADMAP.md` **P1** (join fix + split-brain) and **P2**
(small-feature + bug-fix + investigation live on 3 engines). Architecture contract:
`docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md` (ARCH). Playbook file bodies:
`docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md` (DRAFTS). File map + engine honesty:
`docs/pstack/c82/INTEGRATION_MATRIX.md` (MATRIX).

## 1. Problem and context

C83 audited UKit against the pstack playbook corpus and produced an executable backlog.
The measured floor (TELEMETRY_MEASUREMENT.md, TM):

- route↔outcome join = **9/35 = 25.7%** — `route-audit.json` ring is 40 entries
  (`skill-router.sh` `mergeEntries` → `.slice(0, 40)`) vs 200 exec-ledger files.
- `skill-accuracy.json` join = **0** — `buildRouteAuditEntry` emits no `skillIds` /
  `routeFingerprint`, so `src/diagnostics/skillAccuracy.js:71-76` (`skillIdsOf`) always
  sees `[]` and `continue`s at :125.
- `outcome.observed` = **1 record** across 3,934 records / 199 boots — no terminal
  emitters produce it.
- `startLifecycle` (`src/core/observability/emit/lifecycle.js:199`) has **zero
  production callers** — live emit lane is dead.
- Router split-brain (GROUND_TRUTH_AUDIT.md §2 KEY FINDING): `skill-router.sh` emits
  no `rigor`/`fastPath`/`riskFloor`/`resumable`/decision-shadow fields; only the
  instruction-mediated `route-task.mjs` helper emits them.
- No `playbookId` exists on any path: `userPlaybooks.js` resolves playbooks but no
  router caller selects one (MATRIX: all rows `SOURCE ONLY`/`SHADOW`).
- Codex has no hook surface: `manifests/hostCapabilities.yaml` `subagents/hooks/… =
  unknown` (lines ~14-18); `engineConformance.yaml` `routeParity` carries a stale
  `shared-mirror` claim for the auto route path.

Why now: user approved full implementation ("làm luôn, làm hết"); docs-only constraint
lifted. Every later phase of the 6-phase roadmap is gated on P1's measurement floor and
P2's vertical slice.

## 2. Goals

- Fresh routed keys join at **≥60%** (vs 25.7% baseline); `skill-accuracy.json`
  `joined ≥ 1` after ≥5 routed tasks; `outcome.observed ≥ 3` per normal work session.
- Hook-path and helper-path routes emit **identical** `rigor`, `fastPath`, `riskFloor`,
  `resumable`, decision-shadow fields on the M03 six-row fixture (zero divergence);
  hook-latency p95 growth <20%.
- Natural prompts route `playbookId` with **≥8/13 precision** on the GAP M01/E-0x
  fixture across the three registered groups (small-feature, bug-fix, investigation);
  non-playbook routes degrade to plain mode with a logged reason; `false-block rate` = 0.
- `unnecessary-ceremony` = 0 on direct-lane prompts (no task files/INDEX/RUN cursor).
- Codex capability cells flip from `unknown` to tested values with pasted evidence, and
  every Codex playbook path resolves to a measured live path or an honest
  `enforcement: advisory` fallback.
- The three playbook rows (small-feature, bug-fix, investigation) pass the roadmap
  release gate on CC + omp; Codex ceiling is `SHADOW` (advisory) — never `PROVEN LIVE`.

## 3. Non-goals

- BL-013..BL-033 (phases 3–6: verification map, review policy, cross-check, history
  extractor, remaining 12 playbooks, Agent-VM promotion, release cluster) — recorded in
  INDEX.md as queued, not planned this cycle.
- No `/playbook` command or UI (ARCH §Anti-Bloat: natural-language routing only).
- No decision-plane live promotion; `unic-decision` stays shadow (ARCH §Safety Boundary).
- No `issue-implementation.md` deletion — `feature-implementation.md` evolution is
  BL-020/P4 scope.
- No second stop authority; `stop-coordinator.mjs` remains the only Stop blocker.
- No shipping/release chain (PROJECT_IMPORTANT §4) — this cycle ends at push, not npm.

## 4. User journeys

1. **End user (CC/omp)** types "fix the Save button" → `skill-router.sh` resolves via
   the shared resolver → route state + route-audit carry `rigor`, `fastPath=bug-fix`,
   `riskFloor`, `playbookId: bug-fix` → model reads `~/.ukit/playbooks/bug-fix.md` →
   steps run → exec-ledger records repro-before/after receipts → stop gate requires
   the bug-fix floor evidence before green → terminal `outcome.observed` + OutcomeRecord
   with `enforcement: enforced`.
2. **End user (CC/omp)** types "create a search-list component" → `direct` route,
   `fastPath=small-feature`, `playbookId: small-feature` → smallest usable slice +
   wired + surface-verified; **zero** handoff artifacts; escalation only on the six
   listed triggers.
3. **End user** asks "how does routing pick a lane" → `playbookId: investigation` →
   cited answer (`path:symbol` or `unverified`), `git status` clean.
4. **Codex user** same prompts → instruction-mediated `route-task.mjs` (`.codex/
   README.md`) → same route record + `enforcement: advisory` on outcome records; no
   enforcement claim.
5. **Unhappy paths**: unknown `playbookId` → plain route + logged `route-audit` reason;
   missing playbook file → degrade + `playbookLoad: missing` + `ukit doctor` warning;
   malformed frontmatter → skip file + doctor warning; hook latency budget → resolver
   call bounded (<10ms); unreproducible bug-fix → `INCONCLUSIVE` + attempts +
   runtime-forensics follow-on note (playbook step 5).
6. **Maintainer** runs `node bin/ukit metrics --json` → `routeOutcomes.joinCoverage`
   and `skillAccuracy.joined` reflect real joins.

## 5. Functional requirements

- **FR-001 (BL-003): route-audit schema.** `buildRouteAuditEntry` gains `skillIds`
  (from resolved `activeSkills`, ≤8 ids — `skillAccuracy.js` `MAX_SKILL_IDS`) and
  `routeFingerprint` (hash of normalized intent+scope — the ledger's existing
  fingerprint semantics, 71 distinct observed). Given a routed task → audit row carries
  both fields → `collectSkillAccuracy` joins it. No schema → join stays 0 (RED).
- **FR-002 (BL-004): audit ring parity.** `mergeEntries` `.slice(0, 40)` replaced:
  entries evicted past cap are **spilled** to
  `.ukit/storage/cache/route-audit.segments.jsonl` (append-only, rotation by segment,
  same dedupe key) OR cap raised to ledger parity with rotation; consumers
  (`routeOutcomes.js`, `skillAccuracy.js`) read ring + spilled segments with dedupe on
  `requestKey`. Given >40 audits + 200 ledgers → joinCoverage uses all keys.
- **FR-003 (BL-005): live-emit caller.** A production path emits `execution.started`/
  terminal lifecycle records into `observability/segments/active.jsonl` without
  `ukit telemetry collect`: new mirrored module
  `template_project/.claude/ukit/runtime/observability-emit.mjs` (+ canonical twin
  `src/core/observability/emit/sessionBoot.js`, parity-locked) invoked on SessionStart
  (CC `settings.json` chain) and `session_start` (omp `ukit-bridge.js` `HOOK_EVENT_MAP`
  chain). Emission is async, bounded, unref'd — ms-level per session.
- **FR-004 (BL-006): shared route resolver.** New `src/index/routeResolver.js`
  (canonical) + `template_project/.claude/ukit/index/route-resolver.mjs` (parity-locked
  mirror) exporting the field derivations moved out of `route-task.mjs`
  (`deriveRiskFloor`, `deriveFastPath`, rigor/`resumable`/shadow field construction per
  `buildResolvedRouteFields`). `route-task.mjs` + `src/index/taskRouting.js` consume
  it; `skill-router.sh` imports the mirror and writes the same fields to
  `skill-router-state.json` + route-audit entries. Zero divergence on the M03 fixture.
- **FR-005 (BL-007): `outcome.observed` emitters.** Terminal paths —
  `record-execution.mjs` completion receipts, `stop-coordinator.mjs` evaluators,
  exec-ledger finalizers — append `outcome.observed` records (semantic name per TM §2)
  via the FR-003 emit module, carrying `routeId`/`routeFingerprint`/`ledgerKey`/
  `verdict`/`enforcement` (`enforced|advisory`). ≥3 per session.
- **FR-006 (BL-008): Codex advisory contract.** `enforcement` marker contract defined:
  `enforced` on CC/omp, `advisory` on Codex (engine taken from the ledger/bridge stamp).
  `engineConformance.yaml` stale `routeParity: shared-mirror` corrected;
  `hostCapabilities.yaml` cells updated from probe evidence (FR-008);
  `.codex/README.md` playbook-load advisory wording; `ukit doctor` reports the Codex
  surface honestly (checks, not assumptions).
- **FR-007 (BL-009): playbook registry + `playbookId` emission.** New
  `src/index/playbookRegistry.js` + mirror
  `template_project/.claude/ukit/index/playbook-registry.mjs`: scan
  `project .ukit/playbooks` > `~/.ukit/playbooks` > package `template_user/playbooks`,
  parse frontmatter `id:` + `lanes:` (malformed → skip + doctor warning), and resolve
  `playbookId` from route signals via the ARCH §Routing Decision Table (15 rows with
  discriminators; ids emitted only when the file is registered — unknown ids degrade to
  plain mode + logged reason). Route state + route-audit + `ResolvedTaskRoute` gain
  `playbookId`/`workGroup`. Lanes→playbook binding extends
  `WORKFLOW_POLICY_BY_MODE` semantics (canonical id `feature-implementation` aliases
  file `issue-implementation.md` this cycle — BL-020 owns the rename).
- **FR-008 (BL-001+BL-002): Codex probes.** Scripted probe drives a real Codex session
  (or, if the Codex CLI is absent on this host, a documented scripted probe of the
  `.codex/` surface) through (a) a delegated subagent task and (b) the review-lane
  scripts (`review-verdict.mjs`, `review-panel-aggregate.mjs` via `.codex/agents`
  symlink). Evidence note under `docs/pstack/c84/`; capability cells flip to tested
  values or remain `unknown`/`INCONCLUSIVE` with the probe limitation named — never a
  silent assumption.
- **FR-009 (BL-010): small-feature fast path.** `template_user/playbooks/small-feature.md`
  (new, body from DRAFTS §small-feature verbatim), `user-playbook-small-feature`
  manifest item, `fastPath: small-feature` + `direct` recorded on route state,
  escalation-trigger list (multi-screen, public API, persistent data, auth, complex
  state, hard-to-reverse) and done-criteria receipt classes (wired-into-usage +
  surface-check) consumed by `verification-guard.sh`. `unnecessary-ceremony` = 0.
- **FR-010 (BL-011): bug-fix completion predicate.** `bug-fix.md` merge pass (PB-U02
  step-5 fix-loop escalation sentence per DRAFTS); `stop-coordinator.mjs`
  `evaluateCompletionPolicy` consumes a `playbookId: bug-fix` completion contract —
  a green verdict requires `repro-before` + `repro-after` evidence receipts in the
  exec-ledger; unreproducible → `INCONCLUSIVE` contract path (attempts + named
  follow-on lane), never a fabricated pass.
- **FR-011 (BL-012): investigation playbook.** `template_user/playbooks/investigation.md`
  (new, body from DRAFTS §investigation verbatim), `user-playbook-investigation`
  manifest item; read-only contract validated: cited answer / `unverified`, `git
  status` clean.
- **FR-012: three-engine parity.** Every mechanism works on all 3 engines: CC + omp
  via hook path/bridge (same scripts, `UKIT_HARNESS` stamp); Codex via
  instruction-mediated `route-task.mjs` + advisory fallback (FR-006). No mechanism may
  break an engine's existing paths.
- **FR-013: mirror + parity discipline.** Every `template_project/` change has its
  installed `.claude/`/`.codex/`/`.omp/` copy synced (`node scripts/install/
  sync-installed-mirror.mjs`); canonical↔mirror module pairs are parity-locked by
  `tests/consistency/` in the style of `executionContractSync.test.js`.

## 6. Fullstack scope

### Backend

- `template_project/.claude/hooks/skill-router.sh` (+ installed `.claude/` mirror):
  audit schema (FR-001), ring spill (FR-002), resolver call (FR-004), `playbookId`
  emission path (FR-007).
- `template_project/.claude/ukit/index/route-task.mjs` + `src/index/taskRouting.js`:
  consume shared resolver (FR-004); `playbookId`/`workGroup` fields (FR-007).
- New: `src/index/routeResolver.js`, `src/index/playbookRegistry.js` +
  `template_project/.claude/ukit/index/{route-resolver,playbook-registry}.mjs`.
- New: `template_project/.claude/ukit/runtime/observability-emit.mjs` +
  `src/core/observability/emit/sessionBoot.js` (FR-003); consumed by FR-005.
- `template_project/.claude/hooks/record-execution.mjs`,
  `template_project/.claude/ukit/runtime/stop-coordinator.mjs`,
  `template_project/.claude/ukit/runtime/execution-ledger.mjs`: outcome emitters
  (FR-005), bug-fix completion predicate (FR-010).
- `src/diagnostics/{skillAccuracy,routeOutcomes}.js`: spill-aware reads (FR-002).
- `src/cli/commands/doctor.js`: Codex honesty check (FR-006) + playbook registry
  warnings (FR-007).
- `template_project/.omp/hooks/pre/ukit-bridge.js` + `template_project/.claude/
  settings.json`: session-start emit wiring (FR-003).
- `template_project/.claude/hooks/verification-guard.sh`: receipt classes (FR-009).

### Database / schema / migrations

- `route-audit.json` rows gain `skillIds`, `routeFingerprint`, `playbookId` — additive;
  old rows tolerated (§14). New sidecar `route-audit.segments.jsonl` (FR-002).
- Exec-ledger outcome records gain `enforcement` — additive field, default `enforced`.
- No destructive migration; rollback = revert emission fields (roadmap P1 rollback).

### API contract

- `ResolvedTaskRoute` emission gains `rigor`, `fastPath`, `riskFloor`, `resumable`,
  decision-shadow fields (hook path), `workGroup`, `playbookId` — schema extension per
  ARCH §Task Contract; `playbookId: null` is legal and never blocks.
- OutcomeRecord per ARCH §Data Contracts incl. `enforcement: enforced|advisory`.

### Frontend UI and state

N/A — no UI surface; user-visible outputs are route-state JSON, ledger records,
`ukit metrics`/`doctor`/`playbook` CLI output, and playbook `.md` files.

### Integration

- `manifests/platform.user.yaml`: `user-playbook-investigation`, `user-playbook-small-feature`
  items (FR-009/011); existing `user-playbook-bugfix`/`user-playbook-issue` untouched.
- `manifests/{hostCapabilities,engineConformance}.yaml`: probe-tested cells (FR-006/008).
- `template_project/.codex/README.md` + `.codex/README.md`: advisory wording (FR-006).
- `template_user/playbooks/{small-feature,investigation}.md` (new) +
  `bug-fix.md` (merge pass).

### Security and permissions

- Deterministic safety unchanged: fail-closed guards (`block-dangerous`,
  `protect-files`, `sensitive-data`) never consult route fields; `Ask the human`
  playbook lines preserved; `playbookId` never gates authorization (ARCH §Safety
  Boundary). No new model calls on hook path — resolver/registry are deterministic.
- Audit/emit writers stay within `.ukit/storage/`; no prompt text in new fields
  (bounded ids/hashes only — ARCH §Stable IDs privacy rule).

### Performance

- Resolver + registry resolution budget <10ms inside the existing hook latency
  envelope (`HOOK_DEADLINE_MS`); hook-latency p95 growth <20% (BL-006 falsifier).
- Audit spill = append-only line per evicted row; emit caller = one bounded write per
  session event; `outcome.observed` = bytes per terminal event.
- Playbook file read is lazy: only on matching `playbookId` (~1-3k tokens).

### Observability / logging

- `route-audit` entries carry the new fields; unknown-`playbookId` degrade reason
  logged in the entry. `observability/segments/active.jsonl` gains live
  `execution.started`/terminal + `outcome.observed` records. `ukit doctor` surfaces
  Codex capability + playbook registry warnings.

### Deployment and rollback

- All changes additive; rollback per roadmap P1/P2 `## Rollback` rows: revert emission
  fields, keep 40-entry ring, remove routing-table rows → plain-mode degrade.
- Install-ordering: manifest playbook items must land with their files (§14 default).

## 7. Data model

Per ARCH §Stable IDs + §Data Contracts (verbatim source). Fields added this cycle:

- RouteAuditEntry: `skillIds: string[] (≤8)`, `routeFingerprint: string`,
  `playbookId: string|null`, `workGroup: string|null`, `rigor`, `fastPath`,
  `riskFloor`, `resumable` — all nullable/absent-tolerant for old rows.
- RouteState (`skill-router-state.json`): same route fields + `playbookId`.
- OutcomeRecord: `outcomeId`, `runId`, `routeId`, `routeFingerprint`, `ledgerKey`,
  `verdict ∈ VERIFIED|FAILED|BLOCKED|INCONCLUSIVE|INTERRUPTED`, `evidenceIds[]`,
  `cost{latencyMs,rounds}`, `reviewActions[]`, `enforcement: enforced|advisory`, `ts`.
- EvidenceRecord classes used this cycle: `repro-before`, `repro-after`,
  `surface-check`, `state-verify`, `render-observation`, `behavioral-check`.
- PlaybookRegistry record: `playbookId, file, workGroup, lanes[], frontmatterValid`.

## 8. API contract

- `route-resolver.mjs` / `routeResolver.js`: `deriveRouteFields({promptText,
  commandText, targetFile, intentMode, taskType, executionMode, riskSignals,
  config}) → { rigor, fastPath, riskFloor, resumable, escalationTriggers,
  decisionShadowFields }` — deterministic, no IO beyond config; exact signature
  finalized in TASK-004 (Interfaces section carries it).
- `playbook-registry.mjs` / `playbookRegistry.js`: `resolvePlaybookId({promptText,
  executionMode, intentMode, escalationTriggers, projectRoot, homeDir}) →
  { playbookId|null, workGroup|null, lane, reason? }`; `loadRegistry({projectRoot,
  homeDir}) → PlaybookRecord[]` (malformed → skipped with reason).
- `observability-emit.mjs` / `sessionBoot.js`: `emitSessionBoot({projectRoot, engine,
  sessionId}) → void` (fire-and-forget, never throws); `emitOutcomeObserved({projectRoot,
  record: OutcomeRecord}) → void`.
- `evaluateCompletionPolicy` (existing signature) gains bug-fix predicate evaluation
  internally — no signature change.

## 9. UI behavior

N/A — no screens. Playbook `Reply:` contracts (DRAFTS) define the agent-facing output
shape; `ukit doctor`/`ukit playbook list` output gains honest rows.

## 10. Edge cases

- Old audit rows without new fields → join treats as before (no crash, counted
  unmatched as today).
- Concurrent hook invocations → sidecar+lock protocol already staged-first; spill
  append is atomic single-line writes; dedupe on `requestKey`.
- Hook deadline kill mid-write → existing exit-fold path covers; emit module writes
  are best-effort (never block exit; `.unref()` on any timer).
- Playbook file deleted post-install → degrade + `playbookLoad: missing` (ARCH
  §Failure Modes).
- Malformed frontmatter (`---` unterminated, no `id`) → file skipped, doctor warns,
  route falls back to mode-only (existing `userPlaybooks.js` contract).
- Prompt matches ≥2 playbook triggers → discriminator table resolves; unresolved tie →
  `playbookId: null` + logged reason (never a guess).
- Codex without hook surface → `enforcement: advisory`; `ukit doctor` states the
  ceiling; integration-matrix cells stay ≤ `SHADOW`.
- Engine payload missing `session_id` → route state/emit treat as null session
  (existing `sessionCandidate` handling pattern in `skill-router.sh:2836`).
- Empty `promptText` → resolver returns defaults (rigor null / fastPath none /
  playbookId null) — same as helper path (zero divergence requirement covers this).

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| Audit schema + ring (FR-001/002) | skillIds+routeFingerprint emitted; spill survives eviction; ring+segment dedupe join ≥60% on seeded keys; malformed sidecar lines skipped | `tests/hooks/routeAuditSchema.test.js` (new); extend `tests/core/skillAccuracy.test.js`, `tests/core/routeOutcomes.test.js` |
| Live emit (FR-003) | session-start emits `execution.started` into `active.jsonl`; missing observability dir → created; emit never throws/blocks | `tests/hooks/observabilityEmit.test.js` (new) + `tests/core/observability/sessionBoot.test.js` (new) |
| Shared resolver (FR-004) | M03 6-row corpus hook-vs-helper zero divergence (rigor/fastPath/riskFloor/resumable/shadow); empty prompt → defaults; canonical↔mirror parity | `tests/index/routeResolver.test.js` (new); `tests/index/resolvedRouteContract.test.js`; new parity test `tests/consistency/routeResolverParity.test.js` |
| Outcome emitters (FR-005) | terminal receipt → `outcome.observed` record with verdict+enforcement; ≥3 per seeded session; `enforcement=advisory` when engine=codex | `tests/hooks/recordExecutionModule.test.js` (extend) or new `tests/hooks/outcomeEmitters.test.js`; `tests/core/observability/outcomes.test.js` |
| Codex contract (FR-006/008) | engineConformance asserts no stale `shared-mirror` auto-route claim; advisory wording present; doctor reports tested cells | `tests/consistency/engineConformance.test.js` (extend), `tests/consistency/hostCapabilityMatrix.test.js` (extend), `tests/cli/doctorCommand.test.js` (extend) |
| Registry + playbookId (FR-007) | fixture prompts → expected `playbookId` (≥8/13 across registered groups); unknown/malformed → null+reason; confusable pairs resolve on discriminators | `tests/index/playbookRegistry.test.js` (new); extend `tests/index/v3RouteCorpus.test.js` or new `tests/index/playbookRouting.test.js` |
| Small-feature (FR-009) | routing emits `fastPath=small-feature` + `direct`; escalation triggers fire; receipt classes enforced; zero handoff artifacts | `tests/hooks/verificationGuard.test.js` (extend/new); `tests/index/playbookRouting.test.js` |
| Bug-fix floor (FR-010) | green verdict blocked without repro receipts (REGRESSION); repro-before+after → pass; unreproducible → INCONCLUSIVE contract | `tests/hooks/stopCoordinatorCompletion.test.js` (new/extend); ledger fixture |
| Investigation (FR-011) | route → `playbookId: investigation`; contract test asserts playbook content (zero-mutation, anchors, `unverified` enum) | `tests/index/playbookRouting.test.js`; `tests/consistency/` playbook-format check |
| Cross-cutting | parity of every new canonical↔mirror module; settings.json chain entry; `installPipeline` picks new manifest items | `tests/consistency/routeResolverParity.test.js`, `registryParity.test.js` (new), `tests/integration/installPipeline.test.js` (observe) |

## 12. Acceptance criteria

- [ ] P1 GO gate: fresh routed keys join ≥60%; `skill-accuracy.json joined ≥1` after ≥5
      routed tasks; `outcome.observed ≥3` per session; M03 fixture zero divergence;
      probes return tested values.
- [ ] P2 GO gate: `playbookId` precision ≥8/13 on the GAP M01/E-0x fixture
      (small-feature, bug-fix, investigation registered); `unnecessary-ceremony` = 0;
      bug-fix green verdict impossible without repro receipts; investigation fixture
      leaves `git status` clean; `false-block rate` = 0 on non-playbook prompts.
- [ ] `yarn test` green including all new/extended tests; every touched canonical↔
      mirror pair parity-tested; `sync-installed-mirror.mjs --check` reports no drift.
- [ ] `ukit doctor` reports Codex surface + playbook registry honestly; no `PROVEN
      LIVE` claim on Codex.
- [ ] BL-013..033 recorded as queued in INDEX.md (not tasked).

## 13. Migration / upgrade steps

1. Existing installs: new audit/ledger fields appear on next routed tasks; no data
   migration (old rows tolerated).
2. New playbook files install via `ukit install`/`update` user pass — the
   `platform.user.yaml` items ship in the same commit as the files.
3. `route-audit.segments.jsonl` created lazily on first spill.
4. Rollback: per-roadmap — revert emission fields/rows; ring+spill and emit module are
   additive and inert when unwired.

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| Ring fix: raise cap or spill? | Spill evicted entries to `route-audit.segments.jsonl` before eviction, cap stays 40 for read hot-path; consumers read ring+segments | BL-004 lists both; spill preserves the 40-row fast read while removing silent loss |
| `routeFingerprint` on audit rows = ? | `promptFingerprint` semantics upgraded to the ledger's normalized intent+scope hash, emitted as `routeFingerprint` | TM §3: ledger already carries it (71 distinct); audit must share the join key |
| Live-emit surface: long-lived process or per-event hook? | Per-event SessionStart/bridge chain calling a mirrored emit module (`observability-emit.mjs`) — not `startLifecycle` timers, which die with short-lived hook children | GAP M06 sketch (c) allows "session-start hook or CLI boot"; mirrors cannot import `src/` |
| BL-001/002 without Codex CLI on host | Scripted `.codex/` surface probe + documented limitation; cells stay `unknown`→`INCONCLUSIVE` honestly | Probes must return *tested* values, never fabricated capability |
| `enforcement` marker source | Emitted on OutcomeRecord by FR-005 emitters (`enforced` default; `advisory` when `engine === 'codex'` or `UKIT_HARNESS=codex`) | Keeps BL-008 out of emitter file conflicts; contract owns semantics |
| BL-012 owns a task? | Merged into the registry/spine task (BL-009) — file + routing table + manifest item are one wiring seam; its fixture acceptance moves to that task | Cheapest wiring group; separate task would carry only a file + test |
| Playbook routing table location | `playbook-registry.mjs`/`playbookRegistry.js` — registry module owns ARCH §Routing Decision Table rows as data | Keeps `route-resolver` pure (no IO); later P4 playbooks add files+frontmatter only |
| `feature-implementation` id vs `issue-implementation.md` file | Canonical id `feature-implementation` aliases the existing file this cycle; BL-020 owns rename/deletion | ARCH taxonomy row 2 + MATRIX deletable-file condition |
| Manifest items for not-yet-created files | A task ships a `user-playbook-*` item only in the commit that adds the file | Install pipeline must never reference absent sources |
| Resolver emission on hook path | `skill-router.sh` imports `route-resolver.mjs` via `pathToFileURL` (existing cache-utils pattern) and merges its fields into state+audit | Mirrors cannot import `src/`; pattern already used at `skill-router.sh:2827` |

## 15. Review checklist

- [x] Every FR testable (commands/counters named in §11).
- [x] Fullstack layers covered or N/A with reason (UI/API = N/A stated).
- [x] No vague instructions — all thresholds cite TM baselines.
- [x] Dependencies stated (BL edges preserved: T005←T003, T006←T001, T007←T004,
      T008/T009←T007; wave-file conflicts resolved in PLAN §3).
- [x] Phase 0 sweep clean: INDEX archived (C83 done), no stale tasks, `docs/TASKS.md`
      absent, git status = only `RUN.md` cursor edit (this planning pass).
