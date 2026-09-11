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
