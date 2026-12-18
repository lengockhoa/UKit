// @test-size small
// b31 lane tpl — ledger rows V5-01:009 .. V5-20:009 (20 rows, one shared master sentence).
// Master sentence (sha-verified against the untracked master capture docs/UKit-v5-ALL-PROMPTS.txt,
// section "BEGIN V5-01" line 009; every row file records the same text-sha 43c9451ec8ab09ca):
//   "Use the current implementation, tests, Playbooks, Skills, and package workflow where they
//    satisfy the requirement."
// The ledger gap asks for "template core.md/AGENTS.md reuse rule present in installed projects":
// the shipped template carries that instruction into installed project instructions — the reuse
// rules ("reuse existing code" = the current-implementation clause, "reuse verified knowledge
// first" = the verified-knowledge clause) live in template_project/AGENTS.md, its CLAUDE.md mirror
// (installed copy parity: both files carry both rules) and the core.md render source both are built
// from; and the template really ships the reusable assets the sentence names (the runtime
// implementation, the test/package workflow, the playbooks, the skills). Cases: 28 (8 clause cases
// + 20 per-row shared-clause cases, one literal it() per row for the ledger refs).
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const REPO = path.resolve(import.meta.dirname, '../../..');
const read = (rel) => fs.readFileSync(path.join(REPO, rel), 'utf8');

// The shared master sentence of all 20 tpl rows, and the sha prefix the ledger records per row.
const SENTENCE = 'Use the current implementation, tests, Playbooks, Skills, and package workflow where they satisfy the requirement.';
const sentenceSha = () => createHash('sha256').update(SENTENCE.replace(/\s+/g, ' ').trim()).digest('hex').slice(0, 16);
const TPL_ROWS = Array.from({ length: 20 }, (_, i) => `V5-${String(i + 1).padStart(2, '0')}`);

// The REAL shipped template instruction files (install copies these into installed projects) and
// the core.md render source both instruction files are built from.
const AGENTS = read('template_project/AGENTS.md');
const CLAUDE = read('template_project/CLAUDE.md');
const CORE = read('template_project/instructions/core.md');
const REUSE_CODE = 'reuse existing code';
const REUSE_KNOWLEDGE = 'reuse verified knowledge first';
const WORKING_RULES_BULLET = '- Keep scope tight; smallest correct change set; reuse existing code';
const QUALITY_FIRST_BULLET = '**Quality first, then speed, then token discipline.**';

// The reusable assets the sentence names, as the shipped template really ships them.
const exists = (rel) => fs.existsSync(path.join(REPO, rel));
const PLAYBOOKS = ['bug-fix.md', 'feature-implementation.md', 'investigation.md', 'small-feature.md', 'refactor.md', 'performance.md', 'migration.md', 'verification-map.json']
  .filter((f) => exists(`template_user/playbooks/${f}`));
const SKILL_DIRS = fs.readdirSync(path.join(REPO, 'template_project/.claude/skills'))
  .filter((d) => exists(`template_project/.claude/skills/${d}/SKILL.md`));

const rowSha = (row) => JSON.parse(read(`docs/release/v5-trace/${row}.json`))
  .requirements.find((r) => r.id === '009')?.textSha ?? null;

// the rows' shared clause: both shipped instruction files carry both reuse rules, and the pinned
// sentence is exactly the row's ledger text
const expectRowClause = (row) => {
  expect(sentenceSha(), `${row} text-sha`).toBe(rowSha(row));
  for (const [name, text] of [['template_project/AGENTS.md', AGENTS], ['template_project/CLAUDE.md', CLAUDE]]) {
    expect(text.includes(REUSE_CODE), `${name} carries "${REUSE_CODE}"`).toBe(true);
    expect(text.includes(REUSE_KNOWLEDGE), `${name} carries "${REUSE_KNOWLEDGE}"`).toBe(true);
  }
};

describe('b31 lane tpl: the shipped template carries the reuse rule into installed project instructions', () => {
  it('[tpl sentence identity] sha256(master sentence) prefix equals the ledger text-sha recorded for every tpl row', () => {
    expect(sentenceSha()).toMatch(/^[0-9a-f]{16}$/);
    for (const row of TPL_ROWS) expect(sentenceSha(), row).toBe(rowSha(row));
  });

  it('[tpl clause: current implementation] the reuse-existing-code rule is carried in the shipped template instructions (AGENTS.md, its CLAUDE.md mirror and the core.md render source)', () => {
    for (const [name, text] of [['template_project/AGENTS.md', AGENTS], ['template_project/CLAUDE.md', CLAUDE], ['template_project/instructions/core.md', CORE]]) {
      expect(text.includes(REUSE_CODE), `${name} carries "${REUSE_CODE}"`).toBe(true);
    }
  });

  it('[tpl clause: current implementation — installed copy parity] the rule sits in the Working Rules scope-tight bullet of both instruction files (mirror parity at the same clause)', () => {
    for (const [name, text] of [['template_project/AGENTS.md', AGENTS], ['template_project/CLAUDE.md', CLAUDE]]) {
      expect(text.includes(WORKING_RULES_BULLET), `${name} Working Rules bullet`).toBe(true);
    }
    // the mirror files carry the same clause body (only the templated package-manager token differs)
    const agentsLine = AGENTS.split('\n').find((l) => l.includes(REUSE_CODE));
    const claudeLine = CLAUDE.split('\n').find((l) => l.includes(REUSE_CODE));
    expect(agentsLine.replace('{{runtime.packageManager}}', 'PM')).toBe(claudeLine.replace('{{runtime.packageManager}}', 'PM'));
  });

  it('[tpl clause: reuse verified knowledge first] the quality-first reuse rule is carried in both template instruction files and the render source', () => {
    for (const [name, text] of [['template_project/AGENTS.md', AGENTS], ['template_project/CLAUDE.md', CLAUDE], ['template_project/instructions/core.md', CORE]]) {
      expect(text.includes(QUALITY_FIRST_BULLET), `${name} quality-first bullet`).toBe(true);
      expect(text.includes(REUSE_KNOWLEDGE), `${name} carries "${REUSE_KNOWLEDGE}"`).toBe(true);
    }
  });

  it('[tpl clause: tests + package workflow] the shipped template ships the test and package workflow the reuse rule points at (batched test runner + package-manager instruction)', () => {
    // the shipped runner the installed project is instructed to use for its own tests
    expect(exists('template_project/.claude/ukit/index/test-batches.mjs')).toBe(true);
    for (const [name, text] of [['template_project/AGENTS.md', AGENTS], ['template_project/CLAUDE.md', CLAUDE]]) {
      expect(text.includes('node .claude/ukit/index/test-batches.mjs run'), `${name} batched test workflow`).toBe(true);
      expect(text.includes('Use `{{runtime.packageManager}}`'), `${name} package workflow instruction`).toBe(true);
    }
  });

  it('[tpl clause: Playbooks] the shipped template ships the playbook set an installed project reuses', () => {
    expect(PLAYBOOKS).toEqual(expect.arrayContaining(['bug-fix.md', 'feature-implementation.md', 'investigation.md', 'small-feature.md', 'refactor.md', 'performance.md', 'migration.md']));
    expect(read('template_user/playbooks/bug-fix.md')).toContain('id: bug-fix');
  });

  it('[tpl clause: Skills] the shipped template ships the skills an installed project reuses', () => {
    expect(SKILL_DIRS.length).toBeGreaterThan(20);
    for (const s of ['code-review', 'debugging-toolkit', 'testing-quality', 'docs-quality']) {
      expect(SKILL_DIRS, `${s} shipped`).toContain(s);
      expect(read(`template_project/.claude/skills/${s}/SKILL.md`).length).toBeGreaterThan(0);
    }
  });

  it('[tpl clause: where they satisfy the requirement] the reuse rule is bounded in-place guidance, not blanket rebuilding (scope-tight, smallest correct change set)', () => {
    for (const [name, text] of [['template_project/AGENTS.md', AGENTS], ['template_project/CLAUDE.md', CLAUDE]]) {
      expect(text.includes('Keep scope tight; smallest correct change set'), `${name} bounded scope`).toBe(true);
      expect(text.includes('No unrelated changes'), `${name} no-unrelated-changes checklist`).toBe(true);
    }
  });

  // One it() per row over the rows' shared clause, with a literal per-row name for the ledger ref.
  it('[V5-01:009] installed/template project instructions carry the code-reuse rule: both template instruction files carry "reuse existing code" and "reuse verified knowledge first"', () => expectRowClause('V5-01'));
  it('[V5-02:009] installed/template project instructions carry the code-reuse rule: both template instruction files carry "reuse existing code" and "reuse verified knowledge first"', () => expectRowClause('V5-02'));
  it('[V5-03:009] installed/template project instructions carry the code-reuse rule: both template instruction files carry "reuse existing code" and "reuse verified knowledge first"', () => expectRowClause('V5-03'));
  it('[V5-04:009] installed/template project instructions carry the code-reuse rule: both template instruction files carry "reuse existing code" and "reuse verified knowledge first"', () => expectRowClause('V5-04'));
  it('[V5-05:009] installed/template project instructions carry the code-reuse rule: both template instruction files carry "reuse existing code" and "reuse verified knowledge first"', () => expectRowClause('V5-05'));
  it('[V5-06:009] installed/template project instructions carry the code-reuse rule: both template instruction files carry "reuse existing code" and "reuse verified knowledge first"', () => expectRowClause('V5-06'));
  it('[V5-07:009] installed/template project instructions carry the code-reuse rule: both template instruction files carry "reuse existing code" and "reuse verified knowledge first"', () => expectRowClause('V5-07'));
  it('[V5-08:009] installed/template project instructions carry the code-reuse rule: both template instruction files carry "reuse existing code" and "reuse verified knowledge first"', () => expectRowClause('V5-08'));
  it('[V5-09:009] installed/template project instructions carry the code-reuse rule: both template instruction files carry "reuse existing code" and "reuse verified knowledge first"', () => expectRowClause('V5-09'));
  it('[V5-10:009] installed/template project instructions carry the code-reuse rule: both template instruction files carry "reuse existing code" and "reuse verified knowledge first"', () => expectRowClause('V5-10'));
  it('[V5-11:009] installed/template project instructions carry the code-reuse rule: both template instruction files carry "reuse existing code" and "reuse verified knowledge first"', () => expectRowClause('V5-11'));
  it('[V5-12:009] installed/template project instructions carry the code-reuse rule: both template instruction files carry "reuse existing code" and "reuse verified knowledge first"', () => expectRowClause('V5-12'));
  it('[V5-13:009] installed/template project instructions carry the code-reuse rule: both template instruction files carry "reuse existing code" and "reuse verified knowledge first"', () => expectRowClause('V5-13'));
  it('[V5-14:009] installed/template project instructions carry the code-reuse rule: both template instruction files carry "reuse existing code" and "reuse verified knowledge first"', () => expectRowClause('V5-14'));
  it('[V5-15:009] installed/template project instructions carry the code-reuse rule: both template instruction files carry "reuse existing code" and "reuse verified knowledge first"', () => expectRowClause('V5-15'));
  it('[V5-16:009] installed/template project instructions carry the code-reuse rule: both template instruction files carry "reuse existing code" and "reuse verified knowledge first"', () => expectRowClause('V5-16'));
  it('[V5-17:009] installed/template project instructions carry the code-reuse rule: both template instruction files carry "reuse existing code" and "reuse verified knowledge first"', () => expectRowClause('V5-17'));
  it('[V5-18:009] installed/template project instructions carry the code-reuse rule: both template instruction files carry "reuse existing code" and "reuse verified knowledge first"', () => expectRowClause('V5-18'));
  it('[V5-19:009] installed/template project instructions carry the code-reuse rule: both template instruction files carry "reuse existing code" and "reuse verified knowledge first"', () => expectRowClause('V5-19'));
  it('[V5-20:009] installed/template project instructions carry the code-reuse rule: both template instruction files carry "reuse existing code" and "reuse verified knowledge first"', () => expectRowClause('V5-20'));
});
