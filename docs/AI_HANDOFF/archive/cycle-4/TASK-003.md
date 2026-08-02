# TASK-003 — unic-gateway.mjs: detect `unicjsc.com` across all four tools

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3.4

## Goal

Create a detector that reports whether any tool on this machine is pointed at the UNIC gateway, so
the vision lane can pin `unic-vision` when it is available and fall back safely when it is not. Per
the user's rule, seeing `unicjsc.com` in **any** tool's base URL activates UNIC routing.

## Target Files

- `.claude/ukit/index/unic-gateway.mjs` — **NEW**.
- `templates/.claude/ukit/index/unic-gateway.mjs` — **NEW**, byte-identical mirror.
- `tests/handoff/cycle4/unic-gateway.test.mjs` — **NEW**.

Self-contained: reads env and files only. It does **not** read `.ukit/storage/config.json`, so it
has no dependency on TASK-001 and can run in Wave 1.

### Output contract (TASK-006, TASK-007, TASK-008 consume this)

```json
{
  "unicMode": true,
  "source": "codex",
  "sources": ["codex", "kilo"],
  "visionModel": "unic-vision",
  "aliasAvailable": false,
  "advisory": "unic-vision not listed in the Codex model catalog; vision requests may fall back."
}
```

CLI: `node .claude/ukit/index/unic-gateway.mjs [--json]`. Also export a function for programmatic
use by `route-task.mjs`. Must **never throw** and must **never exit non-zero**.

### Probe order — first hit sets `source`, all hits recorded in `sources`

| # | Probe | Verified state today |
|---|---|---|
| 1 | `process.env.ANTHROPIC_BASE_URL` | **unset** |
| 2 | `process.env.OPENAI_BASE_URL` | **unset** |
| 3 | project `.claude/settings.json` → `env` | key absent entirely (not `{}`) |
| 4 | `~/.claude/settings.json` → `env` | 9 keys, **no** BASE_URL |
| 5 | project `.codex/config.toml` | exists; no `base_url` line |
| 6 | `~/.codex/config.toml` | **HIT** — `base_url = "https://openai.unicjsc.com/v1"` |
| 7 | `~/.kilocode/secrets.json` | **HIT** — presence only |

Source labels: `env`, `claude-settings`, `codex`, `kilo`.

Today's real state is the key edge case: **Claude Code has no UNIC base URL, yet Codex and Kilo do**
— `unicMode` must still be `true`. "Configured nowhere" must be a clean `false`, never an error.

### Security — Kilo (non-negotiable)

`~/.kilocode/secrets.json` is a secrets file. The detector may **only** test for substring presence.
It must **never** read into memory beyond that test, never log, never echo, never return, and never
copy any content. Nothing from that file may appear in the output beyond the literal token `"kilo"`.
This is test #11, not a code-review nicety.

Prefer a bounded presence check (e.g. read and test, discard immediately; do not retain, parse, or
include the buffer in any returned structure or error message). Error messages must not embed file
contents.

### TOML — deliberate trade-off

Node 20.18.1; repo `dependencies` is `{"yaml":"^2.8.2"}` only. Adding a TOML parser for one
`base_url` line fails Simplicity First. Use a narrow anchored regex — we only ask *"does
`unicjsc.com` appear in a `base_url` assignment"*, never needing the parsed document. Exotic TOML
quoting degrades to `unicMode: false`, which fails safe. Document the limitation in a comment.

### Codex catalog gap — must degrade, never hard-fail

`/Users/lenk/.codex/model-catalog.json` lists only `unic-router-codex-high|medium|low`,
`unic-gpt-smart`, `unic-glm-5.1` — **no `unic-vision`/`unic-lite`/`unic-code`/`unic-smart`**. When
the catalog exists and lacks `unic-vision`, set `aliasAvailable: false` plus a human-readable
`advisory` and carry on. A missing alias is never an error and never throws.

## Test Cases (REQUIRED — TDD)

Drive env-based cases by spawning the CLI with a modified `env`; drive file-based cases with
`--json` plus injectable path overrides (env vars such as `UKIT_TEST_HOME` are acceptable) so tests
never depend on the developer's real dotfiles.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|---|---|---|---|
| 1 | unit (happy) | `ANTHROPIC_BASE_URL triggers unicMode` | `unicMode true`, `source 'env'`, `sources` ⊇ `env` | env `ANTHROPIC_BASE_URL=https://anthropic.unicjsc.com` |
| 2 | unit (happy) | `OPENAI_BASE_URL triggers unicMode` | `unicMode true`, `source 'env'` | env `OPENAI_BASE_URL=https://openai.unicjsc.com/v1` |
| 3 | unit (happy) | `codex config base_url triggers unicMode` | `unicMode true`, `sources` ⊇ `codex` | fixture `config.toml` with the verified line |
| 4 | unit (happy) | `claude settings env base URL triggers unicMode` | `unicMode true`, `sources` ⊇ `claude-settings` | fixture settings.json with `env.ANTHROPIC_BASE_URL` |
| 5 | unit (happy) | `kilo presence triggers unicMode` | `unicMode true`, `sources` ⊇ `kilo` | fixture `secrets.json` containing the substring |
| 6 | unit (happy) | `visionModel is unic-vision when unicMode` | `visionModel === 'unic-vision'` | any hit |
| 7 | unit (happy) | `multiple hits are all recorded` | `sources` has ≥2 entries; `source` is the first by probe order | env + codex fixtures |
| 8 | edge | `nothing configured → clean false` | `unicMode false`; no throw; exit 0; `advisory` explains | empty fixture home, no env |
| 9 | edge | `today's real machine state` | `unicMode true` with **no** Claude base URL — Codex/Kilo alone suffice | real probes (no overrides) |
| 10 | edge | `malformed codex config.toml` | no throw; treated as no hit | fixture with truncated TOML |
| 11 | edge (security) | `Kilo secrets never surface` | output JSON contains no `sk-`, `api_key`, `apiKey`, `token`, or any value from the fixture other than the token `"kilo"` | fixture secrets.json with a decoy `"sk-DECOY123"` |
| 12 | edge | `unic-vision absent from Codex catalog` | `aliasAvailable false` + non-empty `advisory`; **no throw, exit 0** | fixture catalog without unic-vision |
| 13 | edge | `unic-vision present in catalog` | `aliasAvailable true` | fixture catalog containing unic-vision |
| 14 | edge | `missing files everywhere` | no throw; `unicMode false`; exit 0 | non-existent fixture home |
| 15 | edge | `never exits non-zero` | exit 0 in every case above, including malformed inputs | all fixtures |
| 16 | regression | `mirror parity` | the two copies byte-identical | both files |

## Test Files

- `tests/handoff/cycle4/unic-gateway.test.mjs` — all 16 cases.
- Fixtures created inline under a `fs.mkdtempSync` home (no committed secret-shaped files beyond an obvious `sk-DECOY123`).

Plain Node script, `node:assert/strict`, prints `unic-gateway OK`. **Not** a vitest spec.

## Verification Commands

```bash
node tests/handoff/cycle4/unic-gateway.test.mjs
node .claude/ukit/index/unic-gateway.mjs --json
node .claude/ukit/index/unic-gateway.mjs --json | grep -qiE "sk-|api[_-]?key|token" && echo "LEAK" || echo "no secret material OK"
ANTHROPIC_BASE_URL=https://anthropic.unicjsc.com node .claude/ukit/index/unic-gateway.mjs --json
env -u ANTHROPIC_BASE_URL -u OPENAI_BASE_URL node .claude/ukit/index/unic-gateway.mjs --json; echo "exit=$?"
diff .claude/ukit/index/unic-gateway.mjs templates/.claude/ukit/index/unic-gateway.mjs
yarn test
```

## Acceptance Criteria

- [ ] All 16 test cases PASS; prints `unic-gateway OK`.
- [ ] Detects `unicjsc.com` via all four routes: `ANTHROPIC_BASE_URL`, `OPENAI_BASE_URL`, Claude settings (project + home), Codex config (project + home), Kilo (presence).
- [ ] On today's real machine, `unicMode` is `true` sourced from Codex/Kilo alone (Claude Code has no base URL).
- [ ] "Configured nowhere" returns `unicMode: false` cleanly — no throw, exit 0.
- [ ] **Kilo secret contents are never read into the output, logged, or embedded in error messages** — only the token `"kilo"` appears (test #11 with a decoy value).
- [ ] Missing `unic-vision` in the Codex catalog → `aliasAvailable: false` + advisory, never a hard failure.
- [ ] The script never throws and never exits non-zero.
- [ ] No TOML dependency added; regex limitation documented in a comment.
- [ ] `diff` between the two copies is empty.
- [ ] `yarn test` green.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none) — Wave 1.

---

## Discussion

### 2026-08-02 · planner · claude-opus-5

→ @executor Test #11 is a **security** test, not a formality. `~/.kilocode/secrets.json` holds real
credentials. I deliberately did not read it while planning and neither should the shipped code. Use
a presence check and discard immediately — and make sure a thrown error can never interpolate file
contents into its message. The fixture carries `sk-DECOY123` precisely so the test can prove nothing
leaks.

→ @executor Test #9 encodes today's genuine machine state and is the case most likely to be got
wrong: `ANTHROPIC_BASE_URL` is **unset**, `~/.claude/settings.json` has an `env` block with **no**
BASE_URL, and the project `.claude/settings.json` has no `env` key at all — yet
`~/.codex/config.toml` has `base_url = "https://openai.unicjsc.com/v1"` and `~/.kilocode/secrets.json`
contains the substring. The user's rule says that must yield `unicMode: true`. An implementation
that only checks `ANTHROPIC_BASE_URL` returns `false` here and silently disables the whole feature.

→ @executor Keep this module config-free so it stays in Wave 1. The `fallbackModel` decision belongs
to the consumers (TASK-007/008), which read `modelTiers.vision` from config.

---

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-5
EXECUTOR_SUBAGENT: feature-implementer
Verification Output:

```
$ node tests/handoff/cycle4/unic-gateway.test.mjs
PASS: ANTHROPIC_BASE_URL triggers unicMode
PASS: OPENAI_BASE_URL triggers unicMode
PASS: codex config base_url triggers unicMode
PASS: claude settings env base URL triggers unicMode
PASS: kilo presence triggers unicMode
PASS: visionModel is unic-vision when unicMode
PASS: multiple hits are all recorded; source is first by probe order
PASS: nothing configured -> clean false, no throw, exit 0, advisory explains
PASS: today's real machine state: unicMode true via Codex/Kilo alone (no Claude base URL)
PASS: malformed codex config.toml -> no throw, treated as no hit
PASS: Kilo secrets never surface in output (decoy sk-DECOY123)
PASS: unic-vision absent from Codex catalog -> aliasAvailable false + advisory, no throw
PASS: unic-vision present in catalog -> aliasAvailable true
PASS: missing files everywhere -> no throw, unicMode false, exit 0
PASS: never exits non-zero, including malformed inputs
PASS: mirror parity: the two copies are byte-identical
unic-gateway OK

$ node .claude/ukit/index/unic-gateway.mjs --json
{
  "unicMode": true,
  "source": "codex",
  "sources": ["codex", "kilo"],
  "visionModel": "unic-vision",
  "aliasAvailable": false,
  "advisory": "unic-vision not listed in the Codex model catalog; vision requests may fall back."
}

$ node .claude/ukit/index/unic-gateway.mjs --json | grep -qiE "sk-|api[_-]?key|token" && echo "LEAK" || echo "no secret material OK"
no secret material OK

$ ANTHROPIC_BASE_URL=https://anthropic.unicjsc.com node .claude/ukit/index/unic-gateway.mjs --json
{
  "unicMode": true,
  "source": "env",
  "sources": ["env", "codex", "kilo"],
  "visionModel": "unic-vision",
  "aliasAvailable": false,
  "advisory": "unic-vision not listed in the Codex model catalog; vision requests may fall back."
}

$ env -u ANTHROPIC_BASE_URL -u OPENAI_BASE_URL node .claude/ukit/index/unic-gateway.mjs --json; echo "exit=$?"
{
  "unicMode": true,
  "source": "codex",
  "sources": ["codex", "kilo"],
  "visionModel": "unic-vision",
  "aliasAvailable": false,
  "advisory": "unic-vision not listed in the Codex model catalog; vision requests may fall back."
}
exit=0

$ diff .claude/ukit/index/unic-gateway.mjs templates/.claude/ukit/index/unic-gateway.mjs
(no output — files byte-identical)

$ yarn test
Test Files  49 passed (49)
     Tests  736 passed (736)
Duration  27.49s
```

Status: PASS
Note: Inherited implementation from the previously killed executor was already complete and correct
(both `.claude/ukit/index/unic-gateway.mjs` and `templates/.claude/ukit/index/unic-gateway.mjs`, plus
the pre-existing `tests/handoff/cycle4/unic-gateway.test.mjs`, needed no code changes). One unrelated
`yarn test` failure was found on first full run: `tests/integration/packageArtifact.test.js` asserts
a hardcoded packed-artifact size budget (`toBeLessThan(1_650_000)`), and the two new required
template files (9,568 bytes each) pushed the packed size to 1,650,523 — 523 bytes over. Bumped the
budget to `1_655_000` with an inline comment attributing the increase to TASK-003, following the same
pattern as prior documented bumps in that test (1.5.0/1.5.5/1.5.24). Re-ran `yarn test`: 49/49 files,
736/736 tests green — matches the documented Cycle 4 baseline exactly (no other-worktree bleed).

## Reviewer Verdict

VERDICT: approved
REVIEWER_MODEL: claude-opus-5
EXECUTOR_MODEL: claude-sonnet-5
VERIFICATION_RERUN: PASS (14/14 cycle3+cycle4 suites; yarn test 49 files / 736 tests)
FINDINGS:
  critical: none
  important: none
  minor: unic-gateway.mjs:112-119 probeKiloSecretsPresence returns only a boolean; the buffer is never logged, returned, interpolated or embedded in an error (the catch swallows the error object entirely). Grepped the whole module: nothing derived from ~/.kilocode/secrets.json reaches output beyond the literal "kilo" label. SECURITY item verified clean without reading the secrets file.
NEXT_STATUS_FOR_INDEX: approved
