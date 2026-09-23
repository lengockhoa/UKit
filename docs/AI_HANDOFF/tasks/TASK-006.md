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

- 2026-09-23T12:20:01+0700 · milestone: green — playbook store implemented, 11/11 tests pass · last-green: `vitest run tests/core/userPlaybooks.test.js` (11 pass) + `tests/index/taskRouting.test.js` (75 pass, no cycle regression) · files: src/core/userPlaybooks.js, tests/core/userPlaybooks.test.js · drift: none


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

## Executor Report

```
STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:ExecT006
SUMMARY: New src/core/userPlaybooks.js — loadPlaybooks(dir) (hand-rolled frontmatter, malformed/empty-body/unreadable files skipped with warning), resolvePlaybook(policyName,{projectRoot,homeDir,builtins}) with precedence project > user > builtin, listPlaybooks merged view (builtin lanes derived from WORKFLOW_POLICY_BY_MODE inverse). builtins defaults to WORKFLOW_POLICIES imported from taskRouting.js — the future taskRouting→userPlaybooks edge (TASK-007) is cycle-safe because the binding is only dereferenced inside function bodies, never at module top-level.
TEST_PLAN_FOLLOWED: task §Test Cases — all 4 covered plus extras (unterminated frontmatter, unreadable file, unknown policy → null, listPlaybooks merge/empty)
FILES_CHANGED:
  - src/core/userPlaybooks.js: new module (loadPlaybooks/resolvePlaybook/listPlaybooks)
  - tests/core/userPlaybooks.test.js: new suite, 11 tests
TESTS_ADDED:
  - tests/core/userPlaybooks.test.js: loadPlaybooks (5), resolvePlaybook (4), listPlaybooks (2)
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/core/userPlaybooks.test.js
  result: 11 pass / 0 fail / exit 0
  output_excerpt: |
    ✓ tests/core/userPlaybooks.test.js (11 tests) 25ms
    Test Files  1 passed (1)
    Tests  11 passed (11)
  command: ../../node_modules/.bin/vitest run tests/index/taskRouting.test.js
  result: 75 pass / 0 fail / exit 0 (regression check on the new core→index import edge)
ISSUES: none — RED confirmed first (module-not-found); one bug found and fixed during GREEN (empty frontmatter `---\n---` missed closing fence; search offset 4→3)
HANDOFF_TO_REVIEWER: yes — handoff pipeline; reviewer picks up pending_review
NEXT: ready for review
```


## Reviewer Verdict

VERDICT: CHANGES-REQUESTED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (self-reported; same-model gateway — unverified)
VERIFICATION_RERUN:
  command: yarn test tests/core/userPlaybooks.test.js
  result: 11 pass / 0 fail
  command: yarn test tests/index/taskRouting.test.js
  result: 79 pass / 0 fail (cycle regression — taskRouting↔userPlaybooks edge is live in tree)
TEST_PLAN_COVERAGE: all-followed — 4/4 required cases (dir load, precedence chain, empty-body/no-frontmatter, missing dirs) with real assertions + 7 extras; BUT Executor Report has no RED_OUTPUT field — "RED confirmed first (module-not-found)" in ISSUES is a bare claim, no pasted failing output (TASK-001/002 reports included it; TASK-003 was bounced for the same gap)
FINDINGS:
  critical: none
  important:
    - file: docs/AI_HANDOFF/tasks/TASK-006.md (Executor Report) — missing RED_OUTPUT; re-run the suite against pre-implementation state (git stash / delete module) and paste real failure output, or justify N/A
  minor:
    - file: src/core/userPlaybooks.js:17 — `raw.startsWith('---\n')` rejects CRLF files; a Windows-authored `---\r\n` playbook is treated as body text (frontmatter ignored). Spec silent; acceptable, note for future hardening.
    - file: src/core/userPlaybooks.js:150 — resolvePlaybook returns frontmatter `id`, which may differ from the looked-up `policyName`; harmless today (consumers use `body`), but the contract `{id,body,source}` is slightly misleading.
NEXT_STATUS_FOR_INDEX: changes_requested
NOTES: executor model unverified — human, please confirm before merge (same-model gateway). Code itself is correct: precedence project>user>builtin exact, malformed/empty-body/unreadable files skipped with warning, isSafePolicyName blocks traversal, cyclic import is call-time-only and both suites pass. Sole blocker is missing RED_OUTPUT evidence.
