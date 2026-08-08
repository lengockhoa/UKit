# TASK-007 — `unic-gateway`: scope `unicMode` to Claude Code's own endpoint

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3.1

## Goal

`detectUnicGateway()` returns `unicMode: true` from **other tools'** config (`OPENAI_BASE_URL`,
`~/.codex/config.toml`, `~/.kilocode/secrets.json`), which permanently deadlocks Edit/Write on any
plain Claude Code session that mentions an image. Restrict detection to the only two things that
change Claude Code's own outbound endpoint: `process.env.ANTHROPIC_BASE_URL` and
`env.ANTHROPIC_BASE_URL` in project/home `.claude/settings.json`. Case 2 (real gateway) must stay
exactly as strict as today.

## Target Files

- `.claude/ukit/index/unic-gateway.mjs` — delete `probeCodexConfig`, `probeKiloSecretsPresence`,
  `CODEX_BASE_URL_UNIC_RE`, the `OPENAI_BASE_URL` probe and the 3 matching entries in the `probes`
  array; narrow `probeClaudeSettings()` to the `ANTHROPIC_BASE_URL` key only; rewrite the header
  docblock (probe order, dropped SECURITY section, why cross-tool probes are wrong).
  KEEP unchanged: never-throw/exit-0 contract, output shape, `UKIT_TEST_ROOT`/`UKIT_TEST_HOME`,
  `checkCodexVisionAlias()` (advisory only).
- `templates/.claude/ukit/index/unic-gateway.mjs` — byte-identical mirror.
- `CLAUDE.md` line 169 + `templates/CLAUDE.md` line 169 — "Gateway detection" bullet currently says
  "any tool's base URL — … Codex config, Kilo, or `OPENAI_BASE_URL`"; rewrite to the Claude-Code-only
  rule. Keep the literal string `unicjsc.com` (asserted by `claudemd-unic.test.mjs`).

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `nothing configured -> clean false` | `unicMode:false`, `sources:[]`, advisory set, exit 0 | empty tmp home+root |
| 2 | happy (Case 2) | `ANTHROPIC_BASE_URL triggers unicMode` | `unicMode:true`, `source:'env'` | env `ANTHROPIC_BASE_URL=https://anthropic.unicjsc.com` |
| 3 | happy (Case 2) | `home claude settings env.ANTHROPIC_BASE_URL triggers unicMode` | `unicMode:true`, `sources` has `claude-settings` | `<home>/.claude/settings.json` |
| 4 | happy (Case 2) | `project claude settings env.ANTHROPIC_BASE_URL triggers unicMode` | `unicMode:true`, `sources` has `claude-settings` | `<root>/.claude/settings.json` |
| 5 | regression | `real machine: Codex+Kilo on unicjsc, Claude not -> false` | `unicMode:false` — RED today (`true`, `sources:["codex","kilo"]`) | no overrides, real dotfiles (rewrite of existing test 9) |
| 6 | regression | `OPENAI_BASE_URL alone -> false` | `unicMode:false`, `sources:[]` — RED today | env `OPENAI_BASE_URL=https://openai.unicjsc.com/v1` + empty fixtures |
| 7 | regression | `codex config.toml base_url alone -> false` | `unicMode:false` — RED today | `<home>/.codex/config.toml` with unic `base_url` |
| 8 | regression | `kilo secrets alone -> false` | `unicMode:false` — RED today | `<home>/.kilocode/secrets.json` containing `unicjsc.com` |
| 9 | edge | `settings.json env.OPENAI_BASE_URL is NOT a hit` | `unicMode:false` (key-scoped probe) | `<home>/.claude/settings.json` `{env:{OPENAI_BASE_URL:"…unicjsc.com"}}` |
| 10 | edge | `malformed settings.json + missing files -> no throw, exit 0` | exit 0, `unicMode:false` | `'{ not json'`, non-existent home/root |
| 11 | edge | `kilo secrets never read and never surface` | decoy `sk-DECOY123` absent from stdout, `sources` has no `kilo` | decoy secrets file present |
| 12 | happy | `mirror parity` | source and `templates/` copy byte-identical | — |
| 13 | edge | `aliasAvailable still reported` | `aliasAvailable:true` with catalog listing `unic-vision` | `<home>/.codex/model-catalog.json` (advisory role unchanged) |

Delete/rewrite (they encode the bug): existing tests 2, 3, 5, 7, 9, 11. Keep 1, 4, 6, 8, 10, 12–16
(renumber freely) and update the final `assert.equal(passCount, N)`.

## Test Files

- `tests/handoff/cycle4/unic-gateway.test.mjs` — rewrite in place (do NOT create a parallel file).

## Verification Commands

```bash
node .claude/ukit/index/unic-gateway.mjs --json                       # expect unicMode: false
ANTHROPIC_BASE_URL=https://anthropic.unicjsc.com node .claude/ukit/index/unic-gateway.mjs --json  # expect true
node tests/handoff/cycle4/unic-gateway.test.mjs
node tests/handoff/cycle4/vision-gate.test.mjs
node tests/handoff/cycle4/route-vision.test.mjs
node tests/handoff/cycle4/vision-hook.test.mjs
node tests/handoff/cycle4/claudemd-unic.test.mjs
node tests/handoff/cycle4/install-wiring.test.mjs
node tests/handoff/cycle4/route-escalation.test.mjs
diff .claude/ukit/index/unic-gateway.mjs templates/.claude/ukit/index/unic-gateway.mjs
yarn test:release-core
```

## Acceptance Criteria

- [ ] All 13 Test Cases PASS; tests 5–8 were RED before the source change (paste both outputs).
- [ ] `node .claude/ukit/index/unic-gateway.mjs --json` prints `unicMode: false` on this machine
      while `~/.codex/config.toml` and `~/.kilocode/secrets.json` still contain `unicjsc.com`.
- [ ] Case 2 untouched: env / settings `ANTHROPIC_BASE_URL` still yields `unicMode: true`, and
      cycle4 `vision-gate.test.mjs` tests 21 + 24 are green.
- [ ] Module still never throws and always exits 0; output keys unchanged.
- [ ] `diff` mirror-parity command prints nothing.
- [ ] No edit to `vision-gate.sh`, `vision-router.sh`, `route-task.mjs`,
      `ukit-vision-analyst.md`, or `CHANGELOG.md` (`git diff --name-only`).
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

---

## Discussion

### 2026-08-08 · planner · claude-opus-5

→ @executor: `CHANGELOG.md` is deliberately left to TASK-008 so the two tasks never contend for one
file. Do not add an entry here. `checkCodexVisionAlias()` reads `~/.codex/model-catalog.json` — that
stays (advisory only, never a gate condition); only the *detection* probes are cross-tool-wrong.
`route-task.mjs` inherits the fix through `resolveVisionModel()`; verify `route-vision.test.mjs`
stays green rather than editing it.

---
