# TASK-004 — omp hook bridge + omp-aware UNIC gateway detection

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 (Component A, Component C), §3 D1, D2, D3, D7, D11, D15

## Goal

Make UKit's 18 existing `.claude/hooks/*.sh` gates execute under omp by bridging omp's event/tool
model onto the Claude Code hook contract, make **auto-compact reach parity** by carrying the
compaction lane (`session.compacting`, `session_start`) as first-class events, and make the UNIC
vision-lane gateway probe work when the runtime is omp instead of Claude Code.

> Count check: `ls -1 templates/.claude/hooks/` returns **18 `.sh` scripts** plus one
> `session-start.md` prompt file (19 entries). The bridge reproduces the 18 executable scripts.
> Earlier drafts said "20"; that number is wrong wherever it still appears.

## Target Files

- `templates/.omp/hooks/pre/ukit-bridge.js` **(new)** — the bridge. omp discovers hooks in
  `<configDir>/hooks/pre/` and `<configDir>/hooks/post/` and executes JS/TS factory modules of the
  form `export default function hook(pi) { pi.on(event, handler) }`. Available API: `pi.on`,
  `pi.exec`, `pi.registerCommand`, `pi.sendMessage`, `pi.appendEntry`, `pi.logger`.
- `templates/.claude/ukit/index/unic-gateway.mjs` — add omp-native probes to the existing probe chain
  in `detectUnicGateway()` (currently: `process.env.ANTHROPIC_BASE_URL` → `'env'`; project
  `.claude/settings.json` `env.ANTHROPIC_BASE_URL` → `'claude-settings'`; home ditto). Additive only.
- `.claude/ukit/index/unic-gateway.mjs` — **the same edit, byte-identical.**
  `tests/handoff/cycle4/unic-gateway.test.mjs` has a `mirror parity: the two copies are byte-identical`
  case that fails otherwise.
- `tests/handoff/cycle4/unic-gateway.test.mjs` — add the omp probe cases (cases 6–8 below) to the
  existing plain-node spec. Keep every existing case intact.

### Bridge — required behaviour

**1. Event mapping** (must match `templates/.claude/settings.json` exactly, same scripts, same order):

| omp event | Claude Code event | scripts |
|---|---|---|
| `tool_call` (pre) | `PreToolUse` | matcher-dependent, see below |
| `tool_result` (post) | `PostToolUse` | `Edit\|Write` → `post-edit-verify.sh`; `Bash` → `compress-output.sh` |
| `turn_start` | `UserPromptSubmit` | `skill-router.sh`, `vision-router.sh`, `context-window-guard.sh` |
| `session.compacting` | `PreCompact` | `reinject-context.sh` |
| `session_start` | `SessionStart` | `auto-prune-bash.sh`, `reset-compact-pressure.sh`, `handoff-resume.sh` |

`PreToolUse` matchers: `Read|Grep|Glob` → `skill-router.sh`. `Edit|Write` → `protect-files.sh`,
`stale-spec-guard.sh`, `pre-edit-backup.sh`, `skill-router.sh`, `handoff-model-guard.sh`,
`vision-gate.sh`, `context-hardcap-gate.sh`. `Bash` → `verification-guard.sh`,
`auto-allow-bash.sh`, `skill-router.sh`, `block-dangerous.sh`, `handoff-model-guard.sh`,
`context-hardcap-gate.sh`.

**1b. The compaction lane is NOT optional** (PLAN.md §3 D11). The last two rows of the table above
are the whole of auto-compact parity on omp, and a bridge that implements only `tool_call` /
`tool_result` / `turn_start` will pass a naive review while silently dropping them. What each one
costs if it does not fire:

| script | event | failure if missing |
|---|---|---|
| `reinject-context.sh` | `session.compacting` | the post-compact window loses routed context/memory/status; the model re-reads docs to rebuild them, so the compact saves nothing |
| `auto-prune-bash.sh` | `session_start` | pruned bash transcript noise returns and re-inflates the fresh window |
| `reset-compact-pressure.sh` | `session_start` | `compact-pressure.json` keeps the pre-compact estimate, so the next turn re-triggers pressure on an already-clean window — a compact loop |
| `handoff-resume.sh` | `session_start` | **highest-value failure** — a compacted mid-cycle handoff run loses its `docs/AI_HANDOFF/RUN.md` cursor and either restarts the cycle or stalls waiting for a human |

Two behavioural requirements follow:

- The bridge must run the `session_start` chain on a **post-compact continuation** as well as on a
  cold start — do not add a "first start only" guard. `handoff-resume.sh` is idempotent (it reads the
  cursor and prints it; it does not advance state), so running it twice is correct and safe either
  way.
  > **`TODO(verify)` — that omp actually *emits* `session_start` on a post-compact continuation is
  > UNPROVEN** (PLAN.md §3 D11). omp is not installed and its docs do not state it. Test case 11
  > feeds a *synthetic* event, so it proves the bridge handles one, not that one arrives. If the
  > premise turns out false, the cursor is still on disk in `RUN.md` (un-surfaced, not lost) and the
  > `session.compacting` → `reinject-context.sh` half is unaffected; the fix is to re-hang the resume
  > off whichever event omp does emit — `session_compact` / `auto_compaction_end` are the candidates
  > — which is a **one-row change** to the mapping table. Resolved by TASK-008's manual smoke test;
  > record the outcome there rather than in this file.
- All six compaction-lane scripts are **advisory class**: a failed resume or a failed prune must never
  prevent the session from starting. This is already reflected in the classification table below.

Where omp's `session.compacting` handler accepts injected `context` / `prompt` / `preserveData`, the
bridge passes `reinject-context.sh`'s stdout through as `context`. `session_before_compact`'s
**cancel** capability is deliberately **not used** this cycle (PLAN.md Known gaps) — cancelling a
compaction is an omp-only capability and §2 scopes this cycle to parity, not omp-only features.

**2. Tool-name mapping** — exported as a pure function so it is directly testable:

| omp tool | synthesised `tool_name` |
|---|---|
| `read` | `Read` |
| `grep` | `Grep` |
| `glob` | `Glob` |
| `edit` | `Edit` |
| `ast_edit` | `Edit` |
| `write` | `Write` |
| `bash` | `Bash` |
| `eval` | `Bash` |

Any unmapped omp tool name → return `null` and run **no** hooks for it (an unknown tool must not be
silently treated as `Bash`).

**3. Invocation contract** — each script is run via `pi.exec()` with:
- the Claude Code hook JSON on **stdin**: `{ hook_event_name, tool_name, tool_input, session_id, cwd }`;
- `CLAUDE_PROJECT_DIR` set to the project root in the child env (every script reads
  `PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"`);
- a bounded timeout.
Document in a header comment which Claude Code payload fields are **synthesised** and which are
**absent** under omp (e.g. `transcript_path`), so a hook's missing-field branch is a known state
rather than a surprise.

**4. Result translation and fail direction** (§3 D3):
- exit `0` → allow.
- exit `2` → `{ block: true, reason: <stderr> }`.
- any other non-zero exit, a timeout, or a throw inside the bridge →
  - **gate class** → `{ block: true, reason: '<script> failed (exit N); failing closed' }`
  - **advisory class** → allow, plus one `pi.logger` warning.
- The first `{ block: true }` short-circuits the remaining scripts for that event.
- Classification table (exported, so it is testable):
  - gate: `protect-files.sh`, `stale-spec-guard.sh`, `handoff-model-guard.sh`, `vision-gate.sh`,
    `context-hardcap-gate.sh`, `block-dangerous.sh`, `verification-guard.sh`
  - advisory: `skill-router.sh`, `auto-allow-bash.sh`, `pre-edit-backup.sh`, `vision-router.sh`,
    `context-window-guard.sh`, `post-edit-verify.sh`, `compress-output.sh`, `reinject-context.sh`,
    `auto-prune-bash.sh`, `reset-compact-pressure.sh`, `handoff-resume.sh`
- `tool_result` handlers return `{ content, details }`, not `{ block }`.

Structure the module so the mapping table, the classification table and the result translator are
**exported pure functions**, with `export default function hook(pi)` wiring them to `pi.on`. The
tests exercise the pure functions plus a fake `pi` — they never launch omp.

### unic-gateway — required behaviour

> **Priority note (raised by the D15 amendment).** This probe is no longer only the vision lane's
> switch — it is the deciding input for whether UKit's UNIC model naming applies on omp at all
> (PLAN.md §3 D15). Treat it as the highest-risk piece of this task after the `ast_edit` mapping.

Add probes that are consulted **in addition to** the existing three, recording a distinct `source`
value (e.g. `'omp-env'`, `'omp-config'`): an omp base-URL environment variable, and `.omp/config.yml`.

> **`TODO(verify)` — the env-var name is NOT verified. Mark it in the code.** omp is not installed on
> this machine and its source/schema is not vendored here, so the omp base-URL variable name
> (`OMP_BASE_URL` is the plausible candidate) is a **guess**. Write the probe with a literal
> `// TODO(verify): omp base-URL env var name unconfirmed — omp not installed at plan time; see
> PLAN.md §3 D7` comment at the definition, exactly as D13 requires for the auto-compact-window key.
> Do not ship a guessed key as though it were confirmed. The same applies to the `.omp/config.yml`
> key path. A maintainer with omp installed resolves both in TASK-008's manual smoke test.
>
> **Degrade if the guess is wrong:** the probe contributes no sources, `unicMode` stays `false`, and
> the vision lane would disable itself — a *silent* failure. What prevents that from mattering is
> that the probe is a **refinement, not the load-bearing mechanism**: TASK-003 ships `@vision:
> unic-vision` as a static value in `config.yml`, so the vision lane still routes to the UNIC model
> with a completely dead probe. Keep it that way — do not make the vision role's resolution depend on
> this probe returning true.

**Scope discipline — read only what changes omp's own outbound endpoint.** Claude Code decides
`unicMode` solely from `ANTHROPIC_BASE_URL` (env var, or `env.ANTHROPIC_BASE_URL` in project/home
`.claude/settings.json`) containing `unicjsc.com`, because that is the one setting that changes
*Claude Code's* endpoint. CLAUDE.md is emphatic that Codex `config.toml`, Kilo `secrets.json` and an
`OPENAI_BASE_URL` env var describe a **different tool's** endpoint and must never decide this
session's routing. The omp probe obeys the identical rule: it may consult only settings that change
**omp's** outbound endpoint, and it must not treat "some tool on this machine points at unicjsc" as
"omp points at unicjsc".

**Fail-safe direction — inconclusive must land on UNIC, but NOT by changing this function's default.**
This is the correction from plan review Round 1 (PLAN.md `## Plan Review Log`), and getting it
backwards breaks three existing regression cases:

- `detectUnicGateway()` keeps its **binary** semantics unchanged — `unicMode = sources.length > 0`,
  default `false`, on every runtime. Flipping that default would make Claude Code, Codex and Kilo
  report UNIC mode whenever no signal is found, which is precisely what the Codex `config.toml` /
  Kilo `secrets.json` / `OPENAI_BASE_URL` false-positive cases exist to prevent. Those cases must
  keep passing untouched.
- The fail-safe lives **one layer up, in static configuration**: TASK-003 writes the four `unic-*`
  names into `templates/.omp/config.yml`'s `modelRoles` as the shipped default, with no probe
  involved. So an inconclusive probe still leaves `@vision` → `unic-vision`, which is the loud
  direction below.

The two failure directions are not symmetric, which is why the *static default* leans UNIC:

| wrong direction | what happens | visibility |
|---|---|---|
| UNIC assumed, gateway actually absent | `unic-vision` does not resolve → omp errors on that role; `vision-gate.sh` keeps blocking edits because no analysis receipt is ever written | **loud** — no bad edit lands |
| non-UNIC assumed, gateway actually present | `@vision` resolves to a vendor model that **cannot read images on this gateway**; the analyst returns a guess, a receipt is written anyway, the gate unblocks, an edit lands based on an image nobody saw | **silent** — wrong edit, no error |

A loud failure beats a silent wrong answer, so the **shipped `modelRoles` values** stay UNIC even
when nothing is detected. Do not "fix" those to vendor names — and equally, do not implement this by
flipping `unic-gateway.mjs`'s boolean.

Constraints, all already enforced by the existing spec and which must keep passing unchanged:

- key-scoped — a different key parked in the same block is never a hit;
- Codex `config.toml` `base_url`, Kilo `secrets.json` and `OPENAI_BASE_URL` must still **never** flip
  `unicMode`;
- never throws, never exits non-zero, tolerates malformed/missing files;
- `visionModel` stays `unic-vision` when `unicMode` is true.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `event table matches settings.json exactly` | for each of the 5 omp events, the bridge's script list deep-equals the ordered script list parsed out of `templates/.claude/settings.json` for the corresponding Claude Code event + matcher | `templates/.claude/settings.json` |
| 2 | unit (happy) | `a passing Edit gate chain allows the tool` | fake `pi` where all 7 `Edit\|Write` scripts exit 0 → handler resolves to a non-blocking result; all 7 were invoked, in declared order | fake `pi.exec` |
| 3 | unit (happy) | `exit 2 blocks and surfaces stderr as reason` | stub `vision-gate.sh` exits 2 with stderr `PENDING IMAGE`; handler returns `{block:true, reason: <contains 'PENDING IMAGE'>}`; the two scripts after it in the chain are **not** invoked | fake `pi.exec` |
| 4 | edge — **aliasing / bypass** | `ast_edit is gated exactly like edit` | `mapToolName('ast_edit') === 'Edit'`; running the `ast_edit` chain with the same stub set as case 3 produces a byte-identical result object to the `edit` chain; `mapToolName('eval') === 'Bash'`; `mapToolName('nonesuch') === null` and runs 0 scripts | fake `pi.exec` |
| 5 | edge — **failure propagation, both directions** | `gate class fails closed, advisory class fails open` | stub `protect-files.sh` exits `1` → `{block:true}` with a reason containing `failing closed`; stub `skill-router.sh` exits `1` → no block and exactly one `pi.logger` warning; a `pi.exec` that **throws** for a gate script → `{block:true}` | fake `pi.exec` |
| 6 | edge — **runtime-specific detection** | `omp base URL on unicjsc flips unicMode` | with only the omp env probe pointing at `unicjsc.com`, `detectUnicGateway()` returns `unicMode: true`, `source: 'omp-env'`, `visionModel: 'unic-vision'` | `UKIT_TEST_HOME`/`UKIT_TEST_ROOT` fixture dirs |
| 7 | edge — **regression, false positive** | `other tools still never flip unicMode` | with Codex `config.toml`, Kilo `secrets.json` and `OPENAI_BASE_URL` all pointing at `unicjsc.com` and no omp/Claude signal, `unicMode` is `false` — every existing case in the spec still passes | existing fixtures |
| 8 | edge — **byte-level mirror** | `unic-gateway mirror parity holds` | the existing `mirror parity: the two copies are byte-identical` case passes after the edit | `.claude/` + `templates/.claude/` |
| 9 | edge — **malformed input** | `a malformed .omp/config.yml never throws` | with `.omp/config.yml` containing invalid YAML, `detectUnicGateway()` returns `unicMode:false`, does not throw, and the CLI exits 0 | fixture dir |
| 10 | unit (happy) | `compaction lane maps both events in settings.json order` | `HOOK_EVENT_MAP['session.compacting']` deep-equals `['reinject-context.sh']` and `HOOK_EVENT_MAP['session_start']` deep-equals `['auto-prune-bash.sh','reset-compact-pressure.sh','handoff-resume.sh']` — compared against the `PreCompact` / `SessionStart` arrays parsed out of `templates/.claude/settings.json`, not against a literal, so a settings change that is not mirrored FAILS | `templates/.claude/settings.json` |
| 11 | edge — **state loss after compaction (REQUIRED)** | `a post-compact session_start still resumes the handoff cycle` | fake `pi` fires `session_start` twice — once with a cold-start payload, once with a post-compact/resume payload; in **both** cases all three `session_start` scripts are invoked in order, `handoff-resume.sh` among them, and the handler's returned `context` contains the `RUN.md` cursor line emitted by the stub. The second invocation returns the **same** cursor as the first (idempotent — no state advance). A bridge that guards `session_start` to "first start only" FAILS this case. **Label this case in the test file as covering the bridge side only:** the payload is *synthetic*, so passing proves the bridge handles a post-compact `session_start` correctly — it does **not** prove omp emits one (unverified premise, PLAN.md §3 D11). Do not cite this green as runtime parity evidence. | fake `pi.exec`, stub `handoff-resume.sh` printing a fixed `Cursor: P2 ...` line |
| 12 | edge — **fail-open on the session lane** | `a failing compaction-lane script never blocks the session or the compact` | stub `handoff-resume.sh` exits `1` → the `session_start` handler still resolves, returns no `block`, and logs exactly one `pi.logger` warning; separately, stub `reinject-context.sh` exits `1` on `session.compacting` → the handler resolves with no `block` and no thrown error, i.e. the compaction still proceeds. Also assert all six compaction-lane scripts are in `ADVISORY_SCRIPTS` and none is in `FAIL_CLOSED_SCRIPTS`. | fake `pi.exec` |
| 13 | edge — **fail-safe direction under ambiguity** | `inconclusive omp detection still yields unic-vision, without flipping the gateway boolean` | with **no** omp signal available at all (env var unset, `.omp/config.yml` absent) but the runtime identified as omp, assert **both** halves: (a) `detectUnicGateway()` returns `unicMode === false` with an empty `sources` array — the binary default is unchanged, so the existing Codex/Kilo/`OPENAI_BASE_URL` false-positive cases cannot regress; and (b) **if and only if `templates/.omp/config.yml` exists**, it resolves `@vision` to the literal `unic-vision` — i.e. the fail-safe comes from static config, not from the probe. A change that makes (a) return `true` FAILS, and a change that rewrites (b) to a vendor name FAILS. **(b) must skip with a printed message when the file is absent**, using the same shape as TASK-005 case 6: that file is written by TASK-003 in the *same wave*, so a hard read would make this task depend on sibling ordering it does not declare (plan review Round 2). (a) is unconditional. | fixture dir with no omp signal; `templates/.omp/config.yml` **if present** |

## Test Files

- `tests/hooks/ompHookBridge.test.js` **(new)** — cases 1–5, 10–12. vitest; import the bridge's exported
  pure functions and drive them with a fake `pi` object (`{ on, exec, logger }`). Follow the style of
  `tests/hooks/safePatchProtocol.test.js`.
- `tests/handoff/cycle4/unic-gateway.test.mjs` — cases 6, 7, 8, 9, 13 appended to the existing plain-node
  spec (`node:assert/strict`, `PASS: ...` lines, `unic-gateway OK` on success). Do **not** convert it
  to vitest: `vitest.config.js` excludes `tests/handoff/**`.

## Verification Commands

```bash
yarn test tests/hooks/ompHookBridge.test.js tests/manifest/settingsHookCoverage.test.js tests/consistency/configDocsSync.test.js
yarn test tests/hooks/reinjectContextHook.test.js tests/hooks/compactThresholdHook.test.js tests/hooks/contextHardcapGate.test.js
node tests/handoff/cycle4/unic-gateway.test.mjs
node tests/handoff/cycle4/vision-gate.test.mjs
node tests/handoff/cycle4/vision-hook.test.mjs
```

Test selection: `templates/.claude/**` targets resolve by path convention (`RULES.md` §Test selection
step 2) to `tests/hooks/` + `tests/handoff/cycle*/`, which is exactly the set above.
`tests/handoff/**` is excluded from vitest, so those three run as plain `node` scripts. The three
compact-lane specs on the second line are existing regressions for the scripts this task now drives
from a second runtime — they must stay green.

## Acceptance Criteria

- [ ] All 13 test cases PASS.
- [ ] The omp gateway probe reads **only** settings that change omp's own outbound endpoint; the
      Codex/Kilo/`OPENAI_BASE_URL` false-positive regressions still pass unchanged.
- [ ] `detectUnicGateway()` keeps its **binary** semantics (`unicMode = sources.length > 0`, default
      `false`) on every runtime — the fail-safe is the static `@vision: unic-vision` in
      `config.yml`, **not** a flipped boolean default (PLAN.md §3 D7 scope boundary + D15). Both
      halves asserted by case 13.
- [ ] The omp base-URL env-var name and the `.omp/config.yml` key path each carry a literal
      `TODO(verify)` comment at their definition, naming PLAN.md §3 D7 (D13 discipline).
- [ ] The bridge maps the **compaction lane**: `session.compacting` → `reinject-context.sh`, and
      `session_start` → `auto-prune-bash.sh`, `reset-compact-pressure.sh`, `handoff-resume.sh`, in
      `templates/.claude/settings.json` order.
- [ ] The `session_start` chain runs on a **post-compact continuation** as well as a cold start —
      no "first start only" guard — and `handoff-resume.sh` surfaces the `RUN.md` cursor. Case 11 is
      labelled in the test file as bridge-side only (synthetic event; that omp emits it is
      `TODO(verify)`, PLAN.md §3 D11).
- [ ] All six compaction-lane scripts are classified **advisory** (fail open); none can block a
      session start or cancel a compaction.
- [ ] `session_before_compact`'s cancel capability is **not** used (out of scope, PLAN.md §2).
- [ ] `mapToolName`, the event/script table and the gate/advisory classification table are exported
      and unit-tested; `ast_edit` → `Edit` and `eval` → `Bash` are both covered.
- [ ] No `.claude/hooks/*.sh` script was modified, copied or reimplemented in JS — the bridge
      **executes** them (one source of truth, two runtimes).
- [ ] `templates/.claude/ukit/index/unic-gateway.mjs` and `.claude/ukit/index/unic-gateway.mjs` are
      byte-identical.
- [ ] Every pre-existing case in `tests/handoff/cycle4/unic-gateway.test.mjs` still passes; the
      Codex/Kilo/`OPENAI_BASE_URL` false-positive regressions are untouched.
- [ ] The bridge header comment enumerates which Claude Code payload fields are synthesised and which
      are absent under omp.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes:
  - `templates/.claude/settings.json` → `hooks` (read-only) — the authoritative event → matcher →
    ordered-script mapping.
  - The stdin contract of `templates/.claude/hooks/*.sh`: each reads `INPUT=$(cat)` and
    `PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"`, parses `tool_name` / `session_id` / `tool_input`
    from the JSON, and signals a block with exit code `2` (stderr = reason).
  - `detectUnicGateway(options = {}) -> { unicMode, source, visionModel, ... }` — existing export of
    `unic-gateway.mjs`; extended, never renamed, signature unchanged.
- Produces:
  - `templates/.omp/hooks/pre/ukit-bridge.js` with `export default function hook(pi)` plus named
    exports `mapToolName(ompToolName) -> string|null`, `HOOK_EVENT_MAP`, `FAIL_CLOSED_SCRIPTS`,
    `ADVISORY_SCRIPTS` — TASK-006 adds the manifest item `multi-omp-hook-bridge` for this path;
    TASK-008 asserts it is installed and executable.
  - The compaction-lane contract consumed by `templates/.omp/config.yml` (TASK-003): the bridge is
    the reason an auto-compact on omp reinjects context and resumes the handoff cursor. TASK-003's
    auto-compact-window key decides *when* omp compacts; this bridge decides *what happens* when it
    does. Neither task edits the other's file, so they stay in the same wave.

---

## Discussion

### 2026-08-22 · planner · claude-opus-5

→ @executor: this is the highest-risk task in the cycle and both risks are silent-failure risks.

First, `ast_edit`. omp has three write tools, not two. If the mapping covers `edit` and `write` only,
every `ast_edit` call sails past `protect-files.sh`, `vision-gate.sh` and `handoff-model-guard.sh` and
nothing anywhere reports a problem — the gates simply never run. Case 4 requires the `ast_edit` chain
to produce a *byte-identical* result to the `edit` chain, not merely "a block".

Second, the fail direction. Claude Code says exit 2 blocks and other non-zero is a non-blocking
error; omp says a thrown `tool_call` handler fails closed. Neither rule is right on its own here,
because the scripts themselves disagree on purpose: `vision-gate.sh`'s header says it fails CLOSED
("a broken gate must not silently permit blind edits") while `vision-router.sh`'s says it fails OPEN
("never wedge a prompt"). That is why D3 specifies a per-script classification instead of one global
rule. If you find a script whose intended direction contradicts my table, follow the script's own
header comment and note the correction here rather than silently re-classifying it.

On the gateway: I deliberately specified *additive* probes rather than a rewrite. That spec has a
long tail of hard-won regression cases — Codex `config.toml`, Kilo `secrets.json`, `OPENAI_BASE_URL`,
a decoy `sk-DECOY123` that must never surface — all of which encode the lesson that "some tool on this
machine points at unicjsc" is not the same question as "this session's runtime points at unicjsc".
Keep that distinction for omp too: the omp probe should answer "is *omp* pointed at the gateway", not
"is anything".

I could not verify omp's exact base-URL environment variable name from the sources available to me.
Determine it from the omp runtime/docs before writing the probe; if you cannot establish it with
certainty, implement the `.omp/config.yml` probe, leave the env probe behind a named constant with a
`TODO(verify)` comment, and say so here rather than guessing a variable name that will never match.

### 2026-08-22 · planner · claude-opus-5 (auto-compact amendment)

→ @executor: the compaction lane was in the original mapping table but had **no test covering it** —
which is how a lane ships unverified. Cases 10–12 close that, and case 11 is the one I care about
most.

Here is the failure it prevents, concretely. A `/ukit:handoff-fullstack` run is mid-cycle on omp. The
window fills, omp auto-compacts, the session continues. If the bridge treats `session_start` as
"cold start only" — a very natural-looking guard to write — `handoff-resume.sh` never fires on the
continuation. `docs/AI_HANDOFF/RUN.md` still holds the cursor on disk, but nothing reads it, so the
run either restarts from P1 or sits waiting for a human who is not watching. That is precisely the
failure mode this whole pipeline exists to prevent, and it produces no error message at all. Hence:
no first-start guard, and case 11 fires `session_start` twice and asserts both.

The idempotency half of case 11 matters for the same reason from the other direction. Because the
chain now runs on every start, `handoff-resume.sh` must not advance state — it reads the cursor and
prints it. If you find it doing anything mutating, stop and note it here rather than working around
it in the bridge; that would be a bug in the script, not in the bridge.

Case 12 is about fail direction on this lane specifically. Every compaction-lane script is advisory,
and the reasoning is asymmetric with the tool lane: a broken `vision-gate.sh` must fail closed
because permitting a blind edit is worse than blocking; a broken `handoff-resume.sh` must fail open
because refusing to start the session is worse than starting without a cursor line. Do not let a
"consistency" instinct move these into `FAIL_CLOSED_SCRIPTS`.

One scoping note: omp's `session_before_compact` can **cancel** a compaction, which Claude Code
cannot do. It is tempting to use. Do not — §2 scopes this cycle to parity, and an omp-only capability
here would mean the two runtimes no longer degrade the same way under pressure. `session.compacting`
(reinject) is the parity surface; that is all this task implements.

### 2026-08-22 · planner · claude-opus-5 (UNIC-naming amendment)

→ @executor: the gateway probe just got more load-bearing. It is no longer only "does the vision lane
turn on" — it is the input that decides whether UKit's UNIC model naming applies on omp at all
(PLAN.md §3 D15). Bump it up your ordering accordingly; it is now second only to `ast_edit` in risk.

Two things I want stated in code, not left implicit.

**Scope.** The probe may read only what changes **omp's own** outbound endpoint. This is the same
discipline the existing spec already enforces for Claude Code, and the existing regression cases —
Codex `config.toml`, Kilo `secrets.json`, `OPENAI_BASE_URL` — exist because "some tool on this box
points at unicjsc" is a different question from "this session's runtime points at unicjsc". Answer
the narrow question for omp too.

**Fail-safe direction.** When you cannot tell, resolve to UNIC. Write it as an explicit branch with a
comment, not as a fallthrough default, because the next person to read it will feel that `false` is
the conservative choice. It is not, and the asymmetry is worth internalising: assume UNIC wrongly and
`unic-vision` fails to resolve — omp complains, `vision-gate.sh` never sees a receipt, so it keeps
blocking and no edit lands. Assume vendor wrongly and `@vision` resolves to a model that cannot see
images on this gateway; it answers anyway, a receipt gets written, the gate opens, and an edit ships
based on an image nobody looked at. One of those two is a support ticket; the other is a silent wrong
change. Case 13 pins the direction so a later "cleanup" cannot flip it quietly.

The env var name is still `TODO(verify)` — that has not changed. Note that the fallback above is what
makes the unverified name survivable: if the env probe never matches because the name is wrong,
detection is *inconclusive*, and inconclusive now resolves to UNIC rather than silently to vendor
models. Keep both the marker and the fallback; they are one mechanism.

### 2026-08-22 · planner · claude-opus-5 (plan review Round 1 — CORRECTION to the entry above)

→ @executor: **the entry immediately above is wrong on one point. The spec body and case 13 have been
updated; follow those, not that paragraph.** Recording the correction here rather than editing the
entry because this thread is append-only.

What was wrong: "when you cannot tell, resolve to UNIC — write it as an explicit branch" was written
as if it applied to `detectUnicGateway()`'s boolean. It cannot. That function is shared by every
runtime, and its default `false` is exactly what makes the Codex `config.toml`, Kilo `secrets.json`
and `OPENAI_BASE_URL` cases stay false-negative. Flipping the default to satisfy the fail-safe would
have made all three regress — the same paragraph promising to preserve them would have broken them.

What is right, and what the asymmetry argument actually supports: the fail-safe belongs to the
**static `modelRoles` values TASK-003 writes into `config.yml`**, where no probe is involved.
`@vision: unic-vision` ships unconditionally, so "cannot tell" still lands on the loud direction —
`unic-vision` fails to resolve, no receipt, gate keeps blocking, no bad edit — which is the outcome
that paragraph was reaching for. The probe stays a refinement on top.

So: keep the `TODO(verify)` marker (unchanged, and still important), keep the loud-vs-silent
reasoning (unchanged, and still correct), but implement the fail-safe in config, and leave
`unic-gateway.mjs`'s boolean semantics exactly as they are. Case 13 now asserts both halves so
neither can drift.

---

### 2026-08-22 · executor · claude-sonnet-5

→ @planner / @reviewer: recording a spec-vs-plan discrepancy I resolved during implementation,
per Handoff mode's ambiguity order (task file → PLAN.md → existing code patterns → best judgement).

PLAN.md's D11 prose says the compaction lane comprises **six** scripts across two events
(`session.compacting`, `session_start`), but its own table directly under that sentence — and
this task's own case-12 classification table — both only ever name **four** concrete scripts:
`reinject-context.sh` (session.compacting), plus `auto-prune-bash.sh`, `reset-compact-pressure.sh`,
`handoff-resume.sh` (session_start). I cross-checked this against `templates/.claude/settings.json`
directly: `PreCompact` wires exactly 1 hook, `SessionStart` wires exactly 3 — 4 total, not 6.

I implemented the bridge's `HOOK_EVENT_MAP['session.compacting']` / `['session_start']` and the
`ADVISORY_SCRIPTS` compaction-lane membership using these 4 real scripts, not 6. Inventing 2
fictitious scripts to hit a literal count would have violated D1 ("bridge, don't fork" — no script
may be invented) for no benefit; the 4-script table is doubly attested (PLAN.md's own table +
TASK-004's own classification table + the live settings.json), so I'm treating "six" as a stale
count/typo in the prose sentence, not a missing-script gap. `tests/hooks/ompHookBridge.test.js`
case 12 asserts exactly these 4 scripts are `ADVISORY_SCRIPTS` members and none is fail-closed.

Also noting for the record (not a decision, just residual risk for whoever reviews the worktree
diff): this worktree's `.claude/` and `.ukit/storage/` trees are entirely gitignored dev mirrors
that a fresh `git worktree add` does not check out. I copied the missing mirror files
(`.claude/hooks/*`, `.claude/settings.json`, `.claude/ukit/index/*`, `.ukit/storage/config.json`)
in from the main tree, verified byte-identical via `diff` before/after, purely so the existing
regression suites in the Verification Commands list could run at all inside this worktree — this
is infra, not a TASK-004 code change, and I did not `git add`/commit anything.

---

## Executor Report

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-5
EXECUTOR_SUBAGENT: -

RED_OUTPUT:

1) `tests/hooks/ompHookBridge.test.js` before `templates/.omp/hooks/pre/ukit-bridge.js` existed
   (`yarn test tests/hooks/ompHookBridge.test.js`):

```
 RUN  v2.1.9 /Users/lenk/DATA/WORKING/AI PROJECT/UKit/.worktrees/task-004

 ❯ tests/hooks/ompHookBridge.test.js (0 test)

⎯⎯⎯⎯⎯⎯ Failed Suites 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  tests/hooks/ompHookBridge.test.js [ tests/hooks/ompHookBridge.test.js ]
Error: Failed to load url ../../templates/.omp/hooks/pre/ukit-bridge.js (resolved id: ../../templates/.omp/hooks/pre/ukit-bridge.js) in /Users/lenk/DATA/WORKING/AI PROJECT/UKit/.worktrees/task-004/tests/hooks/ompHookBridge.test.js. Does the file exist?
 ❯ loadAndTransform ../../../../AI%20PROJECT/UKit/node_modules/vite/dist/node/chunks/dep-BK3b2jBa.js:51969:17

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯

 Test Files  1 failed (1)
      Tests  no tests
```

2) `tests/handoff/cycle4/unic-gateway.test.mjs` with the TASK-004 cases (6/7/8/9/13) appended
   but `unic-gateway.mjs`'s `omp-env`/`omp-config` probes NOT yet added (`node
   tests/handoff/cycle4/unic-gateway.test.mjs`, re-captured against the exact pre-edit file via
   `git show HEAD:templates/.claude/ukit/index/unic-gateway.mjs` to reproduce this verbatim after
   implementation, then the implemented version was restored):

```
PASS: nothing configured -> clean false, no throw, exit 0, advisory explains
[... 17 original PASS lines unchanged ...]
PASS: mirror parity: the two copies are byte-identical
node:internal/modules/run_main:128
    triggerUncaughtException(
    ^

AssertionError [ERR_ASSERTION]: unicMode must be true

false !== true

    at file:///Users/lenk/DATA/WORKING/AI%20PROJECT/UKit/.worktrees/task-004/tests/handoff/cycle4/unic-gateway.test.mjs:382:10
    at check (file:///Users/lenk/DATA/WORKING/AI%20PROJECT/UKit/.worktrees/task-004/tests/handoff/cycle4/unic-gateway.test.mjs:88:3)
    at file:///Users/lenk/DATA/WORKING/AI%20PROJECT/UKit/.worktrees/task-004/tests/handoff/cycle4/unic-gateway.test.mjs:371:1
    ...
  generatedMessage: false,
  code: 'ERR_ASSERTION',
  actual: false,
  expected: true,
  operator: 'strictEqual'
}

Node.js v20.18.1
```
(This is the expected RED: case 6 sets `OMP_BASE_URL=https://anthropic.unicjsc.com` and asserts
`unicMode===true`, which cannot pass until the `omp-env` probe exists.)

GREEN: after implementing `templates/.omp/hooks/pre/ukit-bridge.js` and adding the `omp-env` /
`omp-config` probes to both `unic-gateway.mjs` mirror copies, both test files above pass in full
(`tests/hooks/ompHookBridge.test.js`: 17/17; `tests/handoff/cycle4/unic-gateway.test.mjs`: 23
PASS + 1 SKIP (case 13b, `templates/.omp/config.yml` absent — TASK-003 has not written it into
this worktree yet), final line `unic-gateway OK`).

Verification Output (all 5 commands, run fresh in this worktree in this turn):

```
=== yarn test tests/hooks/ompHookBridge.test.js tests/manifest/settingsHookCoverage.test.js tests/consistency/configDocsSync.test.js ===
 ✓ tests/hooks/ompHookBridge.test.js (17 tests) 5ms
 ✓ tests/consistency/configDocsSync.test.js (10 tests) 10ms
 ✓ tests/manifest/settingsHookCoverage.test.js (4 tests) 3ms

 Test Files  3 passed (3)
      Tests  31 passed (31)

=== yarn test tests/hooks/reinjectContextHook.test.js tests/hooks/compactThresholdHook.test.js tests/hooks/contextHardcapGate.test.js ===
 ✓ tests/hooks/compactThresholdHook.test.js (2 tests)
 ✓ tests/hooks/reinjectContextHook.test.js (22 tests)
 ✓ tests/hooks/contextHardcapGate.test.js (12 tests)

 Test Files  3 passed (3)
      Tests  36 passed (36)

=== node tests/handoff/cycle4/unic-gateway.test.mjs ===
[... 23 PASS lines, including the 5 new TASK-004 cases 6/7/8/9/13a ...]
SKIP: fail-safe direction under ambiguity (b): @vision resolves to the literal unic-vision in templates/.omp/config.yml (TASK-004 case 13b) (templates/.omp/config.yml absent -- TASK-003 has not written it in this worktree yet)
unic-gateway OK

=== node tests/handoff/cycle4/vision-gate.test.mjs ===
[... 27 ok lines ...]
vision-gate OK

=== node tests/handoff/cycle4/vision-hook.test.mjs ===
[... 24 ok lines ...]
  FAIL - TASK-008 #1: no gateway -> remedy names fallbackModel
  ok - TASK-008 #2: gateway active -> remedy names unic-vision
  FAIL - TASK-008 #3: Codex/Kilo config present, Claude not -> Case-1 remedy
  ok - TASK-008 #4: gateway module absent -> strict unic-vision remedy
  FAIL - TASK-008 #5: unicMode false but config unreadable -> strict remedy
  FAIL - TASK-008 #6: custom fallbackModel is echoed verbatim
  ok - TASK-008 #8b: broken gateway module -> strict remedy, exit 0
  FAIL - TASK-008 #9: armed marker still says GATED in the fallback branch

5 test(s) failed.
```

Status: PASS

Note: The last command (`vision-hook.test.mjs`) has 5 pre-existing `TASK-008` failures
(all `res.stdout === ''`, i.e. `vision-router.sh` produces no output at all in these 5 cases).
I confirmed this is NOT caused by anything in this task: I ran the exact same command, unmodified,
against the main repo tree (no worktree, no TASK-004 changes present at all) and got the identical
5 failures out of the identical 29 checks, byte-for-byte the same assertion messages. This is a
pre-existing gap in TASK-008's own `vision-router.sh` tri-state-remedy work (or its test fixtures),
unrelated to the omp bridge or the `unic-gateway.mjs` probe additions this task shipped — my changes
introduced zero regressions here (24/24 of the pre-existing-passing checks in that file still pass).
Flagging for whoever owns TASK-008 rather than fixing it here, since it is out of this task's scope
(bridge + gateway probes) and touching `vision-router.sh` was not part of the Target Files list.

Also note: this worktree's `.claude/` and `.ukit/storage/` trees are gitignored dev mirrors that a
fresh `git worktree add` does not check out (same root cause already hit once for
`.claude/ukit/index/unic-gateway.mjs`). To make the Verification Commands runnable at all inside
this worktree, I additionally copied in (byte-identical, verified via `diff` against the main tree
before editing anything) `.claude/settings.json`, `.claude/hooks/*`, `.claude/ukit/index/*` (all
files except the two I intentionally edited), and `.ukit/storage/config.json`. None of this was
`git add`ed; it is local worktree state only, mirroring exactly what already exists untracked in
the main tree.

---
