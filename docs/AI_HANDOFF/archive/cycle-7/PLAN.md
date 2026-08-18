# PLAN — Cycle 7: Handoff latency reduction (free wins only)

- Cycle: `C7`
- Date: 2026-08-17
- Base: `main`
- Status: `planning_done`

---

## §1 Intent

### Problem — the human's own words (verbatim)

> Tôi muốn lên plan theo khuyến nghị thôi. Nhưng mà vẫn muốn nghiên cứu thêm. Làm sao chạy nhanh
> hơn. Hiện nay 1 task mà mất quá nhiều thời gian, chờ vài tiếng thì hơi lâu.

Standing priority, stated earlier in the same thread and in `docs/STATUS.md`: keep quality, take
only "free wins" — do **not** lower the testing/review bar to buy speed. "Quality first; speed
compensated via parallel agents, never by cutting quality/testing rigor."

### The three clarifying answers (verbatim, ask-window now CLOSED)

1. **Scope** → "Cả 4 nguồn (Recommended)": hook overhead + worktree deps + test selection +
   reviewer re-run.
2. **Test scope** → "Test liên quan/task, full suite cuối wave (Recommended)": planner picks tests
   related to each task's Target Files; full suite still runs but ONCE at wave/cycle boundary
   instead of N times per task. Coverage at cycle level must not shrink.
3. **Parallelism** → "Đo thật rồi mới chọn số (Recommended)": add a benchmark task measuring real
   wall-clock at 3 / 5 / 10 parallel agents and pick the number from data, not a guess. Do NOT
   hardcode a new number without measurement.

### Success definition

A handoff cycle of comparable size completes measurably faster than today, with **zero** reduction
in: TDD RED→GREEN with real pasted RED output, reviewer model ≠ executor model, the reviewer's own
independent fresh verification run, ≥2 edge cases of different kinds per task, and cycle-level test
coverage (full suite still runs, just once per wave instead of once per task per round).

Concretely, success = all four of:

1. Hooks no longer run their expensive routing work on tool calls scoped to a disposable worktree.
2. Worktrees are provisioned once, deterministically, by the orchestrator — no agent ever again
   improvises `yarn install` or a hand-seeded config mid-task.
3. Per-task verification runs tests related to that task; the full suite runs at the wave boundary.
4. `handoff.maxParallelAgents` is set from a recorded measurement on this machine, not a guess.

### Scope complexity

Scope complexity: **MODERATE** — one subsystem (the handoff pipeline), four related workstreams.
No decomposition into future cycles required; all four workstreams are planned and queued now.

---

## §2 Scope

### In scope

| WS | Deliverable | Task |
|----|-------------|------|
| WS1 | `skill-router.sh` + `stale-spec-guard.sh` early-exit when the tool call targets `.worktrees/task-*` | TASK-001 |
| WS2 | Deterministic worktree provisioning script (node_modules, `.claude/`, `.ukit/`, `.cache/index/`) | TASK-002 |
| WS3 | Dependency-aware test-selection **policy** (planner + reviewer + RULES), no new engine | TASK-003 |
| WS4 | Parallelism benchmark harness + recorded numbers on this machine | TASK-004 |
| WS2+3+4 | Wire provisioning, wave-boundary full suite, and the measured agent count into the orchestration commands + config | TASK-005 |
| WS5 | ~~Raise `compact.hardCapTokens` 160000 → 220000 + doc sweep~~ — **already landed on `main`, out of cycle.** Reduced to regression guards in TASK-005 (cases 12–17) | TASK-005 |

WS5 arrived after the first review round as a direct human request, and was folded into TASK-005
rather than given a TASK-006 because TASK-005 is already this plan's **sole owner of both
`config.json` files** at wave 2. It was then applied directly on `main` on 2026-08-18 because the
human needed it live immediately, together with `CLAUDE_CODE_AUTO_COMPACT_WINDOW` 150000 → 180000.
**There is nothing left to implement for WS5** — TASK-005 only proves it has not regressed. See §3 D8
for the landed values and the corrected reasoning.

### Out of scope (deliberately)

- Rewriting `skill-router.sh` (2607 lines). This cycle adds an early-exit guard at the top only.
- Building a new test-selection engine. WS3 reuses `.cache/index/tests-map.json` plus a documented
  path-convention fallback. Explicitly instructed: "use what exists, do not build a new engine".
- Changing the reviewer's independence (fresh re-run, different model). Untouched by design.
- Reducing the number of edge cases, or relaxing `RED_OUTPUT` evidence requirements.
- Fixing the pre-existing `.ukit/storage/config.json` ↔ `templates/ukit/storage/config.json`
  formatting divergence beyond the keys this cycle touches (see §3 D7 — recorded as a known gap).
- Extending `.cache/index/tests-map.json` to cover `.claude/`/`templates/.claude/` files
  (measured: 0 of 142 entries). Recorded as a known gap; WS3 works around it deterministically.

### File-collision constraint — MANDATORY

**Tasks in the same wave must not modify the same file.** This is the single most likely way this
cycle breaks, because three workstreams naturally converge on the same two orchestration files.

Explicit collisions identified and resolved by wave assignment:

| Contended file | Wanted by | Resolution |
|---|---|---|
| `templates/.claude/commands/ukit/handoff-implement.md` | WS2 and WS3 | **Neither** touches it in wave 1. Sole owner is TASK-005 (wave 2). |
| `templates/.claude/commands/ukit/handoff-fullstack.md` | WS2 and WS3 | **Neither** touches it in wave 1. Sole owner is TASK-005 (wave 2). |
| `.ukit/storage/config.json` + template config | WS3 and WS4 | **Neither** touches it in wave 1. Sole owner is TASK-005 (wave 2). |
| `manifests/platform.full.yaml` | WS2 only (WS4 ships a dev-only script needing no manifest entry) | Sole owner is TASK-002. |
| `docs/AI_HANDOFF/RULES.md` + template copy | WS3 only (test-selection subsection). WS5's compact bullets at `:82-83` were already updated out of cycle, so TASK-005 no longer edits this file — it only reads it | Sole owner is TASK-003 (wave 1). |
| `docs/AI_HANDOFF/bench/parallel-agents-c7.json` | WS4 writes it, WS5 reads it | Write in wave 1, read in wave 2. Tracked (not `.cache/`) so it survives copy-back. |

Wave 1 (TASK-001..004) has **zero** file overlap: hooks / new script+manifest / agents+RULES /
`scripts/bench`+`docs/AI_HANDOFF/bench` respectively. Verified path-by-path in the Self-Audit below.

---

## §3 Approach

### Measured evidence this plan is built on (ground truth, re-verified this session)

| Fact | Measurement |
|---|---|
| Bash hook chain | 6 hooks ≈ **297ms per tool call** (skill-router 100 · verification-guard 44 · auto-allow-bash 51 · block-dangerous 40 · handoff-model-guard 12 · context-hardcap-gate 50) |
| `skill-router.sh` reach | 2607 lines, wired into **all three** PreToolUse matchers (`Read\|Grep\|Glob`, `Edit\|Write`, `Bash`) — runs on literally every tool call, including inside every spawned subagent |
| Edit/Write chain | 7 hooks; Bash chain 6 hooks (confirmed in `.claude/settings.json`) |
| Full suite | `yarn test` = 874 tests / 61 files, **48.2s** wall clock |
| Verification amplification | `archive/cycle-6/TASK-008.md:57-65` = **10 verification commands** incl. `yarn test:release-core` (779 tests), for a ~1.7KB diff. Reviewer re-runs all 10 (`rerunVerificationCommands: true`), twice over two rounds (`:243`, `:282`). Worst case ≈ **6 full-suite runs ≈ 5 min of pure test compute per task**. |
| Machine | **14 CPUs**, 103 GB RAM (measured this session) |

External supporting research:

- **TDAD** (arxiv 2603.17973) — dependency-aware test selection: "agents don't need to be told HOW
  to do TDD, they need to be told WHICH tests to check." Regression rate 6.08% → 1.82% on 100
  SWE-bench Verified instances. Supports answer #2: narrowing to *related* tests did not degrade
  correctness, it improved it.
- **"The Subagent Tax"** (systima.ai) — Claude Code subagent fan-out measured 2.6x–5.9x input tokens
  vs sequential, and was **not faster on any task timed**; each subagent carries its own system
  prompt + tools + cache entries every turn. Supports answer #3: `maxParallelAgents: 10` may be
  actively counterproductive on a 14-core box — hence measure, don't guess.

### New findings from this planning session (change the design — read before implementing)

**F1 — `.claude/` is gitignored and is a hand-maintained dev mirror.** `.gitignore:51` ignores
`.claude/`; `git ls-files .claude/` returns exactly **1** tracked file. `templates/` (342 tracked
files) is what actually ships. Consequence: the copy-back in `handoff-implement.md` Step 3c uses
`git diff --name-only` + `git ls-files --others --exclude-standard`, both of which **skip ignored
files** — so any worktree edit to `.claude/**` is **silently discarded**. Verified:
`git status --porcelain .claude/` returns empty.

→ **Design rule for every task in this cycle**: the authoritative Target File for a shipped asset is
`templates/.claude/**` (tracked, copies back). The live `.claude/**` mirror is refreshed by an
explicit `mkdir -p … && cp … && diff …` triple in Verification Commands. Because the reviewer
re-runs Verification Commands **in the MAIN tree** (evidenced at `archive/cycle-6/TASK-008.md:243`),
that same triple performs the real main-tree mirror sync as a side effect of review. This is
self-healing and needs no new tooling.

**F2 — a fresh worktree is missing far more than `node_modules`.** `.gitignore` ignores
`node_modules/`, `.cache/`, `.claude/`, and `.ukit/`. So `git worktree add` yields a tree with no
dependencies, no index artifacts, no hooks, and no runtime config. That is why three separate
archived tasks improvised three different workarounds (`cycle-4/TASK-001.md:200` ran a full
`yarn install` + hand-seeded `.ukit/storage/config.json`; `cycle-4/TASK-004.md:203-205` symlinked
`node_modules`; `cycle-5/TASK-004.md:187` hit it again). WS2's scope is therefore wider than
"node_modules" — it must seed all four.

**F3 — an existing test already asserts the live mirror exists.**
`tests/handoff/cycle4/vision-gate.test.mjs:312` asserts `fs.existsSync(LIVE_HOOK)` where
`LIVE_HOOK = <worktreeRoot>/.claude/hooks/vision-gate.sh`. In a worktree that file does not exist,
so this test **cannot pass inside a worktree today**. WS2 provisioning fixes this as a side effect;
TASK-002 must verify it explicitly.

**F4 — `.cache/index/tests-map.json` has zero coverage of hook/template assets.** Measured: 142
items, prefixes `{src: 62, templates: 73, scripts: 6, vitest.config.js: 1}`, `.claude` items = **0**,
`templates/**/hooks/**` items = **0**, and only 54/142 items have ≥1 mapped test. A naive
"index-driven test selection" would therefore return an **empty** test list for exactly the files
UKit handoff tasks most often edit — silently shrinking coverage, which answer #2 forbids. WS3 must
carry a mandatory non-empty floor (see D4).

**F5 — `tests/handoff/**` is excluded from vitest.** `vitest.config.js` excludes
`**/tests/handoff/**` (and `**/.worktrees/**`). Handoff cycle tests are plain `node:assert/strict`
scripts run with `node`, not `vitest` — following `tests/handoff/cycle4/vision-gate.test.mjs`. All
verification commands in this cycle respect that split.

**F6 — RED precondition for WS1 confirmed empirically.** Piping
`{"tool_name":"Edit","tool_input":{"file_path":".worktrees/task-001/src/foo.js"}}` into the real
`templates/.claude/hooks/skill-router.sh` in a `mktemp -d` sandbox: exit 0, and
`.claude/ukit/skill-router-state.json` **is written** — i.e. the hook today performs its full
routing work for worktree-scoped calls. The WS1 test has a genuine RED state.

### Decisions

**D1 — Skip only the two hooks that spawn `node`; keep `protect-files.sh` everywhere.**
The brief proposed skipping `skill-router.sh`, `protect-files.sh`, and `stale-spec-guard.sh`.
Skipping `protect-files.sh` is **rejected on safety grounds**: WS2 symlinks `node_modules` from the
main tree into each worktree, so a write to `.worktrees/task-x/node_modules/**` would write
*through* the symlink and corrupt the shared main-tree install. `protect-files.sh` is the hook that
blocks exactly that pattern, and it is pure bash+jq with no `node` spawn, so it is not part of the
cost problem. The measured cost is dominated by the two hooks that start a Node process:
`skill-router.sh` (100ms, on all three matchers) and `stale-spec-guard.sh` (spawns
`stale-spec-check.mjs`). Those two are skipped; everything else keeps firing.
Unchanged everywhere, no exceptions: `context-hardcap-gate.sh`, `vision-gate.sh`,
`handoff-model-guard.sh`, `block-dangerous.sh`, `verification-guard.sh`, `post-edit-verify.sh`,
and now also `protect-files.sh`.

**D2 — The skip is an early-exit inside each hook, not a matcher change.**
`.claude/settings.json` matchers key on tool **name** only and cannot express a path condition
(confirmed by reading the file), so a settings-level fix is impossible. Detection differs per tool
and — corrected after Round 1 — **three** input fields must be read, not two:

| Field | Tools that carry it |
|---|---|
| `tool_input.file_path` | `Edit`, `Write`, `Read` |
| `tool_input.path` | `Grep`, `Glob` |
| `tool_input.command` | `Bash` (agents run `cd .worktrees/task-xxx && …`, so cwd stays the project root) |

`skill-router.sh` is registered on the `Read|Grep|Glob` matcher, which is the **highest-frequency**
group in an agent's session. Reading only `file_path` and `command` — the Round-1 finding — would
have left the 100ms router firing on every `Grep`/`Glob` inside a worktree, i.e. WS1 would have
under-delivered on its main cost driver. All three fields are now explicit test rows in TASK-001
(cases 4b–4e).

`tool_input.pattern` is **deliberately excluded**: a main-tree `Grep` *for the string* `.worktrees/`
is a legitimate main-tree call and must still route.

All fields must be handled in both absolute (`/Users/…/UKit/.worktrees/task-001/x.js`) and relative
(`.worktrees/task-001/x.js`) form.

Match rule: the literal `.worktrees/` must appear **at the start of a path component** — i.e.
preceded by start-of-string, `/`, whitespace, `=`, or a quote. This accepts both forms above and
rejects `docs/notes-about-.worktrees.md` (no trailing slash) *and* the harder
`docs/about-.worktrees/readme.md` (preceded by `-`, not a component boundary). Both negative cases
are explicit test rows in TASK-001.

**D3 — Hooks fail open.** Per the established convention (`context-hardcap-gate`), the early-exit
guard must never be able to hard-block a session: any internal error in the guard exits 0 and falls
through to the hook's normal path. A guard that can block is unacceptable.

**D4 — WS3 is policy, not code.** Per the explicit instruction to reuse what exists, no new
resolver is written. The documented resolution order for a task's Verification Commands becomes:

1. Target File under `src/` or `scripts/` → read `.cache/index/tests-map.json` for mapped tests.
2. Target File under `templates/.claude/**` or `.claude/**` → tests-map has no coverage (F4), so use
   the path convention: hook changes → `tests/hooks/` + `tests/handoff/cycle*/`; manifest/settings
   changes → `tests/manifest/`; runtime `.mjs` mirrors → `tests/core/*Parity*` + `tests/index/`.
3. **Mandatory floor** — if steps 1–2 resolve to fewer than one test file, the task MUST fall back
   to `yarn test:release-core`. Empty selection is never allowed. This is what protects answer #2's
   "coverage at cycle level must not shrink" against F4.

Full `yarn test` moves to the **wave boundary** (`handoff-implement.md` Step 3d, which already
commits there) and the cycle boundary. The reviewer keeps its independent fresh re-run — of the
task's own targeted commands — with the wave-boundary full suite as the regression net. The
anti-"executor lied" property is fully preserved: the reviewer still runs commands itself, still on
a different model, still refusing to trust the executor's pasted output.

**D5 — WS4 measures what is actually measurable, and says so.** Wall-clock of *LLM agents* is not
reproducible (it depends on token counts, server load, and retries) so a script cannot honestly
benchmark it. What a script *can* measure deterministically is the machine-contention component that
decides whether 10 concurrent agents thrash: **N concurrent `vitest` processes on 14 cores.** vitest
self-parallelizes across cores, so 10 concurrent runs oversubscribe to ~140 workers on 14 CPUs. The
harness measures N ∈ {1, 3, 5, 10}, records wall-clock and per-run slowdown, and TASK-005 sets
`handoff.maxParallelAgents` from that recorded table. The harness prints its own numbers, so the
choice is auditable rather than asserted.

**D6 — `requireLintOrTypecheckInVerification` investigated; no change needed.** The concern was that
this flag is `true` while the project has no lint/typecheck script, creating a latent
CHANGES-REQUESTED trap at `code-reviewer.md` review-order step 0. Reading the actual text: step 0 is
already conditional — *"Check whether the project has a lint or typecheck script … **If it does** and
the task's Verification Commands don't run it"*. And `docs/AI_HANDOFF/RULES.md:133` already mandates
the `N/A` escape: *"Project không có thì ghi rõ N/A, không được bỏ qua im lặng."* So it is **not** a
trap and needs no code change. Deliberately not touched, to avoid scope creep. Recorded here because
the question was asked and deserves an answer either way.

**D7 — the config mirror is already divergent; verification must be semantic, not `diff`.**
Measured this session: `.claude/hooks/*.sh` (all 18), `.claude/settings.json`, and the four
handoff agent/command files are **byte-identical** to their `templates/` counterparts, so a plain
`diff` is a valid mirror check for those. But `.ukit/storage/config.json` vs
`templates/ukit/storage/config.json` differ well beyond the `version` line: the template carries
`hardCapGraceCalls: 10` (absent from the active config) and a `_help.hardCapGraceCalls` entry, plus
different key ordering for `handoff.autonomy` and different JSON formatting for `orchestration.tiers`
and `tierOrder`. A raw `diff` on config.json therefore fails today, before this cycle changes
anything. TASK-005's mirror check is consequently a **semantic, key-scoped** `node -e` comparison of
only the keys this cycle touches — not a byte diff. Repairing the pre-existing divergence is
explicitly out of scope (§2) and logged as a known gap.

**D8 — the hard cap (WS5) shipped out of cycle; what remains here is a regression guard.** The human
asked for `compact.hardCapTokens` 160000 → 220000, then needed it live before this cycle could run.
It was applied directly on `main` on 2026-08-18 with the full suite green (874/874), together with a
second change the original decision missed.

Landed state, verified on disk:

| Key | Location | Value |
|---|---|---|
| `compact.hardCapTokens` | both `config.json` files | `220000` |
| `env.CLAUDE_CODE_AUTO_COMPACT_WINDOW` | both `settings.json` files | `"180000"` |
| config-missing fallback | `compact-threshold.mjs:449`, `context-window-guard.sh:78` | `220_000` |

**Why the window moved too.** `hardCapTokens` gates UKit's own hook; it is not what makes the client
compact. `CLAUDE_CODE_AUTO_COMPACT_WINDOW` fires first and is the documented normal path
(`RULES.md:83`), so raising the cap alone would have changed nothing the human could feel — their
actual complaint was compacting too often. Moving both leaves 220000 − 180000 = 40k of working room
after each compact. The invariant `autoCompactWindow < hardCapTokens` still holds and is still locked
by `tests/core/autoCompactWindow.test.js`; inverting it deadlocks (the gate blocks tools → the
transcript stops growing → auto-compact never triggers).

**Corrected premise.** An earlier draft of D8 concluded from `CLAUDE_CODE_DISABLE_1M_CONTEXT: "1"`,
the absence of `ANTHROPIC_BASE_URL`, and five 200k references in `docs/WORKLOG.md` that the real
window is 200k and a 220000 cap would therefore be inert — the exact regression `WORKLOG.md:71`
records. The human then stated their models are mostly **256k**, on which 220000 sits below the
ceiling and the gate fires normally. The warning is still true for anyone actually on a 200k model,
which is why the shipped `_help` and source comments now say "model 200k thì hạ xuống 160000" rather
than asserting one universal number, instead of being deleted.

**Where the auto-compact window lives.** Not in `config.json`. `compact` holds only `enabled`,
`tokenThreshold`, `hardCapTokens`, `hardCapBlock`, `contextRotDetection`, `askBeforeDrop`,
`codexContext`, `agentContext` — there is no `compact.autoCompactWindow`, and an earlier draft's
`b.compact.autoCompactWindow < …` check compared `undefined` and would have thrown on every run. The
value is `templates/.claude/settings.json` → `env.CLAUDE_CODE_AUTO_COMPACT_WINDOW`, sourced exactly as
`tests/core/autoCompactWindow.test.js:27` does.

**What this leaves for TASK-005:** nothing to implement. Cases 12–17 assert the landed state and are
GREEN on arrival. They exist because E4 rewrites both `config.json` files in that same task, and
because a future `ukit install` regenerating a template could revert or half-mirror the change.

### Project has no lint/typecheck — recorded explicitly

`package.json` scripts are: `start`, `doctor`, `diff`, `index:build`, `index:refresh`, `index:query`,
`bug:triage`, `skill:audit`, `test:artifact`, `test:release-core`, `release:verify`, `test`,
`test:watch`. There is **no `lint` and no `typecheck` script**, and no ESLint/TSC config to invoke.
This is stated rather than silently omitted, per §5's rule. `yarn test` (and its narrower sibling
`yarn test:release-core`) is the substitute quality gate. No lint command is invented anywhere in
this plan.

---

## §4 Test Plan

| Type | Test Name | Expected |
|---|---|---|
| happy | `skill-router skips a relative worktree Edit path` | hook exit 0 **and** `.claude/ukit/skill-router-state.json` is NOT created |
| happy | `skill-router skips an absolute worktree Edit path` | hook exit 0, no state file, for `<root>/.worktrees/task-001/src/foo.js` |
| happy | `skill-router skips a Bash call that cd's into a worktree` | `{"tool_name":"Bash","tool_input":{"command":"cd .worktrees/task-001 && yarn test"}}` → exit 0, no state file |
| happy | `skill-router still routes normally for a non-worktree path` | state file **IS** written for `src/foo.js` (proves the guard did not disable the hook wholesale) |
| edge (malformed input) | `guard survives empty stdin` | exit 0, no crash, no stack trace on stderr |
| edge (false-positive boundary) | `filename containing .worktrees is not skipped` | `docs/notes-about-.worktrees.md` → state file IS written |
| edge (false-positive boundary) | `directory suffixed with .worktrees is not skipped` | `docs/about-.worktrees/readme.md` → state file IS written |
| happy | `skill-router skips Read/Grep/Glob inside a worktree` | `Read` with `tool_input.file_path`, and `Grep`/`Glob` with `tool_input.path`, all under `.worktrees/task-001/` → exit 0, no state file (Round-1 F1: these are the highest-frequency tools and were previously unhandled) |
| happy | `Grep in the main tree still routes` | `{"tool_name":"Grep","tool_input":{"path":"src"}}` → state file IS written |
| edge (malformed input) | `guard fails open on truncated JSON` | stdin `{"tool_name":"Edit","tool_in` → exit 0 **and** the hook still reaches its normal path (state file written) — a fail-open must not silently become a skip |
| edge (null field) | `guard fails open when file_path is null` | `{"tool_name":"Edit","tool_input":{"file_path":null}}` → exit 0 and state file written |
| edge (absent field) | `guard fails open when tool_input is absent` | `{"tool_name":"Grep"}` → exit 0 and state file written |
| edge (false-positive boundary) | `a Grep pattern mentioning .worktrees/ still routes` | `tool_input.pattern` is deliberately not a detection field → state file IS written |
| edge (permission) | `provisioner reports a clear error on unwritable worktree dir` | exit non-zero with a one-line reason, no partial symlink left behind |
| edge (duplicate/idempotency) | `provisioner is idempotent` | running it twice on the same worktree leaves identical state, exit 0 both times |
| edge (boundary) | `provisioner refuses when package.json deps differ from main tree` | symlinked `node_modules` is wrong for a dependency-changing task → explicit non-zero + message |
| happy | `provisioned worktree can run the existing mirror-parity test` | `tests/handoff/cycle4/vision-gate.test.mjs` live-hook assertion (F3) passes inside the worktree |
| happy | `test-selection policy resolves src/ targets from tests-map` | documented order yields the mapped test files for a `src/` target |
| edge (empty-resolution floor) | `policy falls back when resolution is empty` | a `templates/.claude/hooks/*.sh` target resolves to a non-empty list, never `[]` |
| edge (ordering) | `full suite is specified at wave boundary, not per task` | in BOTH `handoff-implement.md` Step 3d and `handoff-fullstack.md` 3d, `/^\s*yarn test\s*$/m` matches inside the wave-boundary slice, at an index before that slice's `git add -A && git commit` |
| happy | `parallel benchmark records N=1,3,5,10` | `docs/AI_HANDOFF/bench/parallel-agents-c7.json` (tracked) has 4 rows, each with wall-clock ms |
| edge (boundary) | `benchmark handles N greater than CPU count` | N=10 on 14 CPUs completes and reports a slowdown factor, no hang/OOM |
| edge (concurrency) | `benchmark runs are genuinely concurrent` | recorded concurrency high-water mark equals N |
| edge (measurement validity) | `benchmark was not measured under sibling load` | recorded `measurementConditions.loadAvgStart[0] < 2.0`; a run above that is rejected as invalid and re-measured |
| edge (permission) | `benchmark fails loudly on an unwritable --out path` | non-zero exit with a one-line reason, no partial JSON |
| regression (WS5, landed) | `both configs carry hardCapTokens 220000` | `compact.hardCapTokens === 220000` in `.ukit/storage/config.json` and `templates/ukit/storage/config.json` |
| regression (WS5, landed) | `auto-compact window is 180000 and below the cap` | `Number(templates/.claude/settings.json → env.CLAUDE_CODE_AUTO_COMPACT_WINDOW) === 180000` and `< hardCapTokens` (220000) — sourced from settings, **not** from a `compact.autoCompactWindow` config key (no such key exists) |
| regression (WS5, landed) | `_help names the new cap and the real backstop` | both `_help.compact.hardCapTokens` strings are equal, each contains `220000` **and** `CLAUDE_CODE_AUTO_COMPACT_WINDOW`, and neither contains `(200k)` |
| regression (WS5, landed) | `RULES.md carries no stale 160k cap claim` | neither `RULES.md` copy contains `160000`/`160k` near `hardCapTokens` |
| regression (WS5, landed) | `config-missing fallbacks stayed 220_000` | `compact-threshold.mjs` contains `finiteNumber(config?.compact?.hardCapTokens, 220_000)`, `context-window-guard.sh` contains `return 220_000;` — locked by `tests/hooks/contextWindowGuard.test.js:119` |
| edge (doc/config contradiction) | `no prose states a maxParallelAgents default the config lacks` | every `(mặc định\|default) <n>` near `maxParallelAgents` in both `_help` strings and `handoff-fullstack.md` equals `config.handoff.maxParallelAgents` |
| regression (WS5, landed) | `existing compact suites stay green` | `tests/core/autoCompactWindow.test.js`, `tests/hooks/contextHardcapGate.test.js` and `tests/hooks/contextWindowGuard.test.js` all pass under the trailing `yarn test` |
| regression | `live dev mirror stays byte-identical to templates` | `diff` returns 0 for every `.sh`/`.md` file this cycle edits |
| regression | `existing suite unaffected` | `yarn test` still 874/874 pass at the wave boundary |

Two edge cases of **different kinds** per task are guaranteed; the kinds used across this cycle are:
malformed input, null/absent field, false-positive boundary, fail-open, permission denied,
idempotency/duplicate, empty-resolution, ordering, concurrency, measurement validity, and
doc/config contradiction.

---

## §5 Verification

Run from the repo root (or from inside the task's worktree, which WS2 provisions to be equivalent).

```bash
# Targeted — handoff cycle tests are plain node scripts (vitest excludes tests/handoff/**)
node tests/handoff/cycle7/worktree-hook-bypass.test.mjs
node tests/handoff/cycle7/provision-worktree.test.mjs
node tests/handoff/cycle7/test-selection-policy.test.mjs
node tests/handoff/cycle7/parallel-bench.test.mjs
node tests/handoff/cycle7/orchestration-wiring.test.mjs

# Targeted — vitest-managed suites related to the touched surfaces
yarn test tests/manifest/settingsHookCoverage.test.js
yarn test tests/hooks/skillRouterHook.test.js

# Pre-existing mirror-parity guard that WS2 unblocks (F3)
node tests/handoff/cycle4/vision-gate.test.mjs

# Dev-mirror parity (byte-identical for .sh/.md — measured valid, see §3 D7)
diff templates/.claude/hooks/skill-router.sh .claude/hooks/skill-router.sh
diff templates/.claude/hooks/stale-spec-guard.sh .claude/hooks/stale-spec-guard.sh

# WAVE / CYCLE BOUNDARY ONLY — not per task (this is the WS3 change)
yarn test
```

**Not in verification, by design:** the parallelism benchmark itself. `handoff.reviewer.rerunVerificationCommands`
is `true` and `autoFixRounds` is `2` (`.ukit/storage/config.json:225`), so putting a multi-minute
19-run benchmark in Verification Commands would make the reviewer re-run it up to three more times —
and produce numbers different from the ones written to config. TASK-004 runs it **exactly once**, at
the wave-1 boundary on a quiet machine, and verification parses the committed artifact instead.

**Lint / typecheck: N/A — this project genuinely has neither.** `package.json` defines no `lint`
and no `typecheck` script and the repo carries no ESLint or TypeScript config. Stated explicitly
rather than omitted silently, per the §5 rule and `RULES.md:133`. `yarn test` /
`yarn test:release-core` is the substitute gate. No lint command is invented.

---

## §6 Acceptance

Each criterion names the task that delivers it.

- [ ] **A1** (TASK-001) `skill-router.sh` and `stale-spec-guard.sh` early-exit for `.worktrees/`
      -scoped `Edit`/`Write`/`Bash` payloads, proven by `node tests/handoff/cycle7/worktree-hook-bypass.test.mjs`.
- [ ] **A2** (TASK-001) The guard does **not** fire for non-worktree paths, nor for
      `docs/notes-about-.worktrees.md`, nor for `docs/about-.worktrees/readme.md` — all three are
      asserted test rows.
- [ ] **A3** (TASK-001) The guard fails open: empty/malformed stdin and internal errors yield exit 0.
- [ ] **A4** (TASK-001) `protect-files.sh` remains active in worktrees (D1 safety decision), asserted
      by a test row.
- [ ] **A5** (TASK-002) A single provisioning entrypoint seeds `node_modules` (symlink), `.claude/`,
      `.ukit/storage/config.json`, and `.cache/index/` into a worktree, is idempotent, and refuses
      the dependency-changing case.
- [ ] **A6** (TASK-002) `node tests/handoff/cycle4/vision-gate.test.mjs` passes **inside a
      provisioned worktree** — the F3 assertion that cannot pass today.
- [ ] **A7** (TASK-002) `manifests/platform.full.yaml` has an entry for the new script, and
      `yarn test tests/manifest/settingsHookCoverage.test.js` passes.
- [ ] **A8** (TASK-003) `RULES.md` (both copies) documents the 3-step test-selection order including
      the **mandatory non-empty floor**, and `handoff-planner.md` + `code-reviewer.md` reflect it.
- [ ] **A9** (TASK-003) The reviewer's independence is textually unchanged: different model, own
      fresh run, no trusting executor output. Asserted by a test that greps for those clauses.
- [ ] **A10** (TASK-004) `scripts/bench/parallel-agents.mjs` produces a machine-readable table for
      N ∈ {1,3,5,10} with wall-clock and slowdown factor, on the real 14-CPU machine.
- [ ] **A11** (TASK-004) The recorded numbers are committed to the task file's Executor Report, so
      the chosen agent count is auditable rather than asserted.
- [ ] **A12** (TASK-005) `handoff-implement.md` + `handoff-fullstack.md` call the provisioner right
      after `git worktree add`, and the "improvise a workaround" license is **removed** from the
      agent prompt.
- [ ] **A13** (TASK-005) Full `yarn test` appears at the wave boundary — as a whole line, in **both**
      `handoff-implement.md` Step 3d and `handoff-fullstack.md` 3d, before that step's commit — and no
      longer as a per-task default.
- [ ] **A14** (TASK-005) `handoff.maxParallelAgents` is set to the value TASK-004 measured, in both
      `.ukit/storage/config.json` and `templates/ukit/storage/config.json`, verified semantically
      (D7), with the measurement cited in the task file; and no `_help` or command prose still states
      a different default (`.ukit:508`, `templates:497`, `handoff-fullstack.md:237`).
- [ ] **A17** (TASK-005, regression only — WS5 already landed, D8) `compact.hardCapTokens` is still
      `220000` in both config files, `CLAUDE_CODE_AUTO_COMPACT_WINDOW` is still `180000` **read from
      `templates/.claude/settings.json` env, not from a config key**, the invariant
      `window < hardCapTokens` still holds, and both config-missing fallbacks in
      `compact-threshold.mjs` / `context-window-guard.sh` are still `220_000`.
- [ ] **A18** (TASK-005, regression only) No documentation regressed to the old cap: neither
      `_help.compact.hardCapTokens` string nor either `RULES.md` copy claims `160k`/`160000` near
      `hardCapTokens`, both `_help` strings are equal and name `220000` +
      `CLAUDE_CODE_AUTO_COMPACT_WINDOW`, neither contains the false `(200k)` guarantee, and the two
      swept source files stay byte-identical to their `.claude/` mirrors.
- [ ] **A15** (all) Every `.claude/**` file touched is byte-identical to its `templates/**`
      counterpart — `diff` returns 0.
- [ ] **A16** (all) `yarn test` at the wave boundary passes with no fewer tests than the 874 that
      pass today.

---

## §7 Global Constraints

Every `TASK-xxx.md` in this cycle inherits this section **by reference**. It is not repeated inside
task files.

1. **Mirror rule.** `templates/**` is the shipping source of truth and is the tracked Target File.
   Every touched `.claude/**` file must end byte-identical to its `templates/.claude/**`
   counterpart; every task editing a mirrored file carries a `diff` check in Verification Commands.
   For `config.json` use the semantic key-scoped check (§3 D7), never a byte `diff`.
2. **Worktree copy-back reality.** `.claude/`, `.ukit/`, `.cache/`, `node_modules/` are gitignored;
   edits to them inside a worktree are discarded at copy-back. Author changes in `templates/**`.
3. **Hooks fail open.** Any hook change must exit 0 on internal error. A hook that can hard-block a
   session is rejected regardless of test results.
4. **Hook tests use real payloads + real scripts** in a `mktemp -d` sandbox, targeting the
   `templates/` copy, following `tests/handoff/cycle4/vision-gate.test.mjs`. Copy the **whole**
   runtime dir into fixtures — WORKLOG 2.1.2 records that copying one `.mjs` without its siblings
   makes hooks fail open, which looks exactly like passing.
5. **`tests/handoff/**` is excluded from vitest** (`vitest.config.js`). Run those with `node`, not
   `yarn test`.
6. **Quality bar unchanged.** TDD RED→GREEN with real pasted `RED_OUTPUT`; reviewer model ≠ executor
   model; reviewer runs verification itself; ≥2 edge cases of different kinds. Any design that
   weakens one of these is redesigned, not shipped.
7. **Performance claims must be commands.** Every latency/throughput acceptance criterion is backed
   by a before/after measurement a reviewer can re-run — never a vibe.
8. **Node ≥ 20** (repo runs v20.18.1). Package manager is **yarn**. No new runtime dependencies.
9. **No new user-facing commands.** All of this is internal orchestration; the human surface stays
   `ukit install` + natural language.

---

## Planner Report

PLANNER_MODEL: claude-opus-5
PLAN_REVIEW: Issues Found — 2 rounds run (loop cap reached), remaining findings applied
             without re-review by claude-opus-5. Round 1: 9 findings, all applied and
             independently verified landed in Round 2. Round 2: 1 blocking + 3 non-blocking,
             all applied unreviewed — see `### Round 2 — findings applied without re-review`.
             Reviewer model differed from executor in both rounds.
POST_REVIEW:  Reconciliation pass 2026-08-18, after both review rounds closed. WS5/E5 was
             applied directly on `main` at the human's request (874/874 green) and the
             "real window is 200k" premise behind §3 D8 was retracted — their models are
             mostly 256k. §2 WS5 row + collision table, §3 D8, §4 test plan, §6 A17/A18,
             the self-audit, and TASK-005 in full were rewritten to match. TASK-005 went
             from 5 edits / 19 cases to 4 edits / 17 cases; cases 12–17 are regression
             guards with no RED state. Both of TASK-005's config gates were executed
             against the live repo and pass. This pass was not itself re-reviewed.

## Planner Self-Audit

Checklist: 12/12 pass (re-run in full after the Round-1 revision pass)

Fixed during the revision pass (2026-08-17, after Round 1):
- **Detection widened to `tool_input.path`** and Read/Grep/Glob rows added to TASK-001 (§3 D2,
  cases 4b–4e). Empirically re-verified in a `mktemp -d` sandbox against the real
  `templates/.claude/hooks/skill-router.sh`: a `Grep` with `path` under `.worktrees/` and a `Read`
  with `file_path` under `.worktrees/` both still write `.claude/ukit/skill-router-state.json`
  today — a genuine RED, not an assumed one.
- **TASK-001 case 8 (jq-scrub) deleted as vacuous** and replaced with 8a/8b/8c: truncated JSON,
  `"file_path": null`, absent `tool_input`. Each was run against the real hook and confirmed to
  exit 0 **and** still write the state file, so the new rows exercise the parser and would fail
  against a guard that swallows malformed input into a skip. Checklist item 12 (could this pass
  against an empty implementation?) applied to every rewritten row in TASK-001/002/003/005.
- **TASK-004's benchmark moved out of Verification Commands** into an executor-only, run-exactly-once
  Measurement Run, with verification re-parsing the committed artifact. The artifact also moved from
  `.cache/bench/` (gitignored — TASK-005 would never have seen it) to the tracked
  `docs/AI_HANDOFF/bench/parallel-agents-c7.json`.
- **Measurement conditions made a hard precondition**: wave-1 boundary only, `uptime` 1-min load
  < 2.0, no live `vitest`, recorded `measurementConditions`, and a verification assertion that
  rejects `loadAvgStart[0] >= 2.0` as invalid.
- **TASK-003 case 3 given a real RED**: the exact current sentence at `code-reviewer.md:33` and its
  exact replacement are now quoted in the task, so no marker string is invented.
- **TASK-002**: `tests/manifest/settingsHookCoverage.test.js` added to Target Files; the `.claude/`
  provisioning row now mandates mode-755 preservation (`vision-gate.test.mjs:310-318` asserts it) and
  case 8 uses an `fs.mkdtempSync`-derived worktree path.
- **TASK-005 cases 3/5 anchored** to `/^\s*yarn test\s*$/m` inside the wave-boundary slice of **both**
  commands, closing the `yarn test:release-core` substring hole and the fullstack gap.
- **Prose/config contradiction turned into a test** (case 11) so `maxParallelAgents` prose cannot
  drift from the configured value.
- **WS5/E5 added** (hard cap 160000 → 220000) with §3 D8's evidence chain, and with cases 15/16
  written so the false "(200k)" claim cannot be resolved by deletion.

Fixed during the original audit:
- **Wave-1 file collision removed.** First draft had WS2 and WS3 both editing
  `handoff-implement.md`/`handoff-fullstack.md` and WS3+WS4 both editing `config.json`. Rewrote the
  split so all three contended files have a single owner, TASK-005, in wave 2. Wave 1 now has zero
  path overlap (verified path-by-path).
- **`protect-files.sh` removed from the skip list.** The brief proposed skipping it; safety analysis
  found that WS2 symlinks `node_modules` into worktrees, so `protect-files.sh` is load-bearing
  exactly there. Deviation recorded with rationale in §3 D1 rather than silently followed.
- **Mirror verification for `config.json` changed from `diff` to a semantic check** after measuring
  that the two configs already diverge (§3 D7). A `diff`-based criterion would have failed on
  arrival and cost the executor a round.
- **WS3 de-scoped from "new resolver engine" to policy + mandatory non-empty floor** after measuring
  that `tests-map.json` has 0 entries for `.claude`/hook files (F4). Without the floor, WS3 would
  have silently shrunk coverage — the one thing answer #2 forbids.
- **WS4 reframed** from "benchmark parallel agents" (not reproducibly measurable) to "benchmark the
  machine-contention component, N concurrent vitest runs on 14 cores" (§3 D5), so the resulting
  number is auditable.
- **Verification commands corrected** to `node …` for `tests/handoff/**` after finding
  `vitest.config.js` excludes that directory (F5). The natural-looking `yarn test tests/handoff/...`
  would have silently matched zero tests and reported success.
- **RED precondition verified empirically** rather than assumed (F6), so TASK-001's TDD cycle is
  known to have a real red state.
- **D6 resolved as an explicit non-change** after reading the actual reviewer text, instead of
  "fixing" a trap that does not exist.

Known gaps (deliberate, with reasons):
- **`tests-map.json` still has zero coverage of `.claude/**` and hook files.** Extending the indexer
  to map shell hooks to tests is a real piece of work and would double this cycle's size. WS3 works
  around it with a documented path convention plus a hard non-empty floor, which is correct but
  manual. If handoff tasks keep concentrating on hooks, closing this gap is the obvious next cycle.
- **The pre-existing `config.json` ↔ template divergence is not repaired** (missing
  `hardCapGraceCalls`, key ordering, formatting). It predates this cycle, is unrelated to latency,
  and repairing it inside a speed cycle would mix concerns and enlarge the diff a reviewer must
  audit. Logged here so it is not lost; recommended as a small standalone follow-up.
- **The end-to-end "a cycle is now faster" claim is not directly measured.** The components are
  measured (hook ms, suite seconds, concurrency slowdown), but total cycle wall-clock depends on LLM
  inference time, which is not reproducible. A1–A16 therefore verify the mechanisms, and the human
  will observe the aggregate on the next real cycle.
- **WS1's saving is not yet quantified end-to-end in a live run.** TASK-001 proves the hooks skip;
  the ~100ms × every-tool-call × every-subagent aggregate is arithmetic from the measured per-hook
  cost, not a live A/B of a full cycle.
- ~~**E5 raises the hard cap above this machine's real context window, so the gate becomes inert.**~~
  **Retracted 2026-08-18.** This rested on a 200k window; the human's models are mostly 256k, where
  220000 sits below the ceiling and the gate fires normally. The residual risk is narrower: a
  contributor who *is* on a 200k model inherits an inert cap unless they lower `hardCapTokens`, which
  is why the shipped `_help` and source comments say so explicitly. See §3 D8.
- **The compact chain is now internally consistent, but only because the fallbacks moved too.** The
  config-missing fallbacks in `compact-threshold.mjs:449` and `context-window-guard.sh:78` were
  raised to `220_000` alongside the config, so a config-less run behaves like a configured one.
  `tests/hooks/contextWindowGuard.test.js:119-124` was rebased onto that default rather than
  loosened. Residual risk: TASK-005's E4 rewrites both config files, so a careless edit there could
  desync the pair again — cases 12–17 exist for exactly that.
- **This plan ships without a third review round.** The loop cap of 2 was reached; Round 2's four
  findings were applied directly and the applied-fix section below was not independently re-reviewed.
  The blocking one (`compact.autoCompactWindow` does not exist) was re-verified against the repo
  before rewriting — `grep -n autoCompactWindow` on both configs returns nothing, and
  `templates/.claude/settings.json:14` carried `"CLAUDE_CODE_AUTO_COMPACT_WINDOW": "150000"` at the
  time, `"180000"` since — so the
  corrected invariant is checked, not asserted. The other three were ordering/wording repairs whose
  correctness is visible in the task files themselves.
- **TASK-004's number measures a workload TASK-003 abolishes.** Recorded in both task files as a
  caveat, with an explicit instruction not to lower `maxParallelAgents` on that evidence alone.

---

## Plan Review Log

### Round 1 — 2026-08-17 · claude-opus-5

Status: Issues Found

COMPLETENESS:
  - WS1 under-delivers its own headline. `skill-router.sh` is wired to the `Read|Grep|Glob`
    matcher (verified in `.claude/settings.json`), but the detection rule in PLAN §3 D2 and
    TASK-001 §"Detection rule" extracts only `tool_input.file_path` (Edit/Write) and
    `tool_input.command` (Bash). `Grep`/`Glob` payloads carry `path`/`pattern`, neither of which
    is read, so the 100ms router keeps firing on every Grep/Glob a subagent issues inside a
    worktree — the highest-frequency tools in an exploration-heavy executor run. No TASK-001 test
    row covers Read/Grep/Glob at all (cases 1–11 are Edit/Write/Bash only). Fix: add
    `tool_input.path` to the candidate extraction and add one Grep-in-worktree skip row plus one
    Grep-outside-worktree control row.
  - TASK-004's real measurement runs in wave 1, concurrently with three other agents that are
    themselves running vitest (TASK-001 `yarn test tests/hooks/...`, TASK-002
    `yarn test tests/manifest/...`, TASK-003's node script). The benchmark's whole premise is
    machine contention on 14 CPUs; measuring it while 3 sibling agents load the same box yields
    noise, and decision #3 exists precisely to avoid a number that is not real. Fix: run the
    real measurement at the wave-1 boundary (after siblings finish, before TASK-005), or require
    the executor to record load average at start/end and re-run if other handoff agents are live.
  - TASK-002 edits `tests/manifest/settingsHookCoverage.test.js` (§Test Files, case 9) but that
    path is absent from its §Target Files. The wave collision analysis in PLAN §2 is performed
    against Target Files, so an edited-but-unlisted file is exactly the hole the constraint is
    meant to close. It happens to be safe this wave (no other wave-1 task touches it) — list it
    anyway.
  - TASK-005 E4 changes `handoff.maxParallelAgents`, but nothing updates the two places that
    hardcode the old value in prose: the `_help.maxParallelAgents` string in both config files
    (`.ukit/storage/config.json:508`, `templates/ukit/storage/config.json:497` — "mặc định 10,
    tăng từ 3") and `templates/.claude/commands/ukit/handoff-fullstack.md:237`
    ("at most `handoff.maxParallelAgents` — default 10"). If the measurement lands on anything
    but 10, the shipped docs contradict the shipped config. Add a test row asserting no command
    or `_help` text states a default that differs from the configured value.

CONSISTENCY:
  - TASK-004 §Verification Commands line 81 is the real 19-run benchmark
    (1+3+5+10 × `yarn test:release-core`, several minutes). `handoff.reviewer.rerunVerificationCommands`
    is `true` (verified at `.ukit/storage/config.json:225`) and `autonomy.autoFixRounds` is `2`,
    so the reviewer re-runs that benchmark in full, up to three times. TASK-004's own note
    ("That cost is paid **once, here**") is therefore factually wrong, and a latency-reduction
    cycle would ship its single largest verification amplification. Worse, the reviewer's re-run
    produces different numbers than the ones TASK-005 wrote into config, which reads as a
    mismatch. Fix: move line 81 into an executor-only "Measurement Run (do not re-run)" section;
    leave the reviewer the fast stub test plus the schema/`recommended` assertion on the pasted table.
  - TASK-005 cases 3 and 5 (wave-boundary full suite, red suite never checkpointed) assert only
    against `handoff-implement.md`, while E-list §"The three edits" also requires the same change
    in `handoff-fullstack.md` (its wave boundary is at
    `templates/.claude/commands/ukit/handoff-fullstack.md:327-334`). Cases 1, 2, 8, 9, 10 all
    check both files; 3 and 5 must too, or the fullstack path can ship without the wave-boundary
    full suite and no test notices.
  - TASK-004 measures N concurrent `yarn test:release-core` runs — the exact per-task workload
    that WS3 (TASK-003) removes. The number that drives `maxParallelAgents` is thus derived from
    a workload this cycle abolishes, and it is measured before WS3 lands. Not a reason to change
    decision #3; it is a reason for TASK-005 to state the caveat and to not lower
    `maxParallelAgents` on this evidence alone, given the config's existing rationale for the cap
    is orchestrator context window, not CPU.

CLARITY:
  - TASK-001 case 8 ("guard exits 0 when jq is unavailable", run with `PATH` scrubbed of `jq`)
    does not test what it claims. Neither `templates/.claude/hooks/skill-router.sh` nor
    `stale-spec-guard.sh` invokes `jq` (both shell out to `node`; verified by reading both files),
    and the guard as specified can be implemented as a pure-bash pattern match. Scrubbing `jq`
    then exercises no failure path, so the case passes vacuously against an implementation with
    no fail-open handling at all — the one PLAN §7.3 constraint that must not be hollow. Fix:
    assert fail-open with inputs that make the guard's own parser fail regardless of
    implementation (truncated JSON, `"file_path": null`, `tool_input` absent) and require exit 0
    plus the hook still reaching its normal path.
  - TASK-003 case 3 has no well-defined RED state. It asserts `code-reviewer.md` "no longer
    instructs a blanket wider-suite run as the default", but the current text is already
    conditional and already task-targeted: line 31 "run the tests yourself: `<task Verification
    Commands>`" and line 33 "Run the wider test suite **if shared code was touched**". There is
    no blanket instruction to remove, yet TASK-003 lists case 3 among "RED today". An executor
    will either invent a marker string or write a vacuous assertion. Fix: name the exact source
    string and the exact replacement, or drop case 3 and keep case 6 as the guard.
  - TASK-005 cases 3 and 5 match on the literal `yarn test`, which is a substring of
    `yarn test:release-core` and of `yarn test tests/...`. Confirmed `handoff-implement.md`
    contains zero occurrences today, so the RED claim holds — but the assertion as written is
    satisfiable by a narrow command. Fix: anchor it (e.g. `/^\s*yarn test\s*$/m` within the
    Step 3d slice).
  - TASK-002 case 8 requires `tests/handoff/cycle4/vision-gate.test.mjs` to pass in a provisioned
    worktree; that test (test 20, `:310-318`) asserts byte-identity **and** mode `755` on the live
    hook. The provisioner spec's `.claude/` "copy" row says nothing about preserving exec bits.
    State the mode-preservation requirement explicitly. Also give the throwaway worktree in case 8
    a unique (mkdtemp-derived) name so two concurrent runs cannot collide on a fixed path.

SCOPE:
  - none. Four workstreams, one subsystem, five tasks; all three human decisions are honored
    (scope = all four sources; per-task selection with a wave-boundary full suite and a mandatory
    non-empty floor; agent count measured, not guessed). Wave-1 collision claim independently
    re-verified path-by-path across the five task files: TASK-001 hooks, TASK-002 new
    script + manifest (+`tests/manifest/settingsHookCoverage.test.js`, see COMPLETENESS),
    TASK-003 RULES/agents, TASK-004 `scripts/bench/` — zero overlap, and all three contended files
    are owned solely by TASK-005 in wave 2. The two deliberate deviations (protect-files.sh kept
    active; `config.json` mirror checked semantically) are correct and correctly justified.

YAGNI:
  - none blocking. The bench harness's extra fields (`perRunCost`, `failures`,
    `concurrencyHighWaterMark`, auto-`recommended`) are each consumed by a named test row or by
    TASK-005, so they are not speculative. WS3 staying policy-only rather than a new resolver is
    the right call.

NOTES: Plan is well-evidenced and its factual claims check out — mirror parity, matcher wiring,
manifest shape, `yaml` availability, and every cited line reference were re-verified against the
repo and all hold. The blocking-quality items are the Grep/Glob gap in WS1, the reviewer re-running
TASK-004's multi-minute benchmark, the benchmark being measured under sibling-agent load, and
TASK-001 case 8 being vacuous; all four are localized edits to task files, not a replan.

### Round 1 — planner response · 2026-08-17 · claude-opus-5

All 9 findings accepted; none disputed. Nothing was replanned — every fix is a localized edit, as the
review predicted. Resolution, in the review's own order:

| # | Finding | Resolution | Where |
|---|---|---|---|
| C1 | WS1 misses `Read`/`Grep`/`Glob` | Detection now reads `file_path`, `path`, `command` (3-field table); `pattern` deliberately excluded so a main-tree Grep *for* `.worktrees/` still routes. Cases 4b (Read), 4c (Grep `path`), 4d (Glob), 4e (Grep control in `src`) added. RED re-verified empirically. | §3 D2; TASK-001 |
| C2 | Benchmark measured under sibling load | Measurement moved to the wave-1 boundary with a hard precondition (`uptime` < 2.0, no live `vitest`, retry 3× at 2-min spacing), `measurementConditions` recorded, and verification rejects `loadAvgStart[0] >= 2.0`. | TASK-004 |
| C3 | TASK-002 Target Files omit the manifest test | Listed, with rationale. | TASK-002 |
| C4 | Nothing updates the `maxParallelAgents` prose | E4 extended to `.ukit:508`, `templates:497`, `handoff-fullstack.md:237`; new case 11 asserts no prose states a default differing from the config. | TASK-005 |
| N1 | Reviewer re-runs the 19-run benchmark | Benchmark left Verification Commands entirely → executor-only "run EXACTLY ONCE" section; verification parses the tracked artifact. Artifact also moved out of gitignored `.cache/`. | TASK-004; §5 |
| N2 | TASK-005 cases 3/5 ignore `handoff-fullstack.md` | Both cases now slice the wave-boundary section of **both** commands. | TASK-005 |
| N3 | Benchmark measures a workload WS3 abolishes | Caveat written into both TASK-004 and TASK-005, with "do not lower `maxParallelAgents` on this evidence alone". | TASK-004, TASK-005 |
| L1 | TASK-001 case 8 vacuous (no `jq` in either hook) | Deleted; replaced by 8a/8b/8c (truncated JSON, `file_path: null`, absent `tool_input`), each asserting exit 0 **and** the hook reaching its normal path. Verified against the real hook. | TASK-001 |
| L2 | TASK-003 case 3 has no RED | Exact source sentence (`code-reviewer.md:33`) and exact replacement now quoted; case 3 matches those literals. | TASK-003 |
| L3 | TASK-005 `yarn test` substring | Anchored to `/^\s*yarn test\s*$/m` within the wave-boundary slice. | TASK-005 |
| L4 | TASK-002 case 8: exec bit + fixed path | Mode-755 preservation now explicit (with the `vision-gate.test.mjs:310-318` citation) plus new case 8b; worktree path is `fs.mkdtempSync`-derived and cleaned in `finally`. | TASK-002 |

New since Round 1, not a review finding: **WS5/E5** — a human request to raise
`compact.hardCapTokens` to 220000, folded into TASK-005 (sole owner of both configs at wave 2) rather
than a TASK-006 that would collide. The context-window investigation it required is §3 D8; the
uncomfortable part of that finding — that a 220000 cap cannot fire on a 200k window — is recorded in
Known Gaps rather than smoothed over.

Wave-1 collision freedom re-verified path-by-path after all edits: TASK-001 `templates/.claude/hooks/*`
+ `tests/handoff/cycle7/worktree-hook-bypass.test.mjs`; TASK-002 `.claude/ukit/index/provision-worktree.mjs`
+ `manifests/platform.full.yaml` + `tests/manifest/settingsHookCoverage.test.js`; TASK-003 `RULES.md`
+ two agent files; TASK-004 `scripts/bench/` + `docs/AI_HANDOFF/bench/`. Zero shared entries. Both
`config.json` files, both command files, and `docs/AI_HANDOFF/bench/parallel-agents-c7.json`-as-input
remain TASK-005-only. The one file touched by two tasks — `RULES.md` (TASK-003 and TASK-005 E5) — is
split across waves with a real dependency, not a same-wave collision.

### Round 2 — 2026-08-17 · claude-opus-5

Status: Issues Found

Scope: (a) verification that the 9 Round-1 findings actually landed and actually work, (b) first
review of WS5/E5 (`compact.hardCapTokens` 160000 → 220000, §3 D8, TASK-005 cases 12–16). Nothing
Round 1 approved and the planner did not touch was re-litigated.

COMPLETENESS:
  - `docs/AI_HANDOFF/tasks/TASK-003.md:101-105` and `docs/AI_HANDOFF/tasks/TASK-005.md:170-176`
    run the `.mjs` test BEFORE the `mkdir -p` / `cp` that materializes the `.claude/**` mirror.
    `.claude/` is gitignored except `.claude/commands/ukit/handoff-fullstack.md`, so in the fresh
    worktree WS3/WS5 execute in, `.claude/agents/code-reviewer.md` and
    `.claude/commands/ukit/handoff-implement.md` do not exist on the first run. TASK-003 cases 3/8
    and TASK-005 case 9 (mirror-parity assertions) therefore die with ENOENT before asserting
    anything, and the executor will read that as a broken test rather than a missing mirror. Fix:
    move the `mkdir`/`cp` lines above the test invocation in both task files (verification order
    only — no assertion changes).

CONSISTENCY:
  - **BLOCKING** — `docs/AI_HANDOFF/tasks/TASK-005.md:144` (case 17) and the verification gate at
    `docs/AI_HANDOFF/tasks/TASK-005.md:180`
    (`if(!(b.compact.autoCompactWindow<b.compact.hardCapTokens))throw …`) read
    `compact.autoCompactWindow` from `templates/ukit/storage/config.json`. **That key does not
    exist** in either config file — the `compact` object holds only `enabled`, `tokenThreshold`,
    `hardCapTokens`, `hardCapBlock`, `contextRotDetection`, `askBeforeDrop`, `codexContext`,
    `agentContext`. `undefined < 220000` is `false`, so the guard throws on every run: TASK-005's
    Verification Commands can never pass, even with a byte-perfect implementation, and case 17 is
    RED today rather than the claimed "GREEN today". The real 150000 lives at
    `templates/.claude/settings.json` → `env.CLAUDE_CODE_AUTO_COMPACT_WINDOW`, which is exactly how
    the cited `tests/core/autoCompactWindow.test.js:26-29` reads it. Fix: compare
    `Number(JSON.parse(readFileSync('templates/.claude/settings.json')).env.CLAUDE_CODE_AUTO_COMPACT_WINDOW)`
    against `config.compact.hardCapTokens`. `PLAN.md:299-300` and the §4 regression row repeat the
    same wrong location and need the same correction. The invariant's substance (150000 < 220000)
    does hold; only the stated source is wrong.
  - E5's "no doc still asserts the old cap" sweep (TASK-005 case 13, A18) covers 4 sources only —
    two `_help.compact.hardCapTokens` strings and two `RULES.md:82-84`. Two shipped source files
    keep asserting the claim E5 makes false: `templates/.claude/hooks/context-hardcap-gate.sh:2-3`
    ("compact.hardCapTokens, default 160000 — must stay below the model's real context window") and
    `templates/.claude/ukit/runtime/compact-threshold.mjs:444-449` ("Must stay BELOW the model's
    real context window or the cap is unreachable … the gate could never fire on a standard model —
    it was dead code"). After E5 the shipped default is 220000 on a 200k window, i.e. precisely the
    dead-code state that comment warns against. A18's "No documentation still asserts the old cap"
    is therefore not achieved. Fix: add both comment locations to E5's Target Files and extend case
    13 to cover them. This does not endanger case 14 — that case only requires the literal
    `160_000` fallback value to survive, not the prose around it.

CLARITY:
  - `templates/.claude/commands/ukit/handoff-fullstack.md:327` renders `3d — Wave boundary…` as
    bold text (`**…**`), not a `###`/`##` heading. TASK-005 case 3 tells the executor to "slice to
    the next `##`-level heading", which for that file resolves to `## Phase 4 — Review` at `:375`
    and swallows `### I4` at `:357` — a different span than the equivalent slice in
    `handoff-implement.md` (`### 3d` at `:210` → `## Step 4` at `:235`). Case 5's ordering assertion
    limits the damage, but the slice boundary should be stated per-file (e.g. "up to `### I4`" for
    `handoff-fullstack.md`) so the two mirrors cannot drift.
  - `docs/AI_HANDOFF/tasks/TASK-001.md:145` still describes the produced contract as "`.worktrees/`
    starts a path component of `tool_input.file_path` or `tool_input.command`", omitting
    `tool_input.path` which the C1 fix added to the detection table at `:39-43`. Leftover from the
    pre-C1 text; align the Interfaces line with the table.

SCOPE:
  - none. Wave-1 collision freedom re-verified path-by-path: TASK-001/002/003/004 share zero
    `Target Files` entries. TASK-005 solely owns both `config.json` files and both `handoff-*.md`
    files (TASK-002/003/004 each carry an explicit "Do NOT modify"). The one cross-task file,
    `RULES.md`, is split across waves by a dependency that is **declared, not merely asserted** —
    `docs/AI_HANDOFF/tasks/TASK-005.md:211-215` lists TASK-002, TASK-003 and TASK-004 in the
    `Dependencies` field.

YAGNI:
  - none. E5 stays config + doc only; no new gate, threshold or resolver was introduced.

Round-1 fix verification (all 11 rows of the planner-response table land as claimed):
  - C1 verified **by execution**, not by reading. In an `mktemp -d` sandbox carrying
    `templates/.claude/ukit/{index,runtime,skills}` per §7.4, all 15 probe payloads exit 0 and write
    `.claude/ukit/skill-router-state.json` today: relative + absolute worktree `Edit`, `Bash` with
    `cd .worktrees/…`, and `Read`/`Grep`/`Glob` under `.worktrees/`. The gap is real —
    `templates/.claude/hooks/skill-router.sh:2266-2273` reads `tool_input.command` and
    `tool_input.file_path` only, never `tool_input.path`. Cases 4b/4c/4d are genuinely RED today.
  - L1 verified by the same run: cases 4e/6/7 (control paths) and 8a/8b/8c (fail-open on empty
    stdin, truncated JSON, `file_path: null` / absent `tool_input`) are GREEN today and each one
    flips to FAIL under a guard that over-matches or converts a fail-open into a skip. Applying the
    "could this pass against an empty implementation?" test case-by-case: none of the 17 TASK-001
    cases, nor TASK-003 cases 3–8, nor TASK-005 cases 12–17, is vacuous. Independently confirmed
    RED/GREEN today: TASK-001 case 10 (`stale-spec-guard.sh` has no worktree guard — 13 lines, no
    jq), case 11 and case 9 (`protect-files.sh` exits 2 with `BLOCKED:`), TASK-003 case 3 (the
    replacement sentence occurs 0 times; the old sentence occurs exactly once at
    `templates/.claude/agents/code-reviewer.md:33`), and TASK-005 case 14 (`160_000` present at
    `compact-threshold.mjs:449` and `context-window-guard.sh:78`, exactly as cited).
  - C2/C3/C4, N1/N2/N3, L2/L3/L4 all present and effective. L4's mode-755 requirement is justified:
    `tests/handoff/cycle4/vision-gate.test.mjs:310-320` asserts byte-identity **and** `755` on both
    copies. TASK-002's manifest item matches the shape at `manifests/platform.full.yaml:1241-1244`.

D8 / WS5 independent checks:
  - The "gate becomes inert" conclusion is sound and honestly recorded in Known Gaps:
    `~/.claude/settings.json` sets `CLAUDE_CODE_DISABLE_1M_CONTEXT: "1"`, no `ANTHROPIC_BASE_URL` is
    set in the environment or in project/template settings, and `context-hardcap-gate.sh` blocks
    only at `estimatedTotalTokens >= hardCapTokens`. At 220000 on a 200k window the hard cap can
    never fire; `CLAUDE_CODE_AUTO_COMPACT_WINDOW=150000` (`.claude/settings.json:14`) remains the
    only live backstop. §3 D8 and Known Gaps say this outright — no rewording needed.
  - The `_help` / `RULES.md` rewrites are **not** satisfiable by deleting a sentence: case 15
    requires the `(200k)` claim gone, case 16 requires both `_help` strings to positively contain
    `220000` AND `CLAUDE_CODE_AUTO_COMPACT_WINDOW`. Good pairing.
  - No hidden regression from the raise: `tests/hooks/contextHardcapGate.test.js:36` and
    `tests/hooks/contextWindowGuard.test.js:22-25` build their own fixture configs,
    `tests/core/runtimeConfigCompactDefault.test.js` asserts `tokenThreshold` only, and `src/`
    contains no `hardCapTokens` default. `tests/core/autoCompactWindow.test.js` is the only suite
    reading the real config, and it stays green at 220000.

Quality bar: intact. §7.6 unchanged; every task still demands pasted `RED_OUTPUT`; reviewer model ≠
executor model, the reviewer's own fresh run, and "failed re-run ⇒ CRITICAL" are all explicitly
fenced by TASK-003 case 6; every task carries ≥2 edge cases of different kinds; the mirror rule holds
across all five tasks.

NOTES: One blocking defect — TASK-005's `compact.autoCompactWindow` reference points at a key that
does not exist, which hard-fails its own verification command; fix the reference (and the two echoes
in PLAN §3 D8 / §4) plus the two uncovered source comments, and WS5 is otherwise sound. The other
three findings are ordering/wording repairs inside task files.

### Round 2 — findings applied without re-review · 2026-08-18 · claude-opus-5

The review loop cap of 2 is reached, so there is **no Round 3**. All four findings were applied
directly; nothing was disputed and nothing Round 2 approved was re-opened. This section is the
audit trail that would otherwise have been a Round-3 verification.

**1. BLOCKING — `compact.autoCompactWindow` does not exist.** Re-verified before rewriting:
`grep -n "autoCompactWindow" .ukit/storage/config.json templates/ukit/storage/config.json` returns
nothing; `templates/.claude/settings.json:14` and `.claude/settings.json:14` both carry
`"CLAUDE_CODE_AUTO_COMPACT_WINDOW": "150000"`. Every reader of the invariant now sources it from
settings, exactly as `tests/core/autoCompactWindow.test.js:27` does:
- `TASK-005.md` case 17 rewritten (now states the full `compact` key list so the mistake cannot
  recur) — and its status corrected from a false "GREEN today" to *GREEN today only when read from
  the right source; RED and unfixable against the wrong one*.
- `TASK-005.md` Verification step 4 rewritten to read `settings.json`, with an explicit
  `Number.isFinite` guard so a missing env var fails with a named error instead of a silent `false`.
- `PLAN.md` §3 D8 gained a "Where the auto-compact window actually lives" paragraph; the §4
  regression row now names the settings source and the absence of the config key.
Substance unchanged and re-checked: 150000 < 160000 today, 150000 < 220000 after E5.

**2. E5 doc sweep incomplete (A18 unmet).** Both cited locations verified directly:
`templates/.claude/hooks/context-hardcap-gate.sh:3` ("default 160000 — must stay below the model's
real context window") and `templates/.claude/ukit/runtime/compact-threshold.mjs:443-448` ("Must stay
BELOW the model's real context window … it was dead code in exactly the situation it existed to
prevent"). Also verified, and acted on: **both `.claude/` copies carry the identical text and are
byte-identical today** (`diff -q` returns 0 for both), so the mirror rule applies and both copies are
now Target Files. Additionally verified that `context-hardcap-gate.sh` has **no numeric fallback in
code** (its only `hardCapTokens` references are `:107`, `:138`, `:152`, all reading
`thresholds.hardCapTokens`), so correcting its `160000` prose cannot break behaviour. Changes: four
new Target Files in TASK-005, a new E5 sub-section, new cases 18 (sweep) and 18b (mirror parity), a
new verification step 5, A18 rewritten to name all six locations, and §2's WS5 row updated.
Case 14 was **tightened rather than left alone**, because adding prose to those files could otherwise
have kept it green by accident: it now asserts the literal expressions
`finiteNumber(config?.compact?.hardCapTokens, 160_000)` and `return 160_000;`, not a bare `160_000`
substring. Verified both expressions are present in HEAD exactly as written.

**3. Test-before-mirror ordering.** `TASK-003.md` and `TASK-005.md` Verification Commands reordered
into numbered stages — `mkdir`/`cp` first, `diff` second, tests third — with a one-line explanation
of why the order is load-bearing (`.claude/` is gitignored, so the mirrors do not exist on a fresh
worktree's first run). No assertion was changed. TASK-005's acceptance line updated from "all three
`diff` commands" to "all five … and they run **after** the `cp` refresh".

**4. Ambiguous slice boundary.** Confirmed by line: `handoff-implement.md:210` is `### 3d — …` and
closes at `## Step 4 — Finalize: verify cleanup` (`:235`), while `handoff-fullstack.md:327` is
`**3d — …**` (bold, not a heading) and closes at `### I4 — Consolidate + update INDEX` (`:357`).
TASK-005 case 3 now carries a per-file slice-anchor table of literal start/end strings, and requires
each anchor to be found **exactly once** or the test fails — so an over-slice cannot silently pass.

Also fixed while here (Round 2 CLARITY, second item): `TASK-001.md` §Interfaces described the
produced contract with only two input fields; it now lists all three (`file_path`, `path`, `command`)
and the deliberate `pattern` exclusion, matching the detection table at `:39-43`.

**"Could this pass against an empty implementation?" re-run on every touched row.** Case 17: no —
against an unchanged repo it passes only because 150000 < 160000, and it is the *pairing* with case
12 (`hardCapTokens === 220000`) that makes the invariant meaningful; on its own it is a guard, which
is what a regression row is for. Case 18: no — both forbidden strings exist in HEAD and the
`220000` requirement blocks a delete-only fix. Case 18b: no — it fails the moment one copy is edited
without the other, which is this repo's most-repeated bug class. Case 14: strengthened precisely
because its previous form *could* have passed vacuously. Cases 3/5: the anchors are now asserted
present, so a missing section fails loudly instead of slicing to EOF.

Residual risk, stated plainly: the fixes above were not independently re-reviewed. The highest
remaining uncertainty is not in these four repairs but in D8's standing conclusion — a 220000 cap on
a 200k window is inert, and this cycle documents that rather than resolving it.
