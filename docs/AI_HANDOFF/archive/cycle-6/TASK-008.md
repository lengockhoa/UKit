# TASK-008 — `vision-router`: branch the remedy message on `unicMode`

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3.2

## Goal

`vision-router.sh` always prints `Agent(subagent_type: "ukit-vision-analyst")  [model: unic-vision]`,
even when no UNIC gateway exists — where `unic-vision` is not an invokable model, so the caller can
never produce a receipt and the gate stays shut. Branch the remedy on `unicMode`: gateway → today's
`unic-vision` text; no gateway → invoke the analyst with an explicit override to the configured
`fallbackModel` and tell it to self-report that model in its receipt; unknown → today's strict text.

## Target Files

- `.claude/hooks/vision-router.sh` — replace the fixed `lines[]` remedy (lines ~126-145) and the
  `unicNote` block (lines ~108-124) with a tri-state message selector reusing the existing in-process
  `detectUnicGateway({ rootDir: projectRoot })` call; read `fallbackModel` from
  `.ukit/storage/config.json` → `orchestration.modelTiers.vision.fallbackModel` (same path
  `vision-gate.sh:91-96` uses). Fail-open contract unchanged: any failure → strict variant, exit 0.
- `templates/.claude/hooks/vision-router.sh` — byte-identical mirror (exec bit preserved).
- `CHANGELOG.md` — one entry covering TASK-007 + TASK-008.

Message contract:

| `unicMode` | Remedy |
|-----------|--------|
| `true` | unchanged text + `(UNIC gateway active — unic-vision routes through it.)` |
| `false` + readable `fallbackModel` | `Agent(subagent_type: "ukit-vision-analyst", model: "<fallbackModel>")` + "the analyst must report `<fallbackModel>` as `model` in its receipt or the gate rejects it"; drop the "cannot read images on this gateway" claim |
| `null` / unreadable config | today's strict `[model: unic-vision]` text |

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy (Case 1) | `no gateway -> remedy names fallbackModel` | stdout has `model: "claude-sonnet-4-6"` + self-report instruction; NO `[model: unic-vision]` | sandbox root seeded with real `unic-gateway.mjs` + `.ukit/storage/config.json` (`fallbackModel: claude-sonnet-4-6`), `UKIT_TEST_HOME=<empty tmp>`, no `ANTHROPIC_BASE_URL` |
| 2 | happy (Case 2) | `gateway active -> remedy names unic-vision` | stdout has `unic-vision` + gateway-active note; NOT the fallback model | same seed + env `ANTHROPIC_BASE_URL=https://anthropic.unicjsc.com` |
| 3 | regression | `Codex/Kilo config present, Claude not -> Case-1 remedy` | fallback remedy, never `unic-vision` | seeded `<UKIT_TEST_HOME>/.codex/config.toml` with unic `base_url` |
| 4 | edge | `gateway module absent -> strict unic-vision remedy` | today's text, exit 0 | sandbox without `unic-gateway.mjs` (existing test 1 shape) |
| 5 | edge | `unicMode false but config unreadable -> strict remedy` | today's text; never `model: ""` / `undefined` / `null` | gateway seeded, `.ukit/storage/config.json` = `'{ not json'` |
| 6 | edge | `custom fallbackModel is echoed verbatim` | stdout names `custom-vision-model` | config `fallbackModel: "custom-vision-model"` |
| 7 | edge | `no image in prompt -> silent, exit 0, no markers` | empty stdout (existing test 6 stays green) | prompt `fix the login bug` |
| 8 | edge | `hook always exits 0` | status 0 in every case above, incl. broken gateway module | `unic-gateway.mjs` = `'not valid js ((('` |
| 9 | happy | `armed marker still says GATED in both branches` | `/GATED/` present (existing tests 16-17 stay green) | existing fixtures |
| 10 | happy | `mirror parity + exec bit` | source and `templates/` copy byte-identical, both executable | existing test 15 |

Harness note: `makeProjectRoot()` currently seeds only `extract-image.mjs`, and `runHook()` hardcodes
`env`. Extend both (add a `withGateway` / `config` option and an `env` overlay) — do not fork a new
harness. Existing tests must keep passing untouched wherever possible.

## Test Files

- `tests/handoff/cycle4/vision-hook.test.mjs` — extend in place (do NOT create a parallel file).

## Verification Commands

```bash
node tests/handoff/cycle4/vision-hook.test.mjs
node tests/handoff/cycle4/vision-gate.test.mjs
node tests/handoff/cycle4/unic-gateway.test.mjs
node tests/handoff/cycle4/route-vision.test.mjs
node tests/handoff/cycle4/install-wiring.test.mjs
node tests/handoff/cycle4/extract-image.test.mjs
node tests/handoff/cycle4/vision-agent.test.mjs
diff .claude/hooks/vision-router.sh templates/.claude/hooks/vision-router.sh
yarn test:release-core
yarn test:artifact
```

## Acceptance Criteria

- [ ] All 10 Test Cases PASS; tests 1 and 3 were RED before the hook change (paste both outputs).
- [ ] The hook exits 0 in every case, including a corrupt gateway module and corrupt config
      (fail-open contract intact).
- [ ] No message path can print an empty, `undefined`, or `null` model name.
- [ ] Case 2 message is byte-for-byte the current text (plus the existing gateway note).
- [ ] `diff` mirror-parity command prints nothing; template copy keeps its exec bit.
- [ ] `CHANGELOG.md` has one entry describing both the detection scoping and the router branch.
- [ ] No edit to `vision-gate.sh`, `unic-gateway.mjs`, `route-task.mjs`, or
      `ukit-vision-analyst.md` (`git diff --name-only`).
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-007 (must be `done`) — Case-1 assertions need the corrected detector; on this machine the
  current one returns `true` from `~/.codex/config.toml` alone, so test 1 would go red for the
  wrong reason.

---

## Discussion

### 2026-08-08 · planner · claude-opus-5

→ @executor: `ukit-vision-analyst.md` needs no change — its §2 already defines vision-capable as
"`unic-vision`, or — when `unicMode` is off — `modelTiers.vision.fallbackModel`", and §5 already
requires honest `model` self-reporting. Your message just has to *tell the caller* to override the
model. Read `fallbackModel` from the same config path `vision-gate.sh` uses so the advertised model
and the accepted model cannot drift.

---

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-5
EXECUTOR_SUBAGENT: feature-implementer

### RED (before the hook change — tests 1 and 3 failing for the expected reason)

```
FAIL - TASK-008 #1: no gateway -> remedy names fallbackModel
AssertionError [ERR_ASSERTION]: The input did not match the regular expression /model: "claude-sonnet-4-6"/. Input:

'UKIT VISION ROUTE — image input detected (local file path).\n' +
  'unic-code / unic-smart cannot read images on this gateway. Do this before anything else:\n' +
  '  1. node .claude/ukit/index/extract-image.mjs --json\n' +
  '  2. Agent(subagent_type: "ukit-vision-analyst")  [model: unic-vision]\n' +
  '     Pass the ABSOLUTE paths from images[].path as text — a subagent does NOT\n' +
  '     inherit image blocks; it can only Read files.\n' +
  '  3. Continue the real task using the returned description.\n' +
  '  A named image path did not resolve from the project root — resolve it before\n' +
  '  analysing, and do not guess at its contents.\n'
...
FAIL - TASK-008 #3: Codex/Kilo config present, Claude not -> Case-1 remedy
AssertionError [ERR_ASSERTION]: The input did not match the regular expression /model: "claude-sonnet-4-6"/. Input:

'UKIT VISION ROUTE — image input detected (local file path).\n' +
  'unic-code / unic-smart cannot read images on this gateway. Do this before anything else:\n' +
  '  1. node .claude/ukit/index/extract-image.mjs --json\n' +
  '  2. Agent(subagent_type: "ukit-vision-analyst")  [model: unic-vision]\n' +
  '     Pass the ABSOLUTE paths from images[].path as text — a subagent does NOT\n' +
  '     inherit image blocks; it can only Read files.\n' +
  '  3. Continue the real task using the returned description.\n'
...
4 test(s) failed. (#1, #3, #6, #9 — all requiring the not-yet-implemented fallback branch)
```

### GREEN (after implementing the tri-state remedy selector)

```
$ node tests/handoff/cycle4/vision-hook.test.mjs
  ok - 1: pasted image → hint emitted
  ... (tests 2-21 all ok, unchanged) ...
  ok - TASK-008 #1: no gateway -> remedy names fallbackModel
  ok - TASK-008 #2: gateway active -> remedy names unic-vision
  ok - TASK-008 #3: Codex/Kilo config present, Claude not -> Case-1 remedy
  ok - TASK-008 #4: gateway module absent -> strict unic-vision remedy
  ok - TASK-008 #5: unicMode false but config unreadable -> strict remedy
  ok - TASK-008 #6: custom fallbackModel is echoed verbatim
  ok - TASK-008 #8b: broken gateway module -> strict remedy, exit 0
  ok - TASK-008 #9: armed marker still says GATED in the fallback branch
vision-hook OK

$ node tests/handoff/cycle4/vision-gate.test.mjs
  ok - 1..27 (all pre-existing checks) ...
vision-gate OK

$ node tests/handoff/cycle4/unic-gateway.test.mjs
PASS x18 (all pre-existing TASK-007 checks, untouched)
unic-gateway OK

$ node tests/handoff/cycle4/route-vision.test.mjs
PASS x19 (all pre-existing checks, untouched)
route-vision OK

$ node tests/handoff/cycle4/install-wiring.test.mjs
install-wiring OK

$ node tests/handoff/cycle4/extract-image.test.mjs
  ok - 1..23 (all pre-existing checks, untouched)
extract-image OK

$ node tests/handoff/cycle4/vision-agent.test.mjs
vision-agent test 1-12: all PASS
vision-agent OK

$ diff .claude/hooks/vision-router.sh templates/.claude/hooks/vision-router.sh
(no output — byte-identical, both mode 755)

$ yarn test:release-core
 Test Files  52 passed (52)
      Tests  779 passed (779)
   Start at  16:12:25
   Duration  29.12s
```

### Note on `yarn test:artifact`

Not part of the user's required verification list, but also listed in this task file's own
`## Verification Commands`. Ran it anyway: one pre-existing failure —
`keeps the packed artifact lean enough for fast one-command installs` (unpacked size
`5253749` vs the `5,250,000` budget in `tests/integration/packageArtifact.test.js:123`).
Confirmed via `git stash` that this already fails at `5252039` bytes with ZERO of this task's
changes applied — a pre-existing, out-of-scope package-size-budget overage from an earlier task
in this cycle, not something TASK-008 introduced or is responsible for fixing (TASK-008's own
diff adds ~1.7KB across `CHANGELOG.md` + the template hook mirror). All 5 other `test:artifact`
checks pass.

### Files Changed

- `.claude/hooks/vision-router.sh` — replaced the fixed `unicNote` block and `lines[]` remedy
  with a tri-state selector (`gateway` / `fallback` / `strict`) reusing the existing
  `detectUnicGateway({ rootDir: projectRoot })` call. Fallback branch reads
  `orchestration.modelTiers.vision.fallbackModel` from `.ukit/storage/config.json` (same path
  `vision-gate.sh` uses) and tells the caller to invoke the analyst with an explicit `model:`
  override plus a self-report instruction. Any detection/config-read failure defaults to
  `strict` (today's `unic-vision` text), preserving the fail-open contract (always exit 0).
- `templates/.claude/hooks/vision-router.sh` — byte-identical mirror, exec bit preserved (755).
- `tests/handoff/cycle4/vision-hook.test.mjs` — extended `makeProjectRoot()` with
  `withGateway`/`gatewayBody`/`config` fixture options and `runHook()`/`runHookJson()` with an
  `env` overlay (defaulting to a fresh empty `UKIT_TEST_HOME` and stripped
  `ANTHROPIC_BASE_URL`/`OPENAI_BASE_URL` so gateway detection never depends on the developer's
  real dotfiles). Added 8 new checks covering TASK-008 test-case rows 1-6, 8, 9; rows 7 and 10
  were already covered by pre-existing checks 6 and 15 respectively.
- `CHANGELOG.md` — one `## Unreleased` entry covering both TASK-007 (detection scoping) and
  TASK-008 (router remedy branch).

### Verification
command: node tests/handoff/cycle4/vision-hook.test.mjs && node tests/handoff/cycle4/vision-gate.test.mjs && node tests/handoff/cycle4/unic-gateway.test.mjs && node tests/handoff/cycle4/route-vision.test.mjs && node tests/handoff/cycle4/install-wiring.test.mjs && node tests/handoff/cycle4/extract-image.test.mjs && node tests/handoff/cycle4/vision-agent.test.mjs && diff .claude/hooks/vision-router.sh templates/.claude/hooks/vision-router.sh && yarn test:release-core
result: all PASS (29+27+18+19+1+23+12 node-script checks green; diff empty; vitest 779/779 passed)

Status: PASS
Note: `yarn test:artifact` has one pre-existing, out-of-scope failure (package-size budget,
confirmed present before this task's changes via `git stash`) — not caused by and not in scope
for TASK-008. No edits made to `vision-gate.sh`, `unic-gateway.mjs`, `route-task.mjs`, or
`ukit-vision-analyst.md` (confirmed via `git status --short`: only `CHANGELOG.md`,
`templates/.claude/hooks/vision-router.sh`, and `tests/handoff/cycle4/vision-hook.test.mjs`
changed by this task; the two other modified files listed in `git status`
— `templates/.claude/ukit/index/unic-gateway.mjs`, `templates/CLAUDE.md` — and the gitignored
`.claude/` live copies were TASK-007's pre-seeded, already-completed changes, untouched by this
task's edits except for the live `.claude/hooks/vision-router.sh` this task was scoped to change).

---

## Reviewer Verdict

VERDICT: CHANGES-REQUESTED
REVIEWER_MODEL: claude-opus-5 (config `handoff.reviewer.model` = `unic-smart` → opus tier)
EXECUTOR_MODEL: claude-sonnet-5 — differs from reviewer, isolation check PASS
VERIFICATION_RERUN:
  command: all 10 commands in §Verification Commands, re-run in the MAIN tree
  result: 8 pass / 2 fail
    - vision-hook 29/29 (TASK-008 #1-#6, #8b, #9 all green); vision-gate 27/27; unic-gateway 18/18;
      install-wiring; extract-image 23/23; vision-agent 12/12 — PASS
    - `diff .claude/hooks/vision-router.sh templates/.claude/hooks/vision-router.sh` → empty, both mode 755. PASS
    - `yarn test:release-core` → 779/779. PASS
    - Independent sandbox smoke of the hook (my own fixture, not the executor's harness), 4 states, all exit 0:
      no-gateway → `model: "claude-sonnet-4-6"` + self-report line, no `[model: unic-vision]`;
      `ANTHROPIC_BASE_URL=…unicjsc.com` → byte-for-byte today's text + `(UNIC gateway active …)`;
      Codex+Kilo in HOME but Claude not → fallback remedy; corrupt `config.json` → strict text, never `model: ""`. PASS
    - `route-vision.test.mjs` FAIL (exit 1); `yarn test:artifact` FAIL (1/6)
TEST_PLAN_COVERAGE: all-followed — 10/10 cases (7 and 10 by pre-existing checks 6 and 15), real assertions throughout
FINDINGS:
  critical:
    - (none — router branching, fail-open contract, and gate/router `fallbackModel` agreement all verified)
  important:
    - tests/handoff/cycle4/route-vision.test.mjs:165 — red in the main tree; INHERITED, not caused by this task.
      Full root-cause analysis is on TASK-007's verdict (`extract-image.mjs:156` reads the live transcript via
      `os.homedir()`); no action required on TASK-008 beyond re-running after TASK-007's fix.
  minor:
    - tests/integration/packageArtifact.test.js:123 — `unpackedSize 5253749 > 5250000`. Executor's "pre-existing"
      claim CONFIRMED independently: I packed a clean `git archive HEAD` tree and got 5252039, already over budget.
      This diff still widens the overage by 1710 B (mostly the two long `CHANGELOG.md` paragraphs); trimming them
      will not make it green (needs −3749 B), so the budget itself needs a planner decision.
    - .claude/hooks/vision-router.sh:151 — in the fallback branch with `armed == 0` the reason line collapses to a
      bare "Do this before anything else:", dropping the "why" entirely. One short clause would keep it self-explaining.
NEXT_STATUS_FOR_INDEX: changes_requested
NOTES: TASK-008's own deliverable is correct, in-scope (`vision-gate.sh`, `unic-gateway.mjs`, `route-task.mjs`,
`ukit-vision-analyst.md` all confirmed untouched, including their gitignored `.claude/` copies) and the advertised
model provably matches what `vision-gate.sh` accepts. It is blocked only by its declared dependency: TASK-007 must
clear first, and the shared red `route-vision` command must become reproducible.
---

## Reviewer Verdict (RE-REVIEW #2 — after the authorised test-harness fix)

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: claude-opus-5 (config `handoff.reviewer.model` = `unic-smart` -> opus tier)
EXECUTOR_MODEL: claude-sonnet-5 — differs from reviewer, isolation check PASS
VERIFICATION_RERUN:
  command: all 10 commands in §Verification Commands, re-run by me in the MAIN tree
  result: 9 pass / 1 fail (the 1 fail is pre-existing and out of scope, see minor)
    - vision-hook 29/29 (TASK-008 #1-#6, #8b, #9 green); vision-gate 27/27; unic-gateway 18/18; install-wiring;
      extract-image 23/23; vision-agent 12/12 — all exit 0
    - route-vision NOW GREEN (was my only blocker last round; fixed by the hermetic HOME override in the test harness —
      independently proven load-bearing on TASK-007's re-review, see that verdict)
    - `diff .claude/hooks/vision-router.sh templates/.claude/hooks/vision-router.sh` -> empty, both mode 755
    - `yarn test:release-core` -> 779/779, 52 files
    - `yarn test:artifact` -> 5/6 (package-size budget only)
TEST_PLAN_COVERAGE: all-followed — 10/10 cases (7 and 10 by pre-existing checks 6 and 15), real assertions throughout
FINDINGS:
  critical:
    - (none)
  important:
    - (none — my prior important finding was the inherited red `route-vision` command; it is green now. Scope re-checked:
      `vision-gate.sh`, `unic-gateway.mjs`, `route-task.mjs`, `ukit-vision-analyst.md` still untouched by this task.)
  minor:
    - tests/integration/packageArtifact.test.js:123 — `5253749 > 5250000`. Confirmed pre-existing on a clean
      `git archive HEAD` (5252039) before any Cycle 6 change; this diff widens it by ~1710 B (CHANGELOG prose) but
      trimming that cannot make it green (needs -3749 B). Budget itself needs a planner decision. OUT OF SCOPE here.
    - templates/.claude/hooks/vision-router.sh:151 — fallback branch with `armed == 0` collapses the reason line to a
      bare "Do this before anything else:", dropping the "why". One short clause would keep it self-explaining.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: TASK-008's deliverable was already correct; it was blocked only on TASK-007 + the shared red command, both now
clear. The advertised fallback model provably matches what `vision-gate.sh` accepts, and fail-open (exit 0) holds.
