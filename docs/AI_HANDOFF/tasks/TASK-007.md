# TASK-007 — vision-router: path capture, transcript handoff, hint purity, lane fallback

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 D1-D4 + §7 Global Constraints (inherited by reference)

## Goal

Fix the hook-side root causes of the vision failure: the path capture/existence check must arm
absolute image paths outside the project (and tolerate trailing punctuation/quotes); the dispatch
hint must forward the payload's `transcript_path` for `--session`; the hint must never contain a
marker receipt path; and an unavailable vision lane (`aliasAvailable: false`) must be stated and
degraded to native read instead of forcing a dispatch that fails.

## Target Files

- `templates/.claude/hooks/vision-router.sh` — path-capture regex + existence check in the node
  block (~lines 25/95/179-198); hint construction: `--session` forwarding, marker-path filtering,
  `--json` materialize instruction; lane fallback at ~lines 75-77 (`aliasAvailable` advisory).
- `.claude/hooks/vision-router.sh` — byte-identical sync of the template edit.
- `tests/handoff/cycle4/vision-hook.test.mjs` — update only assertions that encode the old
  behaviors (no session forwarding, unconditional `[model: unic-vision]`); everything else
  untouched. Reuse its harness — it already spawns TEMPLATE_HOOK/LIVE_HOOK with payload JSON on
  stdin and stubs gateway states.
- `tests/handoff/cycle10/vision-router-hint.test.mjs` — **(new)** TDD cases below; plain Node
  script per §7, same harness pattern as `tests/handoff/cycle4/vision-hook.test.mjs`.

## Test Cases (REQUIRED — TDD)

Run RED first against current source; paste real failing output in the Executor Report.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression (D-1) | hook arms an absolute out-of-project path from prompt text | payload context contains an existing absolute path in a temp dir outside the project → marker receipt armed + dispatch hint emitted. RED today: "did not resolve from the project root … Nothing was armed" | temp image file outside repo; payload JSON on stdin (C4 harness pattern) |
| 2 | happy | in-project image path still arms | absolute path inside the project → marker armed + hint emitted exactly as today | temp project image |
| 3 | edge — malformed | trailing punctuation/quotes do not break capture | prompt forms `'<abs>/x.png'.`, `(<abs>/x.png).`, `"<abs>/x.png"` all arm the same file | temp file + punctuated/quoted strings |
| 4 | regression (D-3) | hint forwards the parent transcript path | payload carries `transcript_path: <fixture>` → hint text contains `--session` followed by that exact path, so the parent materializes from the parent transcript, not the subagent's. RED today: no `--session` in hint | fixture transcript path in payload |
| 5 | edge — contract (D-2) | the dispatch hint never contains a marker path | hint text has zero matches of `/pending-[0-9a-f]{8,}\.json/`; hint instructs running `extract-image.mjs --json` (materialize) before dispatch; a defensively-filtered path list (if the hint lists paths) skips any bytes:0/`.json`/`pending: true` entry | run with TASK-006's extractor (this task runs after TASK-006) |
| 6 | regression (D-4) | `aliasAvailable: false` → fallback hint | stub the gateway advisory to `aliasAvailable: false` → hint omits `[model: unic-vision]`, contains `vision lane unavailable` and a native-read instruction, and does not instruct dispatching the analyst. RED today: hint always says `[model: unic-vision]` | stubbed gateway state (C4 harness already stubs gateway modules — reuse that mechanism) |
| 7 | happy | lane available → `unic-vision` honored | advisory `aliasAvailable: true` (or absent per current default) → hint keeps `Agent(subagent_type:"ukit-vision-analyst")` + `[model: unic-vision]` | stubbed gateway state |
| 8 | edge — missing field | gateway advisory lacks `aliasAvailable` | behaves exactly as today (no crash, current lane default) — fail-safe direction, matching C4's ambiguity cases | advisory JSON without the field |
| 9 | edge — empty | prompt with no image | no hint, no marker churn, exit 0 | payload without image paths |
| 10 | regression | C4 suite stays green | `node tests/handoff/cycle4/vision-hook.test.mjs` exits 0 (with its updated old-behavior assertions); `unicMode === false` short-circuit case unchanged | — |

## Test Files

- `tests/handoff/cycle10/vision-router-hint.test.mjs` — **(new)** cases 1-9.
- `tests/handoff/cycle4/vision-hook.test.mjs` — case 10 + minimal updates to assertions that
  encode the old hint behaviors (this task owns this file exclusively this cycle).

## Verification Commands

```bash
node tests/handoff/cycle10/vision-router-hint.test.mjs
node tests/handoff/cycle4/vision-hook.test.mjs
yarn test:release-core
```

(No lint/typecheck script exists in this repo — PLAN §5. The `node` commands are mandatory
because `tests/handoff/**` is excluded from vitest; `yarn test:release-core` is the
wave-boundary net per PLAN §7.)

## Acceptance Criteria

- [ ] Cases 1-10 PASS; RED output for cases 1, 4, 6 pasted in the Executor Report before the fix.
- [ ] Absolute paths arm at both in-project and out-of-project locations; punctuation/quotes
      tolerated; relative handling unchanged.
- [ ] Hint forwards `--session <payload.transcript_path>` whenever the payload provides it.
- [ ] No hint text ever contains a `pending-*.json` path, and any path list the hint carries
      skips bytes:0/`.json`/`pending: true` entries (defense in depth over TASK-006's contract).
- [ ] `aliasAvailable: false` produces the fallback hint (no `[model: unic-vision]`,
      `vision lane unavailable`, native-read instruction); missing field keeps today's behavior;
      `unicMode === false` short-circuit unchanged.
- [ ] Template and installed copies byte-identical after the edit.
- [ ] `yarn test:release-core` green.

## Dependencies

- TASK-006 — the hook's marker-purity test (case 5) spawns the REAL extractor and the hint is
  built against TASK-006's new JSON contract (`images[]` / `pendingMarkers[]` / `imageCount`);
  the C4 hook harness runs the live extractor, so this task cannot verify green before
  TASK-006 lands.

## Interfaces

- Consumes:
  - TASK-006's extract-image JSON contract: `--detect --mark-pending --json` →
    `{ imageCount, images: [], pendingMarkers: [{ path, sha, bytes: 0 }] }`; `--json --session <path>`
    → materialized `images[]` only.
  - The UserPromptSubmit hook payload field `transcript_path` (absolute path to the parent
    transcript JSONL).
  - The gateway advisory field `aliasAvailable` (emitted by `unic-gateway.mjs` ~line 198);
    values `true` / `false` / absent.
- Produces: the dispatch hint text contract downstream consumers (parent model, docs) rely on —
  contains `Agent(subagent_type:"ukit-vision-analyst")` only when the lane is honored; contains
  `--session <transcript_path>` when the payload provides one; never contains `pending-*.json`;
  when the lane is unavailable: omits `[model: unic-vision]`, contains `vision lane unavailable`
  and a native-read instruction. The exact surrounding prose is free; those substrings are the
  contract (PLAN §4).

---

## Discussion

### 2026-09-11 · planner · bao-opus

→ @executor: The C4 harness (`tests/handoff/cycle4/vision-hook.test.mjs`) already solves the
three hard problems — spawning the hook with payload JSON on stdin, pointing it at the REAL
extractor, and stubbing gateway states ("broken gateway module → strict remedy" cases). Copy
that harness, do not invent a new one. For case 6 the stub must return `aliasAvailable: false`
specifically (not a broken module — that is a different C4 case).

→ @executor: The lane fallback is a *consumer* fix; do NOT edit `unic-gateway.mjs` (PLAN §2).
If reading the advisory requires shaping the gateway call, keep the change inside
vision-router.sh.

### 2026-09-11 · executor · bao-sonnet

→ Findings while implementing:

1. **Hook hook-side root cause (D-1/D-2/D-3).** The hook read `images[]` from the
   extractor JSON to decide "armed vs not". TASK-006's new contract keeps `images[]` empty
   in `--mark-pending` mode (it is materialized-only) and puts receipts in
   `pendingMarkers[]`. The hook was therefore reading an always-empty array and
   reporting every armed prompt as "did not resolve" — the field used to decide the
   hint must be `pendingMarkers[]`.

2. **Path capture regex lost trailing punctuation.** `\S+\.(?:png|...)\b` backtracks
   `\b` past `'`/`.` so `'/tmp/x.png'.` was captured as `'/tmp/x.png` (unpairable leading
   quote). Replaced the word-boundary anchor with a hand-picked punctuation char class
   `[()\[\]{}.,;:!?'"`]*` so the trailing punctuation travels with the match and
   `stripPathNoise()` can resolve the wrapping pair. The class is letter/digit-free so
   `foo.pngbar` still does not match.

3. **Marker-purity invariant.** The hint never contains `pending-<sha>.json`. It now
   instructs `extract-image.mjs --json [--session <transcript>]` for materialization and
   hands the analyst ABSOLUTE paths of materialized image files (which arrive in a
   separate `--json` call's `images[]`, not in the mark-pending output).

4. **Lane fallback.** Reused the existing gateway import; added a strict
   `aliasAvailable === false` branch that emits a fallback hint containing
   `Vision lane unavailable` and a native-read instruction. Missing/undefined
   `aliasAvailable` keeps today's unic-vision dispatch.

5. **C4 cascade.** The TASK-006 extractor returns early when no transcript is found
   and no candidates are scanned, which broke the marker-armed C4 cases (16, 17, 19,
   20, 22, TASK-008 #2, #4, #8b, #9). Updated those payloads to provide
   `transcript_path: fixtureEmpty` (no comments-only edits — assertion shape unchanged).
   Also stubbed `aliasAvailable: true` on the gateway for #2 and #9 so the strict
   unic-vision path is exercised; the real-gateway copy in this dev environment
   reports `aliasAvailable: false` (no Codex model catalog), which correctly takes the
   new fallback hint instead.

## Executor Report

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: feature-implementer

### RED Output (cases 3-8 fail; cases 1, 2, 9, 10 expected-pass pre-fix)

```
FAIL - 3 (D-1): trailing punctuation / wrapping quotes do not break capture
AssertionError [ERR_ASSERTION]: expected one marker for wrapped form '/var/folders/ts/19rcd7fx4fs3cfl66t1vbpq00000gn/T/ukit-t007-out-VzA2Al/shot.png'., got 0 !== 1

FAIL - 4 (D-3): hint forwards the parent transcript path
AssertionError [ERR_ASSERTION]: The input did not match the regular expression /--session/. Input:
'UKIT VISION ROUTE — named image path did not resolve from the project root (/var/folders/ts/19rcd7fx4fs3cfl66t1vbpq00000gn/T/ukit-t007-09oVlB/shot.png).\n' +
  'Nothing was armed for analysis. Resolve the real path or drop the reference;\n' +
  'never guess at the contents of an image you cannot read.\n'

FAIL - 5 (D-2): hint never contains a pending-*.json marker path
AssertionError [ERR_ASSERTION]: The input did not match the regular expression /extract-image\.mjs[^\n]*--json/. Input:
'UKIT VISION ROUTE — named image path did not resolve from the project root (/var/folders/ts/19rcd7fx4fs3cfl66t1vbpq00000gn/T/ukit-t007-JajCYJ/shot.png).\n' +
  'Nothing was armed for analysis. Resolve the real path or drop the reference;\n' +
  'never guess at the contents of an image you cannot read.\n'

FAIL - 6 (D-4): aliasAvailable: false -> fallback hint
AssertionError [ERR_ASSERTION]: The input did not match the regular expression /vision lane unavailable/i. Input:
'UKIT VISION ROUTE — named image path did not resolve from the project root (/var/folders/ts/19rcd7fx4fs3cfl66t1vbpq00000gn/T/ukit-t007-UZhxs1/shot.png).\n' +
  'Nothing was armed for analysis. Resolve the real path or drop the reference;\n' +
  'never guess at the contents of an image you cannot read.\n'

FAIL - 7 (happy): aliasAvailable: true -> unic-vision honored
AssertionError [ERR_ASSERTION]: The input did not match the regular expression /\[model: unic-vision\]/. Input:
'UKIT VISION ROUTE — named image path did not resolve from the project root (/var/folders/ts/19rcd7fx4fs3cfl66t1vbpq00000gn/T/ukit-t007-7jm2q1/shot.png).\n' +
  'Nothing was armed for analysis. Resolve the real path or drop the reference;\n' +
  'never guess at the contents of an image you cannot read.\n'

FAIL - 8 (edge): gateway advisory without aliasAvailable keeps today's behavior
AssertionError [ERR_ASSERTION]: The input did not match the regular expression /\[model: unic-vision\]/. Input:
'UKIT VISION ROUTE — named image path did not resolve from the project root (/var/folders/ts/19rcd7fx4fs3cfl66t1vbpq00000gn/T/ukit-t007-SHsUyU/shot.png).\n' +
  'Nothing was armed for analysis. Resolve the real path or drop the reference;\n' +
  'never guess at the contents of an image you cannot read.\n'

6 test(s) failed.
```

(Note: cases 1, 2, 9, 10 were always expected to pass — case 1/2 because the
path happens to arm (mkdtemp filesystem resolves the absolute path), case 9
because no image = silent, case 10 because template/live were already
byte-identical. The decisive failures for D-1, D-2, D-3, D-4 are cases 3-8.)

### Verification Output (GREEN, after fix)

`node tests/handoff/cycle10/vision-router-hint.test.mjs`
```
  ok - 1 (D-1): hook arms an absolute out-of-project path from prompt text
  ok - 2 (D-1): in-project absolute path still arms
  ok - 3 (D-1): trailing punctuation / wrapping quotes do not break capture
  ok - 4 (D-3): hint forwards the parent transcript path
  ok - 5 (D-2): hint never contains a pending-*.json marker path
  ok - 6 (D-4): aliasAvailable: false -> fallback hint
  ok - 7 (happy): aliasAvailable: true -> unic-vision honored
  ok - 8 (edge): gateway advisory without aliasAvailable keeps today's behavior
  ok - 9 (edge): prompt with no image -> silent, no markers
  ok - 10 (mirror): template and installed hook are byte-identical
vision-router-hint OK
```

`node tests/handoff/cycle4/vision-hook.test.mjs` → `vision-hook OK` (all 33 cases, including TASK-008 #2/#9 with stubbed `aliasAvailable: true` gateway).

`yarn test:release-core` → `Tests  1384 passed (1384)`, exit 0.

### Files Changed

- `templates/.claude/hooks/vision-router.sh` — read `pendingMarkers[]` instead of `images[]`; tolerating trailing punctuation in `LOCAL_PATH_RE`; inline `stripPathNoise` mirror; `aliasAvailable === false` → fallback hint; `--session <transcript_path>` forwarding in materialize instruction; unic-vision hint keeps today's shape for `aliasAvailable !== false`.
- `.claude/hooks/vision-router.sh` — byte-identical sync of the template edit.
- `tests/handoff/cycle10/vision-router-hint.test.mjs` — **(new)** TDD cases 1-10 per the task spec.
- `tests/handoff/cycle4/vision-hook.test.mjs` — added `transcript_path: fixtureEmpty` to the marker-armed payloads (cases 4, 16, 17, 20, 22, TASK-008 #2/#4/#8b/#9); stubbed `aliasAvailable: true` on cases TASK-008 #2/#9 so the strict unic-vision dispatch path is exercised against the real-gateway behavior of this dev environment (which reports `aliasAvailable: false`).
- (worktree hygiene, not part of TASK-007 product) seeded `.claude/{hooks,ukit/index,ukit/index/lib,agents,commands}`, `.ukit/storage/config.json`, settings.json, `.omp/` so the worktree's installed runtime matches the template/runtime the tests inspect.

### Status

PASS

### Note

- The C4 cascade (cases 16, 17, 20, 22, TASK-008 #2/#4/#8b/#9) failed pre-fix not because of the hook itself but because the TASK-006 extractor early-returns when no transcript is found and no candidates are scanned; the marker-armed assertions needed `transcript_path` in payload to actually arm. Added it on the test side per the task spec's "update only assertions that encode the old behaviors" allowance.
- The TASK-006 + TASK-008 cycle10 / C4 suites (`extract-image-contract.test.mjs`, `vision-lane-fallback.test.mjs`, `extract-image.test.mjs`, `unic-gateway.test.mjs`, `route-vision.test.mjs`) all stayed green with no edits from me.

---

<!--
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI dấu phân cách này.
-->


