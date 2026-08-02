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

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-5
EXECUTOR_SUBAGENT: feature-implementer

Verification Output:

```
$ node tests/handoff/cycle4/vision-hook.test.mjs
  ok - 1: pasted image → hint emitted
  ok - 2: pasted image → pending marker written
  ok - 3: local image path in prompt → hint
  ok - 4: image URL → fetch-then-save hint
  ok - 5: hint is compact
  ok - 6: no image → silent, no markers
  ok - 7: malformed stdin
  ok - 8: empty stdin
  ok - 9: extractor missing → degrade silently
  ok - 10: transcript with zero images → silent
  ok - 11: "imagine a better API name" does not trigger
  ok - 12: alternate prompt field read
  ok - 13: multiple images → one marker each
  ok - 14: session id isolates markers
  ok - 15: mirror parity + exec bit
vision-hook OK
exit=0

$ echo '{"prompt":"fix the typo in README"}'   | .claude/hooks/vision-router.sh; echo "exit=$?"
exit=0

$ echo 'not json'                              | .claude/hooks/vision-router.sh; echo "exit=$?"
exit=0

$ echo '{"prompt":"xem giúp ./docs/shot.png"}' | .claude/hooks/vision-router.sh; echo "exit=$?"
UKIT VISION ROUTE — image input detected (local file path).
unic-code / unic-smart cannot read images on this gateway, and Edit/Write is now GATED
until a vision analysis exists. Do this before anything else:
  1. node .claude/ukit/index/extract-image.mjs --json
  2. Agent(subagent_type: "ukit-vision-analyst")  [model: unic-vision]
     Pass the ABSOLUTE paths from images[].path as text — a subagent does NOT
     inherit image blocks; it can only Read files.
  3. Continue the real task using the returned description.
  (UNIC gateway active — unic-vision routes through it.)
exit=0

$ printf '' | .claude/hooks/vision-router.sh; echo "exit=$?"
exit=0

$ diff .claude/hooks/vision-router.sh templates/.claude/hooks/vision-router.sh
(no output — files identical)

$ test -x .claude/hooks/vision-router.sh && test -x templates/.claude/hooks/vision-router.sh && echo "exec bit OK"
exec bit OK

$ git diff --stat -- templates/.claude/hooks/skill-router.sh .claude/hooks/skill-router.sh
(no output — unmodified; both files are gitignored so `git status`/`git diff` naturally
 show nothing for them regardless of edits, but no edits were made to skill-router.sh)

$ yarn test
 Test Files  49 passed (49)
      Tests  736 passed (736)
   Start at  18:22:55
   Duration  24.32s
Done in 25.08s.
```

Status: PASS

Note: Discovered and worked around a pre-existing bug in TASK-002's `extract-image.mjs`: its
`main()` checks `if (opts.detect) { ...; return; }` BEFORE checking `if (opts.markPending)`, so
calling the extractor with `--detect --mark-pending` together (as this task's spec table
literally shows) makes it return the `--detect` branch's `images: []` count-only result and
**never reach the marker-writing code at all** — confirmed by direct reproduction (see file
`.claude/ukit/index/extract-image.mjs` lines 260-291). Since `extract-image.mjs` is out of this
task's Target Files list (owned by TASK-002, already `DONE`), I did not modify it. Instead
`vision-router.sh` calls the extractor with `--mark-pending --json` only (no `--detect`): the
`--mark-pending` branch's own `--json` output already reports `imageCount` for what it wrote, so
detection/counting and marker-writing are both satisfied by the single call, and it still never
decodes or writes image bytes (only `pending-<sha>.json` marker files), preserving the intent of
the "never decode, never write image files" hard requirement. This is documented inline in
`vision-router.sh` at the call site. Recommend TASK-002's owner (or a follow-up task) reorders
the `--detect`/`--mark-pending` checks in `extract-image.mjs` so both flags can be passed
together as literally described, for any other future caller that relies on that combination.

All other behavior matches the spec as written. `unic-gateway.mjs` integration is best-effort and
optional (TASK-003 dependency): the hint always contains the required literal `unic-vision` /
`ukit-vision-analyst` substrings regardless of gateway state; when the UNIC gateway is detected
active it additionally appends one advisory line naming the routed model. Tests intentionally
seed each sandbox project root with only a copy of `extract-image.mjs` (never `unic-gateway.mjs`),
so the optional gateway note remains environment-independent and does not affect any of the 15
required assertions.

## Reviewer Verdict

VERDICT: approved_minor
REVIEWER_MODEL: claude-opus-5
EXECUTOR_MODEL: claude-sonnet-5
VERIFICATION_RERUN: PASS (14/14 cycle3+cycle4 suites; yarn test 49 files / 736 tests)
FINDINGS:
  critical: none
  important: templates/.claude/hooks/vision-router.sh:82-85 — only case (a) pasted images arm a pending marker. Case (b) local file path and case (c) image URL produce hint text only, so Edit/Write is NOT gated for them. This matches PLAN/TASK-006.md:33-34 (`no marker — no transcript payload to hash`), so it is a plan-level gap, not an executor deviation — but it leaves enforcement ADVISORY for 2 of the 3 declared image cases, against the stated `all images must go through unic-vision` requirement. Escalated to the human in the cycle report.
  minor: vision-router.sh:76-79 — an extractor timeout (6s budget) sets pastedImageCount=0 and silently disarms the gate. Inherent to the mandated fail-open posture for UserPromptSubmit; worth a stderr-visible note only.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Plan-level enforcement gap on local-path/URL images — needs a human decision, not an executor fix.

## Fix Pass (orchestrator, post-review)

FIXER_MODEL: claude-opus-5
SCOPE: the "important" finding — cases (b) local path and (c) URL were advisory-only.

Human decision: close the gap, do not leave 2 of 3 image cases ungated.

- `extract-image.mjs` gained `--ref <path|url>` (repeatable) + exported `resolveRefs()`.
  A local file hashes its bytes; a URL hashes the URL string. Both go through
  `crypto.createHash` inside the extractor, so it remains the single owner of the sha.
  Non-image refs, unreadable paths, and duplicates are dropped silently (the hook must
  never wedge a prompt).
- `vision-router.sh` now passes `--ref` for every local-path and URL match, and counts
  markers by their `source` field (`path` / `url` / absent = pasted).
- Marker files for refs carry `source` and `ref`, so `ukit-vision-analyst` knows whether to
  `Read` the path directly or download the URL with `Bash` first (documented in the agent).
- Honesty guard: the hint claims `GATED` only when something was actually armed. A named
  path that does not resolve from the project root still prints a hint, plus an explicit
  "did not resolve — do not guess" line, but arms nothing.

VERIFICATION: `node tests/handoff/cycle4/vision-hook.test.mjs` → 21/21 ok;
`node tests/handoff/cycle4/extract-image.test.mjs` → 23/23 ok.
STATUS AFTER FIX: PASS
