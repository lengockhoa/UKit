# TASK-006 — vision-router.sh: detect images and arm the enforcement gate

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3.1, §3.2

## Goal

Create the `UserPromptSubmit` hook that makes the vision lane automatic. It does two jobs: print a
routing hint, and — critically — **write `pending-<sha>.json` markers** that arm the TASK-008 write
gate. Print nothing and write nothing when no image is involved, and never block a prompt.

## Target Files

- `templates/.claude/hooks/vision-router.sh` — **NEW**, mode `0755`.
- `.claude/hooks/vision-router.sh` — **NEW**, byte-identical mirror, mode `0755`.
- `tests/handoff/cycle4/vision-hook.test.mjs` — **NEW**.

Does **not** edit `templates/.claude/settings.json` or `manifests/platform.full.yaml` (TASK-010),
and does **not** edit `skill-router.sh` (out of scope, PLAN §2).

### Behaviour spec

Style reference: `templates/.claude/hooks/handoff-model-guard.sh` — bash shim reading stdin into
`INPUT`, `PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"`, then an inline `node <<'NODE'` heredoc.

Detection (record every case that matches; the hint names all of them):

| Case | How | Action |
|---|---|---|
| (a) pasted image | `node "$PROJECT_ROOT/.claude/ukit/index/extract-image.mjs" --detect --mark-pending --json` (add `--session <transcript_path>` and `--session-id <session_id>` when the payload carries them) | markers written by the extractor; parse `imageCount` |
| (b) local path in prompt text | regex `\S+\.(png\|jpe?g\|gif\|webp\|bmp)\b` not preceded by `://` | include in hint (no marker — no transcript payload to hash) |
| (c) image URL | regex `https?://\S+\.(png\|jpe?g\|gif\|webp)\b` | hint says `WebFetch`/save into `.ukit/storage/cache/vision/` **first**, then delegate |

Prompt text field: `payload.prompt`, falling back to `user_prompt` / `text` (matching
`skill-router.sh` lines 425-429). Transcript: prefer `payload.transcript_path`; otherwise let the
extractor auto-discover — do **not** re-implement the slug lookup here.

**Marker writing is delegated entirely to `extract-image.mjs --mark-pending`.** This hook must never
compute a sha itself; the key must come from one implementation only (PLAN §3.1).

On a hit, print to **stdout** (becomes `additionalContext`), ≤20 lines, containing at minimum
`UKIT VISION ROUTE`, `ukit-vision-analyst`, `unic-vision`, and the extractor command. Suggested:

```
UKIT VISION ROUTE — image input detected (<matched cases>).
unic-code / unic-smart cannot read images on this gateway, and Edit/Write is now GATED
until a vision analysis exists. Do this before anything else:
  1. node .claude/ukit/index/extract-image.mjs --json
  2. Agent(subagent_type: "ukit-vision-analyst")  [model: unic-vision]
     Pass the ABSOLUTE paths from images[].path as text — a subagent does NOT
     inherit image blocks; it can only Read files.
  3. Continue the real task using the returned description.
```

### Hard requirements

- **Exit 0 unconditionally** — fails *open* (PLAN §3.2). Malformed stdin, missing extractor, node
  crash: all exit 0. Belt and braces: `|| true` on the node call **and** a trailing `exit 0`.
  Rationale: this hook must never wedge a prompt; the *gate* (TASK-008) is what fails closed.
- **Silent when irrelevant** — no image → zero bytes on stdout and **zero marker files**. It fires
  on every prompt; normal work must pay nothing.
- **Fast** — `--detect --mark-pending` only; never decode, never write image files. 8s budget.
- Diagnostics to **stderr**, never stdout.
- Anchor regexes to real extensions/URL schemes; bare words like "image"/"hình" are TASK-007's job
  on a different, opt-in code path.

## Test Cases (REQUIRED — TDD)

Spawn the `.sh` with a JSON payload on stdin; point `--out`/cache at a `fs.mkdtempSync` dir via
`CLAUDE_PROJECT_DIR` so the real cache is never touched.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|---|---|---|---|
| 1 | integration (happy) | `pasted image → hint emitted` | exit 0; stdout has `UKIT VISION ROUTE`, `ukit-vision-analyst`, `unic-vision`, `extract-image.mjs` | `{"prompt":"cái này bị gì","transcript_path":"<abs>/fixtures/transcript-basic.jsonl","session_id":"s1"}` |
| 2 | integration (happy) | `pasted image → pending marker written` | exactly one `pending-<sha>.json` under `<cache>/s1/`; its `sha` matches the extractor's `--json` sha for that fixture | same payload |
| 3 | integration (happy) | `local image path in prompt → hint` | exit 0; stdout has `UKIT VISION ROUTE` | `{"prompt":"xem giúp ./docs/shot.png"}` |
| 4 | integration (happy) | `image URL → fetch-then-save hint` | exit 0; hint mentions `.ukit/storage/cache/vision` | `{"prompt":"check https://example.com/a.jpg"}` |
| 5 | integration (happy) | `hint is compact` | stdout ≤ 20 lines | case 1 payload |
| 6 | edge | `no image → silent, no markers` | exit 0; stdout empty after trim; **zero** files in the cache dir | `{"prompt":"fix the typo in README"}` |
| 7 | edge | `malformed stdin` | exit 0; stdout empty; no stack trace on stdout | raw `not json` |
| 8 | edge | `empty stdin` | exit 0; stdout empty | `""` |
| 9 | edge | `extractor missing → degrade silently` | exit 0; no crash | `CLAUDE_PROJECT_DIR` at an empty tmp dir |
| 10 | edge | `transcript with zero images → silent` | exit 0; stdout empty; no markers | `transcript-empty.jsonl` |
| 11 | edge | `"imagine a better API name" does not trigger` | exit 0; stdout empty; no markers | `{"prompt":"imagine a better API name"}` |
| 12 | edge | `alternate prompt field read` | hint emitted from `user_prompt` | `{"user_prompt":"look at shot.png"}` |
| 13 | edge | `multiple images → one marker each` | 2 distinct `pending-<sha>.json` files | `transcript-messy.jsonl` (two valid PNGs) |
| 14 | edge | `session id isolates markers` | markers land under `<cache>/<session_id>/`, not the cache root | `session_id: "s2"` |
| 15 | regression | `mirror parity + exec bit` | copies byte-identical; both mode `0755` | both files |

## Test Files

- `tests/handoff/cycle4/vision-hook.test.mjs` — all 15 cases.

Reuses TASK-002's fixtures (`transcript-basic.jsonl`, `transcript-messy.jsonl`,
`transcript-empty.jsonl`) — do not duplicate them. Plain Node script, `node:assert/strict`, prints
`vision-hook OK`. **Not** a vitest spec.

## Verification Commands

```bash
node tests/handoff/cycle4/vision-hook.test.mjs
echo '{"prompt":"fix the typo in README"}'   | .claude/hooks/vision-router.sh; echo "exit=$?"
echo 'not json'                              | .claude/hooks/vision-router.sh; echo "exit=$?"
echo '{"prompt":"xem giúp ./docs/shot.png"}' | .claude/hooks/vision-router.sh; echo "exit=$?"
printf '' | .claude/hooks/vision-router.sh; echo "exit=$?"
diff .claude/hooks/vision-router.sh templates/.claude/hooks/vision-router.sh
test -x .claude/hooks/vision-router.sh && test -x templates/.claude/hooks/vision-router.sh && echo "exec bit OK"
yarn test
```

## Acceptance Criteria

- [ ] All 15 test cases PASS; prints `vision-hook OK`.
- [ ] The hook exits **0** in every scenario, including malformed/empty stdin and a missing extractor.
- [ ] stdout is byte-empty **and no marker files are created** for every non-image prompt.
- [ ] A pasted image produces exactly one `pending-<sha>.json` per image, under the session subdirectory.
- [ ] The marker sha matches `extract-image.mjs --json` for the same input — the hook never computes a sha itself.
- [ ] All three detection cases emit a hint naming `ukit-vision-analyst` and `unic-vision`.
- [ ] The URL hint instructs saving into `.ukit/storage/cache/vision/` before delegating (no downloader implemented).
- [ ] The hook only ever calls the extractor with `--detect --mark-pending` — it never decodes or writes image files.
- [ ] Both copies byte-identical, mode `0755`.
- [ ] `skill-router.sh` unmodified (`git diff --stat`).
- [ ] `yarn test` green.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- `TASK-002` — shells out to `extract-image.mjs --detect --mark-pending` and reuses its fixtures.
- `TASK-003` — the hint's wording depends on whether `unicMode` is on (which model name to name).

---

## Discussion

### 2026-08-02 · planner · claude-opus-5

→ @executor Two opposite failure modes, both fatal, both tested:

1. **Non-zero exit.** A `UserPromptSubmit` hook that exits non-zero can block the user's prompt
   entirely. This hook fails **open** — always exit 0. Tests #7/#8/#9.
2. **Marker written when no image exists.** That arms the TASK-008 gate for nothing and the user
   cannot write code until they run a vision analysis on an image that does not exist. Test #6 and
   #11 guard it. When in doubt, write no marker — the hint alone is harmless; a spurious marker is not.

→ @executor Never compute a sha in this hook. Call `extract-image.mjs --mark-pending` and let it own
the key. Test #2 asserts the hook's marker matches the extractor's `--json` sha for the same input —
if those ever diverge, the gate deadlocks.

→ @executor `payload.transcript_path` and `payload.session_id` are not guaranteed present. Omit the
flags when absent and let the extractor fall back; do not reimplement discovery.

---
