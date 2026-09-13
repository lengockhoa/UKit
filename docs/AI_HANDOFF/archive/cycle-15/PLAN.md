# PLAN — Cycle C15: close the silent-stop class + publish 2.3.20

## §1 Intent

User report (Vietnamese): "Vẫn còn bị lỗi đứng im" — AI sessions still silently idle mid-task
whenever used: the model ends its turn prematurely right after tool results, the Stop hook
(completion gate) fires, hits a silent-release path, emits **no block decision**, and the session
idles until the user types a nudge ("tiếp").

Root cause, verified in-repo (2026-09-13):

1. `templates/.claude/ukit/runtime/execution-ledger.mjs` still has silent-release paths after C14
   removed only the `stop_hook_active` valve:
   - `:948-957` — main `--evaluate-stop` dispatch has **no final `else`**: any evaluation result
     with `{continue:false, notify:false}` (and not `capped`) writes nothing at all → Stop allowed,
     fully silent. **The core defect.**
   - `:730` — invisible blocker (`ledger.blocker.visible !== true`) returns
     `{continue:false, notify:false}` → silent via the no-else path.
   - `:732-734` — `evidence.length === 0` (route missing/short `completionEvidence`) returns
     `{continue:false, notify:false}` → silent via the no-else path.
   - `:911` — `JSON.parse(await readStdin())` throws on malformed stdin → `.catch` at `:978-981`
     writes stderr + exit 1, **no decision** → Stop allowed; stderr from a Stop hook is not a
     reliable user surface.
   - `:933-939` / `:116-123` — lost route state (`!state` with ledger activity, including
     session_id mismatch → `readRouteState` null) ends the turn with a `systemMessage` only. This
     is already the C14-approved loud-release shape (message names the loss + how to resume) and
     stays, but it must be pinned by the contract tests below.
2. Fail-open wrappers: `templates/.claude/hooks/completion-gate.sh:8-10` and
   `record-execution.sh:8-10` `exit 0` **silently** when the runtime script is missing.
3. omp equivalent: `templates/.omp/hooks/pre/ukit-bridge.js:648-653` releases a reentrant stop
   with a non-blocking `sendContext` notice + `return undefined` (C14 did not touch it). omp's
   block shape is `{continue:true, additionalContext}` (`:661-664`); its bounded loud release
   already exists at `:615-634` (capped / visible blocker).
4. Distribution: npm latest = **2.3.19** — published to npm today, 2026-09-13, mid-cycle
   (registry verified); it carries the C14 valve removal but none of the C15 paths above. The
   user's EPortal project runs on a **different Mac** (`/Users/lenk/DATA/...` does not exist on
   this machine) on a long-stale install — screenshot-verified **UKit 2.3.0** — so it predates
   the completion-gate line entirely and exhibits every defect class above. The user's frozen
   session is **VSCode + Claude Code extension** (user-confirmed).
   This repo's own `.ukit/storage/config.json` still records `"version": "2.3.18"` (stale vs
   package.json 2.3.19); CHANGELOG.md documents 2.3.19.

Success = (a) in `templates/.claude/**` + `templates/.omp/**`, every stop evaluation (routed or
not) ends in exactly one of **three** outcomes — **block with an actionable reason** (bounded
by the existing `MAX_CONTINUATIONS` cap / visible verification-loop blocker — no new config
knobs), **loud release** (user-visible `systemMessage` naming why the session stopped early and
how to resume), or **silent success** (all completion evidence satisfied, or the session was
never routed — emitting nothing is then correct, not a defect, and §4 pins it) — and wrapper
scripts never exit silently when the runtime is missing; (b) 2.3.20 is prepared and
dry-run-verified so the orchestrator can publish it, **completing the silent-stop release class
on top of the already-published 2.3.19** (which carried the C14 valve removal); `ukit update`
then delivers the whole class to stale installs such as the EPortal Mac at 2.3.0.

User decisions from P0 (binding, recorded verbatim per RULES): publish 2.3.20 to npm **after**
review approval — the orchestrator runs real `npm publish` at R5; the release TASK itself runs
only `npm publish --dry-run` (implementers work in pre-approval worktrees). **Release Policy
(user-mandated, permanent, REPO-ONLY — persisted by the orchestrator at the top of root
CLAUDE.md + AGENTS.md and in docs/PROJECT.md; templates/CLAUDE.md + templates/AGENTS.md are
deliberately clean so the policy never ships to installed projects):** latest code must always
be on npm; every version bump ships `npm publish` in
the same cycle; npm and git always hold the same latest version (`npm view @ngockhoale/ukit
version` == `package.json` after publish); never ask the user for publish permission — approval
permanently granted; git is tracking only, npm is the distribution channel; users pull via
`ukit update`. Do NOT touch
EPortal or any project outside this repo; after publish the user runs `ukit update` on the other
Mac. C15 scope is this repo only.

## §2 Scope

**In-scope**
- `templates/.claude/ukit/runtime/execution-ledger.mjs` (+ gitignored live twin
  `.claude/ukit/runtime/execution-ledger.mjs`, byte-identical — C14 precedent: template↔twin is
  one logical unit) — never-silent stop contract, crash-bounded evaluate.
- `templates/.claude/hooks/completion-gate.sh`, `templates/.claude/hooks/record-execution.sh`
  (+ live twins) — fail-loud wrappers.
- `templates/.omp/hooks/pre/ukit-bridge.js` (+ live twin) — reentrant stop gets the same
  never-silent treatment as the ledger CLI.
- Tests: extend `tests/hooks/executionLedgerCli.test.js`; extend `tests/hooks/ompHookBridge.test.js`;
  new `tests/hooks/completionGateWrapper.test.js`; extend `tests/core/packageVersion.test.js`.
- Release record 2.3.20: `package.json`, `tests/core/packageVersion.test.js` pin,
  `.ukit/storage/config.json` (untracked local runtime state — sync 2.3.18 → 2.3.20;
  `templates/ukit/storage/config.json` uses the `{{ukit.version}}` placeholder and needs no edit),
  `CHANGELOG.md`, `docs/WORKLOG.md`, `docs/STATUS.md`,
  `scripts/release/verify-release.mjs` (new opt-in `--post-publish` registry-parity step:
  `npm view @ngockhoale/ukit version` must equal `package.json` — local steps unchanged without
  the flag).

**Out-of-scope**
- EPortal / any machine outside this repo (user decision; remediation there = `ukit update`
  after 2.3.20 is published).
- Release Policy text persistence — ALREADY DONE by the orchestrator, REPO-ONLY placement:
  top of root `CLAUDE.md` + root `AGENTS.md` ("applies to THIS UKit repo only") and top of
  `docs/PROJECT.md` (mergeStrategy: skip). `templates/CLAUDE.md` + `templates/AGENTS.md` are
  deliberately CLEAN — the policy must not distribute to installed projects. No C15 task may
  re-edit those five files or duplicate the section, and TASK-025's CHANGELOG/STATUS must not
  describe the policy as user-facing (maintainer/repo workflow only).
- `token-utils.mjs` withFileLock fail-open (`:182`) — cited by the investigation but a separate
  concern; the C15 contract does not depend on it (crash counter tolerates a failed lock by
  failing safe, see §3). Queued, not planned this cycle.
- The gateway/transport-level stalls (C11 territory); the VSCode client itself.
- Real `npm publish` (orchestrator R5 — Release Policy makes it mandatory, never ask) and the
  post-approval `npm view` parity check (§6, TASK-025's `--post-publish` step).

**CONSTRAINT — same-wave file exclusivity:** the three wave-1 tasks own disjoint file sets —
TASK-022: `execution-ledger.mjs` + its twin + `executionLedgerCli.test.js`; TASK-023: both `.sh`
wrappers + their twins + `completionGateWrapper.test.js`; TASK-024: `ukit-bridge.js` + its twin
+ `ompHookBridge.test.js`. No overlap. TASK-025 (wave 2) owns the release files, disjoint from
all three. The validator (`maxTargetFiles=3`) forced the original TASK-023 to split along the
only real seam — the two harnesses share no code and no test file (task-budget validator,
2026-09-13).

## §3 Approach

**Contract (TASK-022):** `--evaluate-stop` must end every stop evaluation in exactly one of the
three outcomes of §1(a): (a) `{"decision":"block","reason":…}` — bounded by the existing
`MAX_CONTINUATIONS = 6` cap (`:15`) with its final-notice → capped visible release, or the
visible verification-loop blocker; (b) a loud release: `{"systemMessage":…}` that says the
session stopped early, names why, and tells the user how to resume; or (c) **silent success** —
stdout stays empty — when the route is present and ALL completion evidence is satisfied (§4
happy-boundary pin: "stdout empty (unchanged)"). Silence is a defect ONLY outside (c).
Mapping per defect path:
- No-else default (`:948-957`): the dispatch must recognize outcome (c) BEFORE the final `else`
  — the all-evidence-satisfied result (the `missingEvidence.length === 0` return, today shaped
  `{continue:false, notify:false, missingEvidence:[]}` at `:744-745`) must be marked (e.g. a
  `complete: true` flag) and emit nothing; the final `else` is loud only for results that are
  neither block, nor capped/notify, nor complete. Today's clean-stop silence flows through
  exactly that swallowed shape, so (c) must be detected explicitly — a bare loud final `else`
  would catch it and fail the §4 happy-boundary pin.
- Invisible blocker (`:730`): return `notify:true` instead of `notify:false` → falls into the
  existing `:952-956` loud branch (stderr + systemMessage naming the blocker). Deliberately
  **not** a block: a permission-decision stop must not loop; it must merely not be silent.
- Empty evidence (`:732-734`): return `notify:true` → same loud branch, message names that the
  route carries no completion evidence and how to resume. Not a block: with no evidence list
  there is no actionable block reason, so blocking would loop unboundedly.
- Lost route state (`:933-939`, incl. session_id mismatch via `:116-123`): behavior kept (already
  a loud release with resume instruction) and pinned by regression tests so it can never rot
  back to silence.
- Crash path (`:911` → `:978-981`): dispatch the `--evaluate-stop` flag before parsing stdin, and
  wrap parse+evaluate in a bounded crash handler: persist a crash counter under the existing
  `.ukit/storage/cache/exec-ledger/` directory (per project root; session id is unavailable when
  stdin is malformed) — crash → `{"decision":"block", reason: …crash detail…}`; after a
  hard-coded threshold (const, `MAX_CONTINUATIONS` style — **no new config knobs**) → loud
  systemMessage release naming the crash and `ukit install` as the remedy; a successful evaluate
  resets the counter. If the counter file itself cannot be written, fail **safe** (block) —
  still loud, never silent. `--record` keeps today's stderr+exit-1 fail-open (a lost receipt is
  re-minted by the next tool call; the gate remains the last line of defense).

**Wrappers (TASK-023):** when `$SCRIPT` is missing, the `.sh` wrappers print
`{"systemMessage":"UKit … runtime missing … run: ukit install"}` and exit 0; a non-zero node exit
gets the same loud treatment (pass-through of node stdout stays untouched in the happy path).

**omp bridge (TASK-024):** delete the early reentrant release at `ukit-bridge.js:648-653`: a
reentrant stop falls through to the normal continuation bookkeeping (`:654-660`) and returns
`{continue:true, additionalContext}` (omp's block), bounded by the same `MAX_CONTINUATIONS` cap;
cap exhaustion releases through the existing `:615-634` loud path (`sendContext` display:true +
`logger.warn`). Vibecode keeps pushing (parity with the CLI). This mirrors C14's CLI fix one
harness over.

**Release (TASK-025):** version 2.3.20 in `package.json` + `packageVersion.test.js` pin + a new
cross-file consistency assertion (config.json version === package.json version), CHANGELOG entry
framed as closing the whole silent-stop release class **on top of the already-published 2.3.19**
(published 2026-09-13, carrying the C14 valve removal), WORKLOG + STATUS refresh,
`npm publish --dry-run` + `yarn release:verify`
(all local steps: artifact smoke, core suite, `npm pack --dry-run`), plus a new opt-in
`--post-publish` step in `scripts/release/verify-release.mjs` asserting
`npm view @ngockhoale/ukit version` === `package.json` (the Release Policy invariant, runnable
only after the orchestrator's R5 publish — local default mode untouched). Real publish =
orchestrator R5 (mandatory per Release Policy, never ask), never the task.

**Alternatives rejected:** (1) make invisible blockers block — rejected: permission stops would
self-sustain a block loop; loud release preserves the C9-C14 design that the model's own reply
names the permission. (2) block on empty evidence — rejected: no actionable reason exists; would
hang clean `review-release`-style routes. (3) force-block lost-route-state — rejected by C14
review; nothing actionable to say beyond the resume instruction that is already emitted.
(4) new config knob for the crash threshold — rejected by P0: reuse existing const style.

## §4 Test Plan (TDD)

Regression = RED against current code for every silent path; happy paths pin the loud-but-clean
releases so the fix does not over-block.

| Type | Test Name | Expected |
|------|-----------|----------|
| regression (T22) | `--evaluate-stop` with an invisible blocker emits a loud release, not silence | stdout parses to JSON with `decision` undefined and `systemMessage` containing the blocker detail (RED today: stdout empty) |
| regression (T22) | `--evaluate-stop` with a route that has no completionEvidence emits a loud release | stdout JSON `systemMessage` contains "no completion evidence" + resume hint (RED today: stdout empty) |
| regression (T22) | lost route state + ledger activity still ends loud (pin C14 behavior) | stdout JSON `systemMessage` matches /route state .* lost/i (existing test kept green) |
| regression (T22) | malformed stdin blocks instead of exiting silently | stdout JSON `decision:"block"`, reason contains crash detail; exit 0 (RED today: no stdout, exit 1) |
| edge-boundary (T22) | crash counter: bounded blocks then loud release | crashes 1..(threshold−1) → block; crash ≥ threshold → `decision` undefined, `systemMessage` contains crash + "ukit install"; a clean evaluate resets the counter to blocks again |
| happy-boundary (T22) | clean stop stays silent (no over-blocking) | route with all evidence satisfied → stdout empty (unchanged) |
| regression (T23) | completion-gate.sh with runtime missing is loud | stdout JSON `systemMessage` contains "ukit install"; exit 0 (RED today: silent exit 0) |
| regression (T23) | record-execution.sh with runtime missing is loud | same as above (RED today) |
| edge-failure (T23) | wrapper with a failing runtime script is loud | stubbed script exits 1 → stdout JSON `systemMessage`, exit 0; happy path pass-through unaffected |
| regression (T24) | omp reentrant stop blocks instead of releasing | `runSessionStop` with a reentrant fingerprint returns `{continue:true}` with `additionalContext` (RED today: `undefined`) |
| edge-boundary (T24) | omp reentrant loop is bounded by the cap, then releases loud | driven to cap → `undefined` return + `sendContext` message containing the cap reason |
| edge-state (T24) | omp vibecode reentrant keeps blocking | `{continue:true}` with no early release |
| happy (T25) | version pin updated | `tests/core/packageVersion.test.js` expects `2.3.20`, semver-shape test green |
| edge-consistency (T25) | runtime config version matches package version | `.ukit/storage/config.json` `version === pkg.version` (new assertion) |
| verification (T25) | publish dry-run + release gate | `npm publish --dry-run` exit 0; `yarn release:verify` all steps pass |
| verification (T25) | registry parity after R5 (orchestrator) | `node scripts/release/verify-release.mjs --post-publish` exits 0: `npm view @ngockhoale/ukit version` === `2.3.20` |

## §5 Verification Commands

Project scripts (package.json): `test` (vitest run), `test:release-core`, `test:artifact`,
`release:verify`. **No lint or typecheck script exists in this repo — N/A, stated explicitly;**
the closest gate is the vitest suite itself.

Per-task narrowed commands live in each TASK file (Test selection per RULES: targets under
`templates/.claude/**`/`templates/.omp/**` resolve by path convention to `tests/hooks/*`;
TASK-025's `scripts/` target has no `tests-map.json` entry, so its floor is
`yarn test:release-core`, satisfied inherently because its `yarn release:verify` gate runs
exactly that suite). Wave/cycle boundary regression net: full `yarn test` at each wave boundary
and at cycle end (run by implement/review commands, not per-task).

```bash
# TASK-022
yarn vitest run tests/hooks/executionLedgerCli.test.js
diff templates/.claude/ukit/runtime/execution-ledger.mjs .claude/ukit/runtime/execution-ledger.mjs
# TASK-023
yarn vitest run tests/hooks/completionGateWrapper.test.js
diff templates/.claude/hooks/completion-gate.sh .claude/hooks/completion-gate.sh
diff templates/.claude/hooks/record-execution.sh .claude/hooks/record-execution.sh
# TASK-024
yarn vitest run tests/hooks/ompHookBridge.test.js
diff templates/.omp/hooks/pre/ukit-bridge.js .omp/hooks/pre/ukit-bridge.js
# TASK-025
yarn vitest run tests/core/packageVersion.test.js
npm publish --dry-run
yarn release:verify   # closing release gate (artifact smoke + core suite + npm pack --dry-run)
# orchestrator-only, after R5 publish (Release Policy invariant):
node scripts/release/verify-release.mjs --post-publish
```

## §6 Acceptance

- [ ] Every routed-session stop **with unmet completion evidence** in `execution-ledger.mjs --evaluate-stop` ends in block-with-reason or loud systemMessage — TASK-022 tests prove it; silence outside the §1(a) silent-success outcome is asserted against.
- [ ] Malformed-stdin crash is bounded-blocked, then loudly released after the threshold — TASK-022.
- [ ] `completion-gate.sh` / `record-execution.sh` never exit silently on missing/failing runtime — TASK-023.
- [ ] omp reentrant stop blocks like the CLI and releases loud only at the cap — TASK-024.
- [ ] Clean stops (all evidence satisfied; never-routed sessions) stay silent (free of noise) — existing tests stay green.
- [ ] `package.json` = 2.3.20 everywhere pinned (incl. `.ukit/storage/config.json`), CHANGELOG/WORKLOG/STATUS updated, `npm publish --dry-run` + `yarn release:verify` pass — TASK-025.
- [ ] Post-approval, orchestrator-only (R5, mandated by Release Policy — never ask): real `npm publish`, then `node scripts/release/verify-release.mjs --post-publish` (i.e. `npm view @ngockhoale/ukit version` → `2.3.20`); then user runs `ukit update` on the EPortal Mac.

## §7 Global Constraints

- Version: release is exactly `2.3.20`; `templates/ukit/storage/config.json` keeps its `{{ukit.version}}` placeholder (do not hardcode).
- Dependencies: no new npm dependencies, no new config knobs — reuse `MAX_CONTINUATIONS`-style hard-coded consts.
- Naming/copy: user-facing gate messages name the cause and the remedy (`ukit install` / "send the task again"); English, matching existing gate copy.
- Byte hygiene: preserve UTF-8 no-BOM + LF; live twins under `.claude/` and `.omp/` (gitignored) must stay byte-identical to their templates after each task — enforced by the per-task `diff` commands in §5 / each wave-1 TASK file's Verification Commands (review-time check; twins are gitignored so no test can cover them).
- Platform: bash wrappers must keep `#!/bin/bash` + POSIX-safe syntax; node runtime files stay ESM `.mjs`/`.js` consistent with their module.
- Scope: no file outside the §2 ownership table; no real `npm publish` from any task (worktrees are pre-approval).

## Planner Report
PLANNER_MODEL: bao-opus

## Planner Self-Audit
Checklist: 12/12 pass
Fixed during audit: (1) task-budget validator returned `needs_breakdown` (`maxTargetFiles=3`) on
the combined wrappers+omp task → split into TASK-023 (Claude wrappers) and TASK-024 (omp bridge)
along the only real seam — different harnesses, disjoint files and tests; release renumbered
TASK-025 (wave 2, deps 022+023+024); (2) TASK-025 still exceeds `maxTargetFiles` (7 entries) —
documented dismissal in its Discussion: a release record IS a multi-small-file deliverable
(C13 TASK-019 / C14 TASK-021 precedent ran the same shape through full review); splitting it
would risk version drift between pieces; (3) folded Release Policy additions (coordinator,
binding): policy files are already persisted by the orchestrator and are out of every task's
scope; `--post-publish` registry-parity step added to `verify-release.mjs` under TASK-025 with
orchestrator-only execution; (4) tightened TASK-022 crash-counter spec to fail-safe (block) on
counter-write failure; (5) `.ukit/storage/config.json` sync marked untracked local state;
`templates/ukit/storage/config.json` needs no edit (placeholder); (6) added the clean-stop
stays-silent pin to §4 so the fix cannot over-block.
Known gaps: the C15 in-repo fixes guarantee the gate never releases silently in UKit-installed
projects, but they cannot reach the user's other Mac until the orchestrator's R5 publish + the
user's `ukit update`; `token-utils.mjs` lock fail-open is deliberately deferred (§2). Sessions
frozen *before* the update stay frozen — no retroactive repair is possible from this repo.
The `--post-publish` registry check is not unit-testable offline (hits the live registry); it is
verified by the orchestrator at R5, stated in TASK-025.

## Plan Review Log
<!-- Reviewer appends rounds here. Planner leaves this section empty. -->


### Round 1 — 2026-09-13 · bao-opus (handoff.reviewer.model: unic-smart / smart tier)
Status: Issues Found
Revisions applied 2026-09-13 (planner): all 5 findings fixed — npm narrative reframed (2.3.19
published today; 2.3.20 completes the class), EPortal corrected to 2.3.0, third outcome
(silent success) added to §1(a), clean-stop row relabeled happy-boundary, twin-parity `diff`
commands added to §5 + TASK-022/023/024 with §7 enforcement note.

COMPLETENESS:
  - PLAN.md:231 vs §5 — §7 mandates template↔live-twin byte-identity "after each task", but no
    §5 verification command checks it (cmp/diff against the gitignored twins). Add a twin-parity
    check to each wave-1 task's verification commands, or name the existing mechanism that
    enforces it; otherwise the constraint is unenforceable at review time.
CONSISTENCY:
  - PLAN.md:34-39, 45-47, 148-150 — STALE vs verified registry state: plan claims "npm latest =
    2.3.17 … 2.3.18 and 2.3.19 were never published (E404)", but 2.3.19 WAS published mid-cycle
    today (npm latest is now 2.3.19). Downstream damage: TASK-025's mandated CHANGELOG framing
    "the first-actually-published note (2.3.18/2.3.19 never reached npm)" and §1 success (b)
    "the first fix that ever reaches a user machine via npm" would ship a factually false,
    user-facing changelog. Fix: restate §1.4 and reframe 2.3.20 as completing the silent-stop
    class on top of an already-published 2.3.19 (which carried the C14 valve removal); drop the
    "first ever published" claim everywhere it appears.
  - PLAN.md:37 — "i.e. it runs 2.3.17" for the user's other Mac contradicts the verified fact
    that it runs UKit 2.3.0 (installed long ago, never updated). Motivation text only — the
    remediation (user runs `ukit update` after 2.3.20 publishes) is unaffected — but correct it
    so the plan's "verified in-repo" section stays trustworthy.
  - PLAN.md:41-47 vs 176, 222 — §1 success (a) says every routed-session stop ends in "exactly
    one of two outcomes" (block or loud release), while §4's clean-stop pin and §6 bullet 5
    require fully-satisfied stops to emit nothing. State the third outcome (silent success when
    all completion evidence is satisfied) in §1 so a literal implementer does not add noise to
    clean stops to satisfy the two-outcome wording.
CLARITY:
  - PLAN.md:176 — table row type "edge-malformed-input" mislabels the clean-stops-stay-silent
    test; it is an edge/happy boundary case, not malformed input. Relabel to avoid skewing the
    minTestsEdgeCase category count (must be 2 distinct kinds).
SCOPE:
  - none
YAGNI:
  - none

NOTES: The engineering core is sound and correctly targets every verified silent path (no-else
default :948-957, invisible blocker :730, empty evidence :732-734, parse crash :911, omp
reentrant :648-653) with bounded fail-safe design, no new config knobs, and an explicit
lint/typecheck N/A statement per gate rules. The single must-fix before task execution is the
stale npm-release narrative feeding TASK-025's changelog framing; the rest are one-line plan
edits. Planner Report footer left untouched per protocol (PLAN_REVIEW only on Approved).

### Round 2 — 2026-09-13 · bao-opus (handoff.reviewer.model: unic-smart)
Status: Issues Found

COMPLETENESS:
  - none
CONSISTENCY:
  - PLAN.md:114-122, 228 — the Round-1 three-outcome fix was applied to §1 (43-48) only; the
    two-outcome "silence is a defect" contract survives in two load-bearing places and
    contradicts §1(a), §4 row 6 (clean stop → "stdout empty (unchanged)") and §6 bullet 5:
    (1) §3 contract still reads "for every routed-session stop … exactly one outcome … (a) or
    (b) … Silence is a defect" — a routed session with ALL evidence satisfied IS a
    routed-session stop whose correct outcome is silence; (2) §6 bullet 1 still reads "Every
    routed-session stop path … ends in block-with-reason or loud systemMessage … silence is
    asserted against" — unsatisfiable together with bullet 5, and a standing invitation for a
    literal implementer to add noise to clean stops. Also correct §3's justification that the
    new final `else` is "unreachable once the two producers below are fixed": per §1's own root
    cause (:948-957 swallows "any evaluation result with {continue:false, notify:false}"), the
    clean-stop result has exactly that shape (that is where today's clean-stop silence comes
    from), so a loud final else would catch it and fail the §4 happy-boundary pin. Required
    fix: restate §3's contract as the same three outcomes as §1(a) (silence is a defect EXCEPT
    the silent-success outcome); specify how silent success survives at the dispatch —
    recognize the all-evidence-satisfied result before the final else (final else loud only
    for results that are neither block, nor notify, nor complete); reword §6 bullet 1 to
    "every routed-session stop with unmet completion evidence ends in block-with-reason or
    loud systemMessage".
CLARITY:
  - PLAN.md:43-47 — "every stop evaluation of a routed session" whose third outcome includes
    "the session was never routed" is self-contradictory phrasing; reword to "every stop
    evaluation (routed or not)" so the never-routed silent case sits inside the contract.
  - PLAN.md:232 — "stay silent-free of noise" is garbled; should read "stay silent (free of
    noise)".
SCOPE:
  - none
YAGNI:
  - none

NOTES: Round-1 items otherwise fully applied and verified: npm narrative reframed everywhere
(§1.4, §1 success-b, §3 TASK-025 — no residual "first ever published" claim), EPortal 2.3.0
consistent across §1/§3/§6, happy-boundary relabel in §4 (edge kinds still ≥2 distinct),
twin-parity diff commands in §5 for all three wave-1 tasks, referenced by §7, and explicit
lint/typecheck N/A in §5. The one must-fix is the residual two-outcome contract in §3/§6
bullet 1 feeding TASK-022; the rest is wording. Planner Report footer left untouched per
protocol (PLAN_REVIEW only on Approved).

findings applied without re-review (loop cap) — §3 contract restated as the three §1(a) outcomes
with the explicit silent-success carve-out (complete-marker recognized before the final else;
"unreachable" claim removed), §6 bullet 1 limited to stops with unmet completion evidence,
§1(a) reworded "every stop evaluation (routed or not)", §6 "stay silent (free of noise)";
TASK-022's Produces line and dispatch acceptance criterion aligned to the same three-outcome
contract.
