import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// CR-09 — hosts deny compound command shapes: `cd <dir>; …`, `$(…)`, `&&`, shell-variable
// assignments (`BASE=$(…)`, `$WORKTREE`), heredocs, and `ls`. The lane instruction files
// ARE the program — every fenced command block in them must be a single bare command with
// literal paths, or a host permission wall stops the pipeline mid-run (evidence: the
// roadmap-create harness where every validator call was denied by command shape).
// Prose negative examples ("no `cd`", "no `&&`/`;` compound") stay legal — only fenced
// command blocks are scanned.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const LANE_FILES = [
  'template_project/.claude/commands/ukit/handoff-create.md',
  'template_project/.claude/commands/ukit/handoff-fullstack.md',
  'template_project/.claude/commands/ukit/handoff-implement.md',
  'template_project/.claude/agents/handoff-planner.md',
  'template_project/.omp/agents/handoff-planner.md',
  'template_project/.claude/skills/advisor-plan/SKILL.md',
  'template_project/.claude/skills/advisor-plan/REFERENCE.md',
];

const FORBIDDEN = [
  ['command substitution $(…)', /\$\(/],
  ['compound &&', /&&/],
  ['shell variable $NAME', /\$[A-Z_]{2,}/],
  ['cd into a path', /(^|\s)cd\s+\S/],
  ['ls (use Glob)', /(^|\s)ls\s/],
  ['heredoc <<TAG', /<<\s*[A-Z]/],
];

function fencedBlocks(rel) {
  const lines = fs.readFileSync(path.join(root, rel), 'utf8').split('\n');
  const blocks = [];
  let start = null;
  for (let i = 0; i < lines.length; i++) {
    if (/^```/.test(lines[i])) {
      if (start === null) start = i + 1;
      else {
        blocks.push({ start, body: lines.slice(start, i).join('\n') });
        start = null;
      }
    }
  }
  return blocks;
}

describe('CR-09 — fenced command blocks carry no host-denied shapes', () => {
  const MUST_HAVE_BLOCKS = LANE_FILES.filter((rel) => !rel.includes('/skills/'));
  for (const rel of LANE_FILES) {
    it(`${path.basename(rel)} fenced blocks are single bare commands`, () => {
      const blocks = fencedBlocks(rel);
      if (MUST_HAVE_BLOCKS.includes(rel)) {
        expect(blocks.length, `${rel} should still contain command blocks`).toBeGreaterThan(0);
      }
      for (const block of blocks) {
        for (const [label, re] of FORBIDDEN) {
          const hit = re.exec(block.body);
          expect(
            hit,
            `${rel}:${
              // report the 1-based line inside the fence for a fast fix
              block.start + block.body.slice(0, hit ? hit.index : 0).split('\n').length - 1
            } uses ${label}: ${hit ? hit[0] : ''}`,
          ).toBeNull();
        }
      }
    });
  }

  it('worktree creation uses a literal base branch placeholder, not $BASE', () => {
    for (const rel of [
      'template_project/.claude/commands/ukit/handoff-fullstack.md',
      'template_project/.claude/commands/ukit/handoff-implement.md',
    ]) {
      const text = fs.readFileSync(path.join(root, rel), 'utf8');
      expect(text, rel).toMatch(/git worktree add -b handoff\/task-xxx \.worktrees\/task-xxx <base-branch>/);
    }
  });

  it('the landing scope file is written with the Write tool, never a cat heredoc', () => {
    for (const rel of [
      'template_project/.claude/commands/ukit/handoff-fullstack.md',
      'template_project/.claude/commands/ukit/handoff-implement.md',
    ]) {
      const text = fs.readFileSync(path.join(root, rel), 'utf8');
      expect(text, rel).toMatch(/Write tool/);
      expect(text, rel).toContain('docs/AI_HANDOFF/benchmark/TASK-xxx-scope.json');
      expect(text, rel).not.toContain('.worktrees/TASK-xxx-scope.json');
      expect(text, rel).toContain('--scope docs/AI_HANDOFF/benchmark/TASK-xxx-scope.json');
      expect(text, rel).toMatch(/coordinator metadata/i);
    }
  });
});
