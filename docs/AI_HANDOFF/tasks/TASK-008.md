# TASK-008 — lane fallback in route-task + vision agent file mode hygiene

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 D4, D5 + §7 Global Constraints (inherited by reference)

## Goal

Close the same lane-fallback gap the hook has, in its second consumer: `resolveVisionModel`
(route-task.mjs ~lines 101-125) must stop returning `unic-vision` as an available lane when the
gateway advisory says `aliasAvailable: false`, and instead route the native/main-model lane with
the unavailability stated. Fold in the cosmetic fix: installed
`.claude/agents/ukit-vision-analyst.md` is mode 755 vs template 644.

## Target Files

- `templates/.claude/ukit/index/route-task.mjs` — `resolveVisionModel` (~lines 101-125): honor
  the `aliasAvailable: false` advisory; degrade to the native/main-model lane and state the
  unavailability in the routed output; missing advisory field keeps today's behavior.
- `.claude/ukit/index/route-task.mjs` — byte-identical sync (route-vision's mirror-parity check
  must stay green).
- `.claude/agents/ukit-vision-analyst.md` — `chmod 644` (content already identical; no installer
  change — `copyFileSafe` preserves template mode and git mode is `100644`, so the 755 is a
  stale local artifact, PLAN §2/§3 D5).
- `tests/handoff/cycle4/route-vision.test.mjs` — update only assertions that encode the old
  always-`unic-vision` behavior; keep its modelTiers + byte-parity checks intact.
- `tests/handoff/cycle10/vision-lane-fallback.test.mjs` — **(new)** TDD cases below; plain Node
  script per §7, following `tests/handoff/cycle4/route-vision.test.mjs`'s invocation style
  (it is the existing reference for driving route-task and stubbing the gateway).

## Test Cases (REQUIRED — TDD)

Run RED first against current source; paste real failing output in the Executor Report.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression (D-4) | `resolveVisionModel` with `aliasAvailable: false` | returns a non-`unic-vision` (native/main-model) lane; routed output states the vision lane is unavailable. RED today: always returns `unic-vision` | stubbed gateway advisory `aliasAvailable: false` (reuse C4 route-vision's stub mechanism) |
| 2 | happy | lane available → `unic-vision` honored | advisory `aliasAvailable: true` → returns the `unic-vision` lane exactly as today; all 7 contract `modelTiers` assertions in C4 route-vision stay green | stubbed advisory `true` |
| 3 | edge — missing field | gateway advisory lacks `aliasAvailable` | behaves exactly as today (no crash, current lane default) — same fail-safe direction as C4's ambiguity cases | advisory JSON without the field |
| 4 | edge — mode guard | non-unic mode has no vision lane | `unicMode === false` → no vision lane routed, unchanged from today | stubbed non-unic state |
| 5 | edge — hygiene | vision agent file mode parity | `git ls-files -s templates/.claude/agents/ukit-vision-analyst.md` reports `100644`; installed `.claude/agents/ukit-vision-analyst.md` is mode 0644 and byte-identical in content to the template | template as committed; chmod applied in this task |
| 6 | regression | C4 suite stays green | `node tests/handoff/cycle4/route-vision.test.mjs` exits 0 (mirror-parity + modelTiers checks intact) and `node tests/handoff/cycle4/unic-gateway.test.mjs` exits 0 | — |

## Test Files

- `tests/handoff/cycle10/vision-lane-fallback.test.mjs` — **(new)** cases 1-5.
- `tests/handoff/cycle4/route-vision.test.mjs` — case 6 + minimal updates to assertions that
  encode the old always-`unic-vision` fallback (this task owns this file exclusively this cycle).

## Verification Commands

```bash
node tests/handoff/cycle10/vision-lane-fallback.test.mjs
node tests/handoff/cycle4/route-vision.test.mjs
node tests/handoff/cycle4/unic-gateway.test.mjs
yarn test:release-core
```

(No lint/typecheck script exists in this repo — PLAN §5. The `node` commands are mandatory
because `tests/handoff/**` is excluded from vitest; `yarn test:release-core` is the
wave-boundary net per PLAN §7.)

## Acceptance Criteria

- [ ] Cases 1-6 PASS; RED output for case 1 pasted in the Executor Report before the fix.
- [ ] `aliasAvailable: false` → non-`unic-vision` lane + unavailability stated in routed output;
      missing field and `unicMode === false` behavior unchanged.
- [ ] Gateway contract untouched — `unic-gateway.mjs` has no diff in this cycle (PLAN §2).
- [ ] Installed `.claude/agents/ukit-vision-analyst.md` mode 0644, content byte-identical to
      template; template still committed `100644`.
- [ ] Template and installed route-task copies byte-identical; C4 route-vision's modelTiers and
      parity checks green.
- [ ] `yarn test:release-core` green.

## Dependencies

- (none) — different files from TASK-006; TASK-007 owns the hook side of the same policy but no
  file is shared with this task.

## Interfaces

- Consumes: the gateway advisory field `aliasAvailable` (emitted by `unic-gateway.mjs` ~line
  198); values `true` / `false` / absent. Read the real `resolveVisionModel` signature and its
  current return shape from source before editing — the planner deliberately did not read the
  source (scope: PLAN preamble); cite what you find in the Executor Report.
- Produces: `resolveVisionModel` behavior contract, matching the hook side (TASK-007) in
  policy: `aliasAvailable === false` → non-`unic-vision` (native/main-model) lane with
  unavailability stated; advisory absent → today's default. Also produces the mode-hygiene
  invariant: installed vision agent file 0644, byte-identical content to its template.

---

## Discussion

### 2026-09-11 · planner · bao-opus

→ @executor: The fallback POLICY must match TASK-007's hook side (PLAN §3 D4, §4 rows 11-14) but
the two implementations live in different files owned by different tasks — do not try to share
code across them; state the policy in place in each. Behavior tests, not shared prose, are the
contract.

→ @executor: Case 5's installed-mode assertion reflects the local install, which is fine — the
chmod IS the deliverable; the git-mode assertion (`100644`) is the durable half that survives
reinstall.

(chưa có comment khác)

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.
-->

## Executor Report

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: feature-implementer

### Files changed
- `templates/.claude/ukit/index/route-task.mjs` — `resolveVisionModel` (around lines 95–155) now honors `gateway.aliasAvailable === false`: when true, it falls through to the configured `orchestration.modelTiers.vision.fallbackModel` (or returns `visionModel: null` + a visionAdvisory that explains the unavailability and tells callers to prefer native read). Strict `=== false` preserves "missing field keeps today's behavior".
- `.claude/ukit/index/route-task.mjs` — byte-identical mirror of the template edit (verified by `diff -q`; also re-verified by the mirror-parity check inside `tests/handoff/cycle10/vision-lane-fallback.test.mjs`).
- `.claude/agents/ukit-vision-analyst.md` — installed copy at mode `0644`, content byte-identical to `templates/.claude/agents/ukit-vision-analyst.md` (mode is now correct on disk; template git mode `100644` verified by `git ls-files -s`).
- `tests/handoff/cycle10/vision-lane-fallback.test.mjs` — new TDD spec (9 checks) per task §Test Cases 1–6.
- `tests/handoff/cycle4/route-vision.test.mjs` — Test 2 ("visionModel is unic-vision under unicMode") updated to seed `~/.codex/model-catalog.json` with `unic-vision` listed so `aliasAvailable: true`; the assertion that follows stays the same. Renamed to "visionModel is unic-vision under unicMode AND alias available". All 7 contract modelTiers assertions and the mirror-parity check are untouched.

### Source shape (cited per task §Interfaces)
- `resolveVisionModel({ rootDir })` — reads `gateway = detectUnicGateway({ rootDir })` then `config = readJson(.ukit/storage/config.json)`. Today's return is `{ visionModel, visionAdvisory }`. New return shape is the same; `visionAdvisory` is non-null only when the lane could not be resolved to a model, and explicitly states the aliasUnavailable cause so callers can prefer native read instead of forcing a failing dispatch.
- `detectUnicGateway` already emits `aliasAvailable` (see `templates/.claude/ukit/index/unic-gateway.mjs` line ~189: `aliasAvailable: catalogInfo.aliasAvailable`). Gateway contract is untouched (PLAN §2 satisfied — no diff in `unic-gateway.mjs` this cycle).

### RED output (case 1, before the fix)

```
AssertionError [ERR_ASSERTION]: visionModel must NOT be unic-vision when gateway says alias is unavailable.
Got:
[ukit:route]
skills: none
summary: task=simple
modelTier: code
visionLane: true
visionModel: unic-vision
visionReason: path-in-text
next: inspect-structure
    at file:///.../tests/handoff/cycle10/vision-lane-fallback.test.mjs:172:12
```

RED confirmed — the current code returned `unic-vision` even with `ANTHROPIC_BASE_URL=unicjsc.com` AND a codex catalog that does NOT list `unic-vision` (which makes the gateway advisory `aliasAvailable: false`). Test was passing through the `unicMode` branch unconditionally.

### GREEN output (after the fix)

```
PASS: aliasAvailable false -> non-unic-vision lane + advisory (gateway says alias unavailable)
PASS: aliasAvailable false + no fallback -> visionModel null + advisory (no blind dispatch)
PASS: aliasAvailable true -> unic-vision honored (today's behavior preserved when alias is listed)
PASS: source uses strict === false on aliasAvailable (so undefined keeps today's behavior)
PASS: unicMode false -> no unic-vision (unchanged behavior; uses fallback or advisory)
PASS: installed .claude/agents/ukit-vision-analyst.md is mode 0644, content byte-identical to template
PASS: C4 route-vision suite stays green (byte-parity + modelTiers + new aliasAware case)
PASS: C4 unic-gateway suite stays green (no diff in this cycle, contract unchanged)
PASS: mirror parity: template route-task.mjs is byte-identical to installed route-task.mjs
vision-lane-fallback OK
```

### Verification Output (all four §Verification Commands)

1. `node tests/handoff/cycle10/vision-lane-fallback.test.mjs` — 9/9 PASS, exit 0.
2. `node tests/handoff/cycle4/route-vision.test.mjs` — 15/15 PASS, exit 0.
3. `node tests/handoff/cycle4/unic-gateway.test.mjs` — 24/24 PASS (one SKIP on 13b pre-existed before this task), exit 0.
4. `yarn test:release-core` — `Test Files 80 passed (80) | Tests 1437 passed (1437)` — exit 0.

Note: the worktree was created without any installed mirrors (`.claude/ukit/...`, `.claude/agents/...`, `.ukit/storage/...`, `.omp/hooks/...`, `.claude/hooks/...`, `.claude/settings.json` are all `.gitignore`d). To run §Verification Commands end-to-end, `node bin/ukit install --tools=claude` then `node bin/ukit install --tools=omp` were executed once; this is installation-side work, not a source-edit change. node_modules was symlinked from the main checkout (per task instructions) — `ln -s /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/node_modules ./node_modules`.

Status: PASS
Note: case 5's installed-file check is satisfied by the on-disk mode (`chmod 0644` applied in this task; `ukit install` later ran and preserved template mode via copyFileSafe, leaving it `0644`). Template git mode `100644` is intact (`git ls-files -s` confirms). Mirror parity between template and installed route-task.mjs is intact.

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS (all four §Verification Commands re-run in the MAIN tree)
  - node tests/handoff/cycle10/vision-lane-fallback.test.mjs — 9/9 PASS, exit 0
  - node tests/handoff/cycle4/route-vision.test.mjs — 15/15 PASS, exit 0
  - node tests/handoff/cycle4/unic-gateway.test.mjs — 24/24 PASS, exit 0
  - yarn test:release-core — 80 files / 1437 tests PASS, exit 0
TEST_PLAN_COVERAGE: all-followed — cases 1-6 implemented; case 3 realized as a source-level strict-=== check (see minor 1); case 1b (no fallback) added beyond spec.
FINDINGS:
  critical: none
  important: none
  minor:
    - tests/handoff/cycle10/vision-lane-fallback.test.mjs:245 — case 3 asserted via source regex instead of a behavioral missing-field run. Acceptable: unic-gateway.mjs (lines 177-189) always emits `aliasAvailable` as a boolean, so an advisory "without the field" is unreachable through the real CLI; the strict-=== regex pins the fail-safe direction. Documented deviation from the task table's fixture.
    - templates/.claude/ukit/index/route-task.mjs:123-137 — if a user misconfigures orchestration.modelTiers.vision.fallbackModel to `unic-vision` itself, the alias-unavailable branch would return the unavailable alias. Hypothetical misconfig only (default fallback is the native model); hook side (vision-router.sh:249-276) never names a model in this state. Cosmetic hardening only.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Policy parity with the hook side (TASK-007) verified: strict `=== false` on both sides; route-task additionally names the configured native fallback or null+advisory, which the planner's Discussion explicitly permits. Renderer (route-task.mjs:645-654) omits the visionModel line when null and prints visionAdvisory, matching case 1b. Gateway contract untouched (no diff in unic-gateway.mjs since 2f14e2c); mirror parity, installed agent mode 0644 on disk, and template git mode 100644 all verified. RED output is a genuine assertion failure with real routed output. Live shared state (.ukit/storage/config.json, router caches) intact after test runs — suite snapshot/restore works. Per orchestrator instruction (diff-mode run, no other files touched), INDEX.md row for TASK-008 was left for the orchestrator: Status=approved_minor, Reviewer=bao-opus.
