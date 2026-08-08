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
