# PLAN — handoff-fullstack all-in-one pipeline command

Status: `ready`

## §1 Intent / Goal

**Problem.** UKit's handoff workflow is split across three separate slash commands —
`handoff-create` (Phase 1+2: plan + split tasks), `handoff-implement` (Phase 3: TDD in
worktrees), `handoff-review` (Phase 4: model-isolated review). A human must remember to run all
three in order, manually switch models between phases, and manually commit/push/clean git
between runs. There is no single entry point that runs the full cycle and guarantees a clean
git state at the end.

**Success looks like.** A new slash command `handoff-fullstack` exists in both
`.claude/commands/ukit/` and `templates/.claude/commands/ukit/` (identical content). When
invoked with a problem description as `$ARGUMENTS`, the command document instructs the AI to run
the entire handoff cycle end-to-end: plan + split (strong model) → auto-commit plan → implement
(code model) → review (strong model, isolated from executor) → on approval commit + push → and
always delete all worktrees/handoff branches, leaving git clean. The command encodes the model
split: lightest model (haiku / unic-lite) for light work (git, reads, summaries), code model
(sonnet / unic-code) for implementation, strong model (opus / unic-smart) for planning + review.

## §2 Scope

- **In scope:**
  - New command file `.claude/commands/ukit/handoff-fullstack.md` (authoritative copy).
  - Mirror file `templates/.claude/commands/ukit/handoff-fullstack.md` (exact copy).
- **Out of scope:**
  - Editing existing `handoff-create.md`, `handoff-implement.md`, `handoff-review.md`.
  - Changing `RULES.md`, `_TEMPLATE.md`, INDEX/ACTIVE schema, or `.ukit/storage/config.json`.
  - Any runtime/JS helper — this is a prompt/instruction document only.
- **Risk surface (shared files):** None shared across waves. TASK-001 writes
  `.claude/commands/ukit/handoff-fullstack.md`; TASK-002 reads that file and writes the mirror
  `templates/.claude/commands/ukit/handoff-fullstack.md`. Because TASK-002 consumes TASK-001's
  output, **TASK-002 depends on TASK-001** — two sequential waves, never the same file in the
  same wave.

## §3 Approach

Author a single markdown command document that the executing AI reads and follows. It composes
the logic of the three existing commands **inline** (not by calling them) — slash commands are
not composable as subroutines, so inlining keeps one self-contained source of truth and lets the
model split be expressed per step. Organised as four phases + a mandatory cleanup block, each
step annotated with the model that runs it:

- **Phase 1+2 — Plan (strong model).** P1 lite reads INDEX/ACTIVE/RULES/_TEMPLATE; P2 strong
  writes PLAN.md + TASK files + updates INDEX + ACTIVE; P3 lite runs
  `git add docs/AI_HANDOFF/ && git commit -m "handoff: plan — <goal>"`.
- **Phase 3 — Implement (code model).** I1 lite reads INDEX ready tasks + checks git clean;
  I2 infer waves from Dependencies; I3 per wave create worktrees + parallel TDD via code-model
  agents + append Executor Report; I4 lite consolidates (copy changes, delete worktrees/branches)
  + updates INDEX.
- **Phase 4 — Review (strong model).** R1 lite reads INDEX pending_review + `git diff --stat`;
  R2 model isolation check (refuse if reviewer == executor); R3 re-run Verification Commands;
  R4 review unified diff + append Reviewer Verdict; R5 if all approved →
  `git add . && git commit -m "handoff: implement <goal>" && git push origin $BASE` + INDEX done;
  if any blocked → report + stop (no push).
- **Cleanup Verification (always).** Assert `git worktree list` shows only main,
  `git branch | grep handoff` empty, `git status` clean (when fully approved) or expected partial
  state; force-remove lingering worktrees/branches.

**Alternatives rejected:** (a) shelling out to the three existing commands — not composable;
(b) storing wave structure in ACTIVE.md — waves are inferred from Dependencies at runtime;
(c) auto-push on partial approval — violates the review gate, push only when all approved.

## §4 Test Plan (REQUIRED — TDD-style)

These tasks produce a markdown instruction document, not executable code, so tests are
**structural/static** assertions over the generated file (required sections present + identical
mirroring). This is the testable behavior available; runtime behavioral tests of the pipeline
itself are out of scope for file creation.

| # | Loại | Tên test | File | Expect | Pre-state |
|---|------|----------|------|--------|-----------|
| 1 | structural (happy) | `file_created` | `.claude/commands/ukit/handoff-fullstack.md` | file exists | `$ARGUMENTS` = problem desc |
| 2 | structural (happy) | `has_four_phases` | same | contains `Phase 1+2`, `Phase 3`, `Phase 4` markers | created file |
| 3 | structural (happy) | `has_cleanup_block` | same | contains `Cleanup Verification` section | created file |
| 4 | structural | `model_split_present` | same | mentions haiku/lite (light), sonnet/code (implement), opus/smart (plan+review) | created file |
| 5 | structural | `git_automation_present` | same | contains plan auto-commit + approved commit+push (`git push origin`) | created file |
| 6 | edge | `empty_arguments_handled` | same | top note handles empty `$ARGUMENTS` | `$ARGUMENTS` empty |
| 7 | structural (happy) | `mirror_identical` | `templates/.claude/commands/ukit/handoff-fullstack.md` | `diff` vs source is empty | TASK-001 done |
| 8 | edge | `mirror_parent_exists` | same | copy succeeds when parent dir already exists (`mkdir -p`) | parent dir present |

Regression: N/A — new files, no existing behavior to regress.

## §5 Verification Commands

```bash
# TASK-001
test -f .claude/commands/ukit/handoff-fullstack.md && echo "EXISTS"
grep -c "Phase" .claude/commands/ukit/handoff-fullstack.md
grep -Eiq "haiku|unic-lite" .claude/commands/ukit/handoff-fullstack.md && echo "LIGHT-OK"
grep -Eiq "sonnet|unic-code" .claude/commands/ukit/handoff-fullstack.md && echo "CODE-OK"
grep -Eiq "opus|unic-smart" .claude/commands/ukit/handoff-fullstack.md && echo "SMART-OK"
grep -q "Cleanup Verification" .claude/commands/ukit/handoff-fullstack.md && echo "CLEANUP-OK"
grep -q "git push origin" .claude/commands/ukit/handoff-fullstack.md && echo "PUSH-OK"

# TASK-002
test -f templates/.claude/commands/ukit/handoff-fullstack.md && echo "MIRROR-EXISTS"
diff .claude/commands/ukit/handoff-fullstack.md templates/.claude/commands/ukit/handoff-fullstack.md && echo "Files match"
```

## §6 Acceptance Criteria

- [ ] `.claude/commands/ukit/handoff-fullstack.md` exists.
- [ ] File contains all phase markers `Phase 1+2`, `Phase 3`, `Phase 4` + a `Cleanup Verification`
      section (`grep -c "Phase"` ≥ 3).
- [ ] Model split explicit: light = haiku/unic-lite, implement = sonnet/unic-code,
      plan+review = opus/unic-smart.
- [ ] Plan auto-commit step present (`git add docs/AI_HANDOFF/ && git commit ...`).
- [ ] Approved-path commit+push present (`git push origin $BASE`).
- [ ] Review enforces model isolation (reviewer ≠ executor).
- [ ] Cleanup always runs: worktrees + handoff branches removed, git left clean.
- [ ] Top-of-file note handles empty `$ARGUMENTS`.
- [ ] `templates/.claude/commands/ukit/handoff-fullstack.md` exists and is byte-identical
      (`diff` empty / "Files match").

## §7 Task Split

- **TASK-001** — Create `.claude/commands/ukit/handoff-fullstack.md` (Dependencies: none).
- **TASK-002** — Mirror to `templates/.claude/commands/ukit/handoff-fullstack.md`
  (Dependencies: TASK-001).
