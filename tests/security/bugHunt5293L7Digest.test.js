import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';

const src = fs.readFileSync(new URL('../../template_project/.claude/ukit/security/security.mjs', import.meta.url), 'utf8');
const body = src.slice(src.indexOf('function git(root, args)'), src.indexOf('const statDigest'));
// treeDigest is internal to the CLI: evaluate its own source
const treeDigest = new Function('spawnSync', 'crypto', 'fs', 'path', 'sha', `${body}; return treeDigest;`)(spawnSync, crypto, fs, path, (x) => crypto.createHash('sha256').update(x).digest('hex'));

const dirs = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

describe('evidence tree digest', () => {
  it.each([['', 'newdir/b.js'], ['pkg', 'a.js']])('changes when a dirty file changes (scan root "%s", %s)', (sub, target) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'l7-dg-')); dirs.push(root);
    const g = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: root });
    const put = (f, t) => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), t); };
    g('init', '-q'); put(path.join(sub, 'a.js'), '1'); g('add', '.'); g('commit', '-qm', 'x');
    const scan = path.join(root, sub);
    put(path.join(sub, target), 'one'); const before = treeDigest(scan, []).dirtyHash;
    put(path.join(sub, target), 'two');
    expect(treeDigest(scan, []).dirtyHash).not.toBe(before);
  });
});
