# TASK-006 — Playbook store (userPlaybooks.js)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (approach 6)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-009, §7, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Canonical playbook data layer: `src/core/userPlaybooks.js` loads `playbooks/<id>.md`
files (optional frontmatter `id`/`lanes` + markdown body) from a directory and
resolves a policy name through the precedence chain builtin < user < project.

## Target Files

- `src/core/userPlaybooks.js` — (new):
  - `loadPlaybooks(dir)` → `Map<id, {id, lanes: string[], body, sourcePath}>`;
    reads `*.md` in `dir`; missing dir → empty Map; per-file: frontmatter optional
    (`---\nid: x\nlanes: [a, b]\n---`), missing `id` → filename stem, missing `lanes`
    → `[]`; file with empty body after frontmatter → skipped; unreadable file →
    skipped. Hand-rolled frontmatter parse (no new dep).
  - `resolvePlaybook(policyName, { projectRoot, homeDir } = {})` →
    `{id, body, source}` where `source ∈ {'builtin','user','project'}`; lookup order:
    `<projectRoot>/.ukit/playbooks/<policyName>.md` →
    `~/.ukit/playbooks/<policyName>.md` → `WORKFLOW_POLICIES[policyName]` (imported
    from `src/index/taskRouting.js` — check for an import cycle; if one exists, pass
    builtins in as a param, see Discussion). Returns `null` when nothing matches.
  - `listPlaybooks({ projectRoot, homeDir } = {})` → merged view for CLI:
    `[{id, source, lanes}]` across builtin + user + project (project wins id).
- `tests/core/userPlaybooks.test.js` — (new) the tests below.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | loads playbook dir | dir with `bug-fix.md` (frontmatter id+lanes) → Map entry `{id:'bug-fix', lanes:['find-cause'], body:<text>}` | tmp dir fixture |
| 2 | edge (precedence) | project beats user beats builtin | same `bug-fix.md` in user + project dirs → `resolvePlaybook` returns project body, `source:'project'`; user-only → `source:'user'`; neither → builtin body, `source:'builtin'` | tmp home + tmp project |
| 3 | edge (malformed input) | empty body / no frontmatter | file with frontmatter but empty body → skipped (falls through to next level); file with no frontmatter → id = filename stem, body = whole file | tmp dir fixtures |
| 4 | edge (missing data) | no playbook dirs | `resolvePlaybook('bug-fix', {projectRoot:tmp, homeDir:tmpEmpty})` → builtin; `loadPlaybooks(missingDir)` → empty Map | tmp dirs |

## Test Files

- `tests/core/userPlaybooks.test.js` — (new).

## Verification Commands

```bash
yarn test tests/core/userPlaybooks.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS.
- [ ] No new dependencies (frontmatter parsed by hand).
- [ ] Precedence builtin < user < project honored exactly.
- [ ] No regression in related suites.

## Dependencies

- TASK-001 (`buildUserPaths`)

## Interfaces

- Consumes: `buildUserPaths({homeDir?}={})` (TASK-001); `WORKFLOW_POLICIES` from
  `src/index/taskRouting.js` (or injected — see Discussion).
- Produces: `loadPlaybooks(dir) → Map`, `resolvePlaybook(policyName,{projectRoot,
  homeDir}={}) → {id,body,source}|null`, `listPlaybooks({projectRoot,homeDir}={}) →
  [{id,source,lanes}]` — consumed by TASK-007 (router) and TASK-008 (CLI).

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
Import-direction check: `taskRouting.js` currently imports from `src/core/` (e.g.
`resolveModelRoles`), so `userPlaybooks.js` importing `WORKFLOW_POLICIES` from
`taskRouting.js` creates a core→index edge — acceptable only if no cycle results
(taskRouting must not import userPlaybooks; the router will call `resolvePlaybook`
with builtins injected instead — see TASK-007). SAFEST: `resolvePlaybook(policyName,
{projectRoot, homeDir, builtins = WORKFLOW_POLICIES})` with the import; if a cycle
appears, drop the default and let callers pass `builtins`. Executor: pick whichever
keeps the module graph acyclic and note the choice in Executor Report.

---
