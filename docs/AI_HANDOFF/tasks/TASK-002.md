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
