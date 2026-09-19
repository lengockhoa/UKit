# PLAN — Cycle C24: documentation roadmap first slice (DOC-001..DOC-006) + release 2.6.6

## §1 Intent

Execute the approved first slice of `docs/DOCUMENTATION_IMPROVEMENT_ROADMAP.md` (§9 P0 + "Recommended first implementation slice"): build the documentation ownership registry, the cross-agent benchmark corpus spec/fixtures, package reference-integrity checks, owner-file preservation tests, the `STATUS.md` live-snapshot restore, and the Codex/adapter stale-version cleanup — the trust foundation that must exist before any instruction-extraction work (DOC-101+).

No AskUserQuestion window was needed: the roadmap itself prescribes this slice and ordering, and the user re-confirmed it in the C24 goal. Success = all six DOC items delivered behind executable checks, `yarn test` green, and `2.6.6` published (template-doc changes ship via npm — Release Policy: an unpublished fix reaches no one).

## §2 Scope

**In scope (this cycle):**

| Task | Deliverable | Target files (write-disjoint within each wave) |
|---|---|---|
| TASK-001 | DOC-001: ownership/source registry + validation test | `manifests/documentation.yaml` (new), `tests/consistency/docRegistry.test.js` (new) |
| TASK-002 | DOC-002: benchmark corpus spec+fixtures+structural test | `tests/fixtures/doc-benchmark/**` (new), `tests/benchmarks/docBenchmarkCorpus.test.js` (new) |
| TASK-003 | DOC-003: package reference-integrity artifact test | `tests/integration/artifactReferenceIntegrity.test.js` (new), `package.json` (`test:artifact` script line) |
| TASK-004 | DOC-004: owner-file preservation lifecycle tests | `tests/integration/ownerPreservation.test.js` (new) |
| TASK-005 | DOC-005: STATUS.md live snapshot + verbatim archive | `docs/STATUS.md`, `docs/archive/status/STATUS-2026-09-19.md` (new), `docs/archive/README.md`, `manifests/documentation.yaml` (budget flip) |
| TASK-006 | DOC-006: adapter stale-version prose removal + scan test | `templates/.codex/README.md`, `.codex/README.md`, `templates/ukit/README.md`, `.ukit/README.md`, `tests/consistency/staleVersionProse.test.js` (new) |
| TASK-007 | Cycle closeout: CHANGELOG + 2.6.6 bump + publish | `CHANGELOG.md`, `package.json` (version), `.ukit/storage/config.json`, `docs/WORKLOG.md` |

**Waves** (maxParallelAgents=2): W1 = TASK-001, TASK-003 · W2 = TASK-002, TASK-004, TASK-005, TASK-006 (orchestrator batches ≤2 at a time) · W3 = TASK-007. `package.json` appears in W1 (script line) and W3 (version) — different waves, legal. `manifests/documentation.yaml` appears in W1 (create) and W2 (budget flip) — different waves, legal.

**Out of scope (queued future cycles — recorded in INDEX.md):** DOC-101..107 (canonical core/renderer/parity migration/root shrink/WORKLOG+MEMORY cleanup/PI_SPEC archive/README refactor), DOC-201..206 (routing metadata, host capability matrix, doc contract validator, doctor integration, bug-doc consolidation, PROMPT_CACHING split), DOC-301..305 (scorecard, path-scoped rules, dead-doc detection, archive suggestions, budget revisit). Also out: live host benchmark execution, `docs/README.md` nav page, any `templates/CLAUDE|AGENTS.md` body change, root `README.md` v1.3.1 cleanup (DOC-107 explicitly), bug-doc consolidation, and any `src/` behavior change.

**Phase-0 sweep:** INDEX.md absent, tasks/ absent, ACTIVE idle, `git status` clean (untracked `RUN.md` = orchestrator cursor), no `docs/TASKS.md`. Nothing carried over.

## §3 Approach

Registry-first, then five consumers/executors, then release — the roadmap's mandated ordering ("registry, tests, and baseline must exist first"). TASK-001 lands the schema + coverage/consistency test; every later task either consumes the registry (TASK-002 xref, TASK-004 skip-set enumeration, TASK-005 budget flip, TASK-006 adapter-surface list) or is independent (TASK-003). Dependencies follow the roadmap's own DAG exactly — no ordering-preference deps added (per wave-width rule: TASK-003 is `none`).

Key choices (alternatives rejected): registry is **hand-authored** this cycle (a generator is DOC-2xx; hand-authoring now gives downstream tasks a stable contract); stale-version enforcement is a **new dedicated test** rather than extending `releaseTruthfulness.test.js` (that test guards the release truth chain, not doc prose — separate concern, separate failure messages); `templates/ukit/README.md` is **folded into DOC-006** (same defect class on an adapter surface — recorded in SPEC §14.7); STATUS budget starts `warning` and flips to `error` inside the same cycle via TASK-005 (never a knowingly-failing W1 test); the corpus is **spec+fixtures+structural validation only** — host execution needs harnesses that don't exist (all hosts recorded `untested`, which the roadmap's exit gate explicitly permits).

## §4 Test Plan

| Task | Happy | Edge kind A | Edge kind B | Regression |
|---|---|---|---|---|
| TASK-001 | registry parses; every scanned `.md` covered | boundary: deeper entry overrides dir entry; `error` budget asserted by line count | negative: dup path / dangling `source_of_truth` / missing manifest-skip entry → fail | `yarn test` stays green (budget starts warning) |
| TASK-002 | 4 hosts + ≥9 tasks cover all `required_kinds` | malformed: `status≠untested` w/o evidence → fail | xref: `allowed_context_layers` path absent from registry → fail | none (new files) |
| TASK-003 | every shipped-doc ref resolves into `npm pack` list | negative: synthetic missing-helper ref reported | indirection: `.codex/skills/` symlink map + `.ukit/` allowlist | `yarn test:artifact` runs both artifact tests |
| TASK-004 | sentinel bytes survive install→update→uninstall | encoding: BOM+CRLF byte-identical | symlink: no write-through; absent-seed → exact template bytes | existing `installPipeline.test.js` stays green |
| TASK-005 | STATUS ≤150 + archive file + bidirectional links | boundary: verbatim superset (nothing summarized away) | mutation: >150 line STATUS now fails docRegistry (`error`) | `yarn test` green |
| TASK-006 | zero `vX.Y.Z` on adapter surfaces | allowlist: `{{ukit.version}}` exempt; `.gitignore` allowlisted w/ reason | scope: `README.md`/CHANGELOG/archive NOT scanned | `yarn test` + parity suites green |
| TASK-007 | bump+publish+`npm view` parity | atomicity: no bump w/o publish | completeness: CHANGELOG lists all six DOC IDs | `yarn test` + `release:verify --post-publish` |

## §5 Verification Commands

`package.json` scripts available: `test` (vitest run), `test:liveness`, `test:release-core`, `test:artifact`, `release:verify`, `doctor`, `index:*`, `bug:triage`, `skill:audit`. **No lint/typecheck script exists — N/A stated explicitly.**

Per-task targeted commands live in each task file (test-selection: new test files are the narrowest lane; TASK-005/007 add boundary runs). Wave-boundary regression net (mandatory per RULES):

```bash
yarn test                          # full suite at each wave boundary
yarn test:artifact                 # after TASK-003 lands
yarn test:release-core             # cycle end
yarn release:verify && npm publish && yarn release:verify --post-publish   # TASK-007 — publish PRE-APPROVED
npm view @ngockhoale/ukit version  # == 2.6.6
```

## §6 Acceptance Criteria

- [ ] `manifests/documentation.yaml` schema-valid; every active/template/adapter `.md` classified — TASK-001.
- [ ] `tests/fixtures/doc-benchmark/` populated; corpus test green; all §4.4 kinds covered — TASK-002.
- [ ] `yarn test:artifact` fails on a planted missing helper reference — TASK-003.
- [ ] Owner skip-files byte/symlink/seed/uninstall matrix green — TASK-004.
- [ ] `docs/STATUS.md` ≤150 lines; history verbatim at `docs/archive/status/STATUS-2026-09-19.md`; registry budget `error` — TASK-005.
- [ ] Zero `vX.Y.Z` literals on adapter surfaces; Codex mechanics retained; scan test green — TASK-006.
- [ ] Full `yarn test` green at every wave boundary; CHANGELOG + `2.6.6` published; `npm view` parity — TASK-007.
- [ ] `ukit install` remains the only user command; no `src/` behavior change.

## §7 Global Constraints

- Publish is pre-approved — never ask (repo Release Policy); npm/git parity required before "done".
- No new user-facing commands or required workflows; internal checks only.
- Preserve BOM/CRLF on existing files; mirror edits land template + rendered copy together.
- No edits to `src/` behavior; tests + manifests + docs + one package-script line + version bump only.
- Archive files are verbatim copies — never summarized history.
- Task numbering continues the cycle's own sequence: TASK-001..TASK-007.

## Planner Self-Audit

Checklist: 14/14 pass
Fixed during audit: (a) added `templates/ukit/README.md` + `.ukit/README.md` to TASK-006 after finding a second `v1.5.0` literal — same defect class, recorded in SPEC §14.7; (b) moved stale-version scan from registry-coupled scope to registry-driven surface list to keep TASK-006 read-only on `documentation.yaml` (avoided a W2 write collision with TASK-005); (c) designed STATUS budget as warning→error across waves to prevent a knowingly-failing W1 test; (d) verified `.codex/README.md` mirror differs from template ONLY by `{{}}` substitution — executor must apply body edits, not copy the file.
Known gaps: live host benchmark execution deferred (no harness — corpus is spec+fixtures, all hosts `untested`, roadmap-permitted); DOC-002 fixtures describe expected behavior, they do not yet simulate hosts.

## Planner Report

PLANNER_MODEL: opus (unic-smart — handoff-planner agent binding)
PLAN_REVIEW: self-audit passed (see §Planner Self-Audit) — independent P2.5 review runs inside the handoff-fullstack flow per RULES §Phase-2 gate; any Issues Found are applied as surgical edits logged in a Plan Review Log section appended below, never a re-plan.
PLAN_REVIEW: Approved by code-reviewer (rounds 1-2) + planner-applied round 3

## Plan Review Log

### Round 1

**Verdict: Issues Found** — 5 findings (1 critical, 2 important, 2 minor). Coverage of DOC-001..006 + release is complete and wave/disjointness is legal, but SPEC contains factual errors that will break executor implementation.

1. **CRITICAL — SPEC §7.2 "verified" skip enumeration is wrong.** It lists 3 manifest `mergeStrategy: skip` items; `platform.full.yaml` actually has **14**: the 3 named plus `docs-worklog`, `docs-code-map`, `docs-ai-handoff` (dir), `docs-bugfix`, `docs-bug-template`, `docs-bug-index`, `docs-bug-metrics`, `runtime-memory` (`templates/ukit/storage/memory`, dir), `claude-settings-local`, `gitignore-root` (`templates/.gitignore`), `multi-codex-settings-local`. FR-002 requires a registry `merge_strategy: skip` entry for EVERY skip item — the test as specified will fail or force unspecified entries for non-`.md`/dir paths outside FR-001's `.md` coverage. FR-005's "each registry `merge_strategy: skip` entry" silently balloons from 3 owner docs to 14 items with undefined test semantics. **Fix:** enumerate all 14 in §7.2; state FR-002/FR-005 scope explicitly (all skip items vs doc-surface subset); define registry entry shape for non-`.md` and directory skip items.
2. **IMPORTANT — FR-002 ↔ §7.2 contradiction on `class`.** FR-002 requires `class: owner` on `templates/<sourceTemplate>` skip entries; §7.2's own correction says templates are `class: canonical` (`owner` applies to installed targets only). Mutually exclusive. **Fix:** FR-002 should assert `merge_strategy: skip` on the template path; assert `class: owner` only on installed-target entries (or drop the class clause).
3. **IMPORTANT — SPEC §7.2 lists `docs/releases/` which does not exist on disk** (real dir is `docs/archive/releases/`). FR-001 requires every registry `path` to exist → a registry written verbatim from this table fails its own check. **Fix:** correct to `docs/archive/releases/` or drop the row (already covered by the `docs/archive/` dir entry).
4. **Minor — SPEC §14.9 rationale is false.** `test:release-core` excludes only `packageArtifact.test.js` by name; `artifactReferenceIntegrity.test.js` will run inside `release:verify` regardless of `test:artifact`'s explicit paths. **Fix:** either correct the rationale (running there is acceptable — arguably desirable) or add the new file to the `--exclude` list and assign that `package.json` line to a task (currently unowned).
5. **Minor — FR-007 ↔ §8 scan-scope mismatch.** FR-007 scans registry `class ∈ {canonical,generated}` entries under `templates/` (implies all files); §8 says "`.md`/doc-surface entries" — yet the allowlist contains non-`.md` files (`.mjs`, `.js`, `.yml`, `.gitignore`). **Fix:** state explicitly whether non-`.md` files under matched entries are scanned.

Verified clean: all six DOC items + release covered; W1/W2/W3 wave-disjointness legal; benchmark `required_kinds` match roadmap §4.4 (9/9); no release-policy leak into templates (template bodies explicitly out of scope); both TASK-006 targets are `overwrite_with_backup` so J4/§13 consumer-swap claim is accurate; all verification commands are real and runnable; budgets/freshness defined.

REVIEWER_MODEL: opus (independent plan reviewer, REVIEW_TARGET_TYPE=plan)

### Round 2

**Verdict: Issues Found** — 2 findings (1 important, 1 minor). All 5 Round 1 findings verified resolved against disk.

Round 1 resolution check: (a) §7.2 now enumerates all **14** manifest `mergeStrategy: skip` items — verified in `platform.full.yaml` (14 real items; the 16th/17th grep hits are comment mentions); FR-002 scope explicit; dir/non-`.md` entry shapes defined; FR-005 expansion math confirmed (`templates/docs/AI_HANDOFF`=9 + `templates/ukit/storage/memory`=3 nested → 12+12=24). (b) `class` contradiction removed — FR-002 asserts `merge_strategy: skip` only, `canonical` on templates explained. (c) `docs/releases/` gone from SPEC — `docs/archive/releases/` correctly folded under the `docs/archive/` dir entry. (d) §14.9 rationale now matches `package.json` (`test:release-core` excludes only `packageArtifact.test.js`). (e) FR-007 scan scope explicit — all extensions under canonical/generated `templates/` entries; 6-file allowlist verified accurate (each file confirmed to contain `vX.Y.Z`; no other non-`{{}}` literals exist under `templates/`).

1. **IMPORTANT — §7.2 baseline table still misses two root `.md` files.** `QUICK_START.md` and root `PROJECT_IMPORTANT.md` exist on disk but have no row; FR-001 requires every root `*.md` to match ≥1 registry `path`, so a registry written verbatim from the table fails its own coverage check — same defect class as R1#3. Additionally §7.2's new note claims `class: owner` applies only to consumer projects, but root `PROJECT_IMPORTANT.md` IS an owner file living in this repo — the executor must invent both entries with no class guidance. **Fix:** add both rows (root `PROJECT_IMPORTANT.md` → `class: owner`, `QUICK_START.md` → `class: canonical` or per maintainer decision) and soften the "owner = consumer-only" claim.
2. **Minor — FR-005 letter sequence skips `(c)`** (lists (a),(b),(d) then labels edge cases "(c)"). Cosmetic renumber only.

Verified clean: SPEC↔PLAN↔§6 write-map consistent; all §7.2 paths exist on disk (16 `docs/` files + dirs + templates verified); STATUS.md=1,231 lines matches SPEC; all 4 TASK-006 `v1.5.0` targets confirmed; `yaml` dependency present; `src/` has no STATUS.md content dependency (comment-only reference); wave disjointness legal; no repo-only release policy in template scope; all verification commands runnable.

REVIEWER_MODEL: claude-opus-4-8 (independent plan reviewer, REVIEW_TARGET_TYPE=plan)

### Round 3 — findings applied without re-review

Loop cap reached; planner applied both Round 2 findings directly:

1. **IMPORTANT (fixed) — §7.2 baseline coverage gap.** Added registry rows for `QUICK_START.md` (`class: canonical`, `merge_strategy: none`, `load_policy: on-demand`) and root `PROJECT_IMPORTANT.md` (`class: owner`, `merge_strategy: skip`, `load_policy: always`, SOT=self — installed target of manifest `project-important`). Softened the §7.2 note: `class: owner` is no longer claimed to be consumer-only — it now explicitly covers owner files living in this repo.
2. **Minor (fixed) — FR-005 lettering.** Renumbered (a),(b),(d)→(a),(b),(c) for the `install.json` tracking clause; the BOM+CRLF/symlink edge-case clause is now (d).

Task files unchanged — TASK-001/TASK-004 cite SPEC §7.2/FR-005 by reference only and do not quote the affected rows or lettering. Both added paths verified on disk 2026-09-19.
