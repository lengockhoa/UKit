# PLAN — Cycle 9: omp sessions stop silently mid-task

Cycle: `C9` · Date: 2026-08-29 · Base: `main` · Version at plan time: 2.2.9

---

## §1 Intent

### The report

Long omp (Oh My Pi) sessions go idle roughly 15 minutes into a task. No output, no error, no
notification of any kind — indistinguishable from a hang. Typing `continue` / `làm tiếp` makes the
session resume and finish correctly, so no task state was lost. The user's requirement, verbatim in
effect: **stop only when the work is finished, or when there is a notification. Never stall
silently.**

### What the investigation found

Three defects were found, all real and all readable in the current source. They are ordered by
confidence.

**RC1 — the completion gate does not cover the mode that wide implementation work routes to.
(Proven, harness-neutral, primary cause.)**

`templates/.claude/ukit/runtime/execution-ledger.mjs:12` gates every continuation decision behind:

```js
const IMPLEMENT_MODES = new Set(['tiny-fix','local-fix','local-build','shared-edit','find-cause']);
```

`map-impact` is not in that set. But `map-impact` is exactly the mode
`src/index/taskRouting.js:414` assigns to wide, shared-risk work (`strongImpactLead ||
(blastRadius >= 3 && …)`), and its own contract at `src/index/taskRouting.js:610` declares:

```js
completionEvidence: ['impact-evidence', 'write-evidence', 'verification-evidence']
```

So for the biggest, longest tasks — the 15-minute ones — the contract demands write and
verification evidence and `evaluateCompletion()` refuses to act on it, returning
`{ continue: false, missingEvidence: [] }` at line 255 before it ever compares evidence. The turn
ends. Nothing is said.

RC1 is proven from source alone — `execution-ledger.mjs:12` against `taskRouting.js:414` and
`taskRouting.js:610`. A `.claude/ukit/skill-router-state.json` snapshot taken while planning showed
`executionMode: "map-impact"` with all three evidence items outstanding, which is how the defect was
first noticed; that file is per-turn state and has since rolled over to `local-fix`, so it is a
lead, **not** reproducible evidence. Do not cite it as proof.

`review-release` is also excluded, correctly — it is a report-findings mode and must never be
force-continued. But it is excluded *silently*, which RC2 covers.

**RC2 — when the gate does fire and hits its cap, UKit stops on purpose and tells nobody.
(Proven by reading, omp-specific severity.)**

`execution-ledger.mjs:11` caps continuations at `MAX_CONTINUATIONS = 6`. On the cap,
`evaluateCompletion` returns `{ continue: false, capped: true, reason }`, and
`templates/.omp/hooks/pre/ukit-bridge.js:492` handles it as:

```js
if (evaluation.capped) pi.logger?.warn?.(evaluation.reason);
return undefined;
```

`pi.logger.warn` is a log sink, not the transcript. Under Claude Code the same path at least
reaches `process.stderr` (`execution-ledger.mjs:328`). Under omp the user sees nothing at all.

This also explains the "type `continue` and it works again" detail exactly, with no hand-waving:
a new user prompt runs `before_agent_start` → `skill-router.sh` writes a fresh `requestKey` →
`evaluateCompletion`'s `sameRequest` check (line 259) goes false → `effectiveLedger = {}` →
`continuationCount` reads 0 → the loop is allowed again. The cap is per-request, and a new request
resets it.

**RC3 — post-compact resume is parked until the human speaks, and nothing UKit sends to omp is ever
displayed. (Partly proven, partly resting on an omp premise C8 itself flagged as unverified.)**

`.omp/config.yml` sets `compaction.thresholdTokens: 350000`; a heavy session reaches that in
roughly the reported timeframe. On compaction the bridge's `runSessionCompact` (line 468) runs the
`session_start` chain — including `handoff-resume.sh`, which prints the `docs/AI_HANDOFF/RUN.md`
cursor — and then delivers it with `sendContext(pi, result.context, 'nextTurn')`. `nextTurn` means
the next turn; if omp's compaction ends the agent loop, that content waits for the human. And every
message the bridge builds goes through `hookContextMessage()` (line 340), which hardcodes
`display: false` — so **UKit has no user-visible output channel in omp at all**, for context,
blocks, or stop notices.

`docs/AI_HANDOFF/archive/cycle-8/TASK-004.md:70-77` already carries a `TODO(verify)` saying that whether omp
emits a post-compact continuation event is UNPROVEN and that the fix, if the premise is false, is a
delivery-target change. That TODO was never resolved: TASK-004 deferred it to TASK-008's manual
smoke test, and TASK-008 shipped without recording an outcome.

### Ruled out, with evidence

- **Hook-chain hang.** `runScriptChain` passes `{ timeout: HOOK_CHAIN_TIMEOUT_MS }` (12s) to
  `pi.exec`, and `docs/WORKLOG.md:65` documents a real field incident where that timeout fired
  (`killed=true, elapsedMs=13318`). The timeout works. An unbounded hook hang is not the cause.
- **`hub` tool errors / `--yolo` prompting.** Already diagnosed as non-UKit in
  `docs/STATUS.md:39-70`.
- **Blocked tool calls.** `runToolCall` returns `{ block: true, reason }`, which omp surfaces as a
  tool error the model can see and speak about. Blocking is loud, not silent.

### Success

RC1 and RC2 are closed outright, and they are harness-neutral: wherever the completion gate is
reached with evidence missing, the session either continues or announces why it is stopping. That
removes the two stall paths this cycle can prove.

RC3 is closed **on UKit's side** — the bridge stops parking the post-compact resume for the human
and stops swallowing its own stop notices. Whether that is sufficient depends on omp behaviour this
environment cannot verify (see Known gaps): if omp neither accepts a `steer` message after a
compaction nor emits `session_stop`, a post-compaction stall can survive this cycle. Both RC3
changes are additive, so that case is no worse than today, and TASK-005 must say so rather than
claim the stall is eliminated.

---

## §2 Scope

### In scope

- `templates/.claude/ukit/runtime/execution-ledger.mjs` — gate `map-impact`; populate
  `missingEvidence` on every non-continue path; spend one final continuation announcing a capped
  stop instead of stopping silently.
- `templates/.omp/hooks/pre/ukit-bridge.js` — deliver the post-compact resume to a running turn as
  well as the next one; give UKit a user-visible message channel and use it whenever a stop leaves
  evidence missing.
- `templates/.omp/RULES.md` — one sticky rule: ending a turn with no output is a defect.
- `CHANGELOG.md`, `docs/WORKLOG.md`, `docs/STATUS.md`, `package.json` — release record, including
  the omp premises that remain unverified.

### Out of scope (deliberate)

- **Changing `MAX_CONTINUATIONS` (6).** The cap is a loop guard and is not the bug; the bug is that
  reaching it is silent. Raising it would trade one failure mode for a costlier one.
- **Making the completion gate continue `review-release`.** A read-only review that is force-
  continued loops. It gains a notification, not a continuation.
- **Cancelling compaction via `session_before_compact`.** omp-only capability, out of parity scope,
  same call C8 made.
- **Installing omp to empirically confirm RC3.** Not available in this environment. RC3's fixes are
  designed to be strictly no-worse than today's behaviour if the premise is false (see §3 D3).
- **`.omp/**` and `.claude/**` at repo root.** Both are gitignored install artifacts
  (`.gitignore:52-57`). `templates/**` is the tracked source of truth; the root copies are
  regenerated by `ukit install`. Mirroring the edit into the root copies is optional local
  convenience, never the deliverable.

### Same-file constraint

`templates/.omp/hooks/pre/ukit-bridge.js` is edited by TASK-002 and TASK-004, and
`tests/hooks/ompHookBridge.test.js` by both. They are in **different waves** (TASK-004 depends on
TASK-002), so no wave contains two tasks touching one file.

---

## §3 Approach

### D1 — Fix the gate's coverage rather than special-casing omp

RC1 is not an omp bug; omp only made it visible because omp has no fallback signal. Adding
`'map-impact'` to `IMPLEMENT_MODES` makes the gate cover every mode whose contract declares
evidence the ledger can actually satisfy (`impact-evidence` ← `sourceSucceeded`, `write-evidence` ←
`writeSucceeded`, `verification-evidence` ← `verificationSucceeded`). `review-release` stays out
with a one-line comment explaining why, so the omission reads as a decision rather than an
oversight.

*Alternative rejected:* deriving eligibility from `executionContract.completionEvidence` alone and
dropping the allowlist. That would silently pull `review-release` in and start looping read-only
reviews. An explicit list that a reader can audit is worth more than one less constant.

### D2 — Spend one continuation on the notice instead of inventing a notification channel

The cap path must produce something the human sees. The only output channel guaranteed to render in
every harness is the model's own message. So on the cap, `evaluateCompletion` returns
`{ continue: true, finalNotice: true, notify: true }` exactly once, with a `reason` that instructs
the model to state what is unfinished and then stop — not to resume work. A `notified` flag is
persisted on the ledger so the notice fires at most once per `requestKey`.

**The flag only bounds the loop if every caller writes it.** `evaluateCompletion` has two
independent callers: the `--evaluate-stop` CLI branch in `execution-ledger.mjs`'s `main()` (Claude
Code's `completion-gate.sh` path) and `runSessionStop` in `templates/.omp/hooks/pre/ukit-bridge.js`
(the omp path). `runSessionStop` today calls only `incrementContinuation`, which does **not** write
`notified` (`execution-ledger.mjs:289-299`). If only the CLI branch persists the flag, then in omp
the cap is hit → `finalNotice` returns `continue: true` → the count reaches 7 → `notified` is still
unset → the next stop re-fires `finalNotice`, unbounded — in precisely the harness this cycle
exists to fix. So `markNotified` is a **contract obligation on both callers**: TASK-001 §Required
behaviour for the CLI branch, TASK-004 §Required behaviour item 3 for `runSessionStop`. Neither is
optional, and each carries its own test that exercises **its own** caller end-to-end against a real
ledger file — an injected-ledger test proves only that `evaluateCompletion` reads the flag, never
that anyone wrote it.

At each caller the two writers are **mutually exclusive**: `if (finalNotice) markNotified(...) else
incrementContinuation(...)`. Both spread the same `current` ledger object they were handed
(`execution-ledger.mjs:289-299`), and each caller reads that object once, so running both means the
second write reverts the first — `incrementContinuation` after `markNotified` produces
`{...notified-unset, continuationCount: 7}` and the notice re-fires forever. Calling both is the
same loop as calling neither.

`runSessionStop` must apply the same `suppliedLedger === undefined` guard it already uses for
continuation bookkeeping, so tests that inject a ledger directly do not write to disk — which also
means a test asserting the write must exercise the *un-injected* path.

*Alternative rejected:* only emitting a harness-side visible message. That works if and only if
omp honours `display: true`, which is unverified. The final-notice continuation works regardless,
and the harness-side message (D4) is then a second, independent belt rather than the only one.

*Cost accepted:* one extra model turn in the rare capped case. Cheap next to a silent stall.

### D3 — Post-compact resume: add a `steer` delivery, keep `nextTurn` as the durable fallback

The bridge already uses `deliverAs: 'steer'` in `runToolCall` to inject context into the *running*
turn. `runSessionCompact` will send the resume content twice: once as `steer` (reaches the turn if
it is still alive) and once as `nextTurn` (today's behaviour, preserved verbatim, so nothing is
lost if the turn already ended).

This is deliberately additive because the underlying omp semantics are unverified (TASK-004's open
`TODO(verify)`). If `steer` is dropped after a compaction, behaviour is identical to today. If it
lands, the stall disappears. The cost is that when both land the model sees the resume cursor
twice — harmless, because `handoff-resume.sh` is idempotent by design (it reads and prints the
`RUN.md` cursor; it does not advance state — stated in
`docs/AI_HANDOFF/archive/cycle-8/TASK-004.md:66-69`).

*Alternative rejected:* replacing `nextTurn` with `steer`. If omp drops steer post-compaction, that
turns a recoverable stall into a lost cursor. Never trade a durable path for an unproven one.

### D4 — Give UKit one visible channel in omp, and use it only for stops

`hookContextMessage(content, { display = false })` becomes parameterised. Every existing caller
keeps `display: false` — context injection must not spam the transcript. The single new
`display: true` caller is `runSessionStop`, when it returns without continuing while
`missingEvidence` is non-empty. That covers both the capped case and the newly-visible
`review-release` / unsupported-mode case.

### D5 — A sticky model-side rule as the last line

Code gates can only catch stops that reach the gate. `templates/.omp/RULES.md` gains rule 8:
ending a turn with no output is a defect, not a pause. It is one short rule in a file whose own
header says every line is a per-turn tax, and the task carries a line-count ceiling so the file
cannot bloat by accretion.

### D6 — Ambiguity resolved without asking

The report does not say whether the stall follows a compaction or a continuation cap. Both are real
defects in the code as written, both produce exactly the reported symptom, and both are cheap to
fix. The cycle fixes all three root causes rather than betting on one. Where a fix depends on an
omp behaviour that cannot be verified here (D3), it is built so that being wrong costs nothing.

---

## §4 Test Plan

| Type | Test Name | Expected |
|---|---|---|
| happy | `map-impact with no receipts asks for a continuation` | `evaluateCompletion({state: map-impact contract, ledger: {}})` → `continue === true`, `reason` contains all of `impact-evidence`, `write-evidence`, `verification-evidence`. **RED today** (returns `{continue:false, missingEvidence:[]}`) |
| happy | `map-impact with all three receipts stops cleanly` | `continue === false`, `missingEvidence` `[]`, `finalNotice` falsy, no notice emitted |
| happy | `post-compact resume reaches the running turn` | `runSessionCompact` sends 2 messages, `deliverAs` in order `['steer','nextTurn']`, both containing the stub cursor line |
| happy | `RULES.md carries the no-silent-stop rule` | `templates/.omp/RULES.md` matches `/never end a turn silently/i` and contains `unfinished` |
| edge — boundary | `continuationCount at exactly MAX_CONTINUATIONS emits one final notice` | at `continuationCount: 6`, `notified` unset → `{continue: true, finalNotice: true, notify: true}`; `reason` contains `write-evidence` and instructs the model to state the stop rather than resume |
| edge — duplicate / idempotence | `the final notice fires exactly once` | same input with `notified: true` → `continue === false`, `capped === true`, `notify === true`, `missingEvidence` `['write-evidence']` — no second notice, no loop |
| edge — duplicate, CLI path | `--evaluate-stop persists notified, so the notice does not refire` | first `--evaluate-stop` on a capped ledger prints `{decision:'block'}` and leaves the on-disk ledger at `notified: true`, `continuationCount: 6` (proving `markNotified` ran *instead of* `incrementContinuation`) with `requestKey` intact; a second run prints nothing. Real temp root, no injected ledger |
| edge — duplicate, omp path | `runSessionStop persists notified, so the notice does not refire` | first `runSessionStop` on a capped ledger returns `{continue: true}` and writes `notified: true` to the on-disk ledger; a **second** `runSessionStop` against that same ledger returns `undefined` with `continue` absent. Both calls go through the real ledger file (no injected `ledger`), because the injected path deliberately skips the write |
| edge — mode exclusion | `review-release is never force-continued but is no longer silent` | `continue === false`, `finalNotice` falsy, `missingEvidence` `['verification-evidence']` (populated, so the harness can notify) |
| edge — empty | `an empty resume produces no messages` | `handoff-resume.sh` prints nothing → `messages` is `[]` (no empty steer/nextTurn pair) |
| edge — fail-open | `a failing resume script never blocks the compaction` | `handoff-resume.sh` exits 1 → handler resolves `undefined`, no `block`, exactly one `pi.logger.warn` |
| edge — ordering | `steer precedes nextTurn` | `messages.map(m => m.options.deliverAs)` deep-equals `['steer','nextTurn']` |
| edge — no-op | `a clean finish emits no stop notice` | `runSessionStop` with write+verification satisfied → `messages` `[]`, `pi.logger.warn` not called |
| edge — boundary | `RULES.md stays inside its per-turn budget` | `templates/.omp/RULES.md` line count `< 80` (62 today) |
| edge — malformed | `RULES.md headings stay uniquely and sequentially numbered` | `## ` headings parse to `[1,2,3,4,5,6,7,8]` — an inserted rule reusing a number FAILS |
| regression | `cold session_start delivery is unchanged` | `runSessionStart` still sends exactly one message, `deliverAs: 'nextTurn'` |
| regression | `context injection is still invisible` | `runToolCall`'s advisory message has `display === false` |
| regression | `the four original sticky rules survive` | `ompContextLayer` case 2 assertions (`Execution Contract`, done/read-only regex, `query-index.mjs`, `Safe Patch`) still pass |
| regression | `--evaluate-stop blocks on a map-impact route state` | CLI writes `{"decision":"block", …}` to stdout and the ledger's `continuationCount` becomes `1`. RED today (CLI prints nothing) |
| regression | `package version assertion tracks the bump` | `tests/core/packageVersion.test.js` asserts `2.2.10` |

---

## §5 Verification

```bash
yarn test tests/hooks/executionLedgerCli.test.js
yarn test tests/hooks/ompHookBridge.test.js
yarn test tests/consistency/ompContextLayer.test.js
yarn test tests/core/packageVersion.test.js
yarn test:release-core
yarn release:verify
```

**This project ships no lint or typecheck script.** `package.json` `scripts` defines exactly:
`start`, `doctor`, `diff`, `index:build`, `index:refresh`, `index:query`, `bug:triage`,
`skill:audit`, `test:artifact`, `test:release-core`, `release:verify`, `test`, `test:watch`. There
is no `lint`, no `typecheck`, no `tsc`, and no ESLint/Biome config in the repo. `yarn release:verify`
(`scripts/release/verify-release.mjs`) is the closest equivalent static gate and is included above.
Stating this explicitly so the omission is a finding, not an oversight.

`yarn test <path>` resolves to `vitest run <path>` and was confirmed working against
`tests/hooks/ompHookBridge.test.js` (38/38 passing) at plan time.

---

## §6 Acceptance

- [ ] `evaluateCompletion` continues a `map-impact` task with missing write/verification evidence
      (TASK-001).
- [ ] Every non-continue return from `evaluateCompletion` carries the real `missingEvidence`, never
      an empty array when evidence is in fact missing (TASK-001).
- [ ] Reaching `MAX_CONTINUATIONS` produces exactly one `finalNotice` continuation, never zero and
      never two (TASK-001).
- [ ] **Both** callers of `evaluateCompletion` persist `notified` when `finalNotice` fires — the
      `--evaluate-stop` CLI branch (TASK-001) and `runSessionStop` (TASK-004) — each proven by a
      test that drives its own caller against a real on-disk ledger, not an injected one
      (TASK-001 case 9, TASK-004 case 8).
- [ ] At both callers `markNotified` and `incrementContinuation` are mutually exclusive, proven by
      `continuationCount` staying at `6` after the notice fires (TASK-001 case 9, TASK-004 case 8).
- [ ] `runSessionCompact` delivers the resume to both `steer` and `nextTurn`, in that order, and
      sends nothing when the resume is empty (TASK-002).
- [ ] `templates/.omp/RULES.md` states that ending a turn with no output is a defect, stays under
      80 lines, and keeps its heading numbering sequential (TASK-003).
- [ ] `runSessionStop` emits exactly one `display: true` message whenever it stops with
      `missingEvidence` non-empty, and none when evidence is satisfied (TASK-004).
- [ ] Context-injection messages still carry `display: false` (TASK-004).
- [ ] `yarn test:release-core` and `yarn release:verify` are green; version bumped to 2.2.10 and
      `tests/core/packageVersion.test.js` updated (TASK-005).
- [ ] `docs/STATUS.md` records the two omp premises that remain unverified (post-compact event
      emission; whether omp honours `display: true`) rather than presenting them as fixed
      (TASK-005).

---

## §7 Global Constraints

Every `TASK-xxx.md` in this cycle inherits this section by reference. It is not repeated per task.

- **Tracked source of truth is `templates/**`.** `.omp/**` and `.claude/**` at the repo root are
  gitignored install artifacts. Edit the template; the root copy is regenerated by `ukit install`.
  Mirroring by hand is optional local convenience and is never the deliverable.
- **Node `>=20`, ESM only** (`package.json` `type: "module"`, `engines.node: ">=20"`).
- **Package manager is `yarn`.** Never `npm run` or `pnpm` in a verification command.
- **No new runtime dependencies.** The only production dependency is `yaml`; keep it that way.
- **Advisory scripts stay advisory.** Nothing in the compaction or session lane may gain the power
  to block a session start or cancel a compaction (`ADVISORY_SCRIPTS`, `ukit-bridge.js:90-103`).
- **`display: true` is for stop/blocked notices only.** Context injection stays invisible; a chatty
  hook is a regression.
- **Any behaviour that depends on unverified omp semantics must be additive** — the failure mode of
  being wrong is "same as today", never "worse than today" — and must carry a `TODO(verify)` comment
  at the site naming this plan section, matching the C8 discipline in
  `docs/AI_HANDOFF/archive/cycle-8/TASK-004.md:70-77`.
- **Preserve existing file encoding and line endings** (Safe Patch protocol, `CLAUDE.md`).
- **Surgical diffs.** No drive-by refactors, no reformatting, no added type annotations in files
  that carry none.

---

## Planner Report

PLANNER_MODEL: claude-opus-5

## Planner Self-Audit

Checklist: 12/12 pass

Fixed during audit:
- Test case "map-impact asks for a continuation" originally had a vague `Expected` ("gate fires").
  Rewritten to name the exact return field and the three evidence strings, and marked RED-today so
  it is a real regression test rather than a description.
- Two "edge" cases in the first draft were both null/empty-shaped. Replaced one with a boundary case
  (`continuationCount` exactly at `MAX_CONTINUATIONS`) and one with a duplicate/idempotence case
  (`notified: true` must not fire a second notice), so the edge kinds are genuinely different.
- §5 originally listed `yarn test`. Replaced with `yarn test:release-core` per the repo's own test
  selection policy, plus the four targeted files. Added the explicit "no lint/typecheck exists"
  statement after reading `package.json` `scripts` rather than assuming.
- TASK-004's dependency on TASK-002 was initially written as `none` on the theory that they touch
  different functions. They touch the same *file*, so a same-wave pairing would have collided.
  Corrected to a real dependency and moved to wave 2.
- Verified `yarn test tests/hooks/ompHookBridge.test.js` actually runs (38/38) instead of assuming
  the `_TEMPLATE.md` command form works.

Known gaps:
- **RC3 cannot be empirically verified here.** omp is not installed in this environment, and C8's
  own `TODO(verify)` on post-compact event emission
  (`docs/AI_HANDOFF/archive/cycle-8/TASK-004.md:70-77`) is still open. Both
  RC3 fixes are additive and no-worse-than-today if the premise is false, but neither can be proven
  correct by this cycle's tests — they prove the *bridge* behaves correctly given a synthetic event,
  not that omp emits one. TASK-005 must record this rather than let the changelog imply it is fixed.
- **Whether omp honours `display: true` is unverified** for the same reason. This is why D2's
  final-notice continuation exists as an independent path — if `display` is ignored, the model's own
  message still reaches the user.
- **No field reproduction.** No omp execution ledger exists on this machine
  (`.ukit/storage/cache/exec-ledger/` holds six ledgers, all `harness=claude-code`, all
  `continuationCount: 0`), so the cap-hit path is proven by reading the code, not by a captured
  incident. If the user can share a `.ukit/storage/cache/exec-ledger/*.json` from the stalling
  project, a `continuationCount: 6` there would confirm RC2 directly.
- **The 15-minute figure is not measured.** It is consistent with reaching
  `compaction.thresholdTokens: 350000` or with six continuation turns, and both fixes ship
  regardless, so no measurement was made a prerequisite.

---

## Plan Review Log

### Round 1 — 2026-08-29 · claude-opus-5 (`unic-smart`, per `handoff.reviewer.model`)
Status: Issues Found

COMPLETENESS:
  - **§3 D2 / TASK-001 §Required behaviour — the `notified` write is specified for only one of the
    two callers, so the notice loops in omp.** D2 (line 163) claims the flag "can never loop", but
    `markNotified` is required only in `main()`'s `--evaluate-stop` branch (TASK-001.md:61-63).
    `runSessionStop` (`templates/.omp/hooks/pre/ukit-bridge.js:489-506`) is the second, independent
    caller of `evaluateCompletion` and calls only `incrementContinuation`, which does **not** write
    `notified` (`execution-ledger.mjs:288-298`). So in omp: cap hit → `finalNotice`, `continue:true`
    → count becomes 7, `notified` still unset → next stop re-fires `finalNotice` → unbounded
    continuation loop, in the exact harness this cycle exists to fix. TASK-004 §Required behaviour
    item 3 (TASK-004.md:68-71) is silent on `markNotified`, and its case 4 injects `ledger`
    explicitly (so `suppliedLedger !== undefined` and nothing persists), meaning no test in §4 can
    catch this. Fix: TASK-004 must call `markNotified(projectRoot, payload, ledger)` when
    `evaluation.finalNotice === true`, before returning `{ continue: true }`, under the same
    `suppliedLedger === undefined` guard the continuation bookkeeping already uses; add a case
    asserting the ledger write, and a §6 acceptance bullet for it.
  - Minor: §1 line 42-44 cites `.claude/ukit/skill-router-state.json` as live proof of RC1. It now
    reads `executionMode: "local-fix"`, `missingEvidence: ["write-evidence"]` — the file is
    per-turn state and is not reproducible evidence. RC1 is independently proven from source
    (`execution-ledger.mjs:12` + `taskRouting.js:414,610`, both re-verified); mark the citation as a
    snapshot or drop it.

CONSISTENCY:
  - **Stale cross-references to the C8 `TODO(verify)`.** §1 (line 82-85), §3 D3 (line 181), §7
    (line 297) and Known gaps (line 330) all cite `docs/AI_HANDOFF/tasks/TASK-004.md:66-77`. That
    path is now *this* cycle's TASK-004; the C8 text lives at
    `docs/AI_HANDOFF/archive/cycle-8/TASK-004.md:66-77` (verified), which is what TASK-002.md:52,58
    correctly cites. An executor following PLAN's ref reads the wrong document. Repoint all four.
  - Minor: §1 "Success" (line 99-100) states "Zero-output stalls stop happening" unconditionally,
    while Known gaps concedes the RC3 path is unproven — if omp drops `steer` post-compaction and
    emits no `session_stop`, that stall survives this cycle. Qualify §1 to match §6's STATUS bullet.

CLARITY:
  - none. RC1/RC2/RC3 were each re-verified against source and are load-bearing, not decorative:
    `map-impact` really is absent from `IMPLEMENT_MODES` while its contract declares three evidence
    items; the cap really does dead-end at `pi.logger?.warn` (ukit-bridge.js:492); and
    `hookContextMessage` really does hardcode `display: false` (ukit-bridge.js:340-346), so omp has
    no visible channel. Every fix in §3 maps onto one of those three lines.

SCOPE:
  - Clean. Task graph verified: TASK-004 depends on TASK-001 + TASK-002 and sits alone in wave 2, so
    `ukit-bridge.js` / `ompHookBridge.test.js` (TASK-002, wave 1) are never co-edited in one wave.
    No same-wave file collision exists in INDEX.md's ownership table.

YAGNI:
  - Clean. Three root causes → five tasks with no speculative surface; §2's out-of-scope list
    explicitly declines the tempting over-reaches (raising `MAX_CONTINUATIONS`, force-continuing
    `review-release`, cancelling compaction). D5/TASK-003 is the only marginal item (one RULES.md
    rule plus two guard tests) and earns its place as the non-code fallback with a line ceiling.

NOTES: The residual "omp not installed" risk is acceptable as framed — D3 keeps `nextTurn` verbatim
and D2's final-notice rides the model's own message, so a false omp premise degrades to today's
behaviour, not worse. The one blocking item is the `markNotified` gap above: it converts D2's
"can never loop" guarantee into a loop on the omp path, and no test in §4 would detect it.

### Round 1 revision — 2026-08-29 · planner · claude-opus-5

BLOCKING — `markNotified` on the `runSessionStop` path. Accepted in full; the finding is correct and
the defect was mine. D2 (§3) is rewritten: persisting `notified` is now a contract obligation on
**both** callers of `evaluateCompletion`, not a CLI detail. `TASK-004` §Required behaviour item 3 now
carries the literal branch —

```js
if (suppliedLedger === undefined) {
  try {
    if (evaluation.finalNotice) await markNotified(projectRoot, payload, ledger);
    else await incrementContinuation(projectRoot, payload, ledger);
  } catch (error) { pi.logger?.warn?.(`[UKit] continuation bookkeeping failed open: ${error?.message || error}`); }
}
```

— plus a "Why this is not optional" note stating the loop. Two test cases were added rather than one,
because the reviewer's second observation (case 4 injects `ledger`, so `suppliedLedger !== undefined`
and nothing is written) means an injected-ledger test can never prove persistence: **case 8** drives
two real `runSessionStop` calls against a temp project root and asserts the ledger file gains
`notified: true` and that the second call returns `undefined`; **case 9** covers fail-open on an
unwritable ledger directory (skipped on win32). Case 4 is annotated in place as *not* proving
persistence so a future reader does not mistake it for coverage. §4 gained a matching row and §6 a
matching acceptance bullet. TASK-001 took the two permitted contract corrections: `markNotified` is
declared a **named export**, and `evaluateCompletion` is declared to stay pure — persistence is
always the caller's job, which is what makes the two-caller obligation stateable at all.

MINOR — all three applied. (a) The four `docs/AI_HANDOFF/tasks/TASK-004.md:66-77` citations in §1,
§3 D3, §7 and Known gaps now point at `docs/AI_HANDOFF/archive/cycle-8/TASK-004.md`, matching
TASK-002's already-correct form. (b) §1's `skill-router-state.json` citation is demoted to a dated,
explicitly non-reproducible snapshot that was the original *lead*; RC1 is re-grounded on
`execution-ledger.mjs:12` + `taskRouting.js:414,610` alone, so nothing load-bearing rests on a
per-turn file. (c) §1 "Success" is split: RC1 and RC2 are claimed closed outright, RC3 is claimed
closed on UKit's side and explicitly conditional on the unverified omp premises, which is what Known
gaps already conceded.

TASK-002, TASK-003 and TASK-005 were not touched. No source file changed — this remains planning
only. Wave plan is unchanged: wave 1 = TASK-001/002/003, wave 2 = TASK-004, wave 3 = TASK-005.

### Round 3 — findings applied without re-review — 2026-08-29 · planner · claude-opus-5

Round 2 returned Issues Found and confirmed the round-1 blocker closed on the omp/`runSessionStop`
side. Its remaining finding was that the identical hole was still open one level down, on the CLI
`--evaluate-stop` caller in `main()` — TASK-001's territory. Per the loop cap (2 review rounds), the
finding is applied directly here with no third review dispatch. Changed, exactly:

1. **`docs/AI_HANDOFF/tasks/TASK-001.md` §Required behaviour** — `main()`'s `--evaluate-stop` branch
   now carries the literal mutually-exclusive block, same shape as TASK-004's `runSessionStop`:
   `if (result.finalNotice) await markNotified(...) else await incrementContinuation(...)`, followed
   by the unchanged `process.stdout.write` of `{"decision":"block",…}`. A "Why exclusivity is
   load-bearing" paragraph states the failure: `main()` reads `ledger` once and both writers spread
   that one snapshot, so `incrementContinuation` running after `markNotified` writes back
   `{...notified-unset, continuationCount: 7}` and the notice re-fires on every stop — round 1's omp
   loop, reproduced on Claude Code's CLI path.
2. **TASK-001 case 9 added** (`--evaluate-stop persists notified, so the notice does not refire`) —
   a real temp-root CLI case, not an injected-ledger one. It pre-seeds
   `.ukit/storage/cache/exec-ledger/sess-9.json` to `{requestKey:'req-1', continuationCount: 6}`,
   runs `--evaluate-stop` twice through the existing `runLedger()` helper, and asserts: first run
   prints `{decision:'block'}` with `Tell the user` in the reason and leaves the file at
   `notified: true`, `continuationCount: 6`, `requestKey: 'req-1'`; second run prints nothing. The
   `continuationCount === 6` assertion is the exclusivity guard — a future "safe" call to both
   writers makes it 7 and turns the case red. The `requestKey` assertion is the merge-semantics
   guard. Case 9 is listed RED-today alongside cases 1 and 7; case count 8 → 9 throughout
   (§Test Files, §Acceptance).
3. **§6 bullet 4 repointed** from TASK-001 case 4 to TASK-001 case 9, and reworded to require that
   each caller's proof "drives its own caller against a real on-disk ledger, not an injected one".
   Case 4 is annotated in TASK-001 as covering only the pure function's *read* of the flag, with a
   `@reviewer` note rejecting any consolidation of cases 4 and 9. A second §6 bullet was added for
   the mutual-exclusivity guarantee at both callers.
4. **`markNotified` merge semantics made explicit** — `{ ...current, notified: true, updatedAt }`,
   mirroring `incrementContinuation` (`execution-ledger.mjs:289-299`), with an explicit prohibition
   on writing a bare `{ notified: true }` that would drop `requestKey` / `continuationCount` /
   `writeSucceeded` and reset the gate. Recorded in TASK-001 §Required behaviour and §Interfaces.
5. **`PLAN.md` §3 D2** gained the mutual-exclusivity rule as a design decision rather than a
   per-task detail, since it binds both callers; §4 gained the CLI-path duplicate row; TASK-004
   case 8 gained the matching `continuationCount === 6` assertion so the same guard exists on the
   omp side.

TASK-002, TASK-003 and TASK-005 untouched. No source file changed. Wave plan unchanged. Plan is
final and ready for P3.

### Round 2 — 2026-08-29 · claude-opus-5 (`unic-smart`, per `handoff.reviewer.model`)
Status: Issues Found

COMPLETENESS:
  - **Round 1's blocking finding is genuinely closed on the omp side.** Verified against source, not
    the summary: TASK-004 §Required behaviour item 3 now carries the literal
    `if (evaluation.finalNotice) markNotified else incrementContinuation` branch inside the existing
    `suppliedLedger === undefined` guard (`ukit-bridge.js:496-502`), and case 8's fixture is
    genuinely un-injected — event `{ session_id:'sess-1' }` flows `runtimeMetadata` →
    `buildHookPayload` → `sessionIdentity` → `ledgerPath` = `.ukit/storage/cache/exec-ledger/sess-1.json`,
    and `readRouteState` really reads `.claude/ukit/skill-router-state.json`, both matching the
    fixture exactly. Second call → `continuationCount 6 >= MAX_CONTINUATIONS`, `notified: true` →
    `continue: false` → `undefined`. The case is RED without `markNotified` and bounds the loop.
  - **The same hole is still open on the *other* caller — the `--evaluate-stop` CLI branch — and §6
    now claims a test covers it when none does.** §6 bullet 4 cites "TASK-001 case 4" as the test
    that proves the CLI caller persists `notified`. TASK-001 case 4 is a *pure* `evaluateCompletion`
    unit test with an injected `ledger` (`TASK-001.md:80`, `Test Files` line 88 confirms cases 1-6
    import the function directly) — it never enters `main()`, never writes a file, and cannot observe
    `markNotified`. This is structurally the identical mistake Round 1 flagged for TASK-004 case 4,
    and the revision reintroduced it as an acceptance claim.
    Compounding it, `TASK-001.md:62-64` specifies only that `markNotified` is called "before
    printing" — it does not make `markNotified` and `incrementContinuation` mutually exclusive or
    order them. `incrementContinuation` spreads the *stale in-memory* `ledger`
    (`execution-ledger.mjs:290-297`), so the natural edit of inserting `markNotified` at the top of
    the existing `if (result.continue) {` block yields: markNotified writes `notified: true`, then
    incrementContinuation overwrites the file with `{...stale, continuationCount: 7}` and **no
    `notified`** → next stop re-fires `finalNotice`, unbounded — the Round 1 defect, relocated to
    Claude Code. Fix (two edits, both in TASK-001):
    (a) §Required behaviour: state the branch explicitly, mirroring TASK-004 —
    `if (result.finalNotice) await markNotified(...); else await incrementContinuation(...);` — and
    say that `markNotified` must be the last write in the branch;
    (b) add a CLI test case to the existing temp-root `describe` (alongside case 7): seed the ledger
    at `continuationCount: 6`, run `--evaluate-stop`, assert stdout is `{"decision":"block"}` **and**
    the on-disk ledger has `notified === true`; run it a second time and assert stdout is empty.
    Then repoint §6 bullet 4 at that case instead of case 4.
  - Minor: `markNotified`'s merge semantics are unspecified (`TASK-001.md:57-58` says only "persists
    `notified: true`"). Writing `{ notified: true }` alone would drop `requestKey`/`continuationCount`
    and silently reset the cap. TASK-004 case 8 would catch it, but stating `{...current, notified: true }`
    (the `incrementContinuation` shape) removes the guessing.

CONSISTENCY:
  - Minor fixes (a) and (b) verified applied and *correct*, not just present: all four citations now
    read `docs/AI_HANDOFF/archive/cycle-8/TASK-004.md` (§1 line 86, §3 D3 line 209, §7 line 330,
    Known gaps line 364), and the archived file's lines 66-69 / 70-77 do carry the idempotence
    statement and the `TODO(verify)` respectively. No `docs/AI_HANDOFF/tasks/TASK-004.md:66-77`
    reference survives outside the Round 1 log itself. Fix (c) applied: §1 "Success" (lines 101-112)
    now splits RC1/RC2 (closed outright) from RC3 (closed on UKit's side, explicitly conditional),
    matching Known gaps and §6's STATUS bullet. The `skill-router-state.json` citation is demoted to
    a non-reproducible lead with "Do not cite it as proof" — RC1 now rests only on
    `execution-ledger.mjs:12` + `taskRouting.js:414,610`, both re-verified this round.
  - No PLAN/task drift introduced: §4's new row matches TASK-004 case 8 field-for-field, §6's
    TASK-004 half is accurate, INDEX.md's wave/ownership table is unchanged and still collision-free.

CLARITY:
  - none. TASK-004's "Why this is not optional" note and the case-4-proves-nothing annotation are the
    right shape — they state the failure mode rather than the rule, so an executor cannot satisfy the
    letter and miss the point.

SCOPE:
  - Clean. The revision added exactly two test cases and one branch; no new target file, no new
    dependency edge, no wave change. Case 9 (fail-open on an unwritable ledger dir) is proportionate,
    not creep. Note it is a no-op under root as well as on win32 — only win32 is currently skipped.

YAGNI:
  - Clean. TASK-001's `evaluateCompletion`-stays-pure constraint does **not** conflict with anything
    TASK-004 needs: TASK-004 consumes the returned `finalNotice` flag and does its own persistence
    via the named `markNotified` export, so purity is what makes the two-caller obligation stateable
    rather than an obstacle to it.

NOTES: The omp half of Round 1's finding is properly closed and case 8 is real coverage. The residual
issue is its mirror image: the Claude Code CLI caller still has no test proving it persists `notified`,
and no stated ordering against `incrementContinuation`'s stale-ledger overwrite — two small TASK-001
edits close it. Apply directly; no third review round is needed to confirm.
