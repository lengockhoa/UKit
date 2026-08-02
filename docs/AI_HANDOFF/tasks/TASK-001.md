# TASK-001 — ensureGitignore: repair an unterminated UKit block instead of silently no-op'ing

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1 Finding 1, §3 TASK-001

## Goal

When `.gitignore` contains `# UKit generated (do not edit)` **without** the closing `# /UKit`,
`ensureGitignore` currently rewrites the file unchanged, returns `true` (claiming success), and none
of the UKit ignore entries ever land — so `.claude/`, `.ukit/`, `CLAUDE.md`, `AGENTS.md` and the
permission audit log get committed. Make the function detect the damaged block and repair it.

## Target Files

- `src/core/ensureGitignore.js` — add a repair branch for the "start marker present, block regex does
  not match" case. Keep the existing well-formed fast path and the `removeGitignoreBlock` export
  untouched.

### Reproduction (run this first, expect the bug)

```bash
node --input-type=module -e "
import fs from 'node:fs/promises'; import path from 'node:path'; import os from 'node:os';
const { ensureGitignore } = await import('./src/core/ensureGitignore.js');
const tmp = await fs.mkdtemp(path.join(os.tmpdir(),'ukit-probe-'));
await fs.writeFile(path.join(tmp,'.gitignore'), 'node_modules/\n# UKit generated (do not edit)\n.cache/\n');
console.log('returned:', await ensureGitignore(tmp));
const out = await fs.readFile(path.join(tmp,'.gitignore'),'utf8');
console.log('has .ukit/ entry:', out.split('\n').includes('.ukit/'));
await fs.rm(tmp,{recursive:true,force:true});
"
```

Today prints `returned: true` / `has .ukit/ entry: false`. After the fix both must be `true`.

### Implementation notes

- Fast path unchanged: block regex matches → compare to `newBlock`, return `false` if identical, else
  replace and return `true`.
- Repair path: `content.includes(MARKER_START)` but the regex misses. Walk lines; drop everything from
  the first `MARKER_START` line to the next `MARKER_END` line if one exists later, otherwise to EOF.
  Then append the well-formed `newBlock` and write. Return `true`.
- Result must contain exactly **one** `MARKER_START` line and one `MARKER_END` line, and all 12
  `UKIT_ENTRIES`. Non-UKit lines that preceded the damaged marker must be preserved verbatim.
- Do not change `UKIT_ENTRIES`, `MARKER_START`, `MARKER_END`, or the append-when-absent branch.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | `repairs a block with a start marker but no end marker` | RED before fix (returns `true` but `.ukit/` missing); GREEN after — returns `true`, content has exactly one `# UKit generated (do not edit)` and one `# /UKit`, and contains all 12 entries incl. `.ukit/`, `.claude/`, `CLAUDE.md` | `.gitignore` = `node_modules/\n# UKit generated (do not edit)\n.cache/\n` |
| 2 | edge | `is idempotent after a repair` | second `ensureGitignore()` call returns `false`; file content identical to after call 1; still exactly one marker pair | same fixture, call `ensureGitignore` twice |
| 3 | edge | `preserves user lines that precede the damaged marker` | output still contains `node_modules/` and `my-secret/` as active lines, in their original order, before the repaired block | `.gitignore` = `node_modules/\nmy-secret/\n# UKit generated (do not edit)\n.cache/` |
| 4 | edge | `repairs an orphan end marker that appears after the damaged block` | when a later `# /UKit` exists, everything between the first start marker and that end marker is excised — no leftover orphan `# /UKit` in the output | `.gitignore` = `a/\n# UKit generated (do not edit)\n.cache/\nstray\n# /UKit\n# /UKit\n` |
| 5 | happy | `still replaces a well-formed stale block in place` | returns `true`; stale entry `OLD-ENTRY` is gone; block sits at its original position (not appended at EOF) | a well-formed block whose body is `OLD-ENTRY` |
| 6 | happy | `still returns false when the block is already current` | returns `false`; file unmodified | run `ensureGitignore` on an empty temp dir twice; second call is the assertion |

## Test Files

- `tests/core/ensureGitignore.test.js` — extend the existing file with a
  `describe('ensureGitignore — damaged block repair')` block. Do not modify existing test cases.
  Follow the file's existing `mkdtemp` / `afterEach` / `readGitignore()` helpers.

## Verification Commands

```bash
yarn test tests/core/ensureGitignore.test.js
yarn test tests/cli/uninstall.test.js tests/core/uninstall.test.js
yarn test:release-core
```

## Acceptance Criteria

- [ ] All 6 test cases above PASS; case 1 was observed RED before the fix (paste the RED output into
      the Executor Report).
- [ ] The reproduction snippet above prints `returned: true` and `has .ukit/ entry: true`.
- [ ] `removeGitignoreBlock` is unmodified and its existing tests still pass.
- [ ] `UKIT_ENTRIES`, `MARKER_START`, `MARKER_END` unchanged.
- [ ] `yarn test:release-core` green.
- [ ] Only `src/core/ensureGitignore.js` and `tests/core/ensureGitignore.test.js` appear in
      `git status --porcelain`.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

---

## Discussion

### 2026-08-02 · planner · claude-opus-5

Reproduced live before writing this task — see the snippet under Target Files. The subtle part is
case 4: `content.includes(MARKER_START)` is a substring check on the whole file, so a `# /UKit` that
appears *later* (from a second, unrelated block) must be consumed by the excision, otherwise the
repaired file ends up with an orphan end marker and the next install re-enters the damaged branch.

→ @executor: keep the excision line-based (`line === MARKER_START`, `line === MARKER_END`), matching
how `removeGitignoreBlock` already walks lines — do not extend the regex.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.
-->
