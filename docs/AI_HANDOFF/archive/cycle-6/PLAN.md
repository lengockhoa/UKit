# PLAN — Cycle 6: vision gate false-positive deadlock (`unicMode` detection + router remedy)

- Cycle: 6   Date: 2026-08-08   Base: `main`
- Planner: handoff-planner (Phase 1)
- Scope root: `.claude/ukit/index/unic-gateway.mjs`, `.claude/hooks/vision-router.sh` (+ `templates/` mirrors)

---

## §1 Intent

### Problem

The vision lane has two files that decide whether Edit/Write is hard-blocked after an image is
mentioned:

- `.claude/hooks/vision-router.sh` (UserPromptSubmit) — arms `pending-<sha>.json` markers.
- `.claude/hooks/vision-gate.sh` (PreToolUse Edit|Write) — exits 2 until a matching
  `analyzed-<sha>.json` receipt exists whose `model` is vision-capable.

Both ask `.claude/ukit/index/unic-gateway.mjs` → `detectUnicGateway()` whether this session is
routed through the UNIC gateway (`unicMode`). `unicMode` decides the single escape hatch in
`vision-gate.sh:119-125` (`isVisionCapable`): a receipt whose `model` equals
`orchestration.modelTiers.vision.fallbackModel` (today `claude-sonnet-4-6`) is accepted **only**
when `unicMode === false`.

**Bug 1 — `unicMode` is computed from other tools' configuration.** `detectUnicGateway()` runs
seven probes (`unic-gateway.mjs:159-167`), three of which describe tools that are not Claude Code:
`OPENAI_BASE_URL`, `~/.codex/config.toml`, `~/.kilocode/secrets.json`. Reproduced live in this
session:

```
$ node .claude/ukit/index/unic-gateway.mjs --json
{ "unicMode": true, "source": "codex", "sources": ["codex","kilo"], ... }
```

with `ANTHROPIC_BASE_URL` and `OPENAI_BASE_URL` both unset and zero `unicjsc` hits in either
`.claude/settings.json` (project: 0, `~/.claude/settings.json`: 0). The `true` comes only from
`~/.codex/config.toml` (`base_url = "https://openai.unicjsc.com/v1"`) and the substring in
`~/.kilocode/secrets.json`. Grep confirms `detectUnicGateway()` is consumed only from
`vision-router.sh`, `vision-gate.sh` and `route-task.mjs` — all three run **inside Claude Code**.
Codex/Kilo config cannot change Claude Code's own outbound endpoint, so it must not decide
Claude Code's vision capability.

Impact (a real user hit this today): any machine that ever pointed Codex or Kilo at the gateway
locks **every** Claude Code project on that machine into `unicMode: true`. The fallback exception is
then disabled, the only remaining key is a literal `unic-vision` receipt, and `ukit-vision-analyst`
pins `model: unic-vision` in frontmatter — not an invokable model against a direct Anthropic
endpoint. Result: permanent Edit/Write deadlock on any prompt that merely names a `.png`. The
marker had to be deleted by hand to unblock this very session.

**Bug 2 — the remedy message is one-size-fits-all.** `vision-router.sh:132` always prints
`Agent(subagent_type: "ukit-vision-analyst")  [model: unic-vision]`, whatever `unicMode` says. With
no gateway there is no reachable `unic-vision`; the caller must instead invoke the analyst with an
explicit model override to the configured `fallbackModel`, and the analyst must self-report that
same model so `isVisionCapable()`'s fallback branch accepts the receipt. Nothing tells the caller
this today.

### Success

- Case 1 (plain Claude Code): `unicMode: false`; a `claude-sonnet-4-6` receipt clears the gate; the
  router names that model in its remedy.
- Case 2 (`ANTHROPIC_BASE_URL=https://anthropic.unicjsc.com`): `unicMode: true`; a fallback receipt
  is still REJECTED; only a literal `unic-vision` receipt clears the gate; router still says
  `unic-vision`. **Unchanged and non-negotiable.**
- Regression: Codex/Kilo configured for `unicjsc.com` while Claude Code is not → `unicMode: false`.
  On this machine `node .claude/ukit/index/unic-gateway.mjs --json` must flip `true → false`.

---

## §2 Scope

### In scope

| File | Change | Task |
|------|--------|------|
| `.claude/ukit/index/unic-gateway.mjs` | drop cross-tool probes; keep Claude-Code-only sources | TASK-007 |
| `templates/.claude/ukit/index/unic-gateway.mjs` | byte-identical mirror | TASK-007 |
| `tests/handoff/cycle4/unic-gateway.test.mjs` | rewrite the tests that encode the bug; add matrix | TASK-007 |
| `CLAUDE.md` + `templates/CLAUDE.md` | fix the now-false "Gateway detection" bullet (line 169) | TASK-007 |
| `.claude/hooks/vision-router.sh` | branch the remedy message on `unicMode` | TASK-008 |
| `templates/.claude/hooks/vision-router.sh` | byte-identical mirror | TASK-008 |
| `tests/handoff/cycle4/vision-hook.test.mjs` | extend with the branch matrix | TASK-008 |
| `CHANGELOG.md` | one entry covering both fixes | TASK-008 |

### Out of scope (deliberate)

- `.claude/hooks/vision-gate.sh` — its `isVisionCapable` logic is already correct; it was only ever
  fed a wrong `unicMode`. Fixing the input fixes the gate. No edit.
- `.claude/agents/ukit-vision-analyst.md` — §2 already defines vision-capable as "`unic-vision`, or
  — when `unicMode` is off — `modelTiers.vision.fallbackModel`", and §5 already requires honest
  `model` self-reporting. Already correct. No edit.
- `.claude/ukit/index/route-task.mjs` — consumes `detectUnicGateway()` in `resolveVisionModel()`
  (lines 97-122) and inherits the fix for free (Case 1 will now name `fallbackModel`). No edit.
- `handoff-model-guard.sh`, `aliasAvailable` semantics, `.claude/settings.local.json` support,
  `ANTHROPIC_BEDROCK/VERTEX_BASE_URL`, any vision-gate redesign.
- Weakening Case 2 in any way.

### Same-wave file constraint

TASK-007 and TASK-008 own disjoint file sets **and** run in different waves (008 depends on 007),
so no file is touched twice in one wave. `CLAUDE.md` (007) and `CHANGELOG.md` (008) are split on
purpose so the two tasks never contend for a shared doc.

---

## §3 Approach

### 3.1 TASK-007 — scope detection to Claude Code's own endpoint

Keep the probe list, delete the three that describe other tools. Final probe order:

1. `process.env.ANTHROPIC_BASE_URL` → `env`
2. project `.claude/settings.json` → `env.ANTHROPIC_BASE_URL` → `claude-settings`
3. `~/.claude/settings.json` → `env.ANTHROPIC_BASE_URL` → `claude-settings`

Two behavioural narrowings, both required by the diagnosis:

- Remove the `OPENAI_BASE_URL`, `~/.codex/config.toml` (project + home) and
  `~/.kilocode/secrets.json` probes, plus `CODEX_BASE_URL_UNIC_RE`, `probeCodexConfig()` and
  `probeKiloSecretsPresence()`. `sources` can now only contain `env` / `claude-settings`.
- `probeClaudeSettings()` currently scans **every** value in the `env` block
  (`unic-gateway.mjs:94-96`). Narrow it to the `ANTHROPIC_BASE_URL` key only: an `OPENAI_BASE_URL`
  parked in `.claude/settings.json` still does not change Claude Code's endpoint.

Preserved unchanged: the never-throw / always-exit-0 contract, the `{unicMode, source, sources,
visionModel, aliasAvailable, advisory}` output shape, `UKIT_TEST_ROOT`/`UKIT_TEST_HOME` overrides,
and `checkCodexVisionAlias()` (advisory-only; it reports whether the Codex catalog lists the alias
and is not a gate condition — the task brief says keep its role unchanged). The file header
docblock and the `CLAUDE.md` "Gateway detection" bullet both assert the old "any tool" rule and
must be rewritten in the same task, or the code and its own documentation disagree.

Because the security-critical secrets probe disappears, the SECURITY docblock and its decoy test go
with it — a file that is never read cannot leak. The test is replaced by the stronger assertion
that `~/.kilocode/secrets.json` is not opened at all.

### 3.2 TASK-008 — branch the remedy message

`vision-router.sh` already imports the gateway in-process (lines 111-124) purely to append a note.
Reuse that call to pick one of three messages, tri-state exactly like `vision-gate.sh`:

| `unicMode` | Remedy printed |
|-----------|----------------|
| `true` | `Agent(subagent_type: "ukit-vision-analyst")  [model: unic-vision]` + "UNIC gateway active" note (today's text) |
| `false` + `fallbackModel` readable | `Agent(subagent_type: "ukit-vision-analyst", model: "<fallbackModel>")` + "the analyst must self-report `<fallbackModel>` as `model` in its receipt" |
| unknown (module missing/broken/`fallbackModel` unreadable) | today's strict `unic-vision` text |

`fallbackModel` is read from `.ukit/storage/config.json` →
`orchestration.modelTiers.vision.fallbackModel`, the same path `vision-gate.sh:91-96` uses, so the
model the router advertises and the model the gate accepts cannot drift.

The hook's fail-open contract is absolute: message selection is wrapped so any failure degrades to
the strict variant and still exits 0. In Case 1 the "unic-code / unic-smart cannot read images on
this gateway" preamble is factually wrong; the non-gateway branch states instead that images must
be analysed by the vision lane before editing, without claiming a gateway.

### 3.3 Waves

TASK-008 depends on TASK-007. Its Case-1 assertions ("no gateway → fallback remedy") only hold once
the corrected detector exists — on the developer machine the current detector returns `true` from
`~/.codex/config.toml` alone, so a Case-1 test written first would be red for the wrong reason.
Sequential waves also remove any chance of two tasks editing a mirror pair at once.

### 3.4 Alternatives rejected

- **Keep the cross-tool probes, add an opt-out flag.** Rejected: preserves a wrong default that
  bricks fresh machines, and adds a knob end users must learn (violates "one remembered command").
- **Let `vision-gate.sh` accept the fallback model even when `unicMode` is true.** Rejected: that is
  exactly the Case-2 weakening the brief forbids — a gateway session would accept a receipt from a
  model that structurally cannot see.
- **Make `aliasAvailable: false` a hard gate condition (auto-fallback when the alias is missing).**
  Rejected: it is `false` even in genuine Case-2 sessions on this machine (Codex's catalog does not
  list `unic-vision`), so promoting it would silently disable Case 2. Stays advisory.
- **Change `ukit-vision-analyst`'s frontmatter to a conditional model.** Rejected: agent frontmatter
  cannot branch; the caller-side model override in TASK-008's message is the working mechanism.
- **New `tests/handoff/cycle6/` files.** Rejected: the existing suites already own these modules and
  several of their cases *encode the bug*; leaving them and adding parallel files would keep a green
  test asserting the wrong behaviour. Extend in place.

---

## §4 Test Plan

Test type key: `happy` = intended behaviour, `edge` = boundary/degraded input, `regression` =
RED before the fix / GREEN after.

### Case matrix (the core of this cycle — every row is mandatory)

| # | Type | Test name | Case | Expected | Task |
|---|------|-----------|------|----------|------|
| 1 | happy | `no unicjsc anywhere -> unicMode false` | 1 | `unicMode:false`, `sources:[]`, advisory present, exit 0 | 007 |
| 2 | happy | `ANTHROPIC_BASE_URL unicjsc -> unicMode true` | 2 | `unicMode:true`, `source:'env'` | 007 |
| 3 | happy | `claude settings env.ANTHROPIC_BASE_URL -> unicMode true` | 2 | `unicMode:true`, `sources` includes `claude-settings` | 007 |
| 4 | regression | `real machine: Codex+Kilo unicjsc, Claude not -> unicMode false` | reg | `unicMode:false` (RED today: returns `true`, `sources:["codex","kilo"]`) | 007 |
| 5 | regression | `OPENAI_BASE_URL unicjsc alone -> unicMode false` | reg | `unicMode:false` (RED today) | 007 |
| 6 | regression | `~/.codex/config.toml base_url unicjsc alone -> unicMode false` | reg | `unicMode:false` (RED today) | 007 |
| 7 | regression | `~/.kilocode/secrets.json unicjsc alone -> unicMode false` | reg | `unicMode:false` (RED today) | 007 |
| 8 | edge | `.claude/settings.json env.OPENAI_BASE_URL unicjsc -> unicMode false` | edge | key-scoped probe: not Claude's endpoint → `false` | 007 |
| 9 | edge | `project .claude/settings.json overrides nothing but still counts` | 2 | project-level `env.ANTHROPIC_BASE_URL` → `unicMode:true` | 007 |
| 10 | edge | `malformed settings.json / missing files -> no throw, exit 0, unicMode false` | edge | exit 0, `unicMode:false` | 007 |
| 11 | edge | `kilo secrets file is never read` | edge | decoy secrets file present + unreadable-marker: absent from stdout, no hit | 007 |
| 12 | happy | `mirror parity` | — | `templates/.claude/ukit/index/unic-gateway.mjs` byte-identical | 007 |
| 13 | regression | `gate: unicMode false -> fallback receipt ACCEPTED` | 1 | `vision-gate.sh` exit 0 (existing test 21, must stay green) | 007 |
| 14 | regression | `gate: unicMode true -> fallback receipt BLOCKED` | 2 | `vision-gate.sh` exit 2 (existing test 24, must stay green) | 007 |
| 15 | happy | `router, unicMode false -> remedy names fallbackModel` | 1 | stdout contains `model: "claude-sonnet-4-6"` and a self-report instruction; no `[model: unic-vision]` | 008 |
| 16 | happy | `router, unicMode true -> remedy names unic-vision` | 2 | stdout contains `unic-vision` + gateway-active note | 008 |
| 17 | regression | `router, Codex-only config -> fallback remedy, not unic-vision` | reg | Case-1 message despite Codex fixture | 008 |
| 18 | edge | `gateway module missing -> strict unic-vision remedy, exit 0` | edge | today's message, hook exits 0 | 008 |
| 19 | edge | `unicMode false but fallbackModel unreadable -> strict remedy, exit 0` | edge | no `model: ""`/`undefined` ever printed | 008 |
| 20 | edge | `no image in prompt -> silent, exit 0` | edge | empty stdout, zero markers (existing test 6 stays green) | 008 |

### Regression suites (must stay green, both tasks)

`tests/handoff/cycle4/`: `unic-gateway.test.mjs`, `route-vision.test.mjs`, `vision-gate.test.mjs`,
`vision-hook.test.mjs`, `claudemd-unic.test.mjs`, `install-wiring.test.mjs`,
`config-orchestration.test.mjs`, `extract-image.test.mjs`, `vision-agent.test.mjs`,
`route-escalation.test.mjs`, `model-guard-tier.test.mjs`; plus `yarn test:release-core`.

---

## §5 Verification

```bash
# Live repro — must print unicMode true BEFORE, false AFTER (this machine has Codex+Kilo on unicjsc)
node .claude/ukit/index/unic-gateway.mjs --json

# Case 2 must still be true
ANTHROPIC_BASE_URL=https://anthropic.unicjsc.com node .claude/ukit/index/unic-gateway.mjs --json

# Unit + hook suites (plain node scripts; vitest excludes tests/handoff/**)
node tests/handoff/cycle4/unic-gateway.test.mjs
node tests/handoff/cycle4/vision-hook.test.mjs
node tests/handoff/cycle4/vision-gate.test.mjs
node tests/handoff/cycle4/route-vision.test.mjs
node tests/handoff/cycle4/claudemd-unic.test.mjs
node tests/handoff/cycle4/install-wiring.test.mjs
node tests/handoff/cycle4/config-orchestration.test.mjs
node tests/handoff/cycle4/route-escalation.test.mjs

# Mirror parity (both must print nothing)
diff .claude/ukit/index/unic-gateway.mjs templates/.claude/ukit/index/unic-gateway.mjs
diff .claude/hooks/vision-router.sh templates/.claude/hooks/vision-router.sh

# Repo suite
yarn test:release-core
yarn test:artifact
```

---

## §6 Acceptance

- [ ] `node .claude/ukit/index/unic-gateway.mjs --json` on this machine reports `unicMode: false`
      with `sources: []`, while `~/.codex/config.toml` and `~/.kilocode/secrets.json` still contain
      `unicjsc.com`.
- [ ] `ANTHROPIC_BASE_URL=https://anthropic.unicjsc.com node .claude/ukit/index/unic-gateway.mjs
      --json` still reports `unicMode: true`, `source: "env"`.
- [ ] `grep -c "kilocode\|codex" .claude/ukit/index/unic-gateway.mjs` returns 0 for the detection
      probes (a comment naming them as deliberately-excluded is allowed; `checkCodexVisionAlias`'s
      advisory catalog read is allowed and documented).
- [ ] `vision-gate.sh` still exits 2 for a `claude-sonnet-4-6` receipt when `unicMode` is true, and
      exits 0 for the same receipt when `unicMode` is false (cycle4 tests 21 + 24 green).
- [ ] `vision-router.sh` prints the fallback-model remedy when `unicMode` is false and the
      `unic-vision` remedy when it is true; never prints an empty/undefined model name.
- [ ] Both `diff` mirror-parity commands in §5 print nothing.
- [ ] Every suite listed in §5 passes, plus `yarn test:release-core` and `yarn test:artifact`.
- [ ] `CLAUDE.md` + `templates/CLAUDE.md` "Gateway detection" bullet describes the Claude-Code-only
      rule; `CHANGELOG.md` has one entry for the cycle.
- [ ] No file under `.claude/hooks/vision-gate.sh`, `.claude/agents/ukit-vision-analyst.md`,
      `route-task.mjs`, or `handoff-model-guard.sh` was modified (`git diff --name-only`).

---

## Planner Report
PLANNER_MODEL: claude-opus-5
