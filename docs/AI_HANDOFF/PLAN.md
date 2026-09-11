# PLAN — Cycle 10: vision image lane fails on nearly every image

Cycle: `C10` · Date: 2026-09-11 · Base: `main` · Version at plan time: 2.3.11

---

## §1 Intent

### The report

UKit's image reader errors very frequently — nearly always. The model itself is fine and reads
images natively. The failure is always at UKit's image-reading step. Check every detail, find the
root cause, and fix it.

### What the live investigation established

Root-cause work was done this session by actually running the pipeline; the facts below are
evidence-captured, not inferred from reading alone.

**The chain (A).** Image-bearing prompt → `UserPromptSubmit` hook
`.claude/hooks/vision-router.sh` (byte-identical to `templates/.claude/hooks/vision-router.sh`) →
`.claude/ukit/index/extract-image.mjs --detect --mark-pending --json` arms marker receipts
(`pending-<sha>.json`, bytes:0) and emits a dispatch hint
`Agent(subagent_type:"ukit-vision-analyst") [model: unic-vision]` → the parent is expected to run
`extract-image.mjs --json` to materialize images → dispatch the analyst.

**The lane itself works (B).** A live dispatch test launched `ukit-vision-analyst`; its
frontmatter model `unic-vision` resolved through the UNIC gateway and it read a 1×1 PNG correctly.
"Alias unresolvable" is REFUTED as the always-fails cause. The failures are in the plumbing:

- **D-1 — path resolution (the primary always-fails cause).** Observed live twice: a real,
  existing absolute image path OUTSIDE the project (`/tmp/ukit-vision-repro.png`, verified
  existing) present in prompt context → the hook answered "named image path did not resolve from
  the project root … Nothing was armed". Out-of-project images never arm, so any dispatch targets
  a missing file — the recurring error. The path-capture regex and existence check live in the
  vision-router node block (~lines 25/95/179-198) and in `extract-image.mjs --detect`; absolute
  paths are being joined under the project root instead of resolving as absolute, and trailing
  punctuation/quotes are not tolerated.
- **D-2 — marker vs image.** `--mark-pending --json` returns marker `.json` paths with bytes:0
  under `images[]`. Any flow forwarding `images[].path` from that call makes the analyst Read a
  JSON receipt, not an image.
- **D-3 — session handoff for pasted images.** `discoverSessionFile()` (~lines 155-181) picks the
  newest `*.jsonl` under `~/.claude/projects/<slug>/` — after the analyst subagent spawns, that is
  the subagent's own empty transcript → `imageCount:0` → `STATUS: NO_IMAGE`. The UserPromptSubmit
  payload carries `transcript_path`; the hint should carry it so the parent forwards
  `--session <parentTranscriptPath>` (the `--session` flag already exists — verified).
- **D-4 — no lane fallback.** vision-router.sh ~lines 75-77 short-circuits only when
  `unicMode === false`; the gateway's `aliasAvailable: false` advisory (unic-gateway.mjs ~line
  198) is ignored and the hint always says `[model: unic-vision]`. Same gap in
  `resolveVisionModel` (route-task.mjs ~lines 101-125). When the lane cannot be honored, the
  flow must say so and prefer the native-read path instead of forcing a dispatch that fails.
- **D-5 — cosmetic.** Installed `.claude/agents/ukit-vision-analyst.md` is mode 755 vs template
  644 (content identical). Lowest priority; folded into TASK-008.

### Success

1. An image path inside OR outside the project arms correctly; trailing punctuation and quotes
   do not break resolution (D-1).
2. The analyst is only ever handed materialized image files: `images[].path` contains only real
   image files (bytes > 0, non-`.json`), marker receipts live in their own field, and no dispatch
   hint ever contains a `pending-*.json` path (D-2).
3. Pasted-image flows survive the subagent-spawn race: the hint forwards the parent transcript
   path for `--session`, and default discovery never silently picks an empty transcript (D-3).
4. When the vision lane is unavailable (`aliasAvailable: false`), both the hook hint and
   `resolveVisionModel` say so and prefer native read; no forced failing dispatch (D-4).
5. The regression net holds: the four C4 vision test scripts stay green, and a new `cycle10`
   suite locks the fixes in.

---

## §2 Scope

Scope complexity: LOW — one subsystem (the vision lane plumbing). No module decomposition.

### In scope

All target paths verified to exist on disk at plan time. Template + installed copies are edited
in the SAME task and kept byte-identical (the C4 `route-vision` mirror-parity check enforces this
for route-task; the same discipline applies to every pair).

- `templates/.claude/ukit/index/extract-image.mjs` + `.claude/ukit/index/extract-image.mjs` —
  D-1 detect resolution, D-2 JSON contract, D-3 `discoverSessionFile()` (TASK-006).
- `templates/.claude/hooks/vision-router.sh` + `.claude/hooks/vision-router.sh` — D-1 path
  capture, D-2 hint purity, D-3 `transcript_path` forwarding, D-4 lane fallback (TASK-007).
- `templates/.claude/ukit/index/route-task.mjs` + `.claude/ukit/index/route-task.mjs` — D-4
  `resolveVisionModel`; `.claude/agents/ukit-vision-analyst.md` chmod 644 (TASK-008).
- `CHANGELOG.md`, `package.json`, `tests/core/packageVersion.test.js`, `docs/WORKLOG.md`,
  `docs/STATUS.md` — release record 2.3.12 (TASK-009).
- New tests: `tests/handoff/cycle10/*.test.mjs` (one per implementation task); targeted updates
  to `tests/handoff/cycle4/{extract-image,vision-hook,route-vision}.test.mjs` where they encode
  the deliberately changed contract.

### Out of scope (deliberate)

- **`unic-gateway.mjs`.** The advisory is already emitted (~line 198); the consumers ignored it.
  No gateway edit.
- **The marker receipt on-disk format** (`pending-<sha>.json`, bytes:0). It exists for
  dedupe/state tracking (C4 tests #24-25 depend on it). Only its *presentation* in the JSON
  output changes.
- **Rewriting the bash hook in Node**, changing the analyst agent definition, or changing the
  gateway protocol.
- **omp/codex vision surfaces.** This cycle's evidence chain is Claude Code; the existing parity
  suites keep other harnesses honest. A cross-harness vision audit is a future cycle if needed.
- **Installer changes for D-5.** `copyFileSafe` (`src/core/fileOps.js:126`) uses `fs.copyFile`,
  which preserves the template's mode, and the template's git mode is `100644` — so a fresh
  install already yields 644. The 755 installed artifact is stale from an earlier install. Fix =
  chmod the local artifact + a hygiene guard test; no product code change.

### Same-file constraint

No wave contains two tasks touching one file:

| wave | task | owns exclusively |
|---|---|---|
| 1 | TASK-006 | `templates/.claude/ukit/index/extract-image.mjs`, `.claude/ukit/index/extract-image.mjs`, `tests/handoff/cycle10/extract-image-contract.test.mjs`, `tests/handoff/cycle4/extract-image.test.mjs` |
| 1 | TASK-008 | `templates/.claude/ukit/index/route-task.mjs`, `.claude/ukit/index/route-task.mjs`, `tests/handoff/cycle10/vision-lane-fallback.test.mjs`, `tests/handoff/cycle4/route-vision.test.mjs`, `.claude/agents/ukit-vision-analyst.md` (chmod) |
| 2 | TASK-007 | `templates/.claude/hooks/vision-router.sh`, `.claude/hooks/vision-router.sh`, `tests/handoff/cycle10/vision-router-hint.test.mjs`, `tests/handoff/cycle4/vision-hook.test.mjs` |
| 3 | TASK-009 | `CHANGELOG.md`, `package.json`, `tests/core/packageVersion.test.js`, `docs/WORKLOG.md`, `docs/STATUS.md` |

---

## §3 Approach

### D1 — resolve paths at both layers, absolute stays absolute

Both the hook's capture/existence check and `extract-image.mjs --detect` must: (a) treat an
absolute path as absolute — never join it under the project root; (b) strip trailing punctuation
and quotes (`'…'.`, `(see …).`, `"…"`) before resolution; (c) check existence on the *resolved*
path; (d) leave relative-path handling exactly as today (project-root join is correct there).
Fixing only the hook regex is not enough: the extractor is also invoked with paths by other
callers, and the two layers must agree or the hint and the arm state diverge again.

### D2 — `images[]` means materialized images, full stop

End-state contract in `extract-image.mjs` JSON output:

- `images[]` — only materialized image files: existing on disk, bytes > 0, not `.json`.
  In `--detect --mark-pending` mode this is `[]`.
- `pendingMarkers[]` (new) — the receipts: `{ path, sha, bytes: 0 }` entries.
- `imageCount` — the detected count; the hook keys its hint off this, never off `images[].path`.

The hook side (TASK-007) additionally filters defensively: any path that is bytes:0, ends in
`.json`, or carries `pending: true` must never reach a hint, so a future contract drift cannot
resurrect the bug. *Alternative rejected:* keeping markers inside `images[]` with a `pending`
flag — the flag-free contract is the point; "check the flag" is exactly the mistake any future
consumer will make again.

### D3 — the parent transcript travels with the request

The hint gains an explicit `--session <transcript_path>` forwarding instruction using the
`transcript_path` field the UserPromptSubmit payload already provides. In the extractor: an
explicit `--session` always wins (existing, verified); default `discoverSessionFile()` stops
preferring "newest" blindly — it ranks candidates newest-first and image-scans **at most the
newest 5 transcripts** (a bounded constant at the scan site). The bound is load-bearing:
discovery runs on the UserPromptSubmit hot path, so it must never walk the whole sessions
directory or scan unbounded file contents. The first scanned candidate that actually contains
images wins, and when none of the scanned candidates is image-bearing the extractor exits with
an explicit `STATUS: NO_IMAGE` message naming the transcripts it scanned, instead of a silent
zero.
Tests must be able to inject a sessions root: use the existing mechanism if the source has one;
otherwise honor `CLAUDE_CONFIG_DIR` (standard Claude Code env, ~2-line change) — the executor
reads `discoverSessionFile()` first and picks the smallest real mechanism, recording the choice
in the task's Discussion.

### D4 — an unavailable lane is stated, never forced

When the gateway advisory says `aliasAvailable: false`, both consumers degrade explicitly:

- vision-router hint: omits `[model: unic-vision]`, contains `vision lane unavailable` and a
  native-read instruction (the main model with verified native vision reads the image directly).
- `resolveVisionModel`: returns a non-`unic-vision` (native/main-model) lane and states the
  unavailability in its routed output.

A missing `aliasAvailable` field (older gateway) keeps today's behavior — the C4 suite already
locks "fail-safe direction under ambiguity" for this file, and this change follows the same
direction: ambiguity degrades to the current default, never to a new failure mode.

### D5 — mode hygiene folded in

`chmod 644 .claude/agents/ukit-vision-analyst.md` + a guard test asserting the template is
committed non-exec (`100644`) and the installed copy matches the template's content and mode.
No installer edit (see §2).

### D6 — decisions taken without asking (unattended run)

1. **Strict `images[]` invariant now, no feature flag.** The flag-free contract is the fix;
   a flag would ship the bug behind a default.
2. **TASK-007 depends on TASK-006.** The hook's marker-purity fix is only fully verifiable
   against the new extractor contract (the C4 harness spawns the REAL extractor). This costs
   wave width (2/1/1 instead of 3-in-wave-1) but the dependency is real, not an ordering
   preference.
3. **Plain Node scripts for `cycle10` tests, not vitest.** `vitest.config.js:12` excludes
   `**/tests/handoff/**`; the C4 vision tests are `node:assert/strict` scripts run directly.
   Same pattern, so the new suite is runnable by the same commands as its regression net.

---

## §4 Test Plan

All rows are exercised in `tests/handoff/cycle10/*.test.mjs` unless marked C4. "RED today" =
fails against current source, verified by the captured live evidence; the executor still runs
them before fixing (TDD RED) and pastes the output.

| Type | Test Name | Expected |
|---|---|---|
| regression (D-1, TASK-006) | `--detect` arms an existing absolute path outside the project | detect on `<tmp>/ukit-vision-repro.png` reports it detected/armed, exit 0. **RED today** ("did not resolve from the project root") |
| regression (D-1, TASK-007) | hook arms an absolute out-of-project path from prompt text | marker receipt written + dispatch hint emitted for `/tmp/…png`. **RED today** |
| happy (TASK-006/007) | in-project image path still arms | unchanged behavior at both layers: marker armed, hint emitted |
| edge — malformed (TASK-006/007) | trailing punctuation/quotes on the path | `'/tmp/x.png'.` and `(see /tmp/x.png).` resolve to the real file and arm |
| regression (D-2, TASK-006) | `--mark-pending --json` never puts markers in `images[]` | `images[]` is `[]`; `pendingMarkers[]` carries `{path, sha, bytes: 0}`; `imageCount` is present and still equals the detected count — it is what the hook keys its hint on. **RED today** (`images[].path` = `pending-*.json`) |
| happy (TASK-006) | `--json` materialize returns real images only | every `images[].path` exists, bytes > 0, non-`.json`; content decodes to the fixture payload |
| edge — contract (TASK-007) | the dispatch hint never contains a marker path | zero matches of `/pending-[0-9a-f]{8,}\.json/` in hint text; hint instructs the `--json` materialize step |
| regression (D-3, TASK-006) | default discovery ignores the newer empty subagent transcript | sessions root with an older larger parent transcript (has image) + newest empty subagent transcript → `imageCount ≥ 1`. **RED today** (newest wins → 0) |
| edge — boundary (TASK-006) | the discovery scan bound is pinned, not just stated | sessions root with 6 empty newer transcripts + an image-bearing older one beyond the bound → explicit `STATUS: NO_IMAGE` whose named-scanned list contains exactly the 5 newest (≤5 per the §3 D3 bound) and never names the image-bearing file. **RED today** (no scanned-files list is emitted) |
| edge — ambiguous (TASK-006) | discovery finds no image-bearing transcript | explicit `STATUS: NO_IMAGE` message naming the transcripts searched; non-silent exit — not a fake success |
| happy (TASK-006) | explicit `--session` still wins | images materialize from exactly the named transcript (C4 behavior preserved) |
| regression (D-3, TASK-007) | dispatch hint forwards the parent transcript path | hint text contains `--session` followed by the payload's `transcript_path` value, so materialization targets the parent transcript, not the subagent's. **RED today** (hint has no `--session`) |
| regression (D-4, TASK-007) | `aliasAvailable: false` → fallback hint | hint omits `[model: unic-vision]`, contains `vision lane unavailable` + a native-read instruction. **RED today** |
| regression (D-4, TASK-008) | `resolveVisionModel` with `aliasAvailable: false` | does not return `unic-vision` as the available lane; routes the native/main-model lane and states unavailability. **RED today** |
| edge — missing field (TASK-007/008) | gateway advisory lacks `aliasAvailable` | both consumers behave exactly as today (no crash, current default lane) — fail-safe direction |
| happy (TASK-007/008) | lane available → `unic-vision` honored | hint keeps `[model: unic-vision]`; `resolveVisionModel` returns the vision lane |
| edge — empty (TASK-007) | prompt with no image | no hint, no marker churn, exit 0 |
| edge — hygiene (TASK-008) | vision agent file mode parity | template git mode `100644`; installed `.claude/agents/ukit-vision-analyst.md` mode 0644 and content byte-identical to template |
| regression (C4, all) | the C4 vision suite stays green | `node tests/handoff/cycle4/{extract-image,vision-hook,route-vision,unic-gateway}.test.mjs` all exit 0 (baseline: verified passing on main at plan time); route-vision's byte-parity check stays green |
| regression (TASK-009) | version gate | `tests/core/packageVersion.test.js` asserts `2.3.12`; **RED before bump** |
| edge — content (TASK-009) | changelog documents all four fixes | `CHANGELOG.md` has a `## 2.3.12` section mentioning path resolution, marker contract, session discovery, lane fallback |
| happy (TASK-009) | release gate | `yarn release:verify` exits 0 |

---

## §5 Verification

```bash
# cycle10 (new, plain Node scripts — NOT vitest, see §3 D6.3)
node tests/handoff/cycle10/extract-image-contract.test.mjs
node tests/handoff/cycle10/vision-router-hint.test.mjs
node tests/handoff/cycle10/vision-lane-fallback.test.mjs
# C4 regression net for this lane
node tests/handoff/cycle4/extract-image.test.mjs
node tests/handoff/cycle4/vision-hook.test.mjs
node tests/handoff/cycle4/route-vision.test.mjs
node tests/handoff/cycle4/unic-gateway.test.mjs
# vitest gates
yarn test:release-core
yarn test tests/core/packageVersion.test.js   # TASK-009
yarn release:verify
```

**This project ships no lint or typecheck script.** `package.json` `scripts` defines exactly:
`start`, `doctor`, `diff`, `index:build`, `index:refresh`, `index:query`, `bug:triage`,
`skill:audit`, `test:artifact`, `test:release-core`, `release:verify`, `test`, `test:watch`.
There is no `lint`, no `typecheck`, no `tsc`, no ESLint/Biome config. `yarn release:verify` is
the closest static gate and is included above. Stated explicitly so the omission is a finding,
not an oversight.

Note: `vitest.config.js` excludes `**/tests/handoff/**`, so the vision suites never run under
`yarn test` — the seven `node …` commands above are mandatory, and `yarn test:release-core` at
each wave boundary is the regression net for everything else. Baseline at plan time: all four
C4 vision scripts exit 0 on `main`.

---

## §6 Acceptance

- [ ] An existing absolute image path outside the project arms at both layers — extractor
      `--detect` and hook capture — with trailing punctuation/quotes tolerated (TASK-006, TASK-007).
- [ ] `--mark-pending --json` output has `images[] = []` and carries receipts only in
      `pendingMarkers[]`; `imageCount` still reports the detected count (TASK-006).
- [ ] `--json` materialize output contains only real image files under `images[]` (TASK-006).
- [ ] Default session discovery never returns a newer-but-empty transcript when an image-bearing
      parent transcript exists (bounded newest-first scan, ≤5 candidates — no unbounded walk on
      the UserPromptSubmit hot path), and reports an explicit `STATUS: NO_IMAGE` with the scanned
      files when nothing image-bearing is found; explicit `--session` still wins (TASK-006).
- [ ] The dispatch hint forwards the payload's `transcript_path` as `--session`, contains no
      `pending-*.json` path, and defensively skips any bytes:0/`.json` entry (TASK-007).
- [ ] `aliasAvailable: false` produces a fallback hint (no `[model: unic-vision]`,
      `vision lane unavailable`, native-read instruction) and a non-`unic-vision`
      `resolveVisionModel` result; a missing advisory field keeps today's behavior
      (TASK-007, TASK-008).
- [ ] `unicMode === false` short-circuit and lane-available behavior are unchanged (TASK-007,
      TASK-008; C4 suite green).
- [ ] Installed `.claude/agents/ukit-vision-analyst.md` is 0644 and content-identical to the
      template; template committed as `100644` (TASK-008).
- [ ] All seven vision scripts (cycle10 ×3, cycle4 ×4) exit 0; `yarn test:release-core` and
      `yarn release:verify` green (all tasks; TASK-009 runs the full set as the cycle net).
- [ ] Version 2.3.12 with a CHANGELOG section naming all four fixes; `docs/STATUS.md` records
      what is fixed and what remains unverified (no live end-to-end dispatch under a real
      gateway in CI — the unit-level scripts prove the plumbing, not a real UNIC round-trip)
      (TASK-009).

---

## §7 Global Constraints

Every `TASK-xxx.md` in this cycle inherits this section by reference. It is not repeated per task.

- **Tracked source of truth is `templates/**`.** Fix the template first, then sync the installed
  copy under `.claude/**` **byte-identically in the same task**. `route-vision`'s mirror-parity
  check and the C4 extract-image mirror assertions must stay green.
- **On-disk marker format is frozen**: `pending-<sha>.json`, bytes:0. Only JSON *output*
  presentation changes.
- **Advisory stays advisory.** No hook in this lane may block a prompt or exit non-zero on
  missing images; fallback means "say so and prefer native read", never "hard fail".
- **Node `>=20`, ESM only** (`package.json` `type: "module"`, `engines.node: ">=20"`).
- **Package manager is `yarn`.** Never `npm run` or `pnpm` in a verification command.
- **No new runtime dependencies** (production deps stay: `yaml` only).
- **cycle10 tests are plain Node scripts** (`node:assert/strict`, spawn the real scripts,
  temp dirs via `fs.mkdtempSync`, print `<name> OK`, exit non-zero on failure) — matching the
  C4 pattern; they are excluded from vitest by config and MUST be run with `node` directly.
- **Test selection per RULES**: targets are `templates/.claude/**` / `.claude/**` → path
  convention (hooks → `tests/hooks/` + `tests/handoff/cycle*/`; runtime `.mjs` mirrors →
  `tests/core/*Parity*` + `tests/index/`); here the convention resolves to the cycle4/cycle10
  vision scripts listed in §5. Selection is never empty; `yarn test:release-core` is the floor
  and the wave-boundary net.
- **Preserve existing file encoding and line endings** (Safe Patch protocol, `CLAUDE.md`).
- **Surgical diffs.** No drive-by refactors, no reformatting, no added type annotations in
  files that carry none.

---

## Planner Report

PLANNER_MODEL: bao-opus
PLAN_REVIEW: Approved by bao-opus

## Planner Self-Audit

Checklist: 12/12 pass

Fixed during audit:
- First draft had TASK-006 and TASK-007 both independent in wave 1. Walking checklist item 8
  exposed the real coupling: the C4 hook harness spawns the REAL extractor, so TASK-007's
  marker-purity test is only meaningful against TASK-006's new contract, and TASK-006's strict
  `images[]` flip changes the behavior TASK-007's hook consumes. Converted to a genuine
  dependency (waves 2/1/1) instead of pretending width 3.
- Defect D-5 was initially a standalone micro-task; merged into TASK-008 per the "small and
  shippable" constraint, with the installer root cause actually checked first (`copyFileSafe`
  preserves template mode; git mode `100644`) so no installer change is smuggled in.
- The edge cases in the first TASK-006 draft had two near-identical "empty" cases; replaced one
  with the ambiguous-discovery refusal (different kind: error-reporting contract) and kept
  malformed-punctuation as a second kind.
- §4's "RED today" rows are backed by captured live evidence from this session's run, and the
  plan states the executor still runs RED before fixing — expectation values are concrete
  (empty array, `bytes: 0`, zero regex matches, `imageCount ≥ 1`), not "works correctly".
- Verified `yarn test`/`test:release-core` are real scripts and that `tests/handoff/**` is
  excluded from vitest (`vitest.config.js:12`) — hence the explicit `node` commands rather than
  a silent assumption that `yarn test` covers the new suite.

Known gaps:
- **No live end-to-end dispatch under a real gateway in the test suite.** The cycle10 scripts
  prove the plumbing (resolution, contract, forwarding, fallback) with the real scripts and
  stubbed gateway states, exactly as the C4 suite does; a real UNIC round-trip is not
  reproducible in CI. TASK-009's STATUS note must say this rather than claim the analyst
  dispatch itself is covered.
- **The exact sessions-root injection mechanism for the D-3 test is left to the executor**
  (existing override if present, else `CLAUDE_CONFIG_DIR` honor) because the planner was scoped
  away from reading the source; the task bounds the choice and requires recording it in
  Discussion. This is the one place an executor may discover the mechanism already exists in a
  different form.
- **Hook-side lane-fallback wording is behavior-tested, not byte-tested** (`vision lane
  unavailable` substring + absence of `[model: unic-vision]`), so TASK-007 and TASK-008 may
  phrase the surrounding text differently. The policy, not the prose, is the contract.

---

## Plan Review Log

### Round 1 — 2026-09-11 · bao-opus
Status: Issues Found
REVIEWER_MODEL: bao-opus
Findings:
- important: docs/AI_HANDOFF/PLAN.md §4 — no test row covers D-3's TASK-007 half: nothing asserts the dispatch hint carries the `--session <transcript_path>` forwarding instruction (it is stated only in §1 Success 3 and §6 acceptance bullet 5). TASK-007's test list is derived from §4, so the forwarding fix can land unverified. Add a RED-today row: hint embeds `--session` plus the payload's transcript path.
- minor: docs/AI_HANDOFF/PLAN.md §4 row 5 — the `--mark-pending --json` contract test asserts `images[] = []` and `pendingMarkers[]` but never asserts `imageCount`, which §3 D2 and §6 bullet 2 make load-bearing (the hook keys its hint off it). Add the assertion to that row.
- minor: docs/AI_HANDOFF/PLAN.md §3 D3 — "prefers the transcript that actually contains images" sets no scan bound for `discoverSessionFile()`; transcripts can be tens of MB and discovery runs in the UserPromptSubmit hook path. State a candidate bound (e.g., newest N transcripts) so the executor cannot implement an unbounded scan.
COMPLETENESS: finding 1 + finding 2; otherwise every defect has approach/tests/acceptance, and the no-lint/no-typecheck omission is explicitly justified in §5 rather than overlooked.
CONSISTENCY: none — waves 2/1/1 match the same-file table and D6.2; the seven node scripts in §5 match §4 row 17 and §6; missing-`aliasAvailable` semantics are identical across §3 D4, §4 row 13, and §6.
CLARITY: finding 3; otherwise expectations are concrete (empty arrays, bytes: 0, zero regex matches, imageCount ≥ 1), not "works correctly".
SCOPE: none — single subsystem; every out-of-scope item carries a checked root cause (gateway advisory already emitted; `copyFileSafe` preserves template mode so no installer edit is needed).
YAGNI: none — `pendingMarkers[]`, the defensive hook-side filter, and the mode guard test each prevent a named failure; the rejected `pending`-flag alternative is documented.
NOTES: Execution-ready after a one-row §4 amendment; the important finding protects D-3, the confirmed pasted-image defect.

### Round 2 — 2026-09-11 · bao-opus
Status: Approved
REVIEWER_MODEL: bao-opus
Findings:
- minor: docs/AI_HANDOFF/PLAN.md §4 — the "at most the newest 5 transcripts" bound (§3 D3, §6) is stated but no test row pins it: both D-3 rows use ≤2 transcripts, so an executor implementing an unbounded scan still passes every §4 row. Add a row: ≥6 empty newer transcripts plus an image-bearing older one beyond the bound → explicit `STATUS: NO_IMAGE` whose named-scanned list contains ≤5 entries and never names the image-bearing file (the injectable sessions root from §3 D3 makes this directly testable).
Round-1 resolution: resolved — all three. (1) §4 line 216 adds the RED-today D-3/TASK-007 row asserting the hint embeds `--session` plus the payload's `transcript_path`; (2) §4 line 210 now asserts `imageCount` is present and equals the detected count; (3) §3 D3 (lines 154-156) and §6 (lines 270-272) bound discovery to a newest-5 scan with the hot-path rationale, consistently stated in both.
NOTES: The three Round-1 amendments are verifiably in the text and internally consistent across §3/§4/§6; the one new minor is a test-pinning suggestion and does not block planning.

### Round 2 — findings applied without re-review — 2026-09-11 · planner · bao-opus

Round 2 returned Approved (loop cap reached); its one minor is applied directly here, no
re-review. Added the §4 edge — boundary row that pins the §3 D3 scan bound instead of only
stating it: fixture = 6 empty newer transcripts + an image-bearing older one beyond the bound →
explicit `STATUS: NO_IMAGE` whose named-scanned list contains exactly the 5 newest (≤5 per the
bound) and never names the image-bearing file. "Exactly the 5 newest" is deliberately stronger
than the reviewer's "≤5 entries": against today's code (newest-only, no scanned-files list) the
row is RED, and an unbounded implementation scanning past the bound finds the image-bearing
transcript and stops emitting `NO_IMAGE` at all — either way the row fails. TASK-006's Test
Cases gained the matching case (new case 7, downstream cases renumbered, its Test Files /
Acceptance references updated). Footer gained `PLAN_REVIEW: Approved by bao-opus`, copied from
this log's Round 2 `REVIEWER_MODEL`. No source files changed — planning only.
