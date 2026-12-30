// @test-size medium
// Round 19: worktrees.json is one file for every session. A session's first prompt records its base and `git worktree add`
// records a claim; parallel sessions rewriting it unserialized dropped each other's bases and a claim already reported as
// written. Real parallel processes on the real module, started at the same moment. 2 cases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const MOD = pathToFileURL(path.resolve(__dirname, '../../template_project/.claude/ukit/runtime/mission/worktree-binding.mjs')).href;
const roots = [];
afterEach(() => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); });

const g = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
function repo() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'bh5319-wt-'));
  roots.push(base);
  const root = path.join(base, 'repo');
  fs.mkdirSync(root);
  g(root, ['init', '-q']);
  g(root, ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '--allow-empty', '-q', '-m', 'base']);
  return { base, root };
}
function child(body, startAt) {
  const code = `const m = await import(${JSON.stringify(MOD)}); while (Date.now() < ${startAt}) {} ${body}`;
  return new Promise((resolve) => {
    const c = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    c.stdout.on('data', (d) => { out += d; });
    c.on('close', () => resolve(out.trim()));
  });
}
const store = (root) => JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/mission/worktrees.json'), 'utf8'));

describe('worktrees.json under parallel sessions', () => {
  it('keeps the base of every session that records it at the same moment', async () => {
    const { root } = repo();
    const startAt = Date.now() + 1500;
    await Promise.all(Array.from({ length: 10 }, (_, i) => child(`m.recordSessionBase(${JSON.stringify(root)}, 's${i}');`, startAt)));
    const bases = store(root).bases;
    expect(Object.keys(bases).sort()).toEqual(Array.from({ length: 10 }, (_, i) => `s${i}`).sort());
    expect(new Set(Object.values(bases))).toEqual(new Set([g(root, ['rev-parse', 'HEAD'])]));
  }, 30000);

  it('keeps a claim reported as written while other sessions record their bases', async () => {
    const { base, root } = repo();
    const wt = path.join(base, 'wt');
    g(root, ['worktree', 'add', '-q', wt]);
    await child(`m.recordSessionBase(${JSON.stringify(root)}, 'owner');`, 0);
    const startAt = Date.now() + 1500;
    const [claimOut] = await Promise.all([
      child(`console.log(JSON.stringify(m.claimWorktree({ projectRoot: ${JSON.stringify(root)}, sessionKey: 'owner', worktree: ${JSON.stringify(wt)} })));`, startAt),
      ...Array.from({ length: 10 }, (_, i) => child(`m.recordSessionBase(${JSON.stringify(root)}, 'other${i}');`, startAt)),
    ]);
    expect(JSON.parse(claimOut).claimed).toBe(true);
    const d = store(root);
    expect(d.claims[fs.realpathSync(wt)]?.sessionKey).toBe('owner');
    expect(Object.keys(d.bases)).toHaveLength(11);
  }, 30000);
});
