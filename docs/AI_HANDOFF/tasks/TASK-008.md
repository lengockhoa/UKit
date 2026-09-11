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
