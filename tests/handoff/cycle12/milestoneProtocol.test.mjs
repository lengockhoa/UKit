import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const exists = (p) => fs.existsSync(path.join(root, p));

const T_TEMPLATE = 'template_project/docs/AI_HANDOFF/tasks/_TEMPLATE.md';
const A_TEMPLATE = 'docs/AI_HANDOFF/tasks/_TEMPLATE.md';
const T_CLAUDE_AGENT = 'template_project/.claude/agents/feature-implementer.md';
const T_OMP_AGENT = 'template_project/.omp/agents/feature-implementer.md';
const M_CLAUDE_AGENT = '.claude/agents/feature-implementer.md';
const M_OMP_AGENT = '.omp/agents/feature-implementer.md';
const T_FULLSTACK = 'template_project/.claude/commands/ukit/handoff-fullstack.md';
const M_FULLSTACK = '.claude/commands/ukit/handoff-fullstack.md';

const pairs = [
  [T_TEMPLATE, A_TEMPLATE],
  [T_CLAUDE_AGENT, M_CLAUDE_AGENT],
  [T_OMP_AGENT, M_OMP_AGENT],
  [T_FULLSTACK, M_FULLSTACK],
];

let failed = 0;
const cases = [];
function test(name, fn) {
  cases.push({ name, fn });
}

// Case 7a — both _TEMPLATE.md copies carry ## Progress and - Size:
test('both _TEMPLATE.md copies carry ## Progress and - Size:', () => {
  for (const f of [T_TEMPLATE, A_TEMPLATE]) {
    const t = read(f);
    assert.ok(t.includes('## Progress'), `${f}: missing '## Progress'`);
    assert.ok(/-\s*Size:\s*[`'"'"]?(S|M|L)[`'"'"]?/i.test(t) || /-\s*Size:\s*(S|M|L)/i.test(t), `${f}: missing '- Size: S|M|L' header field`);
    assert.ok(t.includes('milestone:'), `${f}: missing 'milestone:' in entry format`);
    assert.ok(t.includes('handoff.milestoneIntervalMin'), `${f}: must reference handoff.milestoneIntervalMin, no numeric cadence`);
  }
});

// Case 7b — feature-implementer agents carry milestone protocol clauses
test('feature-implementer agents carry milestone cadence, milestone-commit, copy-back unaffected, resume clauses', () => {
  for (const f of [T_CLAUDE_AGENT, T_OMP_AGENT]) {
    const t = read(f);
    assert.ok(t.includes('handoff.milestoneIntervalMin'), `${f}: must reference handoff.milestoneIntervalMin`);
    assert.ok(/milestone commit/i.test(t), `${f}: must contain a milestone-commit clause`);
    assert.ok(/worktree branch/i.test(t) || /on the worktree/i.test(t), `${f}: must mention worktree-branch milestone commits`);
    assert.ok(/copy-back/i.test(t) && /unaffected|untouched|free|unchanged|not affected/i.test(t), `${f}: must reassure copy-back unaffected by milestone commits`);
    assert.ok(/resume/i.test(t) && /last[\s-]green/i.test(t), `${f}: must contain resume-from-last-green clause`);
    // Frontmatter untouched: no numeric cadence in body
    assert.ok(!/\b5\s*min(ute)?s?\b/i.test(t), `${f}: restated '5 minutes' as a number`);
  }
});

// Case 7c — handoff-fullstack.md scopes the commit ban and removes the absolute line
test('handoff-fullstack.md scoped commit rule; absolute do-not-commit line removed', () => {
  for (const f of [T_FULLSTACK]) {
    const t = read(f);
    assert.ok(!t.includes('DO NOT run: git add, git commit, git push'), `${f}: absolute do-not-commit line still present`);
    assert.ok(/milestone commit/i.test(t) || /milestone commit inside/i.test(t) || /milestone commit.*worktree/i.test(t), `${f}: scoped commit rule not present`);
    assert.ok(/never push/i.test(t), `${f}: must still forbid push`);
  }
});

test('template↔active copies are byte-identical where active exists', () => {
  for (const [tpl, act] of pairs) {
    if (!exists(act)) continue; // active mirrors may not exist in worktree
    const a = read(tpl);
    const b = read(act);
    assert.equal(a, b, `${tpl} != ${act}`);
  }
});

for (const c of cases) {
  try {
    c.fn();
    console.log(`ok   - ${c.name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL - ${c.name}\n       ${e.message.split('\n')[0]}`);
  }
}
console.log(`\n${cases.length - failed}/${cases.length} passing`);
process.exit(failed ? 1 : 0);
