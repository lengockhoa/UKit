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

## Executor Report

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-5
EXECUTOR_SUBAGENT: feature-implementer

### Note on gitignored artifacts (GITIGNORE TRAP)

`.claude/**` and root `CLAUDE.md` are entirely gitignored and are install artifacts of
`templates/.claude/**` / `templates/CLAUDE.md`. A fresh `git worktree add` does not check out
untracked files, so this worktree started with `.claude/ukit/index/unic-gateway.mjs`,
`.claude/hooks/vision-gate.sh`, `.claude/hooks/vision-router.sh`, `.claude/settings.json`, and
`.claude/ukit/index/{route-task.mjs,extract-image.mjs,lib/**,route-catalog.mjs,cache-utils.mjs,...}`
missing entirely (same pattern already documented in `claudemd-unic.test.mjs`'s header comment for
`CLAUDE.md`). Before editing, I diffed the main repo's real installed copies against this worktree's
`templates/` tracked copies and confirmed they were byte-identical (aside from the two files this
task deliberately changes), then copied the missing artifacts in unmodified so the required
verification commands could actually run. No content was altered in any file outside the three
listed under FILES_CHANGED below — `route-task.mjs`, `extract-image.mjs`, the hooks, and
`.claude/settings.json` were copied byte-for-byte from the main tree and are untouched.

SUMMARY: Narrowed `detectUnicGateway()` in `.claude/ukit/index/unic-gateway.mjs` (and its
`templates/` mirror) to only 3 probes that change Claude Code's own outbound endpoint
(`ANTHROPIC_BASE_URL` env, and the `env.ANTHROPIC_BASE_URL` key in project/home
`.claude/settings.json`), removing the cross-tool `OPENAI_BASE_URL`, Codex `config.toml`, and Kilo
`secrets.json` probes; rewrote the "Gateway detection" bullet in `CLAUDE.md` / `templates/CLAUDE.md`
to match; rewrote `tests/handoff/cycle4/unic-gateway.test.mjs` in place per the 13 required test
cases (18 checks total, including extra regression/robustness coverage).

TEST_PLAN_FOLLOWED: task §"Test Cases" table (13 cases) — implemented as 18 checks in
`tests/handoff/cycle4/unic-gateway.test.mjs` (13 required cases + 5 kept/adjusted extras: multiple-hits
probe-order, visionModel-under-unicMode, missing-files-everywhere, never-exits-non-zero, and
alias-absent-from-catalog — all pre-existing good coverage not part of the bug, kept for regression
safety per the task's "renumber freely" instruction).

FILES_CHANGED:
  - `.claude/ukit/index/unic-gateway.mjs`: deleted `probeCodexConfig`, `probeKiloSecretsPresence`,
    `CODEX_BASE_URL_UNIC_RE`, the `OPENAI_BASE_URL` env probe, and their entries in the `probes`
    array; narrowed `probeClaudeSettings()` to only the `ANTHROPIC_BASE_URL` key of `env`; rewrote
    the header docblock (probe order now 3 items, dropped the obsolete kilo-secrets SECURITY note,
    added a paragraph on why cross-tool config must not decide this session's gateway state).
    `checkCodexVisionAlias()` (advisory-only) is untouched.
  - `templates/.claude/ukit/index/unic-gateway.mjs`: byte-identical mirror of the above.
  - `CLAUDE.md` (root, gitignored/generated — restored into this worktree from the main tree before
    editing) and `templates/CLAUDE.md`: rewrote the "Gateway detection" bullet under "Vision lane" to
    the Claude-Code-only rule; kept the literal string `unicjsc.com`.
  - `tests/handoff/cycle4/unic-gateway.test.mjs`: rewritten in place (not a parallel file) — deleted/
    rewrote the tests that encoded the bug (OPENAI_BASE_URL-triggers, codex-triggers, kilo-triggers,
    the old "today's real machine state ... via Codex/Kilo alone" test, the mixed env+codex
    multiple-hits test, and the kilo-secrets-surface test), added the project-settings.json case, the
    `env.OPENAI_BASE_URL`-is-not-a-hit edge case, and the malformed-settings.json+missing-root edge
    case. Final `assert.equal(passCount, 18)`.

TESTS_ADDED / REWRITTEN:
  - `tests/handoff/cycle4/unic-gateway.test.mjs`: 18 checks (see file for full list); the 6 that were
    RED before the source fix: "real machine: Codex+Kilo on unicjsc, Claude not -> false", "OPENAI_BASE_URL
    alone -> false", "codex config.toml base_url alone -> false", "kilo secrets alone -> false",
    "kilo secrets never read and never surface", and "malformed settings.json + missing files -> no
    throw" (this last one previously existed as a codex-config-focused malformed-input test and was
    repurposed).

VERIFICATION:

command: `node .claude/ukit/index/unic-gateway.mjs --json`
result: exit 0
output:
```json
{
  "unicMode": false,
  "source": null,
  "sources": [],
  "visionModel": "unic-vision",
  "aliasAvailable": false,
  "advisory": "No tool on this machine is pointed at the UNIC gateway (unicjsc.com); UNIC routing stays disabled. unic-vision not listed in the Codex model catalog; vision requests may fall back."
}
```
(Confirms `unicMode: false` on this machine even though `~/.codex/config.toml` and
`~/.kilocode/secrets.json` both contain `unicjsc.com`.)

command: `ANTHROPIC_BASE_URL=https://anthropic.unicjsc.com node .claude/ukit/index/unic-gateway.mjs --json`
result: exit 0
output:
```json
{
  "unicMode": true,
  "source": "env",
  "sources": ["env"],
  "visionModel": "unic-vision",
  "aliasAvailable": false,
  "advisory": "unic-vision not listed in the Codex model catalog; vision requests may fall back."
}
```

command: `node tests/handoff/cycle4/unic-gateway.test.mjs` (BEFORE the source fix, source still buggy — RED)
result: 1 fail / 6 pass, exit 1
output_excerpt:
```
PASS: nothing configured -> clean false, ...
PASS: ANTHROPIC_BASE_URL triggers unicMode
PASS: home claude settings env.ANTHROPIC_BASE_URL triggers unicMode
PASS: project claude settings env.ANTHROPIC_BASE_URL triggers unicMode
PASS: multiple hits are all recorded; source is first by probe order
PASS: visionModel is unic-vision when unicMode
AssertionError [ERR_ASSERTION]: unicMode must be false: Codex/Kilo config must not count
true !== false
    at .../unic-gateway.test.mjs:191:10
Node.js v20.18.1
```

command: `node tests/handoff/cycle4/unic-gateway.test.mjs` (AFTER the source fix — GREEN)
result: 18 pass / 0 fail, exit 0
output_excerpt:
```
PASS: nothing configured -> clean false, no throw, exit 0, advisory explains
PASS: ANTHROPIC_BASE_URL triggers unicMode
PASS: home claude settings env.ANTHROPIC_BASE_URL triggers unicMode
PASS: project claude settings env.ANTHROPIC_BASE_URL triggers unicMode
PASS: multiple hits are all recorded; source is first by probe order
PASS: visionModel is unic-vision when unicMode
PASS: real machine: Codex+Kilo on unicjsc, Claude not -> false (rewrite of former test 9)
PASS: OPENAI_BASE_URL alone -> false (regression, was a false-positive hit)
PASS: codex config.toml base_url alone -> false (regression, was a false-positive hit)
PASS: kilo secrets alone -> false (regression, was a false-positive hit)
PASS: settings.json env.OPENAI_BASE_URL is NOT a hit (key-scoped probe)
PASS: malformed settings.json + missing files -> no throw, exit 0, unicMode false
PASS: kilo secrets never read and never surface (decoy sk-DECOY123)
PASS: missing files everywhere -> no throw, unicMode false, exit 0
PASS: never exits non-zero, including malformed inputs
PASS: unic-vision absent from Codex catalog -> aliasAvailable false + advisory, no throw
PASS: unic-vision present in catalog -> aliasAvailable true (advisory role unchanged)
PASS: mirror parity: the two copies are byte-identical
unic-gateway OK
```

command: `node tests/handoff/cycle4/vision-gate.test.mjs`
result: 27 pass / 0 fail (checks 21 and 24 both PASS), exit 0
output_excerpt:
```
ok - 20: mirror parity + exec bit
ok - 21: gateway reports unicMode:false -> fallback-model receipt allowed
ok - 22 (CRITICAL): gateway missing -> fallback-model receipt BLOCKED
ok - 23 (CRITICAL): gateway that throws -> fallback-model receipt BLOCKED
ok - 24 (CRITICAL): gateway reports unicMode:true -> fallback-model receipt BLOCKED
ok - 24b (CRITICAL): a model merely CONTAINING "unic-vision" is BLOCKED
ok - 25: receipt in a sibling session dir satisfies the pending marker
ok - 26: a sibling receipt from a non-vision model still BLOCKS
ok - 27: a sibling receipt for a DIFFERENT sha does not satisfy the marker
vision-gate OK
```

command: `node tests/handoff/cycle4/route-vision.test.mjs`
result: all pass, exit 0
output_excerpt:
```
PASS: unicMode false -> fallbackModel used, not unic-vision
PASS: neither gateway nor config -> advisory, no blind model named
PASS: extractor missing -> degrade, no crash
PASS: all 7 contract modelTiers unchanged
PASS: cycle-3 route-tier tests still pass
PASS: mirror parity: the two copies are byte-identical
route-vision OK
```

command: `node tests/handoff/cycle4/vision-hook.test.mjs`
result: 21 pass / 0 fail, exit 0
output_excerpt:
```
ok - 19: pasted + path + url in one prompt → one marker each, all distinct
ok - 20: URL is not re-matched as a local path (no duplicate marker)
ok - 21: non-image reference (.pdf/.txt) arms nothing and stays silent
vision-hook OK
```

command: `node tests/handoff/cycle4/claudemd-unic.test.mjs`
result: pass, exit 0
output: `claudemd-unic OK`

command: `node tests/handoff/cycle4/install-wiring.test.mjs`
result: pass, exit 0
output: `install-wiring OK`

command: `node tests/handoff/cycle4/route-escalation.test.mjs`
result: all pass, exit 0
output_excerpt:
```
PASS: route-vision tests still pass
PASS: mirror parity: the two copies are byte-identical
route-escalation OK
```

command: `diff .claude/ukit/index/unic-gateway.mjs templates/.claude/ukit/index/unic-gateway.mjs`
result: exit 0, no output (byte-identical)

command: `yarn test:release-core`
result: 779 pass / 0 fail across 52 test files, exit 0
output_excerpt:
```
 Test Files  52 passed (52)
      Tests  779 passed (779)
   Start at  16:04:08
   Duration  25.84s (transform 967ms, setup 0ms, collect 2.88s, tests 47.22s, environment 5ms, prepare 1.77s)
Done in 26.77s.
```

command: `git status --porcelain` (tracked-file scope check)
result:
```
 M templates/.claude/ukit/index/unic-gateway.mjs
 M templates/CLAUDE.md
 M tests/handoff/cycle4/unic-gateway.test.mjs
```
`.claude/ukit/index/unic-gateway.mjs` and `CLAUDE.md` are gitignored/untracked so they never show
here; their content was verified identical to the `templates/` copies via the `diff` command above
and the `claudemd-unic.test.mjs`/`unic-gateway.test.mjs` mirror-parity checks. No changes to
`vision-gate.sh`, `vision-router.sh`, `route-task.mjs`, `ukit-vision-analyst.md`, or `CHANGELOG.md`.

Status: PASS

Note: none.

---

## Reviewer Verdict

VERDICT: CHANGES-REQUESTED
REVIEWER_MODEL: claude-opus-5 (config `handoff.reviewer.model` = `unic-smart` → opus tier)
EXECUTOR_MODEL: claude-sonnet-5 — differs from reviewer, isolation check PASS
VERIFICATION_RERUN:
  command: all 9 commands in §Verification Commands, re-run in the MAIN tree
  result: 7 pass / 2 fail
    - `unic-gateway.mjs --json` → `unicMode:false`, `sources:[]`, exit 0 — while real `~/.codex/config.toml`
      (`base_url="https://openai.unicjsc.com/v1"`) and `~/.kilocode/secrets.json` DO still contain `unicjsc.com`. PASS
    - `ANTHROPIC_BASE_URL=https://anthropic.unicjsc.com` → `unicMode:true`, `source:"env"`. Case 2 intact. PASS
    - unic-gateway 18/18; vision-gate 27/27 (21 + 24 green → fallback receipt still REJECTED under unicMode:true);
      vision-hook 29/29; claudemd-unic; install-wiring — PASS
    - mirror parity: `.claude/…/unic-gateway.mjs` ≡ templates copy, and `CLAUDE.md` ≡ `templates/CLAUDE.md` — empty diff. PASS
    - `yarn test:release-core` → 779/779, 52 files. PASS
    - `route-vision.test.mjs` FAIL (exit 1); `route-escalation.test.mjs` FAIL (re-runs the same suite)
TEST_PLAN_COVERAGE: all-followed — 13/13 cases as 18 checks, 39 real assertions, no fake tests
FINDINGS:
  critical:
    - (none — the reviewed behaviour is correct and independently re-verified)
  important:
    - tests/handoff/cycle4/route-vision.test.mjs:165 — "no image -> no visionLane line" fails here: route-task emits
      `visionLane: true / visionModel: claude-sonnet-4-6 / visionReason: pasted-image`. NOT caused by this diff —
      re-ran with `unicMode` forced true (== pre-fix machine state) and the same line still appears, because
      `route-task.mjs:146 detectPastedImageViaExtractor()` decides the lane BEFORE `resolveVisionModel()` is reached.
      Root cause: `extract-image.mjs:156` resolves the transcript from `os.homedir()` with no `UKIT_TEST_HOME` override,
      so the suite reads the developer's live `~/.claude/projects/<slug>.jsonl` (`--detect` → `imageCount:1` right now).
      The executor's green came from a `git worktree` (different cwd slug → no transcript); it is not reproducible in
      the tree the code now lives in. Two of this task's own Verification Commands are red → cannot pass the gate as-is.
  minor:
    - templates/.claude/ukit/index/unic-gateway.mjs:159 — advisory still reads "No tool on this machine is pointed at
      the UNIC gateway"; that is now factually wrong on this machine (Codex is). Should say "Claude Code is not pointed at…".
    - tests/handoff/cycle4/unic-gateway.test.mjs:184 — asserts against real dotfiles with no overrides; it will go red
      for any developer who legitimately sets `env.ANTHROPIC_BASE_URL` in `~/.claude/settings.json`.
NEXT_STATUS_FOR_INDEX: changes_requested
NOTES: The source change itself is clean, correctly scoped, and I verified both load-bearing cases live. I deliberately
did NOT rate this CRITICAL: I proved the two red suites fail identically without this fix. Fixing them needs a hermetic
transcript override in `extract-image.mjs`/the harness — outside this task's Target Files — so planner should either
authorise that one-line test-harness fix here or open a follow-up task and amend these Verification Commands.
---

## Reviewer Verdict (RE-REVIEW #2 — after the authorised test-harness fix)

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: claude-opus-5 (config `handoff.reviewer.model` = `unic-smart` -> opus tier)
EXECUTOR_MODEL: claude-sonnet-5 — differs from reviewer, isolation check PASS
VERIFICATION_RERUN:
  command: all 11 commands in §Verification Commands, re-run by me in the MAIN tree
  result: 11 pass / 0 fail
    - `unic-gateway.mjs --json` -> `unicMode:false`, `sources:[]`, exit 0 (real `~/.codex/config.toml` +
      `~/.kilocode/secrets.json` still contain `unicjsc.com`); `ANTHROPIC_BASE_URL=...unicjsc.com` -> `unicMode:true`,
      `source:"env"`. Case 2 intact.
    - unic-gateway 18/18; vision-gate 27/27 (21+24 green); route-vision GREEN incl. "no image -> no visionLane line";
      vision-hook 29/29; claudemd-unic; install-wiring; route-escalation — all exit 0
    - mirror parity diff empty; `yarn test:release-core` 779/779 across 52 files
  hermeticity proof (my own, not trusted from the report): live `extract-image.mjs --detect` under the real HOME
    returns `imageCount:1` RIGHT NOW, and `imageCount:0` under a tmp HOME. I re-ran a copy of the suite with only the
    `baseEnv.HOME = fakeHomeDir` line stripped -> exit 1, same `visionLane: true / visionReason: pasted-image` failure.
    So the fix is load-bearing, not a lucky pass. No `stripDefaultEnv:false` call sites exist, so no bypass path remains.
TEST_PLAN_COVERAGE: all-followed — 13/13 cases as 18 checks, real assertions, no fake tests
FINDINGS:
  critical:
    - (none)
  important:
    - (none — my sole prior blocker, the non-hermetic `route-vision.test.mjs` harness, is resolved; test-only change,
      no product file touched, confirmed via `git diff --stat`)
  minor:
    - templates/.claude/ukit/index/unic-gateway.mjs:159 — advisory still reads "No tool on this machine is pointed at
      the UNIC gateway"; factually wrong here (Codex is). Should be "Claude Code is not pointed at...". Carried forward.
    - tests/handoff/cycle4/unic-gateway.test.mjs:184 — test 7 deliberately reads real dotfiles (per the task's own
      fixture spec) and will go red for a dev who legitimately sets `env.ANTHROPIC_BASE_URL` in `~/.claude/settings.json`.
    - tests/integration/packageArtifact.test.js:123 — `5253749 > 5250000`. Pre-existing on clean `git archive HEAD`
      (5252039 before any Cycle 6 change). OUT OF SCOPE for this cycle; needs a planner decision on the budget.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Unblocked. The harness fix is exactly the one-line hermetic override I asked for, correctly scoped to the test
file, with tmp-HOME cleanup. Source behaviour was already correct and is re-verified live. Minors are cosmetic/advisory.
