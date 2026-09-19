# SPEC — Cycle C24: documentation roadmap first slice (DOC-001..DOC-006)

> Source direction: `docs/DOCUMENTATION_IMPROVEMENT_ROADMAP.md` §9 P0 + "Recommended first implementation slice" (approved by user). This cycle delivers the registry, benchmark corpus spec, artifact reference-integrity checks, owner-file preservation tests, STATUS.md live-snapshot restore, and Codex/adapter stale-version cleanup.

## 1. Problem and context

UKit's documentation surface spans repo docs (`docs/*.md`, 17 files + subdirs), shipped templates (`templates/**/*.md`, 123 md files incl. 26 SKILL.md), adapter docs (`.codex`, `.omp`, `ukit` READMEs), and owner files (`PROJECT_IMPORTANT.md`). The roadmap's current-state audit found: (a) no machine-readable registry records ownership/lifecycle for these surfaces — ownership is inferable only by reading the manifest + tests; (b) no benchmark corpus exists to measure cross-host documentation outcomes; (c) shipped docs reference internal helpers/commands with no artifact test proving they ship (observed failure: `.claude/ukit/index/lib/index-core.mjs` missing in a working copy); (d) `mergeStrategy: skip` owner files (`PROJECT_IMPORTANT.md`, `docs/PROJECT.md`, `docs/MEMORY.md`…) have seed-once semantics in `src/core/applyPlan.js` (exclusive `wx` create) and `src/core/diffPlan.js` but no dedicated install→update→uninstall byte-preservation test; (e) `docs/STATUS.md` is 1,231 lines vs its ~150-line "compact current state" role — mostly historical sections; (f) `templates/.codex/README.md` still ships `## UKit v1.5.0 Shared Runtime` while `package.json` is `2.6.5`, and `templates/ukit/README.md:3` says "v1.5.0 features". The correct pattern already exists: `templates/CLAUDE.md`/`templates/AGENTS.md` use `{{ukit.version}}` and render at install.

This slice creates the trust foundation (registry + executable checks + measured corpus) BEFORE any instruction-extraction work. Per the roadmap: "Do not start with bulk file moves or aggressive line reduction; the registry, tests, and baseline must exist first."

## 2. Goals

- G1 (DOC-001): `manifests/documentation.yaml` exists, schema-validated, classifying every active/template/adapter documentation surface; `tests/consistency/docRegistry.test.js` enforces schema + coverage + manifest-skip consistency + `error`-level budgets.
- G2 (DOC-002): benchmark corpus spec + fixtures at `tests/fixtures/doc-benchmark/` (corpus index, 4 host files, ≥9 task files covering §4.4 of the roadmap); `tests/benchmarks/docBenchmarkCorpus.test.js` validates structure and registry cross-references. Host execution deferred — each host records `tested|observed|untested` (all start `untested`).
- G3 (DOC-003): `tests/integration/artifactReferenceIntegrity.test.js` fails when a shipped instruction/skill doc references an internal command/file that does not resolve into the `npm pack` artifact (or the declared runtime-generated allowlist); wired into `yarn test:artifact`.
- G4 (DOC-004): `tests/integration/ownerPreservation.test.js` proves install/update/uninstall preserve exact bytes and symlink posture of every registry `merge_strategy: skip` file, including BOM/CRLF and absent-seed cases.
- G5 (DOC-005): `docs/STATUS.md` ≤150 lines live snapshot; historical body preserved verbatim at `docs/archive/status/STATUS-2026-09-19.md`; archive linked both ways; registry budget for STATUS.md flipped to `error`.
- G6 (DOC-006): zero stale `vX.Y.Z` literals on adapter doc surfaces (`templates/.codex/README.md`, `.codex/README.md` mirror, `templates/ukit/README.md`, `.ukit/README.md` mirror); Codex-specific mechanics retained; `tests/consistency/staleVersionProse.test.js` enforces.
- G7: zero regression — `yarn test` green at every wave boundary; release `2.6.6` published in-cycle per repo release policy.

## 3. Non-goals

- DOC-101+ (rule IDs, canonical-core renderer, parity-test migration, root-contract shrink) — queued future cycles.
- DOC-105 (`WORKLOG.md` rotation, `MEMORY.md` cleanup), DOC-106 (`PROJECT_IMPORTANT_SPEC.md` archive), DOC-107 (root `README.md` refactor incl. its `v1.3.1` sections) — explicitly out of scope; the stale-version test MUST NOT scan `README.md`, `CHANGELOG.md`, `docs/archive/` (incl. `docs/archive/releases/`).
- Live host benchmark execution (needs host harnesses; corpus is a spec/fixture deliverable).
- `docs/` README navigation page, docs README generation, renderer of any kind — the registry is hand-authored this cycle (`generated: false`); generation is a DOC-2xx decision.
- Moving/renaming any doc, consolidating bug docs, changing `templates/CLAUDE.md`/`AGENTS.md` bodies, or any line-count reduction beyond STATUS.md and the two adapter READMEs.
- New user-facing commands; no changes to `src/` behavior (only tests + package script wiring).
- Semantic dedup of `.codex/README.md` beyond removing the version literal and version-pinned framing — full adapter slimming is Phase-2/DOC-104 work.

## 4. User journeys

- J1 (maintainer): edits a doc/template → `yarn test` fails locally if the change violates registry schema, a shipped reference, an owner-preservation rule, or an adapter stale-version rule — before CI/release.
- J2 (maintainer): asks "who owns this doc / may it be archived / when does it load?" → `manifests/documentation.yaml` answers in one lookup, schema-guaranteed complete.
- J3 (planner, future cycles): DOC-101+ tasks cite registry `id`s and benchmark `BMK-xx` IDs instead of re-deriving ownership — this cycle is what unblocks them.
- J4 (installed-project user): after next `ukit update`, `.codex/README.md` and `.ukit/README.md` carry version-neutral text (merge strategy `overwrite_with_backup` keeps a backup); no stale `v1.5.0` guidance reaches users.
- J5 (reviewer): a PR deleting/renaming a helper referenced by shipped docs fails `yarn test:artifact` with the doc file + missing token named.
- J6 (owner of an installed project): reinstall/uninstall never rewrites or deletes `PROJECT_IMPORTANT.md`, including when it is a symlink or carries BOM/CRLF bytes — proven by test, not prose.

## 5. Functional requirements

- FR-001 (registry): `manifests/documentation.yaml` (NEW, ships — `files:` already includes `manifests/`). Schema per §7. Every `*.md` under repo root, `docs/` (excluding `docs/archive/**`, `docs/AI_HANDOFF/**` — covered by dir entries), and `templates/` matches ≥1 registry `path` (file path or ancestor dir path ending `/`). Every registry `path` exists on disk. No duplicate `path`.
- FR-002 (registry consistency): every `platform.full.yaml` item with `mergeStrategy: skip` — all **14** items, enumerated in §7.2 — has a registry entry at `templates/<sourceTemplate>` carrying `merge_strategy: skip` (directory `sourceTemplate`s map to a dir `path` ending `/`; non-`.md` templates map to ordinary file entries even though they sit outside FR-001's `.md` coverage). The check asserts `merge_strategy: skip` only — no `class` clause: the template entry stays `class: canonical` (it is the authoring source); `class: owner` describes installed targets in consumer projects, which are outside this repo-scoped registry. `budget.enforcement: error` entries assert live line-count ≤ `max_lines`.
- FR-003 (corpus): `tests/fixtures/doc-benchmark/` holds `corpus.yaml` (index + host matrix), `hosts/{claude-code,codex,opencode,omp}.yaml`, `tasks/BMK-*.yaml` covering ALL of roadmap §4.4: trivial edit, one-file impl w/ pattern, known `BUG_INDEX` bug, security-sensitive change, docs-only update, `STATUS.md` continuation, owner-rule conflict, handoff slice-read, missing-capability degrade — ≥9 tasks. Each host file: `host`, `always_loaded[]`, `skill_discovery`, `owner_delivery`, `hooks`, `status: tested|observed|untested` (+ `evidence` when not untested). Structural test asserts fields, coverage of the 9 required kinds, and that `allowed_context_layers`/`required_docs` reference real registry `path`s.
- FR-004 (artifact refs): `tests/integration/artifactReferenceIntegrity.test.js` — `npm pack --dry-run --json` file set (harness pattern from `packageArtifact.test.js`); scan `templates/**/*.md`; extract refs per §8 rules; every ref resolves to packed file, declared runtime-generated allowlist entry, or installed-doc mapping. `package.json` `test:artifact` runs BOTH integration artifact tests.
- FR-005 (owner preservation): `tests/integration/ownerPreservation.test.js` — scope is ALL 14 manifest `mergeStrategy: skip` items, enumerated via the registry's `merge_strategy: skip` entries mapped to manifest `targetPath` (dir entries — `docs/AI_HANDOFF`, `.ukit/storage/memory` — expand to every nested file, matching `buildPlan.js`'s per-file expansion: 12 file targets + 12 nested files = 24 installed paths). For each installed skip path: (a) pre-seeded sentinel bytes survive install, update, uninstall byte-identical and still present after uninstall; (b) absent path → install seeds it (byte-exact rendered-template match asserted on the 9 `.md` targets; existence asserted on non-`.md`/nested targets); (c) `install.json`/tracking never gains any skip path (per `applyPlan.js` contract). Edge cases (d) BOM+CRLF byte-exactness and the symlink no-write-through case run on `PROJECT_IMPORTANT.md` as the representative owner file (per-path symlink installs are not repeated for all 24). Harness pattern from `tests/integration/installPipeline.test.js`.
- FR-006 (STATUS): `docs/STATUS.md` rewritten to live snapshot ≤150 lines: Freshness, Active work (current cycle), Next, pointer line to archive. ALL removed body preserved verbatim (no summarizing) at `docs/archive/status/STATUS-2026-09-19.md`; `docs/archive/README.md` gains a `status/` bullet; registry entry `docs/STATUS.md` flips `budget.enforcement` to `error` (max 150). `docs/WORKLOG.md` untouched (DOC-105).
- FR-007 (adapter stale prose): remove `## UKit v1.5.0 Shared Runtime` heading → version-neutral `## UKit Shared Runtime`; delete version-pinned claims in `templates/.codex/README.md` (e.g. "UKit v1.5.0"-bound framing); reword `templates/ukit/README.md:3` dropping "for v1.5.0 features". Apply identical body edits to dev mirrors `.codex/README.md` and `.ukit/README.md` (mirrors keep already-rendered `{{}}` values — only the stale text changes). `staleVersionProse.test.js` scans **every file of any extension** under registry `class` ∈ {canonical,generated} `templates/` entries (dir entries include all nested files — the scope is explicitly NOT `.md`-only) for `v\d+\.\d+\.\d+` literals, failing unless the literal is inside `{{ }}` syntax or the file is in the test's explicit allowlist (initial allowlist: `templates/.gitignore`, `templates/.claude/agents/code-reviewer.md`, `templates/.omp/agents/code-reviewer.md`, `templates/.claude/ukit/index/unic-gateway.mjs`, `templates/.omp/hooks/pre/ukit-bridge.js`, `templates/.omp/config.yml` — non-doc/version-comment occurrences recorded from the 2026-09-19 sweep; `.md` allowlist entries MUST state reason inline).
- FR-008 (regression): all new tests pass; full `yarn test` green at each wave boundary; `yarn test:artifact` + `yarn test:release-core` green at cycle end.
- FR-009 (release): `package.json` + `.ukit/storage/config.json` → `2.6.6`; `CHANGELOG.md` entry lists DOC-001..006; `yarn release:verify` → `npm publish` → `yarn release:verify --post-publish` → `npm view @ngockhoale/ukit version` = `2.6.6`. Publish pre-approved.

## 6. Fullstack scope

Write-ownership map (wave-safety proof — no two same-wave tasks share a path):

| Task | Owns (writes) |
|---|---|
| TASK-001 (DOC-001) | `manifests/documentation.yaml` (new), `tests/consistency/docRegistry.test.js` (new) |
| TASK-002 (DOC-002) | `tests/fixtures/doc-benchmark/**` (new), `tests/benchmarks/docBenchmarkCorpus.test.js` (new) |
| TASK-003 (DOC-003) | `tests/integration/artifactReferenceIntegrity.test.js` (new), `package.json` (`test:artifact` line only) |
| TASK-004 (DOC-004) | `tests/integration/ownerPreservation.test.js` (new) |
| TASK-005 (DOC-005) | `docs/STATUS.md`, `docs/archive/status/STATUS-2026-09-19.md` (new), `docs/archive/README.md`, `manifests/documentation.yaml` (budget flip only — dependency on TASK-001 satisfied by wave order) |
| TASK-006 (DOC-006) | `templates/.codex/README.md`, `.codex/README.md`, `templates/ukit/README.md`, `.ukit/README.md`, `tests/consistency/staleVersionProse.test.js` (new) |
| TASK-007 (closeout) | `CHANGELOG.md`, `package.json` (version), `.ukit/storage/config.json`, `docs/WORKLOG.md`, publish |

Wave 1: TASK-001, TASK-003. Wave 2: TASK-002, TASK-004, TASK-005, TASK-006 (maxParallelAgents=2 → orchestrator batches). Wave 3: TASK-007. Shared-file check: `package.json` appears in TASK-003 (W1) and TASK-007 (W3) — different waves, legal. `manifests/documentation.yaml` in TASK-001 (W1) and TASK-005 (W2) — different waves, legal. All W2 writes mutually disjoint. Read-shared: every W2 task reads `manifests/documentation.yaml`.

## 7. Data model

### 7.1 `manifests/documentation.yaml` schema (normative)

```yaml
version: 1
generated: false          # hand-authored; a renderer is a DOC-2xx decision
description: <1-2 lines>
entries:
  - id: <kebab-case unique>
    path: <repo-relative file, or dir ending '/'>
    class: owner | canonical | generated | runtime | derived | archive
    audience: [agent|maintainer|user|owner|contributor]   # ≥1
    owner: product | runtime | adapter | security | release | project-owner
    source_of_truth: <repo-relative path; self-path allowed>
    merge_strategy: skip | overwrite_with_backup | merge_env_overwrite_with_backup | none
    load_policy: always | on-demand | task-routed | continuation-only | never
    validation: [<test:path> | doctor | manual | none]     # ≥1; test paths must exist
    archive_policy: never | replace-with-snapshot | date-rotate | immutable | owner-decides
    budget: { max_lines: <int>, enforcement: none|warning|error }   # optional
    notes: <string, optional>
```

Semantics: `class: owner` = user-authored after seed (PROJECT_IMPORTANT.md etc.); `canonical` = authoring source of truth; `generated` = produced by render/install; `runtime` = volatile state; `derived` = copy/mirror of a canonical source; `archive` = frozen history. Dir entries classify everything beneath them unless a deeper entry matches.

### 7.2 Required registry content (baseline table — executor verifies each path exists)

| path | class | merge_strategy | load_policy | notes |
|---|---|---|---|---|
| `CLAUDE.md`, `AGENTS.md` (repo root) | canonical | skip | always | repo-owned copies; SOT=self |
| `README.md` | canonical | none | on-demand | v1.3.1 prose — DOC-107 queued |
| `QUICK_START.md` | canonical | none | on-demand | maintainer-authored quick start |
| `PROJECT_IMPORTANT.md` (repo root) | owner | skip | always | user-authored owner file living in this repo; installed target of manifest `project-important` — SOT=self |
| `CHANGELOG.md` | canonical | none | on-demand | release record |
| `manifests/documentation.yaml` | canonical | none | on-demand | self-describing entry |
| `docs/` dir family — one entry per file: `BUGFIX.md` `BUG_INDEX.md` `BUG_METRICS.md` `BUG_TEMPLATE.md` `CODE_MAP.md` `DOCUMENTATION_IMPROVEMENT_ROADMAP.md` `GATEWAY.md` `INSTALL.md` `MEMORY.md` `PROJECT.md` `PROJECT_IMPORTANT_SPEC.md` `PROMPT_CACHING.md` `RELEASE_CHECKLIST.md` `UKIT_CODEV_PRINCIPLES.md` `UKIT_USAGE_GUIDE.md` `WORKLOG_ARCHIVE.md` | canonical | none | on-demand (MEMORY/CODE_MAP: task-routed) | budgets: MEMORY 200 warn, CODE_MAP 250 warn, WORKLOG_ARCHIVE none |
| `docs/STATUS.md` | runtime | none | continuation-only | budget 150, enforcement `warning` at TASK-001 → `error` at TASK-005; archive_policy date-rotate |
| `docs/WORKLOG.md` | runtime | none | continuation-only | budget 600 warn (rotation = DOC-105) |
| `docs/AI_HANDOFF/` | runtime | none | task-routed | dir entry |
| `docs/archive/` | archive | none | never | immutable |
| `docs/_baseline/`, `docs/plans/`, `docs/research/` | archive | none | never | dir entries (`docs/archive/releases/` is covered by the `docs/archive/` dir entry — no separate row) |
| `templates/CLAUDE.md`, `templates/AGENTS.md` | canonical | overwrite_with_backup | always | SOT=self; renders to installed roots |
| `templates/PROJECT_IMPORTANT.md` | canonical | skip | always | seeds owner file |
| `templates/docs/` | canonical | per manifest — skip for the 8 doc-surface skip items below; overwrite_with_backup for the rest | on-demand | per-file entries required for all skip items (see table below): `templates/docs/{PROJECT,MEMORY,WORKLOG,CODE_MAP,BUGFIX,BUG_TEMPLATE,BUG_INDEX,BUG_METRICS}.md` |
| `templates/.codex/README.md` | canonical | overwrite_with_backup | always (codex host) | adapter surface — FR-007 scan |
| `templates/.omp/` (AGENTS/README/RULES .md) | canonical | overwrite_with_backup | always (omp host) | adapter surface |
| `templates/ukit/README.md` | canonical | overwrite_with_backup | never (reference) | adapter surface — FR-007 scan |
| `templates/.claude/` | canonical | overwrite_with_backup | task-routed | skills/agents/hooks dir entry |
| `templates/adapter-presets/`, `templates/docs/AI_HANDOFF/` | canonical | per manifest | on-demand | dir entries |
| `.claude/`, `.codex/README.md`, `.omp/`, `.ukit/README.md` (repo mirrors) | derived | n/a | n/a | SOT = `templates/` counterpart |
| `docs/AI_HANDOFF/` is ALSO matched above — keep single dir entry | | | | |

Manifest `mergeStrategy: skip` items (verified `platform.full.yaml` 2026-09-19 — **all 14**, FR-002 scope). Registry entry = `templates/<sourceTemplate>` with `merge_strategy: skip`; dir sourceTemplates get a dir `path` ending `/`; non-`.md` entries are normal file entries (they exist for FR-002 consistency, outside FR-001's `.md` coverage). `class` is NOT asserted by FR-002 — template paths are `canonical` (authoring source); `class: owner` describes installed targets in consumer projects AND owner files living in this repo (root `PROJECT_IMPORTANT.md` is `class: owner` per the baseline table above; repo-side `docs/PROJECT.md`/`docs/MEMORY.md` remain `canonical` repo docs).

| manifest id | sourceTemplate → registry `path` | installed `targetPath` |
|---|---|---|
| `docs-project` | `docs/PROJECT.md` → `templates/docs/PROJECT.md` | `docs/PROJECT.md` |
| `project-important` | `PROJECT_IMPORTANT.md` → `templates/PROJECT_IMPORTANT.md` | `PROJECT_IMPORTANT.md` |
| `docs-memory` | `docs/MEMORY.md` → `templates/docs/MEMORY.md` | `docs/MEMORY.md` |
| `docs-worklog` | `docs/WORKLOG.md` → `templates/docs/WORKLOG.md` | `docs/WORKLOG.md` |
| `docs-code-map` | `docs/CODE_MAP.md` → `templates/docs/CODE_MAP.md` | `docs/CODE_MAP.md` |
| `docs-bugfix` | `docs/BUGFIX.md` → `templates/docs/BUGFIX.md` | `docs/BUGFIX.md` |
| `docs-bug-template` | `docs/BUG_TEMPLATE.md` → `templates/docs/BUG_TEMPLATE.md` | `docs/BUG_TEMPLATE.md` |
| `docs-bug-index` | `docs/BUG_INDEX.md` → `templates/docs/BUG_INDEX.md` | `docs/BUG_INDEX.md` |
| `docs-bug-metrics` | `docs/BUG_METRICS.md` → `templates/docs/BUG_METRICS.md` | `docs/BUG_METRICS.md` |
| `docs-ai-handoff` | `docs/AI_HANDOFF` (dir) → `templates/docs/AI_HANDOFF/` | `docs/AI_HANDOFF` (9 nested files) |
| `runtime-memory` | `ukit/storage/memory` (dir) → `templates/ukit/storage/memory/` | `.ukit/storage/memory` (3 nested files) |
| `claude-settings-local` | `adapter-presets/claude/settings.local.json` → `templates/adapter-presets/claude/settings.local.json` | `.claude/settings.local.json` |
| `gitignore-root` | `.gitignore` → `templates/.gitignore` | `.gitignore` |
| `multi-codex-settings-local` | `adapter-presets/codex/settings.local.json` → `templates/adapter-presets/codex/settings.local.json` | `.codex/settings.local.json` |

### 7.3 Benchmark fixture schema

`corpus.yaml`: `{version: 1, tasks: [<task file names>], hosts: [claude-code, codex, opencode, omp], required_kinds: [trivial, impl-pattern, bug-index, security, docs-only, continuation, owner-conflict, handoff-slice, capability-degrade]}`.
`hosts/<h>.yaml`: `{host, always_loaded: [paths], skill_discovery: native|explicit|unknown, owner_delivery: hook-inject|root-pointer|unknown, hooks: <desc>, status: tested|observed|untested, evidence: <string|null>}`.
`tasks/BMK-*.yaml`: `{id, kind (one of required_kinds), title, prompt_excerpt (generic, no secrets), expected_first_files[], required_rules[], allowed_context_layers[], forbidden_behavior[], expected_verification_lane, host_overrides: {<host>: {…} optional}}`.

## 8. API contract

- No new commands, flags, or package exports. `yarn test:artifact` becomes `vitest run tests/integration/packageArtifact.test.js tests/integration/artifactReferenceIntegrity.test.js` (explicit paths — no glob behavior change elsewhere).
- Reference-extraction rules for FR-004 (applied to `templates/**/*.md` content, code spans + fenced blocks):
  - `\.claude/[\w./-]+\.(mjs|sh|md|json)` → `templates/<ref>` must be in pack list.
  - `\.codex/(skills|ukit|agents)/(\S+)` → symlink resolution → `templates/.claude/<rest>` in pack list.
  - `\.omp/[\w./-]+\.(js|mjs|md|yml|yaml|json)` → `templates/<ref>` in pack list.
  - `(bin|scripts|src|manifests|tests)/[\w./-]+` → `<ref>` in pack list.
  - `docs/[\w./-]+\.md` → `templates/docs/<basename…>` in pack list (installed-doc mapping) — a `docs/` ref naming a doc with no shipped template maps to repo `docs/` and MUST exist there (repo-doc mapping); unresolved both ways = failure.
  - `\.ukit/[\w./-]+` → `templates/ukit/<rest>` in pack list OR runtime-generated allowlist (declared inline, each entry justified — e.g. `.ukit/storage/config.json` resolves via `templates/ukit/storage/config.json`).
  - `node .claude/ukit/<file>` and `ukit <cmd>`: `ukit (\w[\w-]*)` must resolve against command set = `src/cli/commands/*.js` basenames minus internal helpers `{indexArgs, indexTools}` — e.g. `install update uninstall doctor diff memory index status`.
- Failure output format: `<source file>: '<token>' → expected <resolved path> missing from npm pack artifact`.
- `tests/consistency/docRegistry.test.js` consumes `yaml` (already a dependency) + `manifests/platform.full.yaml` for FR-002.
- `staleVersionProse.test.js` reads the registry, scans `templates/`-rooted `class` ∈ {canonical,generated} entries — all files of any extension beneath them (`.md`, `.mjs`, `.js`, `.yml`, `.gitignore`, …) — for `v\d+\.\d+\.\d+` outside `{{ }}`; allowlist lives in the test file with per-entry reasons.

## 9. UI behavior

N/A — no UI surfaces; all deliverables are files, YAML, tests, and one package-script edit.

## 10. Edge cases

- Registry: dir entry vs deeper file entry (deeper wins); `path` that exists but is a symlink (dev mirrors are symlinks — resolve before existence check); empty `validation` list (schema rejects); `merge_strategy: skip` on a path NOT in manifest (FR-002 is directional — manifest→registry; stray skip flags fail review).
- Owner preservation: absent file (seed-once create), pre-seeded BOM+CRLF bytes, pre-seeded symlink (no write-through, link preserved), file exists at update AND at uninstall (never deleted — `mergeStrategy: skip` files are not in the uninstall deletion allowlist), skip path never recorded in `install.json` tracking.
- Artifact refs: `.codex/skills/` symlink indirection; `docs/X.md` two-context mapping (template vs repo source); runtime-generated `.ukit/` paths (allowlist); `ukit` command tokens inside prose sentences; refs in fenced bash blocks AND inline code.
- STATUS split: file exactly at 150 (boundary) passes; 151 fails. Archive file must be a byte-faithful copy of the removed sections (no silent summarizing — the snapshot section is authored fresh, history is moved verbatim).
- Stale-version scan: `{{ukit.version}}` must NOT trip the regex (inside `{{ }}`); `v1.5.0` inside `.gitignore` comment / non-md files → allowlist with reason; `docs/archive/**` (incl. `docs/archive/releases/**`), `CHANGELOG.md`, root `README.md` excluded from scan scope (DOC-107 owns README).
- Benchmark: host file `status` other than `untested` REQUIRES non-empty `evidence` (roadmap evidence-label rule); `allowed_context_layers` naming a registry path that does not exist → structural test failure.

## 11. Test matrix

| Task | New test file | Happy | Edge kind A | Edge kind B |
|---|---|---|---|---|
| TASK-001 | tests/consistency/docRegistry.test.js | schema valid + every scanned `.md` covered | boundary: deeper file entry overrides dir entry; `error` budget enforced by line count | negative: duplicate path / missing `source_of_truth` file / manifest skip item absent → fail |
| TASK-002 | tests/benchmarks/docBenchmarkCorpus.test.js | 4 hosts + ≥9 tasks covering all required kinds | malformed: host `status≠untested` without evidence → fail | xref: `allowed_context_layers` path not in registry → fail |
| TASK-003 | tests/integration/artifactReferenceIntegrity.test.js | every shipped-doc ref resolves into pack list | negative: synthetic missing helper ref → extractor reports it | indirection: `.codex/skills/X` resolves via symlink map; `.ukit/` allowlisted |
| TASK-004 | tests/integration/ownerPreservation.test.js | seeded sentinel bytes survive install→update→uninstall | encoding: BOM+CRLF body byte-identical | symlink: linked file not followed/rewritten; absent-seed gets exact template bytes |
| TASK-005 | (enforced by docRegistry.test.js `error` budget + manual checks) | STATUS ≤150 lines, archive file exists, links resolve | boundary: archive is verbatim superset of removed content | negative: registry now flags >150 as `error` (mutation: bump a line → test fails) |
| TASK-006 | tests/consistency/staleVersionProse.test.js | zero `vX.Y.Z` on adapter surfaces | allowlist: `{{ukit.version}}` passes; `.gitignore` comment allowlisted with reason | scope: `README.md`/`CHANGELOG.md`/archive NOT scanned (DOC-107 boundary honored) |
| TASK-007 | existing suite | bump+publish+parity | atomicity: no bump w/o publish | regression: `yarn test` + `release:verify --post-publish` |

## 12. Acceptance criteria

- [ ] `manifests/documentation.yaml` exists; `yarn test tests/consistency/docRegistry.test.js` green; every active/template/adapter `.md` classified (FR-001/002).
- [ ] `tests/fixtures/doc-benchmark/` populated per §7.3; `yarn test tests/benchmarks/docBenchmarkCorpus.test.js` green; all 4 hosts recorded with `status` (FR-003).
- [ ] `yarn test:artifact` runs both integration artifact tests; a planted missing-helper reference fails with the §8 message format (FR-004).
- [ ] `yarn test tests/integration/ownerPreservation.test.js` green — bytes+symlink+seed+uninstall matrix (FR-005).
- [ ] `wc -l docs/STATUS.md` ≤150; `docs/archive/status/STATUS-2026-09-19.md` holds the verbatim historical body; archive README links it (FR-006).
- [ ] `grep -rn "v1\.5\.0\|v[0-9]\.[0-9]\.[0-9]" templates/.codex/README.md templates/ukit/README.md .codex/README.md .ukit/README.md` → no hits; `yarn test tests/consistency/staleVersionProse.test.js` green (FR-007).
- [ ] Full `yarn test` green; `npm view @ngockhoale/ukit version` = `2.6.6` after publish (FR-008/009).

## 13. Migration / upgrade steps

- Additive only; no consumer-project migration. `templates/.codex/README.md` + `templates/ukit/README.md` are `overwrite_with_backup` → next `ukit install`/`update` in consumer projects swaps the stale text with a `.bak` backup kept — desired behavior.
- `docs/STATUS.md` history is NOT deleted — moved verbatim to `docs/archive/status/`; nothing in code/tests reads STATUS.md content (verification: executor greps `src/ tests/` for `STATUS.md` readers before rewrite and records result in Executor Report).
- `manifests/documentation.yaml` ships in the package (informational; nothing consumes it at runtime this cycle — tests only).

## 14. Open questions and chosen defaults

1. Registry location → `manifests/documentation.yaml` (roadmap's own recommendation; `manifests/` already in package `files`).
2. Entry granularity → file-level for docs with distinct policy (skip items, budgets, adapter surfaces), dir-level for homogeneous families (`templates/.claude/`, `docs/archive/`); deeper path wins.
3. `class` enum → roadmap's six: owner|canonical|generated|runtime|derived|archive. `generated` reserved for render outputs (none yet — `generated: false` at top level; installed mirrors in consumer projects would be generated, repo-side mirrors are `derived`).
4. STATUS archive → `docs/archive/status/STATUS-2026-09-19.md` (dated single file — simplest searchable form; archive README indexes it). Future rotations append `STATUS-<date>.md` files.
5. Budget enforcement → `warning` for all living docs at creation; `docs/STATUS.md` → `error` in the SAME cycle via TASK-005 (avoids a knowingly-failing W1 test while still landing enforcement).
6. Benchmark corpus → spec+fixtures+structural test only; live host runs deferred (each host `status: untested` — allowed by roadmap Phase-0 exit gate).
7. Stale-version scope → adapter/doc surfaces reachable via registry `templates/` scan; `templates/ukit/README.md` folded into DOC-006 (same defect class: adapter stale version prose — recorded expansion beyond the Codex-only reading); root `README.md` stays for DOC-107 (roadmap explicit); `templates/CLAUDE|AGENTS.md` already compliant via `{{ukit.version}}`.
8. Release → `2.6.6` patch (template-doc fix + additive registry/tests; no API surface change). Orchestrator may confirm at release time; bump class is patch.
9. `test:artifact` → explicit two-file vitest paths (no glob) so the lane is deterministic — no glob drift when a third integration test appears. Note: `test:release-core` excludes only `packageArtifact.test.js` by name, so `artifactReferenceIntegrity.test.js` also runs inside `release:verify` — that is acceptable and desirable (release gate re-checks shipped-doc references); the only `package.json` line this cycle touches is TASK-003's `test:artifact`.
10. Benchmark task IDs → `BMK-01..BMK-09` matching roadmap §4.4 order; extra kinds appended, never renumbered.

## 15. Review checklist

- [ ] Every FR traces to ≥1 task: FR-001/002→TASK-001, FR-003→TASK-002, FR-004→TASK-003, FR-005→TASK-004, FR-006→TASK-005, FR-007→TASK-006, FR-008→all+TASK-007, FR-009→TASK-007.
- [ ] No two same-wave tasks share a write path (§6 table).
- [ ] Every `path` in §7.2 verified against disk at executor start; new files marked `(new)`.
- [ ] Test cases: ≥1 happy + ≥2 edges of different kinds per task; DOC-005's enforcement story lives in docRegistry.test.js (budget flip) + manual verify commands — no fake test invented.
- [ ] No task writes outside its §6 ownership; `package.json` split across waves is legal (W1 script line, W3 version).
- [ ] Security invariants untouched: allowlist/secret gates unmodified; `PROJECT_IMPORTANT.md` handling changes = tests only, no code.
- [ ] `ukit install` remains the only user-facing command; nothing in this spec adds a user-visible command or required workflow.
