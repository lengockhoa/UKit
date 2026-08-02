# TASK-004 — ukit-vision-analyst: the only lane allowed to interpret images

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3.1, §3.3

## Goal

Create the `ukit-vision-analyst` subagent pinned to `model: unic-vision` — the only component
permitted to interpret an image. It must write an `analyzed-<sha>.json` receipt including its
**self-reported model**, which is what unlocks the TASK-008 write gate, and it must **refuse and
exit** if it finds itself running on a model that cannot see.

## Target Files

- `templates/.claude/agents/ukit-vision-analyst.md` — **NEW**.
- `.claude/agents/ukit-vision-analyst.md` — **NEW**, byte-identical mirror.
- `tests/handoff/cycle4/vision-agent.test.mjs` — **NEW**.

Does **not** edit `manifests/platform.full.yaml` (TASK-010 owns registration).

### Required frontmatter

```
---
name: ukit-vision-analyst
description: "..."
model: unic-vision  # real gateway model name, NOT an alias. unic-code/unic-smart cannot read images on this gateway — do NOT "fix" this to sonnet/opus.
color: magenta
tools: ["Read", "Glob", "Bash"]
---
```

Style reference: `templates/.claude/agents/ukit-small-task-maintainer.md`. The house convention is
`model: haiku  # unic-lite` (alias + UNIC comment); here the UNIC name *is* the real model name,
which is exactly why this cycle exists — the comment must say so.

`Bash` is required so the agent can run the extractor and write its receipt. `Edit`/`Write` are
deliberately **excluded**: this lane reports, it never implements.

### Required body content

1. **Role** — analyse images and report. Never write product code.
2. **Model self-check, first action.** Determine the model actually in use. If it is not
   vision-capable (`unic-vision`, or `modelTiers.vision.fallbackModel` when `unicMode` is off per
   `node .claude/ukit/index/unic-gateway.mjs --json`), **refuse**: emit `STATUS: WRONG_MODEL` and
   stop. Never guess at image contents. A wrong-model analysis is worse than none, because it looks
   authoritative.
3. **Input protocol**, in priority order:
   - Absolute image paths in the prompt → `Read` each.
   - Otherwise → `node .claude/ukit/index/extract-image.mjs --json`, take `images[].path`, `Read` those.
   - `imageCount === 0` → `STATUS: NO_IMAGE`, hand back. Do not invent content.
4. **Hard warning** — images are NOT inherited across the subagent boundary. The only way to see one
   is to `Read` a real file path. Never claim to have seen an image that was merely described.
5. **Receipt (unlocks the gate).** For every image analysed, write
   `.ukit/storage/cache/vision/<sessionId>/analyzed-<sha>.json`:
   ```json
   { "sha": "<64hex>", "model": "unic-vision", "ts": 1785656920891,
     "description": "...", "textContent": "...", "status": "OK" }
   ```
   `sha` and `sessionId` come from the extractor's `--json` output — never recomputed by hand.
   `model` must be the model actually used; misreporting it defeats the entire enforcement design.
6. **Output block:**
   ```
   STATUS: OK | NO_IMAGE | UNREADABLE | WRONG_MODEL
   MODEL: <actual model>
   IMAGES: <n> (<paths>)
   DESCRIPTION: [what is actually visible]
   TEXT_CONTENT: [verbatim text/code/errors legible in the image, or "none"]
   RELEVANT_TO_TASK: [how it answers the caller's question]
   UNCERTAIN: [anything ambiguous or illegible, or "none"]
   ```
7. **Guardrails** — transcribe error text verbatim rather than paraphrasing; state uncertainty
   instead of guessing; do not read unrelated repo files; stay end-user-invisible.

## Test Cases (REQUIRED — TDD)

These are document-contract tests (the agent's behaviour is exercised by a human/agent run; the file
itself is what we can assert on deterministically).

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|---|---|---|---|
| 1 | unit (happy) | `frontmatter is well-formed` | opens and closes with `---`; parses as key/value lines | agent file |
| 2 | unit (happy) | `name and model correct` | `name: ukit-vision-analyst`; `model` value exactly `unic-vision` ignoring the trailing `#` comment | agent file |
| 3 | unit (happy) | `tools list correct` | contains `Read`, `Glob`, `Bash`; does **not** contain `Edit` or `Write` | agent file |
| 4 | unit (happy) | `body encodes the extract-then-Read protocol` | mentions `extract-image.mjs`, `--json`, `.ukit/storage/cache/vision` | agent file |
| 5 | unit (happy) | `body specifies the analyzed receipt contract` | mentions `analyzed-`, and the fields `sha`, `model`, `description` | agent file |
| 6 | unit (happy) | `body defines the STATUS block` | contains `STATUS:`, `NO_IMAGE`, `WRONG_MODEL`, `DESCRIPTION:` | agent file |
| 7 | edge | `refusal branch documented` | body instructs refusing with `WRONG_MODEL` when not on a vision-capable model, rather than guessing | agent file |
| 8 | edge | `no-image branch documented` | body instructs `NO_IMAGE` rather than inventing content | agent file |
| 9 | edge | `body forbids recomputing sha` | states that `sha`/`sessionId` come from the extractor output | agent file |
| 10 | edge | `unic-vision is unique to this agent` | scanning `templates/.claude/agents/*.md`, exactly one declares `unic-vision` | agents dir |
| 11 | regression | `5 pre-existing agents untouched` | `bug-debugger`, `code-reviewer`, `feature-implementer`, `handoff-planner`, `ukit-small-task-maintainer` still exist; their `model:` lines still resolve to haiku/sonnet/opus tiers | agents dir |
| 12 | regression | `mirror parity` | the two copies byte-identical | both files |

## Test Files

- `tests/handoff/cycle4/vision-agent.test.mjs` — all 12 cases.

Plain Node script, `node:assert/strict`, prints `vision-agent OK`. **Not** a vitest spec.

## Verification Commands

```bash
node tests/handoff/cycle4/vision-agent.test.mjs
diff .claude/agents/ukit-vision-analyst.md templates/.claude/agents/ukit-vision-analyst.md
grep -l "unic-vision" templates/.claude/agents/*.md
grep -n "^model:" templates/.claude/agents/*.md
yarn test
```

## Acceptance Criteria

- [ ] All 12 test cases PASS; prints `vision-agent OK`.
- [ ] Frontmatter is `model: unic-vision` with the "do not fix this to sonnet/opus" comment.
- [ ] `tools` is exactly `["Read", "Glob", "Bash"]` — no `Edit`, no `Write`.
- [ ] Body documents the extract-then-Read protocol and the "images are not inherited across the subagent boundary" warning.
- [ ] Body specifies the `analyzed-<sha>.json` receipt including the self-reported `model` field, and states that `sha`/`sessionId` come from the extractor rather than being recomputed.
- [ ] Body defines the `STATUS` block including both the `WRONG_MODEL` refusal and `NO_IMAGE` branches.
- [ ] Exactly one agent file in the repo declares `unic-vision`.
- [ ] The five pre-existing agent files are byte-unchanged (`git diff --stat`).
- [ ] `diff` between the two copies is empty.
- [ ] `yarn test` green.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none) — Wave 1. The agent *references* `extract-image.mjs` and `unic-gateway.mjs` in prose only; there is no build-time coupling, so it does not need TASK-002/003 merged first.

---

## Discussion

### 2026-08-02 · planner · claude-opus-5

→ @executor The `model: unic-vision` line is the single most important byte in this task. Every
other agent uses a Claude alias, so a future reader or linter will be tempted to "correct" it. The
trailing comment must make the reason explicit.

→ @executor The **self-reported `model` field in the receipt is the load-bearing part of the
enforcement design.** TASK-008's gate rejects a receipt whose `model` is not vision-capable — an
analysis produced by `unic-code` is treated as absent, not valid. If this agent reports a model it
did not actually run on, the entire gate becomes theatre. Say so plainly in the body.

→ @executor Do not add `Edit`/`Write` to `tools`; test #3 asserts their absence. Writing the receipt
is done via `Bash`, which keeps this lane unable to touch product code.

---

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-4-5
EXECUTOR_SUBAGENT: feature-implementer
Verification Output:

```
$ node tests/handoff/cycle4/vision-agent.test.mjs
vision-agent test 1: frontmatter is well-formed - PASS
vision-agent test 2: name and model correct - PASS
vision-agent test 3: tools list correct - PASS
vision-agent test 4: body encodes the extract-then-Read protocol - PASS
vision-agent test 5: body specifies the analyzed receipt contract - PASS
vision-agent test 6: body defines the STATUS block - PASS
vision-agent test 7: refusal branch documented - PASS
vision-agent test 8: no-image branch documented - PASS
vision-agent test 9: body forbids recomputing sha - PASS
vision-agent test 10: unic-vision is unique to this agent - PASS
vision-agent test 11: 5 pre-existing agents untouched - PASS
vision-agent test 12: mirror parity - PASS
vision-agent OK
EXIT: 0

$ diff .claude/agents/ukit-vision-analyst.md templates/.claude/agents/ukit-vision-analyst.md
(empty output — files are byte-identical)

$ grep -l "unic-vision" templates/.claude/agents/*.md
templates/.claude/agents/ukit-vision-analyst.md

$ grep -n "^model:" templates/.claude/agents/*.md
templates/.claude/agents/handoff-planner.md:4:model: opus  # unic-smart
templates/.claude/agents/bug-debugger.md:4:model: sonnet  # unic-code
templates/.claude/agents/code-reviewer.md:4:model: opus  # unic-smart
templates/.claude/agents/feature-implementer.md:4:model: sonnet  # unic-code
templates/.claude/agents/ukit-small-task-maintainer.md:4:model: haiku  # unic-lite
templates/.claude/agents/ukit-vision-analyst.md:4:model: unic-vision  # real gateway model name, NOT an alias. unic-code/unic-smart cannot read images on this gateway — do NOT "fix" this to sonnet/opus.

$ yarn test
...
 Test Files  49 passed (49)
      Tests  736 passed (736)
   Start at  15:14:27
   Duration  25.77s
Done in 26.90s.
```

Note on RED confirmation (pre-implementation): before any agent file existed, running
`node tests/handoff/cycle4/vision-agent.test.mjs` failed with
`ENOENT: no such file or directory, open '.../templates/.claude/agents/ukit-vision-analyst.md'`
(exit 1) — the expected RED failure, confirming the test actually exercises the new files rather
than trivially passing.

Note on `yarn test`: this worktree had no `node_modules` (git worktrees don't carry a separate
install). Symlinked `node_modules` from the main tree (`ln -s "<repo-root>/node_modules"
node_modules`) so `vitest` could run; no package files were modified and no install/build step
touched the main tree.
Status: PASS
Note: none

## Reviewer Verdict

VERDICT: approved_minor
REVIEWER_MODEL: claude-opus-5
EXECUTOR_MODEL: claude-sonnet-4-5
VERIFICATION_RERUN: PASS (14/14 cycle3+cycle4 suites; yarn test 49 files / 736 tests)
FINDINGS:
  critical: none
  important: templates/.claude/agents/ukit-vision-analyst.md:§5 — instructs the analyst to take sessionId from `extract-image.mjs --json`, which resolves it by transcript discovery, while vision-gate.sh:56-60 keys the directory on the hook payload session_id. The two agree only because Claude Code names transcripts <session_id>.jsonl; it is an undocumented coupling, not an enforced contract. See TASK-002 finding.
  minor: agent tools are [Read, Glob, Bash] with no Edit/Write — correct; the receipt is written via Bash and handoff-model-guard.sh:135 gates Bash only for `git push`, so no deadlock.
NEXT_STATUS_FOR_INDEX: approved_minor
