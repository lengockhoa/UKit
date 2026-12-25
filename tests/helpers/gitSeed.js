// Seed a fresh working tree with a committed git repo without paying `git init/add/commit` per test case.
// The first call for a given tree content builds a golden repo with real git; later calls clone its `.git`
// (copy-on-write) into the target. The working tree must already hold the files to be committed.
// Per-process cache; golden dirs are removed on exit.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { cloneTree } from './fastFixture.js';

const goldens = new Map();
process.on('exit', () => { for (const g of goldens.values()) fs.rmSync(g, { recursive: true, force: true }); });

function walk(dir, rel = '', out = []) {
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (r === '.git') continue;
    if (e.isDirectory()) walk(dir, r, out); else out.push(r);
  }
  return out;
}

export function seedGitRepo(dir, { message = 'i' } = {}) {
  const h = crypto.createHash('sha1');
  for (const f of walk(dir)) { const full = path.join(dir, f); h.update(`${f}\0${fs.statSync(full).mode}\0`); h.update(fs.readFileSync(full)); }
  const key = h.digest('hex');
  let gold = goldens.get(key);
  if (!gold) {
    gold = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'git-seed-')));
    cloneTree(dir, gold);
    const g = (...x) => execFileSync('git', x, { cwd: gold, stdio: 'ignore' });
    g('init', '-q'); g('add', '.');
    // No housekeeping of git in the background: it would change the repo while it is being cloned.
    g('-c', 'gc.auto=0', '-c', 'maintenance.auto=false', '-c', 'user.email=a@b', '-c', 'user.name=t', 'commit', '-qm', message);
    goldens.set(key, gold);
  }
  cloneTree(path.join(gold, '.git'), path.join(dir, '.git'));
}
