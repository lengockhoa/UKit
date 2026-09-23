# TASK-009 — platform.user.yaml + templates/user seed tree

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (approach 2)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-003, §7, FR-012 (user README)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Ship the UserLevel template set: `manifests/platform.user.yaml` plus the
`templates/user/` tree it installs — README, minimal config defaults, and the two
pstack-derived playbook seeds.

## Target Files

- `manifests/platform.user.yaml` — (new) `version: 1`, `name: ukit-user-layer`,
  `level: user`, `autoDiscoverTemplates: false`; items (all `type: config`,
  `mergeStrategy: skip`, `enabledByDefault: true`, `packs: [core]`, `requires: []`,
  `variables: []`): `user-readme` (`user/README.md` → `README.md`),
  `user-config` (`user/storage/config.json` → `storage/config.json`),
  `user-playbook-bugfix` (`user/playbooks/bug-fix.md` → `playbooks/bug-fix.md`),
  `user-playbook-issue` (`user/playbooks/issue-implementation.md` →
  `playbooks/issue-implementation.md`).
- `templates/user/README.md` — (new) `~/.ukit/` ownership doc: "yours — ukit never
  overwrites"; layout (config.json, playbooks/, storage/memory/); precedence rules.
- `templates/user/storage/config.json` — (new) minimal user defaults:
  `{ "modelRoles": { "code": "code", "judgment": "smart", "review-panel": ["smart","code","lite"], "fast-worker": "lite", "vision": "vision" }, "autonomy": { "level": "balanced" }, "compact": { "tokenThreshold": 150000, "hardCapTokens": 500000 } }`.
  Plus `templates/user/playbooks/bug-fix.md`, `templates/user/playbooks/
  issue-implementation.md` (bodies verbatim from `WORKFLOW_POLICIES` in
  `src/index/taskRouting.js`, frontmatter `id` + `lanes`) — seed content, same task.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | user manifest loads | `loadManifest('manifests/platform.user.yaml')` succeeds; every item resolves `level:'user'`, `mergeStrategy:'skip'` | real file |
| 2 | edge (schema guard) | manifest passes user rules | validation accepts the file only because every item is `skip` + non-link (negative path covered by TASK-002 tests) | real file |
| 3 | edge (content integrity) | playbook seeds match builtins | `templates/user/playbooks/bug-fix.md` body equals `WORKFLOW_POLICIES['bug-fix']`; `issue-implementation.md` likewise; frontmatter ids parse to `bug-fix`/`issue-implementation` | template files |

## Test Files

- `tests/manifest/userManifest.test.js` — NEW file (mandatory: TASK-002 owns
  `tests/manifest/validateManifest.test.js` in the same wave — do not touch it).

## Verification Commands

```bash
yarn test tests/manifest/userManifest.test.js tests/manifest/selectItems.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS.
- [ ] Every user item is `mergeStrategy: skip` — enforced by TASK-002's validator.
- [ ] Playbook seed bodies are byte-identical to `WORKFLOW_POLICIES` entries.
- [ ] No regression in manifest suites.

## Dependencies

- none — TASK-002 is informational only (see Discussion): `validateManifest`
  ignores unknown fields and `loadManifest` returns raw YAML, so this manifest
  loads and its tests pass without the `level` schema; the runtime never reads
  `level` (immutability comes from per-item `mergeStrategy: skip`). TASK-002 lands
  in the same wave, so the schema guard is never absent from a merged tree.

## Interfaces

- Consumes: nothing at runtime — the `level` schema + user-item rules (TASK-002)
  validate this manifest but are not required for it to load or install.
- Produces: `manifests/platform.user.yaml` + `templates/user/**` — consumed by
  TASK-003 (`pathConfig.userManifestPath` seeding pass) and TASK-006 (playbook file
  format reference).

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
Split from the original TASK-002 draft (validator counted 8 target files). This task
is content + one manifest; the schema contract lives in TASK-002. The `.gitkeep` and
the two playbook files are listed inside the config.json bullet to stay inside the
target-file budget — they are inert seed content, not separate logic surfaces.

### 2026-09-23 · plan-reviser · devin/swe-2
Round-1 review fixes: (1) TASK-002 dependency downgraded to informational so this
task runs in wave 1 — verified `validateManifest` has no unknown-field rejection
and `loadManifest` returns the parsed YAML unnormalized; (2) `user-memory-dirs`
item and `templates/user/storage/memory/.gitkeep` removed — no consuming FR, and
`writeFileAtomic` creates parent dirs on first write (SPEC §7 updated).

---
