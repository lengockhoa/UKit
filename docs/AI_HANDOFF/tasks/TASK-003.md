# TASK-003 — DOC-101: assign rule IDs to critical root behavior + benchmark mapping

- Status: `approved`
- Size: `M`
- Owner: `-`
- Reviewer: `claude-opus (unic-smart)`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (wave 1)
- Spec references: `docs/AI_HANDOFF/SPEC.md` FR-001, FR-002, FR-003, §7.1 (schema), §7.2 (rule catalog), §7.3 (BMK mapping), §11 (instructionRules row)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Create `manifests/instructionRules.yaml` (the canonical rule-ID catalog per SPEC §7.1/§7.2), tag every declared rule with `<!-- RULE… -->` markers in the four marker-bearing contract files, add `required_rule_ids` to all nine BMK fixtures, and land `tests/consistency/instructionRules.test.js` enforcing schema + marker uniqueness + critical-anchor presence + BMK mapping. Per the SPEC §7.1 marker-free policy, `templates/.omp/RULES.md` and `.omp/RULES.md` get NO markers and NO anchor prose.

## Target Files

- `manifests/instructionRules.yaml` — NEW; schema §7.1; initial catalog = SPEC §7.2 table verbatim (~35 IDs incl. adopted `CTX-01..CTX-10`). Executor may add an ID only if a distinct critical bullet lacks coverage — never drop/renumber.
- `templates/CLAUDE.md` — markers only (HTML comments; no prose edits). Section-level: `<!-- RULES: … -->` on the line after `## Heading`; scoped: `<!-- RULE: … -->` directly above the bullet.
- `templates/AGENTS.md` — same; additionally `HOST-OC-01` on `Session Start — OpenCode`, `HOST-OWN-01` on `Project Owner Instructions — Codex and OpenCode`.
- `CLAUDE.md`, `AGENTS.md` — identical markers at identical positions (root copies stay in lockstep with templates).

Explicitly NOT touched: `templates/.omp/RULES.md` and `.omp/RULES.md` — marker-free by SPEC §7.1 policy (per-turn line tax; `<80` budget in `ompContextLayer.test.js` cannot hold marker/anchor comments). No rule's `marker_in` may name either file; the new test asserts that exclusion.
- `tests/fixtures/doc-benchmark/tasks/BMK-01.yaml` … `BMK-09.yaml` — add `required_rule_ids:` list per SPEC §7.3 (additive key; all other fields untouched).
- `tests/consistency/instructionRules.test.js` — NEW; cases below.

## Progress

- 2026-09-19 executor: RED confirmed (ENOENT manifest) → manifest + markers + BMK keys + test → GREEN; milestone commit `dff410d`.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `manifest parses; every rule schema-valid (unique id, kind enum, non-empty marker_in subset of the four marker-bearing contract files (SPEC §7.1 set; RULES.md files excluded), anchor present iff critical)` | zero problems | manifest on disk |
| 2 | happy | `every declared ID appears inside markers exactly once per marker_in file` | count(<!-- RULE… --> containing ID) == 1 per file | markers committed |
| 3 | happy | `every BMK task required_rule_ids ⊆ catalog and non-empty` | all 9 files map cleanly | fixtures updated |
| 4 | edge — unknown marker | `a marker referencing an undeclared ID fails` | synthetic parse of `<!-- RULE: NOPE-99 -->` is flagged; real files contain no undeclared marker IDs | validator + real files |
| 5 | edge — duplicate | `an ID marked twice in one file fails` | synthetic dup detected (e.g. `EXEC-01` twice) | validator function |
| 6 | edge — anchor | `critical rule whose anchor substring is missing from a marker_in file fails` | synthetic rule with absent anchor flagged; real anchors all present | validator + real files |

## Test Files

- `tests/consistency/instructionRules.test.js` — all cases above.
- `tests/benchmarks/docBenchmarkCorpus.test.js` — must stay green (run, not modified; `required_rule_ids` is additive).

## Verification Commands

```bash
yarn test tests/consistency/instructionRules.test.js
yarn test tests/benchmarks/docBenchmarkCorpus.test.js tests/consistency/contextDocsParity.test.js tests/consistency/ompContextLayer.test.js tests/consistency/staleVersionProse.test.js
grep -c "RULE" templates/CLAUDE.md CLAUDE.md templates/AGENTS.md AGENTS.md   # markers present
grep -c "RULE" templates/.omp/RULES.md .omp/RULES.md                          # must print 0/0 — marker-free
```

## Acceptance Criteria

- [ ] All §Test Cases PASS; RED evidence: `instructionRules.test.js` run BEFORE manifest exists fails cleanly.
- [ ] Marker parity: `templates/CLAUDE.md` vs `CLAUDE.md` and `templates/AGENTS.md` vs `AGENTS.md` differ ONLY in `{{ }}` substitutions (re-run `diff` to confirm markers land identically).
- [ ] `contextDocsParity.test.js` still green (markers appear identically in shared sections of both templates; AGENTS-only sections unchanged).
- [ ] `ompContextLayer.test.js` still green; `templates/.omp/RULES.md` byte-identical to pre-task state (marker-free — no lines added).
- [ ] `staleVersionProse.test.js` still green (comments add no literals).
- [ ] BMK fixtures remain schema-valid; `required_rule_ids` ⊆ catalog.

## Dependencies

- (none) — DOC-002 done in C24.

## Interfaces

- Consumes: the four marker-bearing contract files' current section structure (read); `tests/fixtures/doc-benchmark/` fixture schema (`required_rules` prose stays — new key is additive).
- Produces: `manifests/instructionRules.yaml` rule catalog — consumed by `instructionRules.test.js`, TASK-005 (`renderAll` unreferenced-section strictness), TASK-006 (semantic coverage/mutation tests), future DOC-203 validator; `required_rule_ids` keys on `tests/fixtures/doc-benchmark/tasks/BMK-*.yaml`; `<!-- RULE… -->` marker convention carried into `templates/instructions/` sources by TASK-005.

---

## Discussion

(chưa có comment)

---

## Executor Report

EXECUTOR_MODEL: `claude-sonnet (unic-code — feature-implementer agent binding; deployment ID not introspectable in this harness)`
Worktree: `.worktrees/task-003`, branch `handoff/task-003`. Milestone commit: `dff410d`.

### RED evidence (TDD step 1 — before manifest/markers/BMK keys existed)

```
$ ../../node_modules/.bin/vitest run --root $PWD tests/consistency/instructionRules.test.js

 FAIL  tests/consistency/instructionRules.test.js > instructionRules.yaml — SPEC §7.1/§7.2/§7.3 (DOC-101) > edge — a critical rule whose anchor substring is missing from a marker_in file is flagged; real anchors all present
Error: ENOENT: no such file or directory, open '…/.worktrees/task-003/manifests/instructionRules.yaml'
 ❯ read tests/consistency/instructionRules.test.js:10:24
 ❯ loadManifest tests/consistency/instructionRules.test.js:102:21

 Test Files  1 failed (1)
      Tests  6 failed | 2 passed (8)
```

(6/8 tests failed on missing manifest — the 2 synthetic edge passes were file-independent; shown tail of run.)

### GREEN evidence (TDD step 2)

```
$ ../../node_modules/.bin/vitest run --root $PWD tests/consistency/instructionRules.test.js
 ✓ tests/consistency/instructionRules.test.js (8 tests) 53ms
 Test Files  1 passed (1)
      Tests  8 passed (8)
```

### §Verification Commands output

Worktree has no `node_modules`; `yarn test` cannot run here, so vitest was invoked as `../../node_modules/.bin/vitest run --root $PWD` (same suite, same files). Root `CLAUDE.md`, `AGENTS.md`, `.omp/RULES.md`, and `.ukit/` are gitignored mirrors that do not exist in a worktree — noted where they affect a command.

```
$ vitest run tests/consistency/instructionRules.test.js
 ✓ tests/consistency/instructionRules.test.js (8 tests)
 Test Files  1 passed (1)   Tests  8 passed (8)

$ vitest run tests/benchmarks/docBenchmarkCorpus.test.js tests/consistency/contextDocsParity.test.js tests/consistency/ompContextLayer.test.js tests/consistency/staleVersionProse.test.js
 ✓ tests/consistency/contextDocsParity.test.js (37 tests)
 ✓ tests/benchmarks/docBenchmarkCorpus.test.js (6 tests)
 ✓ tests/consistency/instructionRules.test.js — re-run in same batch, green
 ✓ tests/consistency/staleVersionProse.test.js (9 tests | 2 skipped)
 ✗ tests/consistency/ompContextLayer.test.js — 2 failures, BOTH PRE-EXISTING/ENVIRONMENTAL:
   "9. auto-compact window…" and "12. non-UNIC values match orchestration.modelTiers"
   Error: ENOENT: .worktrees/task-003/.ukit/storage/config.json — the gitignored shared-runtime
   file does not exist in a worktree; unrelated to this task (no RULES.md/config change made).
   All marker-free/budget assertions in that file pass.

$ grep -c "RULE" templates/CLAUDE.md CLAUDE.md templates/AGENTS.md AGENTS.md
templates/CLAUDE.md:35    templates/AGENTS.md:37    (CLAUDE.md/AGENTS.md absent — gitignored dev mirrors, not shipped in worktree; markers applied to templates/ sources which are the install-time source of truth)

$ grep -c "RULE" templates/.omp/RULES.md .omp/RULES.md
templates/.omp/RULES.md:2  — both hits are the literal string "RULES.md" in prose (lines 1,3);
   zero <!-- RULE --> markers; file byte-identical to pre-task state (git diff empty).
   .omp/RULES.md absent in worktree (gitignored).
```

### Deviations (documented in manifest comments)

1. **OWN-01 `marker_in` = AGENTS set only** (not SHARED per §7.2): its anchor `PROJECT_IMPORTANT.md` does not exist in CLAUDE.md files, and markers are comment-only so no anchor prose may be injected. AGENTS-only coverage matches the sibling rows (HOST-OC-01/HOST-OWN-01) tagging the same overlay.
2. **OWN-01/HOST-OWN-01 marker placement**: placed scoped at the END of the `Project Owner Instructions — Codex and OpenCode` section rather than heading-adjacent — `contextDocsParity.test.js` asserts that section as an exact verbatim block, so an interior comment broke it. ID-count and anchor invariants are unaffected.
3. Root `CLAUDE.md`/`AGENTS.md` mirror markers cannot be applied/verified in the worktree (files absent by design); test skips absent marker files and asserts the two `templates/` files, which are the tracked sources.

---

## Reviewer Verdict

- REVIEWER_TOOL: claude-code
- REVIEWER_MODEL: claude-opus (unic-smart — `.claude/agents/code-reviewer.md` binding; differs from EXECUTOR_MODEL claude-sonnet/unic-code → model check PASS)
- Verdict: `approved`

### Fresh verification output (re-run on main tree, HEAD 7f526a0 — post-merge)

```
$ yarn test tests/consistency/instructionRules.test.js
✓ tests/consistency/instructionRules.test.js (8 tests) — 8 passed (8)

$ yarn test tests/benchmarks/docBenchmarkCorpus.test.js tests/consistency/contextDocsParity.test.js tests/consistency/ompContextLayer.test.js tests/consistency/staleVersionProse.test.js
✓ tests/consistency/ompContextLayer.test.js (16 tests)
✓ tests/benchmarks/docBenchmarkCorpus.test.js (6 tests)
✓ tests/consistency/contextDocsParity.test.js (17 tests)
✓ tests/consistency/staleVersionProse.test.js (9 tests)
Test Files 4 passed (4) — Tests 48 passed (48)
(executor's 2 ompContextLayer ENOENTs confirmed worktree-environmental; green on main)

$ grep -c "RULE" templates/CLAUDE.md CLAUDE.md templates/AGENTS.md AGENTS.md
templates/CLAUDE.md:30  CLAUDE.md:30  templates/AGENTS.md:32  AGENTS.md:32
(counts include 2 prose "RULES.md" lines; actual <!-- RULE --> markers: 28/28 and 30/30 — perfect parity)

$ grep -c "RULE" templates/.omp/RULES.md .omp/RULES.md
templates/.omp/RULES.md:2  .omp/RULES.md:2   (both hits = literal "RULES.md" prose)
$ grep -c "<!-- RULE" templates/.omp/RULES.md .omp/RULES.md → 0/0 — marker-free confirmed;
  commit 9e56be5 did not touch either RULES.md file (byte-identical to pre-task state)
```

### Independent checks (reviewer-added)

- Catalog = exactly the 48 IDs enumerated in SPEC §7.2 (38 rows incl. CTX-01..10 expansion); zero duplicates, zero additions, zero drops.
- All 9 BMK `required_rule_ids` match SPEC §7.3 verbatim (BMK-02's `DONE…→ EXEC-02` resolved to EXEC-02).
- Marker parity: `diff templates/CLAUDE.md CLAUDE.md` and `diff templates/AGENTS.md AGENTS.md` differ ONLY in `{{ }}` substitutions + repo-only Release Policy overlay — markers at identical positions.
- OWN-01 deviation verified legitimate: anchor `PROJECT_IMPORTANT.md` appears 0 times in both CLAUDE.md files and 1× in both AGENTS.md files; comment-only markers cannot inject anchors, so AGENTS-set `marker_in` is the only schema-consistent option. Documented in manifest header.
- RED evidence consistent: test reads `manifests/instructionRules.yaml` at load → ENOENT failure mode matches pasted output.
- Marker placement: section-level `<!-- RULES: … -->` and scoped `<!-- RULE: … -->` present in both templates; OWN-01/HOST-OWN-01 placed at section end per documented contextDocsParity constraint (parity test green at 17 tests).

### Findings

No P0–P2 issues. Non-blocking notes:

- **P3 — task-spec nit**: the verification command `grep -c "RULE" templates/.omp/RULES.md .omp/RULES.md` can never print the stated `0/0` because `RULE` substring-matches `RULES.md` in prose (prints 2/2). Intent (zero `<!-- RULE -->` markers) is satisfied; the command itself is ambiguous.
- **P3 — markers live only in rendered outputs**: `templates/*.md` carry the generated banner; a `yarn docs:render` before TASK-005 lands markers into `templates/instructions/` sources would strip them. Not silent — `instructionRules.test.js` fails immediately on marker loss — and TASK-005 is the declared carrier (Interfaces section).
- **P3 — validator skips absent marker files**: `loadMarkerFileTexts` only checks files present on disk, so gitignored root mirrors get no marker/anchor assertions in fresh clones/CI. Documented design choice; template files (the tracked sources) are always asserted.
- **P3 — anchor check is file-wide** (`text.includes`), not scoped to the marked section — matches SPEC §7.1 semantics ("literal substring that must survive in every marker_in file"); region-scoped coverage is TASK-006's semantic-parity lane.

Status: PASS — eligible for `done`.
