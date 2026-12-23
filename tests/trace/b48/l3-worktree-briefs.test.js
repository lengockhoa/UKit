// @test-size light
// Briefs as a real Director wrote them for eight module workers (Claude Code 2.1.332, docs/spec.md shared by all): the worktree is
// named in the text because Claude Code starts every subagent in the main checkout.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { declaredFiles } from '../../../template_project/.claude/ukit/runtime/mission/schedule.mjs';
import { claimWorktree, namedWorktreeOf, recordSessionBase } from '../../../template_project/.claude/ukit/runtime/mission/worktree-binding.mjs';
import { adviseOnBlock, readActiveExhaustedBreaker } from '../../../template_project/.claude/ukit/runtime/block-breaker.mjs';
import { goalStatus } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';

afterEach(() => { cleanRoots(); vi.unstubAllEnvs(); });
const brief = (wt, n, main = '../../project') => `Worktree: ${wt} (branch m${n}). Work only there, with absolute paths or \`git -C\`; never touch the main checkout at ${main} or other worktrees.
Create src/m${n}.js (CommonJS) exporting \`run\` per docs/spec.md. The module list in docs/spec.md is final.
Shared rules: require ./contract.js and return its ok(value) results.
Write only src/m${n}.js; do not edit docs/spec.md, test/m${n}.js or anything else.
Verify in the worktree: \`node test/m${n}.js\` prints "m${n} ok".`;
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });
async function project(n = 3) {
  const c = await setup();
  const root = c.projectRoot;
  if (!fs.existsSync(path.join(root, '.git'))) git(root, 'init', '-q');
  fs.writeFileSync(path.join(root, 'seed.txt'), 'x\n'); git(root, 'add', 'seed.txt'); git(root, 'commit', '-qm', 'seed');
  const trees = [];
  for (let i = 1; i <= n; i += 1) { const wt = path.join(root, '.wt', `m${i}`); git(root, 'worktree', 'add', '-q', '-b', `m${i}`, wt); trees.push(wt); }
  return { ...c, root, trees };
}
const start = async (c, id, prompt) => {
  const r = await runHook({ projectRoot: c.projectRoot, deadlineMs: 20000, payload: { session_id: c.sessionKey, hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, cwd: c.projectRoot, tool_input: { description: `Build ${id}`, subagent_type: 'feature-implementer', run_in_background: true, prompt } } });
  const h = r.stdout ? JSON.parse(r.stdout).hookSpecificOutput : null;
  return h?.permissionDecision === 'deny' ? h.permissionDecisionReason : null;
};

describe('worktree workers named only in the brief', () => {
  it('a file the brief points at or forbids is not a write target, a file it orders to write is', () => {
    expect(declaredFiles({}, 'Create src/m1.js per docs/spec.md: require ./contract.js. Do not edit docs/spec.md or test/m1.js. Verify: `node test/m1.js`.')).toEqual(['src/m1.js']);
    expect(declaredFiles({}, 'Update docs/spec.md per src/a.js.')).toEqual(['docs/spec.md']);
    expect(declaredFiles({}, 'Do not touch src/b.js. Then fix src/a.js')).toEqual(['src/a.js']);
    expect(declaredFiles({}, 'Do not change anything except src/a.js, and fix it')).toEqual(['src/a.js']);
    expect(declaredFiles({}, 'Implement src/a.js per docs/spec.md, then update docs/spec.md')).toEqual(['src/a.js', 'docs/spec.md']);
    expect(declaredFiles({}, 'Move the parser from src/a.js to src/b.js and fix it')).toEqual(['src/a.js', 'src/b.js']);
  });
  it('V5-04:125 generated files, build outputs and shared metadata have one writer at a time, and that writer is named', async () => {
    for (const [text, files] of [['Regenerate dist/bundle.js and package-lock.json.', ['dist/bundle.js', 'package-lock.json']], ['Rebuild `dist/bundle.js` with source maps.', ['dist/bundle.js']], ['Bump package.json, yarn.lock and CHANGELOG.md', ['package.json', 'yarn.lock', 'CHANGELOG.md']],
      // mentioned, forbidden, or run: not a write
      ['Implement src/a.js. Check package.json for scripts.', ['src/a.js']], ['Update src/a.js; do not edit package.json.', ['src/a.js']], ['Run node scripts/generate.mjs and report', []], ['Rebuild the index and read docs/x.md', []], ['Do not regenerate dist/bundle.js.', []], ['Read dist/bundle.js and package.json', []]]) expect(declaredFiles({}, text).sort(), text).toEqual([...files].sort());
    const c = await project(1);
    expect(await start(c, 'g1', 'Regenerate dist/bundle.js and package-lock.json.')).toBeNull();
    expect(await start(c, 'g2', 'Rebuild dist/bundle.js with source maps.')).toMatch(/^File dist\/bundle\.js is being written by running dispatch g1;/);
    expect(await start(c, 'g3', 'Update package-lock.json for the new version.')).toMatch(/^File package-lock\.json is being written by running dispatch g1;/);
    expect(await start(c, 'g4', 'Implement src/a.js. Check package.json for scripts.')).toBeNull();
  });
  it('workers in their own worktrees start together although every brief names the same shared document', async () => {
    const c = await project();
    for (let i = 0; i < 3; i += 1) expect(await start(c, `m${i + 1}`, brief(c.trees[i], i + 1, c.root)), `m${i + 1}`).toBeNull();
    const live = goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.filter((d) => d.status === 'running');
    expect(live.map((d) => d.isolated && path.basename(d.isolated))).toEqual(['m1', 'm2', 'm3']);
    expect(await start(c, 'again', brief(c.trees[0], 1, c.root))).toMatch(/^File src\/m1\.js is being written by running dispatch m1;/);
  });
  it('a brief that also names a main-tree file, two worktrees, or another session\'s worktree is not treated as isolated', async () => {
    const c = await project();
    const of = (text, sessionKey = c.sessionKey) => namedWorktreeOf({ projectRoot: c.projectRoot, sessionKey, text });
    expect(path.basename(of(brief(c.trees[0], 1)))).toBe('m1');
    expect(of(`${brief(c.trees[0], 1)} Then edit ${path.join(c.root, 'src/index.js')}.`)).toBeNull();
    expect(of(`Compare ${c.trees[0]} with ${c.trees[1]} and fix src/a.js`)).toBeNull();
    expect(of('Fix src/a.js')).toBeNull();
    recordSessionBase(c.projectRoot, 'other');
    expect(claimWorktree({ projectRoot: c.projectRoot, sessionKey: 'other', worktree: c.trees[1] }).claimed).toBe(true);
    expect(of(brief(c.trees[1], 2))).toBeNull();
  });
  it('a start that waits for a place is told to wait and go on, never to stop and ask the owner', async () => {
    vi.stubEnv('UKIT_BLOCK_BREAKER', '1'); // the suite config switches it off
    const c = await project(1);
    fs.mkdirSync(path.join(c.root, '.ukit/storage'), { recursive: true });
    const payload = { session_id: c.sessionKey, tool_name: 'Agent', tool_input: {} };
    const say = (reason) => adviseOnBlock({ projectRoot: c.projectRoot, payload, reason });
    expect(await start(c, 'w1', 'Fix src/a.js')).toBeNull();
    const held = await start(c, 'w2', 'Fix src/a.js');
    expect(held).toMatch(/^File src\/a\.js is being written/);
    for (const reason of [held, '1 subagents already running for this task; wait for one to finish or run it inline.']) {
      say(reason); say(reason);
      const note = say(reason);
      expect(note).toMatch(/until a running subagent or job has finished/); expect(note).toMatch(/no owner decision is needed/);
      expect(note).not.toMatch(/CIRCUIT BREAKER|wait for their decision/);
    }
    expect(readActiveExhaustedBreaker({ projectRoot: c.projectRoot, payload })).toBeNull();
    const stop = 'Owner STOP is in effect for this task: no new subagent may start until the owner sends a new request.';
    say(stop); say(stop);
    expect(say(stop)).toMatch(/CIRCUIT BREAKER/); expect(readActiveExhaustedBreaker({ projectRoot: c.projectRoot, payload })).not.toBeNull();
  });
  it('two parallel writers are both admitted when one brief only says the other file belongs to another agent', async () => {
    const live = JSON.parse(fs.readFileSync(new URL('../../../docs/release/evidence/v5-b48-l3-routing.json', import.meta.url), 'utf8')).run.timeline;
    const sent = (re) => live.find((x) => x.agent && re.test(x.description)).prompt;
    const [pages, m2, root, look, review] = [/Repair offset/, /Create src\/m2/, /Root-cause/, /List users/, /Review pages/].map(sent);
    expect(pages).toMatch(/Another agent is creating `?src\/m2\.js/i);
    expect(declaredFiles({}, m2)).toEqual(['src/m2.js']); expect(declaredFiles({}, pages)).toContain('src/pages.js'); expect(declaredFiles({}, pages)).not.toContain('src/m2.js');
    for (const p of [root, look, review]) expect(declaredFiles({}, p)).toEqual([]);
    const c = await project(1);
    expect(await start(c, 'pages', pages)).toBeNull(); expect(await start(c, 'm2', m2)).toBeNull();
    expect(await start(c, 'm2-again', m2)).toMatch(/^File src\/m2\.js is being written by running dispatch m2;/);
  });
  it('an order to write still counts next to a word about another agent, and a partial ban is no total ban', () => {
    for (const text of ['Another agent wrote the plan. Edit src/a.js.', 'Another agent is done, now fix src/a.js.', 'The other worker has finished and you should update src/a.js', 'npm test fails for an unrelated reason. Fix src/a.js.',
      'Do not edit any file in the project except src/a.js, and fix it.', 'Another agent is editing src/a.js at the same time: leave that alone. Later update src/a.js.']) expect(declaredFiles({}, text), text).toEqual(['src/a.js']);
    expect(declaredFiles({}, 'Another agent is editing src/b.js and src/c.js. Fix src/a.js.')).toEqual(['src/a.js']);
  });
});
