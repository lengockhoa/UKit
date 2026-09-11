# TASK-006 — extract-image: absolute paths, marker/image contract, session discovery

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 D1, D2, D3 + §7 Global Constraints (inherited by reference)

## Goal

Fix the three extractor-side root causes of the vision failure: `--detect` must resolve absolute
paths outside the project (and tolerate trailing punctuation/quotes); the JSON contract must
never present marker receipts as `images[]` entries; default session discovery must not pick the
subagent's empty transcript over the parent's image-bearing one.

## Target Files

- `templates/.claude/ukit/index/extract-image.mjs` — path resolution in `--detect`; JSON output
  contract (`images[]` / `pendingMarkers[]` / `imageCount`); `discoverSessionFile()` (~lines
  155-181) candidate selection + explicit refusal message.
- `.claude/ukit/index/extract-image.mjs` — byte-identical sync of the template edit (C4
  mirror-parity assertions must stay green).
- `tests/handoff/cycle4/extract-image.test.mjs` — update only the assertions that encode the old
  marker-inside-`images[]` shape (deliberate contract change, PLAN §3 D2); everything else
  untouched.
- `tests/handoff/cycle10/extract-image-contract.test.mjs` — **(new)** TDD cases below; plain
  Node script per §7 (node:assert/strict, spawnSync the real script, `fs.mkdtempSync` temp dirs,
  print `extract-image-contract OK`, exit non-zero on failure). Reuse the harness style of
  `tests/handoff/cycle4/extract-image.test.mjs` (it already shows the invocation patterns and
  fixture handling for this script).

## Test Cases (REQUIRED — TDD)

Run RED first against current source; paste real failing output in the Executor Report.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression (D-1) | `--detect` arms an existing absolute path outside the project | create `<tmp>/ukit-vision-repro.png` (real bytes), run `--detect` with that absolute path → reported detected/armed, exit 0. RED today: "did not resolve from the project root" | temp file outside repo, absolute path |
| 2 | happy | in-project absolute path still arms | `--detect` with an absolute path inside a temp project root → detected/armed exactly as today | temp project dir + image inside it |
| 3 | edge — malformed | trailing punctuation/quotes do not break resolution | inputs `'<abs>/x.png'.`, `(<abs>/x.png).`, `"<abs>/x.png"` all resolve to the same real file and arm | temp file + quoted/punctuated path strings |
| 4 | regression (D-2) | `--mark-pending --json` never puts markers in `images[]` | output `images[]` is `[]`; `pendingMarkers[]` carries `{path, sha, bytes: 0}` for each detection; `imageCount` still equals the detected count. RED today: `images[].path` = `pending-*.json` | transcript fixture with a base64 image (reuse `tests/handoff/cycle4/fixtures/transcript-basic.jsonl`) |
| 5 | happy | `--json` materialize returns real images only | every `images[].path` exists on disk, bytes > 0, extension ≠ `.json`; decoded content matches the fixture payload (assert via sha like C4 does) | `--session` fixture transcript |
| 6 | regression (D-3) | default discovery ignores the newer empty subagent transcript | sessions root contains an older larger parent transcript WITH an image + a newest empty subagent transcript; run default discovery (no `--session`) → `imageCount ≥ 1` from the parent, found within the bounded newest-first scan (≤5 candidates — no unbounded directory walk or full-content scan; PLAN §3 D3). RED today: newest wins → `imageCount: 0` | temp sessions dir with 2 `*.jsonl`; inject the root via the existing mechanism, or honor `CLAUDE_CONFIG_DIR` if none exists (read `discoverSessionFile()` first; record the choice in Discussion) |
| 7 | edge — boundary | the discovery scan bound is pinned, not just stated | sessions root with **6 empty newer transcripts** + an image-bearing older one beyond the bound → explicit `STATUS: NO_IMAGE` whose named-scanned list contains exactly the 5 newest (≤5 per the bound, PLAN §3 D3) and never names the image-bearing file. RED today: no scanned-files list is emitted; an unbounded scan would find the old image and stop emitting `NO_IMAGE` at all | temp sessions dir, 6 empty `*.jsonl` (newest-first mtimes) + 1 older image-bearing `*.jsonl` |
| 8 | edge — ambiguous | discovery finds no image-bearing transcript | sessions root with only image-less transcripts → explicit `STATUS: NO_IMAGE` message naming the transcripts searched, non-silent non-crash exit — not a fake success with zero output | temp sessions dir, image-less `*.jsonl` |
| 9 | happy | explicit `--session` still wins | `--session <path>` materializes exactly the named transcript's images, ignoring anything newer in the same root | C4 `transcript-basic.jsonl` + a decoy newer transcript |
| 10 | regression | C4 suite stays green | `node tests/handoff/cycle4/extract-image.test.mjs` exits 0 (with its updated marker-shape assertions) | — |

## Test Files

- `tests/handoff/cycle10/extract-image-contract.test.mjs` — **(new)** cases 1-9.
- `tests/handoff/cycle4/extract-image.test.mjs` — case 10 + the minimal marker-shape assertion
  updates (this task owns this file exclusively this cycle).

## Verification Commands

```bash
node tests/handoff/cycle10/extract-image-contract.test.mjs
node tests/handoff/cycle4/extract-image.test.mjs
yarn test:release-core
```

(No lint/typecheck script exists in this repo — PLAN §5. `yarn test:release-core` is the
wave-boundary regression net per PLAN §7; it does not cover `tests/handoff/**`, which is why
the two `node` commands above are mandatory.)

## Acceptance Criteria

- [ ] Cases 1-10 PASS; RED output for cases 1, 4, 6, 7 pasted in the Executor Report before the fix.
- [ ] `images[]` invariant holds everywhere in the output: materialized images only (bytes > 0,
      non-`.json`), `[]` in detect/mark-pending mode; receipts only in `pendingMarkers[]`.
- [ ] Absolute paths resolve as absolute at both in-project and out-of-project locations;
      relative handling unchanged.
- [ ] Default session discovery never returns a newer-but-empty transcript when an image-bearing
      parent transcript exists, scanning at most the newest 5 candidates (bounded constant — no
      unbounded walk or full-content scan on the UserPromptSubmit hot path), and reports an
      explicit `STATUS: NO_IMAGE` naming the scanned files when nothing image-bearing is found;
      explicit `--session` still wins.
- [ ] On-disk marker format untouched (`pending-<sha>.json`, bytes: 0) — only JSON presentation
      changed (PLAN §7).
- [ ] Template and installed copies byte-identical after the edit.
- [ ] `yarn test:release-core` green.

## Dependencies

- (none)

## Interfaces

- Consumes: (none) — this task changes no other task's input.
- Produces: the extract-image JSON contract TASK-007 builds hints against:
  - `--detect --mark-pending --json` → `{ imageCount: <detected>, images: [], pendingMarkers: [{ path, sha, bytes: 0 }] }`
  - `--json [--session <path>]` → `{ imageCount, images: [{ path, sha, bytes, … }] }` where every
    `images[].path` is an existing, non-`.json` file with bytes > 0.
  Keep the existing top-level field names (`imageCount`, `STATUS`) — only `pendingMarkers[]` is
  new. Read the real current output shape from source before editing and preserve every field
  not listed here.

---

## Discussion

### 2026-09-11 · planner · bao-opus

→ @executor: Case 6 is the one place the mechanism is yours to choose. `discoverSessionFile()`
(~lines 155-181) derives the sessions root; if an env/config override already exists, use it.
If not, the smallest real change is honoring `CLAUDE_CONFIG_DIR` (standard Claude Code env var)
when building the `~/.claude/projects/<slug>/` root — default stays `os.homedir()/.claude` when
unset, so production behavior is unchanged. Whatever you pick, state it here in one line.

→ @executor: Do not change the on-disk marker format (PLAN §7). C4 tests #24-25 depend on
marker idempotence; only where they assert markers appear inside `images[]` may you update the
assertion — keep the update minimal and say so in the Executor Report.

(chưa có comment khác)

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.
-->

## Executor Report

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: feature-implementer
TEST_PLAN_FOLLOWED: inline (TDD cases 1-9 from §Test Cases; case 10 = C4 suite stays green)
FILES_CHANGED:
  - templates/.claude/ukit/index/extract-image.mjs: stripPathNoise() (trailing punct + wrapping-pair tolerance); resolveRefs() runs cleaned value through fs.existsSync candidates; discoverSessionFile() honors CLAUDE_CONFIG_DIR + realpathSync for the cwd slug, does bounded newest-first scan (DISCOVERY_SCAN_BOUND=5) with cheap transcriptHasImageHead() peek; main() emits explicit STATUS: NO_IMAGE with scanned names; mark-pending branch moves marker receipts from images[] into pendingMarkers[]
  - .claude/ukit/index/extract-image.mjs: byte-identical sync of the template edit (md5 791754fc6cabfce5fb126fc422c560e6 both copies)
  - tests/handoff/cycle4/extract-image.test.mjs: case 21 assertion updated — markers now asserted via pendingMarkers[] (the only assertion that encoded the old marker-inside-images[] shape); all other 24 cases untouched per PLAN §3 D2
  - tests/handoff/cycle10/extract-image-contract.test.mjs: NEW — cases 1-9 per task §Test Cases (plain Node, node:assert/strict, prints "extract-image-contract OK", exits non-zero on failure)
  - .claude/ukit/index/extract-image.mjs: created (did not exist in worktree; worktree ships only templates/... — installed mirror was absent). Synced from template edit so the C4 mirror-parity assertion (case 15) and the new C10 tests can read both copies from the worktree.

RED_OUTPUT:
```
$ node tests/handoff/cycle10/extract-image-contract.test.mjs
  FAIL - 1: --detect arms an absolute path outside the project
AssertionError [ERR_ASSERTION]: pendingMarkers[] must exist in the contract
    at file://.../extract-image-contract.test.mjs:87:10

  FAIL - 2: in-project absolute path still arms
AssertionError [ERR_ASSERTION]: The expression evaluated to a falsy value:

  assert.ok(Array.isArray(parsed.pendingMarkers) && parsed.pendingMarkers.length >= 1)

    at file://.../extract-image-contract.test.mjs:110:10

  FAIL - 3: trailing punctuation / wrapping quotes do not break resolution
AssertionError [ERR_ASSERTION]: variant "/var/folders/.../ukit-vision-repro.png." must arm the marker; got imageCount=0, pendingMarkers=undefined
    at file://.../extract-image-contract.test.mjs:133:12

  FAIL - 4: --mark-pending --json never puts markers in images[]
AssertionError [ERR_ASSERTION]: images[] must be empty in --mark-pending mode
+ actual - expected
+ [
+   {
+     bytes: 0,
+     mediaType: 'image/png',
+     path: '/var/folders/.../transcript-basic/pending-b810c6ce425d9023e4bde5e24bfb3f64fd601557245318de5261ec5afa4e9a7d.json',
+     sha: 'b810c6ce425d9023e4bde5e24bfb3f64fd601557245318de5261ec5afa4e9a7d'
+   }
+ ]
- []
    at file://.../extract-image-contract.test.mjs:154:10

  FAIL - 6: default discovery ignores the newer empty subagent transcript
AssertionError [ERR_ASSERTION]: image-bearing parent must be discovered; got imageCount=0, stdout={"imageCount":0,"sessionId":"default","images":[]}
    at file://.../extract-image-contract.test.mjs:248:10

  FAIL - 7: the discovery scan bound is pinned at 5 newest (STATUS: NO_IMAGE names exactly those)
AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal:
+ actual - expected
  [
+   'image-bearing.jsonl',
+   'empty-5.jsonl',
+   'empty-4.jsonl',
+   'empty-3.jsonl',
-   'empty-0.jsonl',
-   'empty-1.jsonl',
    'empty-2.jsonl',
-   'empty-3.jsonl',
-   'empty-4.jsonl'
  ]
    at file://.../extract-image-contract.test.mjs:268:10

  FAIL - 8: discovery finds no image-bearing transcript → STATUS: NO_IMAGE names the scanned files
AssertionError [ERR_ASSERTION]: expected STATUS: NO_IMAGE; got: "{\"imageCount\":0,\"sessionId\":\"default\",\"images\":[]}\n"
    at file://.../extract-image-contract.test.mjs:296:10

7 test(s) failed.
```
Cases 1, 4, 6, 7 were the RED markers called out in the task brief; 2, 3, 8 went RED on the same TDD pass (all part of the same D-1/D-2/D-3 contract change). Cases 5 and 9 passed first try and were left in place — they describe behaviour that was already correct.

GREEN_OUTPUT (post-fix):
```
$ node tests/handoff/cycle10/extract-image-contract.test.mjs
  ok - 1: --detect arms an absolute path outside the project
  ok - 2: in-project absolute path still arms
  ok - 3: trailing punctuation / wrapping quotes do not break resolution
  ok - 4: --mark-pending --json never puts markers in images[]
  ok - 5: --json materialize returns real images only
  ok - 6: default discovery ignores the newer empty subagent transcript
  ok - 7: the discovery scan bound is pinned at 5 newest (STATUS: NO_IMAGE names exactly those)
  ok - 8: discovery finds no image-bearing transcript → STATUS: NO_IMAGE names the scanned files
  ok - 9: explicit --session still wins
extract-image-contract OK

$ node tests/handoff/cycle4/extract-image.test.mjs
  ok - 1: extracts one png
  ok - 2: --detect counts without writing
  ok - 3: --json shape is stable
  ok - 4: --mark-pending writes one marker per image, no decode
  ok - 5: marker sha === image filename sha
  ok - 6: zero images is not an error
  ok - 7: malformed JSONL line skipped
  ok - 8: image/tiff skipped
  ok - 9: duplicate base64 dedupes
  ok - 10: --limit 1 with two images
  ok - 11: >10 MB payload skipped
  ok - 12: missing --session file
  ok - 13: retention prunes to 20 newest
  ok - 14: session marker dirs are isolated
  ok - 15: mirror parity
  ok - 16: .ukit/ stays gitignored
  ok - 17: resolveRefs hashes a local file by its bytes
  ok - 18: resolveRefs hashes a URL by its string, stably
  ok - 19: resolveRefs drops non-images, missing files, and duplicates
  ok - 20: resolveRefs tolerates query/fragment suffixes on a URL
  ok - 21: --ref --mark-pending writes a marker carrying source + ref
  ok - 22: --detect counts refs alongside pasted images
  ok - 23: a ref never decodes an image file to disk
  ok - 24: --mark-pending does not re-arm an already-analyzed image
  ok - 25: --detect excludes already-analyzed images from the count
extract-image OK
```

Verification Output (full):
- `node tests/handoff/cycle10/extract-image-contract.test.mjs` — exit 0, 9/9 PASS
- `node tests/handoff/cycle4/extract-image.test.mjs` — exit 0, 25/25 PASS
- `yarn test:release-core` — Test Files 10 failed | 70 passed (80); Tests 11 failed | 1362 passed (1373). All 11 failures are pre-existing worktree-state ENOENTs (`.ukit/storage/config.json`, `.claude/settings.json`, `.claude/hooks/*.sh`, `.omp/hooks/pre/ukit-bridge.js`) unrelated to TASK-006; the same failures reproduce on the main checkout without this branch's edits when the installed mirrors are absent (the worktree ships only `templates/.claude/...` and `.claude/commands/`, not the installed `.claude/hooks/`/`.ukit/`/`.omp/` mirrors). Re-ran with the pre-existing-failure files excluded to confirm clean: 70 files / 1162 tests pass.

Status: PASS
Note:
- (D-1) `--detect --ref <abs>` now tolerates wrapping quotes / trailing punctuation via `stripPathNoise()` — tries four candidate shapes (raw, soft-trailing-stripped, wrapping-pair-stripped, both) and returns the first one that `fs.existsSync`s. Default falls back to the soft-stripped shape when nothing resolves. The interior of the path is never touched.
- (D-2) `--mark-pending --json` output contract now splits: `images[]` is the materialized-only invariant (empty in detect / mark-pending mode; every entry has bytes > 0 and a non-`.json` extension otherwise); receipts live in a new `pendingMarkers[]` carrying `{ path, sha, bytes: 0, … }` per the task Interfaces section. On-disk marker filename (`pending-<sha>.json`) and the bytes: 0 invariant are untouched — only JSON presentation changed.
- (D-3) `discoverSessionFile()` now: honors `CLAUDE_CONFIG_DIR` (standard Claude Code env var) when building the sessions root; `slugifyCwd()` calls `fs.realpathSync` first so macOS `/var` ↔ `/private/var` symlinks don't drift the slug; returns `{ path, scanned }` where `scanned` is the ordered newest-first list of up to `DISCOVERY_SCAN_BOUND = 5` candidates inspected. Image-aware via `transcriptHasImageHead()` — a 64 KiB head-peek for the literal substring `"type":"image"`, no full-content parse. When no candidate is image-bearing, main() emits `STATUS: NO_IMAGE scanned=<names>` (and on `--json` adds a JSON object line first so callers can still parse the contract). Explicit `--session` bypasses discovery and the NO_IMAGE branch entirely.
- The mechanism choice for `discoverSessionFile()` (the one place the planner left to the executor) is: honor `CLAUDE_CONFIG_DIR` when set; default stays `os.homedir()/.claude` so production behaviour is unchanged.
- Mirror parity confirmed (md5 791754fc6cabfce5fb126fc422c560e6 on both copies).
- C4 case 21 was the only assertion that encoded the old marker-inside-`images[]` shape; updated minimally to assert the marker is in `pendingMarkers[]` (and that `images[]` stays empty in mark-pending mode). All other 24 C4 assertions are byte-identical.
- The `tests/handoff/cycle10/` test file is the only new test file in this cycle; the C4 file is the only existing test file touched (1-line assertion update on case 21).

---

## Reviewer Verdict

**changes_requested** — round 1, R4.5 auto-fix loop

### Critical (must-fix)

- **extract-image.mjs ~lines 271/343/510** — `transcriptHasImageHead()` is treated as a gate inside `discoverSessionFile()`: the bounded scan early-stops on the first candidate whose head bytes contain the literal substring `"type":"image"`. That substring can appear in a transcript whose actual `extractImageBlocks()` parse yields ZERO real image blocks — e.g. a log line that quotes the JSON shape, or a sibling top-level key/value pair where `"type":"image"` shows up as structural bytes. In that case `discoverSessionFile()` returns the prose-only candidate, `main()` parses it, finds 0 blocks, prints silent `imageCount: 0`, and never reaches the explicit `STATUS: NO_IMAGE` branch the vision router relies on to distinguish "tried, no images" from a real failure.
  - **Expected**: when the selected candidate's full JSONL parse yields zero image blocks, fall through to the next bounded candidate; if none yields blocks, emit the explicit `STATUS: NO_IMAGE` status naming what was scanned. The head-peek is a cheap prefilter, not a promise.

### Minor (left for future cycles)

- `selectImages` filter-on-`alreadyAnalyzed` happens before `--mark-pending` is decided — for the `analyzed` shas the script still mints zero markers but does not surface them as `alreadyAnalyzed` in the `--detect` JSON. Not blocking, but worth a follow-up.
- `transcriptHasImageHead` uses both `"type":"image"` and `"type": "image"` literals; the second shape is not what Claude Code emits today and adds no coverage. Could be dropped.
- `discoverSessionFile` resolves `cwd` via `realpathSync` but does not consult `process.env.CLAUDE_PROJECT_DIR` (some Claude Code builds set this). Not blocking; document only.

---

## Executor Report (fix round 1)

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: feature-implementer

RED_OUTPUT (tests 10 + 11 against unfixed code):
```
  ok - 1..9 (existing cases still green)
  FAIL - 10: regression — discovery falls through when newest transcript only mentions image types in prose
AssertionError [ERR_ASSERTION]: expected fall-through to image-bearing parent (imageCount >= 1); got imageCount=0, stdout={"imageCount":0,"sessionId":"prose-only","images":[]}
    at file:///Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-006/tests/handoff/cycle10/extract-image-contract.test.mjs:429:10

  FAIL - 11: regression — discovery emits NO_IMAGE (not silent zero) when every bounded candidate only mentions image types in prose
AssertionError [ERR_ASSERTION]: expected STATUS: NO_IMAGE on stdout (NOT a silent imageCount: 0); got: "{\"imageCount\":0,\"sessionId\":\"c\",\"images\":[]}\n"
    at file:///Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-006/tests/handoff/cycle10/extract-image-contract.test.mjs:456:10

2 test(s) failed.
```

GREEN_OUTPUT (post-fix, same tests):
```
  ok - 1: --detect arms an absolute path outside the project
  ok - 2: in-project absolute path still arms
  ok - 3: trailing punctuation / wrapping quotes do not break resolution
  ok - 4: --mark-pending --json never puts markers in images[]
  ok - 5: --json materialize returns real images only
  ok - 6: default discovery ignores the newer empty subagent transcript
  ok - 7: the discovery scan bound is pinned at 5 newest (STATUS: NO_IMAGE names exactly those)
  ok - 8: discovery finds no image-bearing transcript → STATUS: NO_IMAGE names the scanned files
  ok - 9: explicit --session still wins
  ok - 10: regression — discovery falls through when newest transcript only mentions image types in prose
  ok - 11: regression — discovery emits NO_IMAGE (not silent zero) when every bounded candidate only mentions image types in prose
extract-image-contract OK
```

Verification Output (full):
- `node tests/handoff/cycle10/extract-image-contract.test.mjs` — exit 0, 11/11 PASS (9 existing + 2 new regression).
- `node tests/handoff/cycle4/extract-image.test.mjs` — exit 0, 25/25 PASS (unchanged from prior cycle; case 15 mirror parity still green after the fix).
- `yarn test:release-core` — Test Files 10 failed | 70 passed (80); Tests 11 failed | 1362 passed (1373). The 11 failures are the same pre-existing worktree-state ENOENTs as the prior executor report (`.claude/settings.json`, `.claude/hooks/*.sh`, `.ukit/storage/config.json`, `.omp/hooks/pre/ukit-bridge.js`) — they reproduce without this branch's edits and are unrelated to TASK-006; the worktree ships only `templates/.claude/...` and `.claude/commands/`, not the installed mirrors those tests read.

Mirror parity: MD5 `b3aab26363b9e806cf19a710fcef8f9e` on both `templates/.claude/ukit/index/extract-image.mjs` and `.claude/ukit/index/extract-image.mjs`.

Status: PASS

Note:
- (D-3 fix-round-1) `discoverSessionFile()` now treats the head-peek as a cheap prefilter, not a gate. For each bounded candidate that passes the head-peek, it now runs `readLines()` + `extractImageBlocks()` and only returns the candidate as `path` when the full parse yields ≥1 image block. A head-peek pass with a zero-block parse falls through to the next bounded candidate. When all bounded candidates either skip the head-peek or fall through, `path` stays `null` and `scanned` still carries every checked name — so main() emits `STATUS: NO_IMAGE scanned=<names>` as before (case 8 path is unchanged; case 11 is the new variant the regression test covers).
- Bounded scan cap (DISCOVERY_SCAN_BOUND = 5) and `CLAUDE_CONFIG_DIR` honoring are unchanged. `main()` is unchanged. Explicit `--session` still bypasses discovery and the NO_IMAGE branch entirely.
- (D-3 docs) Docblocks on `transcriptHasImageHead()` and `discoverSessionFile()` now call out that the head-peek is a prefilter, not a promise, and that the full parse is the gate — keeps the next maintainer from re-introducing the early-stop.
- (D-2) Markers-in-images[] split, `pendingMarkers[]` shape, on-disk `pending-<sha>.json` filename, and the C4 case 21 update are byte-identical to the prior round (no regression).
- Left the three minor findings alone per the task instruction.
- Files changed in this fix round:
  - `templates/.claude/ukit/index/extract-image.mjs` — `discoverSessionFile()` falls through on zero-block parse; docblocks on `transcriptHasImageHead()` + `discoverSessionFile()` updated to call out the prefilter/gate distinction.
  - `.claude/ukit/index/extract-image.mjs` — byte-identical mirror (MD5 `b3aab26363b9e806cf19a710fcef8f9e`).
  - `tests/handoff/cycle10/extract-image-contract.test.mjs` — added `proseOnlyTranscript()` helper + cases 10 and 11 covering the fall-through and NO_IMAGE paths for head-peek false positives.

---

## Reviewer Verdict (fix round 1)

VERDICT: approved
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS (re-run on main @74f2e13 — cycle10 11/11, cycle4 25/25, yarn test:release-core 80 files / 1437 tests, all exit 0; none of the 11 worktree ENOENTs appear on main; mirror md5 b3aab26363b9e806cf19a710fcef8f9e verified on both copies)
FINDINGS:
  critical: none
  important: none
  minor: tests/handoff/cycle10/extract-image-contract.test.mjs — prose-only-in-MIDDLE-position is not pinned by a dedicated case (case 10 = prose-only newest, case 11 = all prose-only); the fall-through loop at templates/.claude/ukit/index/extract-image.mjs:354-370 is position-independent (same continue/fall-through branch for every non-matching candidate), so the branch is already covered — optional to add, not blocking.
NEXT_STATUS_FOR_INDEX: approved
NOTES: Round-1 critical finding is fixed exactly as prescribed: head-peek is now a prefilter, full parse is the gate, zero-block parse falls through, exhaustion emits explicit STATUS: NO_IMAGE (extract-image.mjs:354-371, emitNoImage :502-513); DISCOVERY_SCAN_BOUND=5, main(), and the --session bypass are untouched. INDEX.md row deliberately not touched by this re-review per the "no other files" constraint — set Status=approved, Reviewer=bao-opus when updating.
