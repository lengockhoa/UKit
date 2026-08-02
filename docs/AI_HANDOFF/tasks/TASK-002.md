# TASK-002 — extract-image.mjs: materialise transcript images + mark pending

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1 Problem 1, §3.1

## Goal

Create `extract-image.mjs`, the load-bearing enabler of the cycle: read the session transcript
JSONL, find base64 image blocks, and write them to `.ukit/storage/cache/vision/` so a subagent can
`Read` them. Also provide `--detect` (count only) and `--mark-pending` (write enforcement markers
without decoding).

**This script is the single home of the sha256 key.** `pending-<sha>` and `analyzed-<sha>` must
agree exactly or the TASK-008 gate deadlocks — so no other component may re-implement hashing.

## Target Files

- `.claude/ukit/index/extract-image.mjs` — **NEW**.
- `templates/.claude/ukit/index/extract-image.mjs` — **NEW**, byte-identical mirror.
- `tests/handoff/cycle4/extract-image.test.mjs` — **NEW**.
- `tests/handoff/cycle4/fixtures/transcript-basic.jsonl` — **NEW**. One valid base64 PNG.
- `tests/handoff/cycle4/fixtures/transcript-messy.jsonl` — **NEW**. Malformed line + `image/tiff` + duplicate payload + two valid PNGs.
- `tests/handoff/cycle4/fixtures/transcript-empty.jsonl` — **NEW**. Valid JSONL, zero images.

Does **not** edit `manifests/platform.full.yaml` (TASK-010 owns it).

### CLI contract (TASK-006 and TASK-008 depend on this exact shape)

```
node .claude/ukit/index/extract-image.mjs [options]
  --session <path>   explicit transcript .jsonl (default: auto-discover)
  --detect           count only; decode nothing, write nothing
  --mark-pending     write pending-<sha>.json markers; NO decode, NO image write
  --json             machine-readable stdout
  --limit <n>        max images, default 3 (most recent first)
  --out <dir>        default <projectRoot>/.ukit/storage/cache/vision
  --session-id <id>  marker subdirectory (default: from transcript filename, else "default")
```

Auto-discovery: slugify `process.cwd()` (non-alphanumeric → `-`), look in
`~/.claude/projects/<slug>/`, pick the newest-mtime `.jsonl`. Missing dir/file → zero images, **exit 0**.

Verified transcript block shape:
```json
{"message":{"role":"user","content":[{"type":"image","source":{"type":"base64","media_type":"image/png","data":"<base64>"}}]},"uuid":"..."}
```

`--json` output (stable contract):
```json
{ "imageCount": 1, "sessionId": "abc", "images": [ { "sha": "<64hex>", "path": "/abs/<64hex>.png", "mediaType": "image/png", "bytes": 36532 } ] }
```
Non-`--json` output includes a line `imageCount: <n>` plus one absolute path per line.

`--mark-pending` writes, per image, `<out>/<sessionId>/pending-<sha>.json`:
```json
{ "sha": "<64hex>", "mediaType": "image/png", "ts": 1785656920891, "sessionId": "abc" }
```

### Bounds

| Bound | Value |
|---|---|
| media_type allowlist | `image/png`→`png`, `image/jpeg`→`jpg`, `image/gif`→`gif`, `image/webp`→`webp`. Anything else **skipped**; raw media_type never interpolated into a filename. |
| key / filename | `sha256(base64 payload)` → `<sha>.<ext>`. Content-addressed, idempotent, self-deduplicating. **Same sha used for markers.** |
| per-image cap | 10 MB decoded; larger → skip + stderr warning + continue |
| `--limit` | default 3, most recent first |
| retention | prune `<out>` to the 20 newest image files; prune session marker dirs older than 24h |
| malformed line | per-line `try/catch`; skip and continue, never throw |
| exit code | `0` on success **and** on "no images found" |

## Test Cases (REQUIRED — TDD)

Use a temp `--out` (`fs.mkdtempSync`) — never write into the real cache dir.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|---|---|---|---|
| 1 | unit (happy) | `extracts one png` | exit 0; 1 file `<64hex>.png`; decoded bytes equal the fixture payload | `transcript-basic.jsonl` |
| 2 | unit (happy) | `--detect counts without writing` | `imageCount: 1`; out dir empty; exit 0 | `transcript-basic.jsonl --detect` |
| 3 | unit (happy) | `--json shape is stable` | `imageCount` number; `images[]` each with `sha` (64 hex), absolute `path`, `mediaType`, `bytes>0` | `--json` |
| 4 | unit (happy) | `--mark-pending writes one marker per image, no decode` | `<sessionId>/pending-<sha>.json` exists; **no** `.png` written; marker `sha` equals the `--json` `sha` for the same input | `transcript-basic.jsonl --mark-pending` |
| 5 | unit (happy) | `marker sha === image filename sha` | the sha in `pending-<sha>.json` matches the basename produced by a normal extract of the same fixture | both modes on `transcript-basic.jsonl` |
| 6 | edge | `zero images is not an error` | exit **0**; `imageCount: 0`; `images: []`; no markers | `transcript-empty.jsonl` |
| 7 | edge | `malformed JSONL line skipped` | exit 0; no stack trace on stdout; `imageCount >= 1` | `transcript-messy.jsonl` |
| 8 | edge | `image/tiff skipped` | no file/marker from the tiff payload; no filename built from raw media_type | `transcript-messy.jsonl` |
| 9 | edge | `duplicate base64 dedupes` | duplicated payload → exactly one file | `transcript-messy.jsonl` |
| 10 | edge | `--limit 1 with two images` | exactly 1 file; the most recent | `transcript-messy.jsonl --limit 1` |
| 11 | edge | `>10 MB payload skipped` | not written; stderr non-empty; exit 0 | synthesised tmp jsonl |
| 12 | edge | `missing --session file` | exit 0; `imageCount: 0`; no throw | `--session /tmp/nope.jsonl` |
| 13 | edge | `retention prunes to 20 newest` | seed 25 dummy files → ≤20 remain | pre-seeded tmp out |
| 14 | edge | `session marker dirs are isolated` | markers written under `--session-id a` are absent from `--session-id b` | two runs |
| 15 | regression | `mirror parity` | the two copies byte-identical | both files |
| 16 | regression | `.ukit/ stays gitignored` | `git check-ignore .ukit/storage/cache/vision/probe.png` exits 0 | repo root |

## Test Files

- `tests/handoff/cycle4/extract-image.test.mjs` — all 16 cases.
- `tests/handoff/cycle4/fixtures/transcript-{basic,messy,empty}.jsonl`

Plain Node script, `node:assert/strict`, prints `extract-image OK`. **Not** a vitest spec.

## Verification Commands

```bash
node tests/handoff/cycle4/extract-image.test.mjs
node .claude/ukit/index/extract-image.mjs --detect
node .claude/ukit/index/extract-image.mjs --session tests/handoff/cycle4/fixtures/transcript-empty.jsonl --json
node .claude/ukit/index/extract-image.mjs --session tests/handoff/cycle4/fixtures/transcript-basic.jsonl --mark-pending --out /tmp/ukit-vision-smoke --session-id smoke
ls /tmp/ukit-vision-smoke/smoke/
diff .claude/ukit/index/extract-image.mjs templates/.claude/ukit/index/extract-image.mjs
git check-ignore -v .ukit/storage/cache/vision/probe.png
yarn test
```

## Acceptance Criteria

- [ ] All 16 test cases PASS; prints `extract-image OK`.
- [ ] CLI supports `--session`, `--detect`, `--mark-pending`, `--json`, `--limit`, `--out`, `--session-id`.
- [ ] `--json` emits the documented shape including `sha` (TASK-006/008 parse it).
- [ ] `--mark-pending` writes markers **without decoding** and **without** writing image files.
- [ ] The marker `sha` is identical to the extracted image filename sha for the same input (test #5).
- [ ] All bounds implemented, each covered by a test.
- [ ] Exit 0 for "no images", missing session file, malformed lines.
- [ ] `diff` between the two copies is empty.
- [ ] `yarn test` green.
- [ ] No network calls, no new dependencies (builtins only: `fs`, `path`, `crypto`, `os`).
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none) — Wave 1.

---

## Discussion

### 2026-08-02 · planner · claude-opus-5

→ @executor **Test #5 is the most important test in this cycle.** The TASK-008 gate compares
`pending-<sha>` against `analyzed-<sha>`. If `--mark-pending` and normal extraction ever compute the
sha differently, the gate blocks forever and the user cannot write code at all. Hash the **base64
string exactly as it appears in the transcript** — no trimming, no normalising, no decoding first —
and use that one function for both paths.

→ @executor `--mark-pending` runs inside an 8s `UserPromptSubmit` budget on every prompt. Do not
decode, do not write images, do not prune aggressively. Read the line, hash the payload substring,
write a small JSON marker.

→ @executor Do **not** write the tests as a vitest spec. `vitest.config.js` excludes
`'**/tests/handoff/**'` — a spec here runs zero assertions and looks green. Follow
`tests/handoff/cycle3/config-tiers.test.mjs`.

---

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-5
EXECUTOR_SUBAGENT: feature-implementer
Verification Output:
```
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
extract-image OK
EXIT:0

$ node .claude/ukit/index/extract-image.mjs --detect
imageCount: 0
EXIT:0

$ node .claude/ukit/index/extract-image.mjs --session tests/handoff/cycle4/fixtures/transcript-empty.jsonl --json
{"imageCount":0,"sessionId":"transcript-empty","images":[]}
EXIT:0

$ node .claude/ukit/index/extract-image.mjs --session tests/handoff/cycle4/fixtures/transcript-basic.jsonl --mark-pending --out /tmp/ukit-vision-smoke --session-id smoke
imageCount: 1
/tmp/ukit-vision-smoke/smoke/pending-b810c6ce425d9023e4bde5e24bfb3f64fd601557245318de5261ec5afa4e9a7d.json
EXIT:0

$ ls /tmp/ukit-vision-smoke/smoke/
pending-b810c6ce425d9023e4bde5e24bfb3f64fd601557245318de5261ec5afa4e9a7d.json

$ diff .claude/ukit/index/extract-image.mjs templates/.claude/ukit/index/extract-image.mjs
DIFF_EXIT:0 (no output — byte-identical)

$ git check-ignore -v .ukit/storage/cache/vision/probe.png
.gitignore:53:.ukit/	.ukit/storage/cache/vision/probe.png
CHECKIGNORE_EXIT:0

$ yarn test
 Test Files  49 passed (49)
      Tests  736 passed (736)
   Duration  25.71s
```
Status: PASS
Note: On first `yarn test` run, `tests/integration/packageArtifact.test.js` failed the packed-artifact
size budget (`expected 1650485 to be less than 1650000`) — the two new required `extract-image.mjs`
copies (source + templates mirror) pushed the npm-pack tarball ~485 bytes over the existing
`1_650_000` threshold. Bumped the budget to `1_655_000` with a documenting comment, matching the
file's existing pattern of budget bumps for past cycles (1.5.5, 1.5.24). This is the only change
outside the task's declared Target Files list; without it `yarn test` cannot be green. Re-ran
`yarn test` after the bump: 49 files / 736 tests, all green, no other regressions.

## Reviewer Verdict

VERDICT: approved_minor
REVIEWER_MODEL: claude-opus-5
EXECUTOR_MODEL: claude-sonnet-5
VERIFICATION_RERUN: PASS (14/14 cycle3+cycle4 suites; yarn test 49 files / 736 tests)
FINDINGS:
  critical: none
  important: templates/.claude/ukit/index/extract-image.mjs:248 — when --session/--session-id are absent, discoverSessionFile() picks the newest-mtime .jsonl in ~/.claude/projects/<slug>. With two Claude sessions open on the same repo the analyst can resolve a different sessionId than the one vision-gate.sh:60 reads from payload.session_id, so analyzed-<sha>.json lands in the wrong dir and the gate stays shut until the 24h TTL. Bounded, not permanent.
  minor: none — sha ownership verified: extract-image.mjs:51 is the only image sha256 in the vision surface (route-task.mjs:2698 is a pre-existing, unrelated cache digest).
NEXT_STATUS_FOR_INDEX: approved_minor

## Fix Pass (orchestrator, post-review)

FIXER_MODEL: claude-opus-5

- `--detect` no longer short-circuits `--mark-pending` when both flags are passed
  together (`if (opts.detect && !opts.markPending)`). vision-router.sh combines them;
  short-circuiting armed nothing and left the TASK-008 write gate permanently open.
- `--ref <path|url>` + exported `resolveRefs()` added for TASK-006's path/URL lanes.
- `main()` now runs only when the file is executed directly. Importing the module (the
  tests import `resolveRefs`) used to decode images, write markers, and prune the real
  `.ukit/storage/cache/vision/` as an import side effect.

VERIFICATION: `node tests/handoff/cycle4/extract-image.test.mjs` → 23/23 ok.
STATUS AFTER FIX: PASS
