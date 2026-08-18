# TASK-005 — Wire provisioning, wave-boundary full suite, and the measured agent count

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 collision table, §6 A12–A14, A17–A18

## Goal

Land the orchestration changes that the wave-1 tasks made possible, in the files that wave 1
deliberately left untouched so they would have a single owner: call TASK-002's provisioner right
after `git worktree add`, move the full suite to the wave boundary per TASK-003's policy, and set
`handoff.maxParallelAgents` to the number TASK-004 measured (stopping the prose from asserting a
default the config does not carry).

**Four edits to implement: E1–E4.** A fifth workstream (WS5, the context hard cap) was planned here
but the human needed it live immediately, so **it was applied directly on `main` before this cycle
runs** — see `## E5 — already landed, regression guards only` below. You implement nothing for it;
you only keep it from regressing.

## Target Files

- `templates/.claude/commands/ukit/handoff-implement.md` — Step 3a (provisioner call), Step 3b
  (remove the improvisation license), Step 3d (full suite at the wave boundary).
- `.claude/commands/ukit/handoff-implement.md` — dev mirror, byte-identical.
- `templates/.claude/commands/ukit/handoff-fullstack.md` — E1/E2/E3 at its equivalents: `3a`
  (`:241-243`), `3b` (`:247-261`), and its wave-boundary/commit step `3d` (`:327-334`); plus E4's
  prose fix at `:237` ("at most `handoff.maxParallelAgents` — default 10").
- `.claude/commands/ukit/handoff-fullstack.md` — dev mirror. **Note:** this is the one `.claude/`
  file that *is* git-tracked (`git ls-files .claude/` returns exactly this path), so unlike every
  other mirror in this cycle it **does** survive copy-back. Edit it in the worktree as normal.
- `.ukit/storage/config.json` — `handoff.maxParallelAgents` (`:202`) and
  `_help.handoff.maxParallelAgents` (`:508`). **Do not touch `compact.*` — already correct.**
- `templates/ukit/storage/config.json` — the same two keys (`:190`, `:497`).
  **Mirror check is semantic, not `diff`** (PLAN §3 D7): these two files already differ in
  `version`, `hardCapGraceCalls`, key ordering and formatting, before this cycle touches anything.
  A byte `diff` would fail on arrival.
- `tests/handoff/cycle7/orchestration-wiring.test.mjs` **(new)**.

**Read-only regression targets** — asserted by cases 12–17, never edited by this task:
`templates/ukit/storage/config.json` + `.ukit/storage/config.json` (`compact.hardCapTokens`,
`_help.compact.hardCapTokens`), `templates/.claude/settings.json`,
`templates/docs/AI_HANDOFF/RULES.md` + `docs/AI_HANDOFF/RULES.md`,
`templates/.claude/hooks/context-hardcap-gate.sh` + its `.claude/` mirror,
`templates/.claude/ukit/runtime/compact-threshold.mjs` + its `.claude/` mirror,
`templates/.claude/hooks/context-window-guard.sh`.

TASK-003 edits `RULES.md`; this task no longer does. TASK-003 is in wave 1 and this task depends on
it, so there is no collision either way — you will be reading a `RULES.md` that already contains
TASK-003's "Test selection" subsection.

### The four edits

**E1 — provision after worktree creation.** In `handoff-implement.md` Step 3a (currently
`:112-116`) and `handoff-fullstack.md` `3a` (`:241-243`), immediately after `git worktree add`:
```bash
node .claude/ukit/index/provision-worktree.mjs .worktrees/task-xxx
```
Exact CLI contract from TASK-002 §Interfaces — do not invent flags.

**E2 — remove the improvisation license.** The agent prompt in 3b must no longer leave dependency
setup to the agent. Add an explicit prohibition: the agent must **not** run `yarn install` or
`npm install` inside a worktree, and must not hand-seed `.ukit/storage/config.json`; if something is
missing it reports FAIL rather than improvising. This is the instruction that stops three agents
inventing three different workarounds (PLAN §3 F2).

**E3 — full suite at the wave boundary, in BOTH commands.** Two places, not one:
- `handoff-implement.md` Step 3d (`:210-233`), which already commits at the wave boundary;
- `handoff-fullstack.md` `**3d — Wave boundary: commit + context checkpoint**` (`:327-334`), whose
  numbered list currently starts at "1. **Checkpoint the code** — one commit per wave".

In each, add a bare `yarn test` line **before** that step's `git add -A && git commit`, so a wave is
never checkpointed on a red suite. Link the per-task selection rule to `docs/AI_HANDOFF/RULES.md`
(TASK-003) — do **not** restate the policy here. Cases 3 and 5 check both files, and they match
`yarn test` **anchored as a whole line** (`/^\s*yarn test\s*$/m`), so writing `yarn test:release-core`
or a prose mention of "yarn test" will not satisfy them.

**E4 — set the measured number, and stop the prose contradicting it.** Two parts:
- Set `handoff.maxParallelAgents` in both config files to TASK-004's `recommended` value, and cite
  the measurement (N, wall-clock, slowdown) in the executor report. If TASK-004 recommends 10, keep
  10 — but say so with the numbers, so the value stops being a guess either way.
- Three pieces of prose hardcode "default 10" and would silently become wrong the moment the config
  changes: `.ukit/storage/config.json:508` and `templates/ukit/storage/config.json:497`
  (`_help.handoff.maxParallelAgents`, Vietnamese "mặc định 10, tăng từ 3"), and
  `handoff-fullstack.md:237` (English "at most `handoff.maxParallelAgents` — default 10"). Update all
  three to whatever value E4 lands on. Case 11 asserts no remaining prose states a default that
  differs from the config — it is written against the config value, so it stays honest whichever
  number TASK-004 produces.

## E5 — already landed, regression guards only

WS5 (raise the context hard cap) was applied directly on `main` on 2026-08-18, **outside this cycle**,
with the full suite green (874/874). Do not re-implement it, and do not go looking for a RED state.

Applied values, verified on disk:

| What | Where | Value |
|---|---|---|
| `compact.hardCapTokens` | `.ukit/storage/config.json:12`, `templates/ukit/storage/config.json:12` | `220000` |
| `env.CLAUDE_CODE_AUTO_COMPACT_WINDOW` | `.claude/settings.json`, `templates/.claude/settings.json` | `"180000"` |
| config-missing fallback | `templates/.claude/ukit/runtime/compact-threshold.mjs:449` | `220_000` |
| config-missing fallback | `templates/.claude/hooks/context-window-guard.sh:78` | `220_000` |

Prose swept in the same pass: both `_help.compact.hardCapTokens` strings, both `RULES.md` compact
bullets (`:82-83`), the `context-hardcap-gate.sh` header comment, and the `compact-threshold.mjs`
comment block. `tests/hooks/contextWindowGuard.test.js:119-124` was rebased onto the 220k default.

**Why both numbers moved.** The human's models are mostly **256k**, so a 220000 cap sits below the
real ceiling and the gate fires normally. But `CLAUDE_CODE_AUTO_COMPACT_WINDOW` is what actually
governs how often the client compacts — it fires first and is the documented normal path — so raising
the cap alone would have changed nothing the human could feel. 220000 − 180000 = 40k of working room
after a compact, which was the stated intent.

**Superseded context.** PLAN §3 D8 reasoned from a 200k window and concluded the cap would be inert.
That premise was wrong for this user's models. D8's warning still holds for anyone actually on a 200k
model, which is why `_help` and the source comments now say "model 200k thì hạ xuống 160000" instead
of asserting one universal number. Cases 12–17 lock the *current* state; they do not re-open D8.

Cases 12–17 are **GREEN today by construction**. They exist because E4 in this very task writes to
both `config.json` files, and because a future `ukit install` regenerating a template could revert or
half-mirror the change. If any of them is RED on arrival, stop and report — something regressed
between the landing commit and your worktree.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `3a calls the provisioner in both commands` | both `handoff-implement.md` and `handoff-fullstack.md` contain `provision-worktree.mjs`, and in each file its index is AFTER the `git worktree add` line | read both template files |
| 2 | happy | `improvisation is explicitly prohibited` | both files contain a prohibition naming `yarn install` in a worktree context | read both files |
| 3 | happy | `full suite is at the wave boundary in both commands` | slice each file with its OWN explicit end anchor (see the slice table below — `handoff-fullstack.md`'s `3d` is bold text, not a heading, so "next `##`" is wrong for it), and each slice matches `/^\s*yarn test\s*$/m` — a whole line, so `yarn test:release-core` and prose mentions do not count | read both template files, slice by literal start/end anchors, anchored regex |
| 4 | happy | `maxParallelAgents matches the measured recommendation` | `handoff.maxParallelAgents` in both config files equals the value recorded in TASK-004's report, and is an integer ≥ 1 | parse both JSON files |
| 5 | edge — ordering | `wave commit never precedes the full suite` | in BOTH files, within the same wave-boundary slice as case 3: index of the `/^\s*yarn test\s*$/m` match < index of that slice's `git add -A && git commit` — a red suite must not be checkpointed | string index comparison, both files |
| 6 | edge — config mirror parity (semantic) | `both configs agree on the touched keys` | `handoff.maxParallelAgents` is equal in `.ukit/storage/config.json` and `templates/ukit/storage/config.json`, compared by parsed key, NOT by byte diff | `JSON.parse` both |
| 7 | edge — pre-existing divergence must not be "fixed" | `unrelated config divergence is left alone` | `templates/ukit/storage/config.json` still has `version` = `{{ukit.version}}` and still has `hardCapGraceCalls`; `.ukit/storage/config.json` still has a concrete semver `version` | parse both, assert both facts |
| 8 | edge — no policy duplication | `RULES.md remains the single source for test selection` | the commands reference `RULES.md` and do NOT restate the three-step order (they must not contain `tests-map.json`) | read both command files |
| 9 | edge — mirror parity | `command dev mirrors are byte-identical` | `handoff-implement.md` and `handoff-fullstack.md` each byte-equal their `templates/` counterpart | read + compare |
| 10 | regression | `commands still forbid agent commits` | both files still contain the `DO NOT run: git add, git commit, git push` instruction — E2's edit must not disturb it | read both files |
| 11 | edge — prose/config contradiction | `no doc states a maxParallelAgents default the config does not carry` | let `N = config.handoff.maxParallelAgents`; scan `_help.handoff.maxParallelAgents` in BOTH configs and the whole of `handoff-fullstack.md` for `/(mặc định|default)\s+(\d+)/gi` occurrences within 200 chars of the token `maxParallelAgents`; every captured number must `=== N` | parse configs, regex over 3 sources |
| 12 | regression — WS5 | `hard cap stayed at 220000 in both configs` | `compact.hardCapTokens === 220000` in `.ukit/storage/config.json` AND `templates/ukit/storage/config.json` | `JSON.parse` both |
| 13 | regression — WS5 | `auto-compact window stayed at 180000, below the cap` | `Number(JSON.parse(readFileSync('templates/.claude/settings.json')).env.CLAUDE_CODE_AUTO_COMPACT_WINDOW) === 180000` and `< compact.hardCapTokens` of `templates/ukit/storage/config.json`. **The window is NOT a config key** — `compact` holds only `enabled`, `tokenThreshold`, `hardCapTokens`, `hardCapBlock`, `contextRotDetection`, `askBeforeDrop`, `codexContext`, `agentContext`; reading `compact.autoCompactWindow` yields `undefined`. Source it exactly as `tests/core/autoCompactWindow.test.js:27` does | read settings JSON + template config |
| 14 | regression — WS5 | `_help still names the new cap and the real backstop` | both `_help.compact.hardCapTokens` strings are equal to each other, each contains `220000` AND `CLAUDE_CODE_AUTO_COMPACT_WINDOW`, and neither contains `(200k)` | parse both configs |
| 15 | regression — WS5 | `RULES.md carries no stale 160k cap claim` | neither `docs/AI_HANDOFF/RULES.md` nor `templates/docs/AI_HANDOFF/RULES.md` contains `160000`, `160k` or `160 000` within 200 chars of the token `hardCapTokens` | regex over both files |
| 16 | regression — WS5 scope guard | `config-missing fallbacks stayed 220_000` | `templates/.claude/ukit/runtime/compact-threshold.mjs` contains the literal expression `finiteNumber(config?.compact?.hardCapTokens, 220_000)` AND `templates/.claude/hooks/context-window-guard.sh` contains `return 220_000;` — assert the **expressions**, not a bare `220_000` substring, so a comment mentioning the number cannot keep this green | read both files |
| 17 | regression — WS5 mirror parity | `swept source files stay byte-identical to their dev mirrors` | `.claude/hooks/context-hardcap-gate.sh` byte-equals its `templates/` copy, and `.claude/ukit/runtime/compact-threshold.mjs` byte-equals its `templates/` copy (both identical today — `diff -q` returns 0) | read + compare, after the `cp` step in Verification Commands |

**Slice anchors for cases 3 and 5 — verified line numbers, use the literal strings, not the numbers:**

| File | Slice START (literal) | Slice END (literal) |
|---|---|---|
| `templates/.claude/commands/ukit/handoff-implement.md` | `### 3d — Wave boundary: commit + context checkpoint` (`:210`) | `## Step 4 — Finalize: verify cleanup` (`:235`) |
| `templates/.claude/commands/ukit/handoff-fullstack.md` | `**3d — Wave boundary: commit + context checkpoint**` (`:327`) — **bold text, not a heading** | `### I4 — Consolidate + update INDEX` (`:357`) |

Fail the test if either anchor is not found exactly once, rather than silently slicing to
end-of-file. The two files' 3d markers have different syntaxes, which is why a shared "next `##`
heading" rule would over-slice `handoff-fullstack.md` past `### I4`.

**17 cases total (1–17).** Cases 1, 2, 3, 5 and 8 are RED today (measured: neither command file
mentions `provision-worktree.mjs`, neither prohibits `yarn install` in a worktree, neither
wave-boundary slice contains a whole-line `yarn test`, and neither points test selection at
`RULES.md`).

Cases 4 and 11 depend on TASK-004's measurement: both configs hold `10` today and
`handoff-fullstack.md:237` says "default 10", so if TASK-004 recommends 10 unchanged they are GREEN
throughout and still guard the value against a later drift; if it recommends anything else they go
RED the moment you write the new number and stay RED until all three prose sites follow.

Cases 6, 7, 9, 10 and 12–17 are GREEN today and **must stay GREEN**:
- 6 and 7 guard the deliberate scope boundary in PLAN §2 — the two configs must agree on
  `maxParallelAgents`, and the pre-existing divergence elsewhere is NOT repaired in this cycle;
- 9 and 10 guard mirror drift and the no-agent-commits rule against E1–E3;
- 12–17 guard WS5, which already landed (see the E5 section). They have **no RED state**. Do not try
  to make them fail first.

None of the RED cases can pass against an empty implementation: 1 and 2 look for strings that do not
exist in HEAD; 3 and 5 require an anchored `yarn test` line inside a *named slice* of two specific
files, with the anchors themselves asserted present exactly once; 8 asserts an absence that is
currently a presence; 11 compares prose against the live config value rather than a hardcoded number.

## Test Files

- `tests/handoff/cycle7/orchestration-wiring.test.mjs` **(new)** — all 17 cases. Plain
  `node:assert/strict` script per `tests/handoff/cycle4/vision-gate.test.mjs`; read-only assertions
  over the real repo files. Lives under `tests/handoff/**`, which vitest excludes, so it is run
  directly by `node` — that is why it must also appear in Verification Commands.
- No change to `tests/core/autoCompactWindow.test.js`, `tests/hooks/contextHardcapGate.test.js` or
  `tests/hooks/contextWindowGuard.test.js` — existing vitest suites that already cover WS5 and must
  stay green; they are run by the trailing `yarn test`.

## Verification Commands

**Order matters: refresh the dev mirrors BEFORE running the tests.** `.claude/` is gitignored (except
`.claude/commands/ukit/handoff-fullstack.md`), so in a fresh worktree the mirror files do not exist
and the mirror-parity cases (9, 17) would die with ENOENT before asserting anything.

```bash
# 1 — materialize the dev mirrors first (cases 9, 15 and 17 read them)
mkdir -p .claude/commands/ukit .claude/hooks .claude/ukit/runtime docs/AI_HANDOFF
cp templates/.claude/commands/ukit/handoff-implement.md .claude/commands/ukit/handoff-implement.md
cp templates/.claude/commands/ukit/handoff-fullstack.md .claude/commands/ukit/handoff-fullstack.md
cp templates/docs/AI_HANDOFF/RULES.md docs/AI_HANDOFF/RULES.md
cp templates/.claude/hooks/context-hardcap-gate.sh .claude/hooks/context-hardcap-gate.sh
cp templates/.claude/ukit/runtime/compact-threshold.mjs .claude/ukit/runtime/compact-threshold.mjs
chmod 755 .claude/hooks/context-hardcap-gate.sh

# 2 — mirror parity
diff templates/.claude/commands/ukit/handoff-implement.md .claude/commands/ukit/handoff-implement.md
diff templates/.claude/commands/ukit/handoff-fullstack.md .claude/commands/ukit/handoff-fullstack.md
diff templates/docs/AI_HANDOFF/RULES.md docs/AI_HANDOFF/RULES.md
diff templates/.claude/hooks/context-hardcap-gate.sh .claude/hooks/context-hardcap-gate.sh
diff templates/.claude/ukit/runtime/compact-threshold.mjs .claude/ukit/runtime/compact-threshold.mjs

# 3 — this task's own suite, plus the two wave-1 suites it depends on
node tests/handoff/cycle7/orchestration-wiring.test.mjs
node tests/handoff/cycle7/provision-worktree.test.mjs
node tests/handoff/cycle7/test-selection-policy.test.mjs

# 4 — E4 config gate (this task writes these)
node -e "const a=require('./.ukit/storage/config.json'),b=require('./templates/ukit/storage/config.json');if(a.handoff.maxParallelAgents!==b.handoff.maxParallelAgents)throw new Error('maxParallelAgents mirror mismatch: '+a.handoff.maxParallelAgents+'/'+b.handoff.maxParallelAgents);if(!Number.isInteger(a.handoff.maxParallelAgents)||a.handoff.maxParallelAgents<1)throw new Error('maxParallelAgents must be an integer >= 1');console.log('E4 config OK: agents=',a.handoff.maxParallelAgents)"

# 5 — WS5 regression gate (cases 12-16). This task CHANGES NOTHING here; the gate exists
#     so E4 rewriting both config files cannot silently revert the landed hard-cap change.
#     NOTE: the auto-compact window lives in templates/.claude/settings.json env,
#     NOT in config.json — there is no compact.autoCompactWindow key.
node -e "const fs=require('fs');const rd=p=>fs.readFileSync(p,'utf8');const a=require('./.ukit/storage/config.json'),b=require('./templates/ukit/storage/config.json');if(a.compact.hardCapTokens!==220000||b.compact.hardCapTokens!==220000)throw new Error('WS5 REGRESSED: hardCapTokens must be 220000 in both configs, got '+a.compact.hardCapTokens+'/'+b.compact.hardCapTokens);const w=Number(JSON.parse(rd('templates/.claude/settings.json')).env.CLAUDE_CODE_AUTO_COMPACT_WINDOW);if(w!==180000)throw new Error('WS5 REGRESSED: CLAUDE_CODE_AUTO_COMPACT_WINDOW must be 180000, got '+w);if(!(w<b.compact.hardCapTokens))throw new Error('invariant broken: window must stay below hardCapTokens');if(a._help.compact.hardCapTokens!==b._help.compact.hardCapTokens)throw new Error('_help.compact.hardCapTokens diverged between the two configs');for(const c of [a,b]){const h=c._help.compact.hardCapTokens;if(!h.includes('220000')||!h.includes('CLAUDE_CODE_AUTO_COMPACT_WINDOW'))throw new Error('_help must name 220000 and the real backstop');if(h.includes('(200k)'))throw new Error('_help regressed to the false (200k) claim');}const t=rd('templates/.claude/ukit/runtime/compact-threshold.mjs'),wg=rd('templates/.claude/hooks/context-window-guard.sh');if(!t.includes('finiteNumber(config?.compact?.hardCapTokens, 220_000)'))throw new Error('compact-threshold.mjs config-missing fallback must stay 220_000');if(!wg.includes('return 220_000;'))throw new Error('context-window-guard.sh fallback must stay 220_000');for(const f of ['docs/AI_HANDOFF/RULES.md','templates/docs/AI_HANDOFF/RULES.md']){const src=rd(f);for(const m of src.matchAll(/hardCapTokens/g)){if(/160\s?000|160k/.test(src.slice(Math.max(0,m.index-200),m.index+200)))throw new Error(f+' still claims a 160k cap near hardCapTokens');}}console.log('WS5 regression OK: hardCap=',a.compact.hardCapTokens,'window=',w)"

# 6 — cycle boundary
yarn test
```

Lint/typecheck: **N/A — this project has no `lint` or `typecheck` script** (PLAN §5).
The trailing `yarn test` is the **cycle-boundary** full-suite run this cycle's own policy prescribes
— TASK-005 is the last task of the last wave, so its boundary is the cycle boundary. It must report
no fewer than the 874 tests passing today, and specifically must keep
`tests/core/autoCompactWindow.test.js`, `tests/hooks/contextHardcapGate.test.js` and
`tests/hooks/contextWindowGuard.test.js` green — the three existing suites that cover WS5.

## Acceptance Criteria

- [ ] All 17 cases pass; `RED_OUTPUT` shows 1, 2, 3, 5 and 8 failing before the change (plus 4 and 11
      if TASK-004's number differs from 10).
- [ ] Cases 6, 7, 9, 10 and 12–17 stay GREEN — no scope creep into the pre-existing config
      divergence, no mirror drift, no disturbance of the no-agent-commits rule, and **no regression
      of the landed WS5 change**: `compact.hardCapTokens` still `220000` in both configs,
      `CLAUDE_CODE_AUTO_COMPACT_WINDOW` still `180000` and still below it, both `_help` strings still
      naming `220000` + the env var, and both config-missing fallbacks still `220_000`.
- [ ] `handoff.maxParallelAgents` equals TASK-004's recommendation in **both** config files, with the
      measured table cited in this task's executor report, and no `_help`/command prose stating a
      different default (case 11).
- [ ] The executor report says explicitly that WS5/E5 was **not** re-implemented — only verified —
      and names the two gate commands that proved it.
- [ ] The provisioner call uses TASK-002's exact CLI contract (no invented flags).
- [ ] `yarn test` passes with ≥874 tests — cycle-level coverage did not shrink (PLAN §6 A16).
- [ ] All five `diff` commands return 0, and they run **after** the `cp` mirror refresh (order is
      load-bearing: `.claude/` is gitignored and empty in a fresh worktree).
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-002 (provisioner CLI must exist before it can be called)
- TASK-003 (RULES.md must define the policy before the commands link to it)
- TASK-004 (the measured number must exist before it can be written to config)

## Interfaces

- Consumes:
  - from TASK-002: `node .claude/ukit/index/provision-worktree.mjs <worktree-path> [--main-root <path>]`
  - from TASK-003: the three-step test-selection order in `docs/AI_HANDOFF/RULES.md` (referenced by
    link, never restated)
  - from TASK-004: `recommended` in `docs/AI_HANDOFF/bench/parallel-agents-c7.json` (tracked, so it
    IS present in your worktree after the wave-1 commit), and the durable copy of the table in
    TASK-004's executor report
- Produces: `handoff.maxParallelAgents` as a measured value in both config files; the provisioner
  call in both commands; the wave-boundary full-suite step in `handoff-implement.md` Step 3d and
  `handoff-fullstack.md` 3d.

---

## Discussion

### 2026-08-17 · planner · claude-opus-5

This task exists **because of** the file-collision constraint, not despite it. WS2 and WS3 both
wanted `handoff-implement.md` + `handoff-fullstack.md`, and WS3 and WS4 both wanted `config.json`.
Rather than chaining four tasks, all three contended files were pulled out of wave 1 entirely and
given one owner here. That is what makes wave 1 four-wide. Do not edit these three files from any
other task. → @executor

TASK-004's artifact moved to `docs/AI_HANDOFF/bench/parallel-agents-c7.json` this revision pass
precisely because `.cache/` is gitignored and would not have reached you. Prefer the JSON; the table
in TASK-004's executor report is the human-readable duplicate and A11 still requires it. → @executor

One caveat TASK-004 asks you to carry: its harness measures N concurrent `yarn test:release-core`
runs — the exact per-task workload TASK-003 abolishes. The number is therefore an upper bound on
contention under the *old* regime. Do **not** lower `maxParallelAgents` on that evidence alone; the
existing cap's stated rationale (config `_help`, `:508`/`:497`) is the orchestrator's context window,
not CPU. If the measurement argues for a lower number, say so in the report and keep 10 unless the
slowdown is severe. → @reviewer

WS5/E5 left this task between the plan and reality: it was written here as a fifth edit, then the
human needed it live and it shipped on `main` before the cycle started. The task was rewritten on
2026-08-18 to match — E5 is now regression guards (cases 12–17), not work. The trap to avoid is an
executor "restoring" what it thinks the plan asked for: the fallbacks in `compact-threshold.mjs:449`
and `context-window-guard.sh:78` are **`220_000` now, deliberately**, and an earlier draft of this
task said they must stay `160_000`. Case 16 asserts the current values. If you find yourself editing
anything under `compact.*`, stop — you are outside this task. → @executor @reviewer

Config mirror check is semantic, not `diff` (PLAN §3 D7). The two config files already differ in
`version`, `hardCapGraceCalls`, key ordering and formatting **before** this cycle. Running
`diff .ukit/storage/config.json templates/ukit/storage/config.json` will fail and that failure is
pre-existing, not yours. Case 7 deliberately asserts that divergence is still there — do not tidy it
up, it is logged as a known gap for a separate follow-up. → @reviewer please do not raise the
pre-existing divergence as a finding against this task.

---

<!--
Phase 3 executor: append the executor-report section below this separator.
Phase 4 reviewer: append the reviewer-verdict section below that.
Exact heading names are in docs/AI_HANDOFF/RULES.md — the literal strings are omitted here on
purpose, because handoff-model-guard.sh pattern-matches them and blocks a fresh task file that
contains them before any executor has actually run.
-->
