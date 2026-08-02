# TASK-007 — route-task.mjs: emit a `visionLane` alongside `modelTier`

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3.3, §3.5

## Goal

Teach the router to recognise an image-bearing task and emit a **vision lane** next to the existing
cost tier. Vision is a *capability* axis, orthogonal to the lite/code/smart *cost* axis — so this
must be an additional field, never a fourth `modelTier` value (user decision, PLAN §3.3).

## Target Files

- `.claude/ukit/index/route-task.mjs` — add vision-lane detection + emission.
- `templates/.claude/ukit/index/route-task.mjs` — byte-identical mirror.
- `tests/handoff/cycle4/route-vision.test.mjs` — **NEW**.

**File-ownership note:** `route-task.mjs` is also edited by TASK-009. They are deliberately
serialized into different waves so no two same-wave tasks share a file. TASK-007 lands first.

### Current shape (verified)

- Lines 1659-1722 — `buildExecutionContract()`: a contracts map whose entries carry hardcoded
  `modelTier:` literals (`tiny-fix`→`lite`; `local-fix`/`local-build`/`find-cause`/`shared-edit`/
  `map-impact`→`code`; `review-release`→`smart`).
- Lines 436-437 — `console.log(\`modelTier: ${...}\`)` in the human-readable output.

### Required change

1. **Detect the vision lane.** True when any of:
   - `node .claude/ukit/index/extract-image.mjs --detect` reports `imageCount > 0`; **or**
   - the task text matches an anchored image reference: a real extension
     (`\.(png|jpe?g|gif|webp|bmp)\b`) or an image URL; **or**
   - an explicit `--vision` flag is passed.

2. **Emit, never replace.** Add to the routing output:
   ```
   visionLane: true
   visionModel: unic-vision      # from unic-gateway.mjs; fallbackModel when unicMode is false
   visionReason: pasted-image | path-in-text | url-in-text | explicit-flag
   ```
   `modelTier` keeps its existing value and existing line 436-437 formatting. A `map-impact` task
   with a screenshot is still `modelTier: code` **and** `visionLane: true`.

3. **Gateway-aware model pick.** Call TASK-003's exported function (not the CLI, to avoid a spawn on
   the hot path). `unicMode: true` → `visionModel: unic-vision`. `unicMode: false` → read
   `orchestration.modelTiers.vision.fallbackModel` from config (TASK-001). Neither available →
   omit `visionModel` and emit an advisory; **never** silently name a blind model.

4. **Silent when not applicable.** No image → no `visionLane` line at all, and no extra spawn cost on
   the ordinary path (run the detect probe only when a cheap text pre-check or explicit flag
   suggests it may be worth it, or make it strictly best-effort with a short timeout).

5. **JSON mode parity.** Wherever the router emits structured output, `visionLane` appears in it too.

### Must NOT change

- `modelTier` values for all seven contracts — unchanged (TASK-005's cycle-3 test still asserts them).
- No fourth value is added to the `{lite, code, smart}` tier set.
- No change to contract selection logic, `repeatCount`, `rescueMode`, `stuckRisk`, or
  `wideningBlocked` — TASK-009 owns those lines.

## Test Cases (REQUIRED — TDD)

Spawn the CLI (`spawnSync('node', [routeTaskPath, ...args])`) and assert on stdout.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|---|---|---|---|
| 1 | integration (happy) | `image path in task → visionLane true` | stdout has `visionLane: true` | task text `fix the layout in ./docs/shot.png` |
| 2 | integration (happy) | `visionModel is unic-vision under unicMode` | `visionModel: unic-vision` | env `ANTHROPIC_BASE_URL=https://anthropic.unicjsc.com` |
| 3 | integration (happy) | `modelTier still emitted alongside` | both `modelTier:` and `visionLane:` present in the same output | case 1 |
| 4 | integration (happy) | `image URL → visionLane true` | `visionLane: true`, `visionReason: url-in-text` | task text with `https://x.com/a.png` |
| 5 | integration (happy) | `--vision flag forces the lane` | `visionLane: true`, `visionReason: explicit-flag` | `--vision` with plain text |
| 6 | edge (critical) | `no image → no visionLane line` | stdout contains **no** `visionLane` | task text `fix the login bug` |
| 7 | edge (critical) | `"imagine a better API name" does not trigger` | no `visionLane` | that exact text |
| 8 | edge (critical) | `"imagery" / "anh" (no diacritic) do not trigger` | no `visionLane` for either | two runs |
| 9 | edge | `vision is not a modelTier` | `modelTier` value ∈ {lite,code,smart}; never `vision` | image-bearing task |
| 10 | edge | `unicMode false → fallbackModel used` | `visionModel` equals `orchestration.modelTiers.vision.fallbackModel`, not `unic-vision` | env cleared + isolated config fixture |
| 11 | edge | `neither gateway nor config → advisory, no blind model` | no `visionModel` naming `unic-code`/`unic-smart`; advisory present | env cleared, `modelTiers.vision` absent |
| 12 | edge | `extractor missing → degrade, no crash` | exit code unchanged from baseline; router still routes | `extract-image.mjs` path unavailable |
| 13 | regression | `all 7 contract modelTiers unchanged` | tiny-fix→lite; local-fix/local-build/find-cause/shared-edit/map-impact→code; review-release→smart | contract map assertions |
| 14 | regression | `cycle-3 route tests still pass` | `node tests/handoff/cycle3/route-tier.test.mjs` exits 0 | existing suite |
| 15 | regression | `mirror parity` | the two copies byte-identical | both files |

## Test Files

- `tests/handoff/cycle4/route-vision.test.mjs` — all 15 cases.

Plain Node script, `node:assert/strict`, prints `route-vision OK`. **Not** a vitest spec.

## Verification Commands

```bash
node tests/handoff/cycle4/route-vision.test.mjs
node tests/handoff/cycle3/route-tier.test.mjs
node .claude/ukit/index/route-task.mjs "fix the layout in ./docs/shot.png" | grep -E "modelTier|visionLane|visionModel"
node .claude/ukit/index/route-task.mjs "fix the login bug" | grep -c "visionLane" || echo "no visionLane OK"
node .claude/ukit/index/route-task.mjs "imagine a better API name" | grep -c "visionLane" || echo "no false positive OK"
diff .claude/ukit/index/route-task.mjs templates/.claude/ukit/index/route-task.mjs
yarn test
```

## Acceptance Criteria

- [ ] All 15 test cases PASS; prints `route-vision OK`.
- [ ] `visionLane: true` is emitted for pasted images, image paths, image URLs, and `--vision`.
- [ ] `visionLane` is emitted **in addition to** `modelTier`, never instead of it.
- [ ] `modelTier` never takes the value `vision`; the tier set stays `{lite, code, smart}`.
- [ ] `visionModel` resolves to `unic-vision` under `unicMode`, to `modelTiers.vision.fallbackModel` otherwise, and is **omitted with an advisory** when neither is available — a blind model is never named as the vision model.
- [ ] Non-image tasks emit no `visionLane` line and pay no measurable extra cost.
- [ ] `imagine`, `imagery`, and `anh` (no diacritic) do **not** trigger the lane.
- [ ] All seven contract `modelTier` values are unchanged.
- [ ] `node tests/handoff/cycle3/route-tier.test.mjs` still exits 0.
- [ ] Escalation/`repeatCount` code is untouched (TASK-009's scope) — verifiable in `git diff`.
- [ ] `diff` between the two copies is empty.
- [ ] `yarn test` green.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- `TASK-001` — reads `orchestration.modelTiers.vision.fallbackModel`.
- `TASK-003` — imports the gateway detector to decide `unicMode`.

---

## Discussion

### 2026-08-02 · planner · claude-opus-5

→ @executor **Vision is a lane, not a tier.** The user explicitly confirmed this. `unic-lite` /
`unic-code` / `unic-smart` are a *cost* ladder; `unic-vision` is a *capability*. A screenshot on a
trivial task is still cheap work that merely happens to need eyes. Adding `vision` to the tier enum
would silently break `handoff-model-guard.sh` (TASK-005) and the cycle-3 tier tests.

→ @executor False positives are the real risk here — tests #7 and #8 exist because `imagine`,
`imagery`, and unaccented `anh` all contain image-ish substrings. Anchor on real file extensions and
URL schemes. A false positive routes ordinary work through an unnecessary lane; combined with
TASK-008's gate, a *marker*-producing false positive would block writes outright.

→ @executor You are the **first** of two tasks editing this file. Keep your diff tight and localised
so TASK-009 can rebase cleanly. Do not touch lines 1903-1932 (`repeatCount`/`rescueMode`/`stuckRisk`)
— they belong to TASK-009.

### 2026-08-02 · executor · claude-sonnet-5

→ @reviewer While wiring in TASK-003's `detectUnicGateway` via a static `import`, `yarn test` surfaced
a **pre-existing manifest gap**, not caused by TASK-003 itself but only exposed once something
actually depended on the file at install time: `.claude/ukit/index/unic-gateway.mjs` and
`.claude/ukit/index/extract-image.mjs` were never added to `manifests/platform.full.yaml`, so
`ukit install` never copied them into a target project. `templates/.claude/ukit/index/route-task.mjs`
(installed) statically importing `./unic-gateway.mjs` crashed with `ERR_MODULE_NOT_FOUND` in the
packaged-artifact install tests (`tests/integration/packageArtifact.test.js`) because the file simply
wasn't there post-install. I added two manifest entries (`ukit-index-unic-gateway-script`,
`ukit-index-extract-image-script`, both `packs: [core]`, no `requires`) and added both as `requires`
of `ukit-index-route-task-script`, mirroring the existing `ukit-index-cache-utils-script` /
`ukit-index-route-catalog-script` pattern exactly. This is outside `route-task.mjs` itself but was
necessary for my own change to function in a real install, and for the vision lane's `pasted-image`
detection (which spawns `extract-image.mjs`) to actually work post-install rather than silently
never firing. Flagging for review since it's a manifest-only fix, not scope I was explicitly assigned,
but leaving it out would ship a route-task.mjs that crashes on any installed project once anything
exercises this code path.

---

## Executor Report

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-5
EXECUTOR_SUBAGENT: -

SUMMARY: Added a vision-lane capability field (`visionLane`/`visionModel`/`visionReason`/`visionAdvisory`)
to `route-task.mjs`, emitted alongside (never replacing) the existing `modelTier` cost tier. Detection
covers pasted images (via best-effort `extract-image.mjs --detect` probe), anchored image file
extensions/URLs in task text, and an explicit `--vision` flag. Model resolution calls TASK-003's
`detectUnicGateway()` directly (no CLI spawn) and falls back to `orchestration.modelTiers.vision.fallbackModel`
from config when `unicMode` is false, omitting `visionModel` with an advisory when neither is available.
Also fixed a pre-existing install-manifest gap (see Discussion above) so the new static import does not
break packaged installs.

TEST_PLAN_FOLLOWED: task §Test Cases (all 15 rows) — followed exactly, `tests/handoff/cycle4/route-vision.test.mjs`
implements all 15 as 16 `check()` calls (case #8 split into "imagery" + "anh" sub-checks).

FILES_CHANGED:
  - `.claude/ukit/index/route-task.mjs` (untracked/gitignored, MODIFIED — pre-existing file): added vision-lane
    detection block (`detectVisionReasonFromText`, `detectPastedImageViaExtractor`, `resolveVisionModel`,
    `resolveVisionLane`), wired `--vision` flag parsing in `main()`, added `visionFlag` param + vision resolution
    call in `prepareTaskRoute()`, added vision fields to the returned `routingContext`, added vision fields to
    `buildRouteSummary()`, `compactRouteSummary()`, and `buildRouteRequestKey()`, added vision console-log lines
    to `printRouteState()`. Did not touch lines ~1903-1932 (`repeatCount`/`rescueMode`/`stuckRisk`/`wideningBlocked`,
    TASK-009's scope).
  - `templates/.claude/ukit/index/route-task.mjs` (tracked, MODIFIED — pre-existing file): byte-identical mirror
    of the above; verified via `diff` (empty output).
  - `manifests/platform.full.yaml` (tracked, MODIFIED — pre-existing file): added `ukit-index-unic-gateway-script`
    and `ukit-index-extract-image-script` manifest entries (packs: core, no template variables), and added both
    as `requires` of `ukit-index-route-task-script`, so `.claude/ukit/index/unic-gateway.mjs` and
    `.claude/ukit/index/extract-image.mjs` actually get copied into a project on `ukit install` (see Discussion).
  - `tests/handoff/cycle4/route-vision.test.mjs` (untracked, NEW): the required test file — plain Node script,
    16 checks, spawns the CLI via `execFileSync`, prints `route-vision OK`.

TESTS_ADDED:
  - `tests/handoff/cycle4/route-vision.test.mjs`: image-path detection, unicMode visionModel, modelTier+visionLane
    coexistence, image-URL detection, `--vision` flag, no-image silence, "imagine"/"imagery"/"anh" false-positive
    guards, modelTier never "vision", fallbackModel resolution, no-gateway-no-config advisory (no blind model
    named), missing-extractor graceful degrade, all-7-contracts regression, cycle-3 regression re-run, mirror
    byte-parity.

RED_CONFIRMATION: First run (after fixing an unrelated missing `.claude/ukit/index/lib/index-core.mjs` seed file
in this worktree) failed as expected before implementation:
`AssertionError: expected visionLane: true. Got: [ukit:route]\nskills: none\nsummary: task=simple\nmodelTier: code\nnext: inspect-structure`

VERIFICATION:
  command: node tests/handoff/cycle4/route-vision.test.mjs
  result: 16/16 checks PASS, `route-vision OK`
  output_excerpt: |
    PASS: image path in task -> visionLane true
    PASS: visionModel is unic-vision under unicMode
    PASS: modelTier still emitted alongside visionLane
    PASS: image URL -> visionLane true, visionReason url-in-text
    PASS: --vision flag forces the lane, visionReason explicit-flag
    PASS: no image -> no visionLane line
    PASS: "imagine a better API name" does not trigger
    PASS: "imagery" does not trigger
    PASS: "anh" (no diacritic) does not trigger
    PASS: vision is not a modelTier
    PASS: unicMode false -> fallbackModel used, not unic-vision
    PASS: neither gateway nor config -> advisory, no blind model named
    PASS: extractor missing -> degrade, no crash
    PASS: all 7 contract modelTiers unchanged
    PASS: cycle-3 route-tier tests still pass
    PASS: mirror parity: the two copies are byte-identical
    route-vision OK

  command: node tests/handoff/cycle3/route-tier.test.mjs
  result: 4/4 PASS, `route-tier OK`
  output_excerpt: |
    Test 1 PASS: route-emits-modelTier
    Test 2 PASS: route-tier-tiny-fix-is-lite
    Test 3 PASS: route-tier-debug-is-code
    Test 4 PASS: route-no-crash-non-code-lane
    route-tier OK

  command: node .claude/ukit/index/route-task.mjs "fix the layout in ./docs/shot.png" | grep -E "modelTier|visionLane|visionModel"
  result: PASS
  output_excerpt: |
    modelTier: code
    visionLane: true
    visionModel: unic-vision

  command: node .claude/ukit/index/route-task.mjs "fix the login bug" | grep -c "visionLane" || echo "no visionLane OK"
  result: PASS — "no visionLane OK"

  command: node .claude/ukit/index/route-task.mjs "imagine a better API name" | grep -c "visionLane" || echo "no false positive OK"
  result: PASS — "no false positive OK"

  command: diff .claude/ukit/index/route-task.mjs templates/.claude/ukit/index/route-task.mjs
  result: PASS — empty diff, byte-identical

  command: yarn test
  result: 48 files passed / 1 file failed (49 total, matches stated baseline file count); 735 tests passed /
    1 test failed (736 total, matches stated baseline test count). The 1 failure is
    `tests/integration/packageArtifact.test.js > release artifact smoke > keeps the packed artifact lean
    enough for fast one-command installs while preserving the built-in canvas font lane`:
    `expected 1655248 to be less than 1655000` (packed tarball size is 248 bytes over the current budget;
    `unpackedSize` is 5,214,442, well within its 5,250,000 budget). Per instructions this budget is NOT
    silently raised by the executor — reporting exact numbers for the orchestrator to adjust once per wave.
  output_excerpt: |
     FAIL  tests/integration/packageArtifact.test.js > release artifact smoke > keeps the packed artifact
     lean enough for fast one-command installs while preserving the built-in canvas font lane
    AssertionError: expected 1655248 to be less than 1655000
     ❯ tests/integration/packageArtifact.test.js:120:40
    Test Files  1 failed | 48 passed (49)
         Tests  1 failed | 735 passed (736)

ISSUES:
  - `tests/integration/packageArtifact.test.js` packed-size budget (`1_655_000` bytes) is exceeded by 248
    bytes (actual: 1,655,248) after this wave's combined additions. Not fixed here per explicit instruction
    not to silently raise the budget — flagged for the orchestrator to adjust once per wave, as the same
    comment block already did once earlier this cycle for TASK-002/TASK-003's combined size.
  - Found and fixed a pre-existing manifest gap (TASK-002/TASK-003 files never added to
    `manifests/platform.full.yaml`) that would otherwise crash any installed project's `route-task.mjs`
    once this task's static import landed. See Discussion entry above for full detail.

HANDOFF_TO_REVIEWER: yes — Handoff mode task, `STATUS: DONE` pending only the pre-existing packed-size
budget question above (all 15 required test cases pass; `yarn test` fails only on the known, pre-flagged
budget assertion, not on anything TASK-007 was supposed to fix).

NEXT: Set task status to `pending_review` in `docs/AI_HANDOFF/INDEX.md` per Handoff Phase 3 (not modified
by this executor per instructions — INDEX.md untouched). Orchestrator should decide whether to raise the
packed-artifact size budget once for this wave (mirroring the existing precedent in the test's own comment
history) before/alongside reviewer pass. TASK-009 may now proceed against `route-task.mjs`; lines
~1903-1932 were left untouched.

## Reviewer Verdict

VERDICT: approved_minor
REVIEWER_MODEL: claude-opus-5
EXECUTOR_MODEL: claude-sonnet-5
VERIFICATION_RERUN: PASS (14/14 cycle3+cycle4 suites; yarn test 49 files / 736 tests)
FINDINGS:
  critical: none
  important: none — vision is emitted as separate visionLane/visionModel/visionReason fields (route-task.mjs:1551-1555); modelTier never takes the value `vision`; tierOrder is scrubbed at route-task.mjs:2074.
  minor: tests/handoff/cycle4/route-vision.test.mjs:259 — test 12 renameSync()s the LIVE .claude/ukit/index/extract-image.mjs and restores only via an inner finally. Throws are covered, but SIGINT/process.exit leaves the live extractor renamed to .bak-route-vision-test, silently disarming the vision router. The process.on("exit") snapshot pattern already present at line 43 should cover this rename too.
NEXT_STATUS_FOR_INDEX: approved_minor
