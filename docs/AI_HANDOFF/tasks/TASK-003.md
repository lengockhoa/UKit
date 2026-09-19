# TASK-003 — DOC-101: assign rule IDs to critical root behavior + benchmark mapping

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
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

(append milestone entries per RULES.md)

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
