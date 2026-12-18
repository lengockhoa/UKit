// @test-size small
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const LAND = path.resolve('template_project/.claude/ukit/index/land-worktree.mjs');
let tmp;
const git = (dir, args) => {
  const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};

function fixture() {
  const common = path.join(tmp, 'common');
  fs.mkdirSync(common, { recursive: true });
  git(common, ['init', '-q', '-b', 'main']);
  git(common, ['config', 'user.email', 't@example.invalid']);
  git(common, ['config', 'user.name', 'T']);
  fs.writeFileSync(path.join(common, 'seed.txt'), 'seed\n');
  fs.writeFileSync(path.join(common, 'user.txt'), 'user original\n');
  git(common, ['add', '-A']);
  git(common, ['commit', '-qm', 'seed']);
  const base = git(common, ['rev-parse', 'HEAD']);
  const src = path.join(tmp, 'src');
  const dst = path.join(tmp, 'dst');
  git(common, ['worktree', 'add', '-q', '-b', 'src-b', src, base]);
  git(common, ['worktree', 'add', '-q', '-b', 'dst-b', dst, base]);
  fs.mkdirSync(path.join(tmp, 'receipts'));
  return { src, dst, base };
}

function land(fx, targets, name = 'r1') {
  const scope = {
    schemaVersion: 1, taskId: 'TASK-078', baseCommit: fx.base,
    sourceRoot: fs.realpathSync(fx.src), destinationRoot: fs.realpathSync(fx.dst),
    sourceHead: git(fx.src, ['rev-parse', 'HEAD']), destinationHead: git(fx.dst, ['rev-parse', 'HEAD']),
    targetPaths: targets,
  };
  const sf = path.join(tmp, `${name}-scope.json`);
  const rf = path.join(tmp, 'receipts', `${name}.json`);
  fs.writeFileSync(sf, JSON.stringify(scope));
  const r = spawnSync(process.execPath, [LAND, '--scope', sf, '--receipt', rf], { encoding: 'utf8', timeout: 60000 });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch { /* none */ }
  return { r, json, rf };
}

beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'w78land-')); });
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

describe('landing keeps task changes inside the assigned scope and preserves user work (V5-15)', () => {
  // V5-15 #19 #285
  it('a source change outside the approved targets is refused as scope-drift and nothing lands', () => {
    const fx = fixture();
    fs.writeFileSync(path.join(fx.src, 'wanted.txt'), 'in scope\n');
    fs.writeFileSync(path.join(fx.src, 'stray.txt'), 'unrelated edit\n');
    const { r, json, rf } = land(fx, ['wanted.txt']);
    expect(r.status).toBe(2);
    expect(json.status).toBe('refused');
    expect(json.reason).toBe('scope-drift');
    expect(r.stderr).toContain('stray.txt');
    expect(fs.existsSync(path.join(fx.dst, 'wanted.txt'))).toBe(false);
    expect(fs.existsSync(path.join(fx.dst, 'stray.txt'))).toBe(false);
    expect(fs.existsSync(rf)).toBe(false);
  });

  // V5-15 #19 #285
  it('the exact in-scope delta lands, and the receipt lists only the approved paths', () => {
    const fx = fixture();
    fs.writeFileSync(path.join(fx.src, 'wanted.txt'), 'in scope\n');
    const { r, json, rf } = land(fx, ['wanted.txt']);
    expect(r.status).toBe(0);
    expect(json.status).toBe('landed');
    expect(json.changedPaths).toEqual(['wanted.txt']);
    expect(fs.readFileSync(path.join(fx.dst, 'wanted.txt'), 'utf8')).toBe('in scope\n');
    expect(fs.existsSync(rf)).toBe(true);
  });

  // V5-15 #19 #42 #484
  it('a user-owned tracked edit in the destination refuses landing, is named, and stays byte-intact', () => {
    const fx = fixture();
    fs.writeFileSync(path.join(fx.src, 'wanted.txt'), 'in scope\n');
    fs.writeFileSync(path.join(fx.dst, 'user.txt'), 'user in-progress edit\n');
    const { r, json } = land(fx, ['wanted.txt']);
    expect(r.status).toBe(2);
    expect(json.reason).toBe('destination-dirty');
    expect(r.stdout + r.stderr).toContain('user.txt');
    expect(fs.readFileSync(path.join(fx.dst, 'user.txt'), 'utf8')).toBe('user in-progress edit\n');
    expect(fs.existsSync(path.join(fx.dst, 'wanted.txt'))).toBe(false);
  });

  // V5-15 #19 #42 #484
  it('an unrelated untracked user file in the destination is tolerated and preserved through landing', () => {
    const fx = fixture();
    fs.writeFileSync(path.join(fx.src, 'wanted.txt'), 'in scope\n');
    fs.writeFileSync(path.join(fx.dst, 'notes-mine.txt'), 'my private notes\n');
    const { r, json } = land(fx, ['wanted.txt']);
    expect(r.status).toBe(0);
    expect(json.status).toBe('landed');
    expect(fs.readFileSync(path.join(fx.dst, 'notes-mine.txt'), 'utf8')).toBe('my private notes\n');
  });

  // V5-15 #19 #42 #484
  it('an untracked user file occupying a target path is refused as a collision, not overwritten', () => {
    const fx = fixture();
    fs.writeFileSync(path.join(fx.src, 'wanted.txt'), 'in scope\n');
    fs.writeFileSync(path.join(fx.dst, 'wanted.txt'), 'user wrote this first\n');
    const { r, json } = land(fx, ['wanted.txt']);
    expect(r.status).toBe(2);
    expect(json.reason).toBe('destination-collision');
    expect(fs.readFileSync(path.join(fx.dst, 'wanted.txt'), 'utf8')).toBe('user wrote this first\n');
  });

  // V5-15 #42 #22
  it('candidate identity is confirmed: a destination HEAD that moved since the scope was taken is refused', () => {
    const fx = fixture();
    fs.writeFileSync(path.join(fx.src, 'wanted.txt'), 'in scope\n');
    const scopeHead = git(fx.dst, ['rev-parse', 'HEAD']);
    fs.writeFileSync(path.join(fx.dst, 'moved.txt'), 'x\n');
    git(fx.dst, ['add', '-A']);
    git(fx.dst, ['-c', 'user.email=t@example.invalid', '-c', 'user.name=T', 'commit', '-qm', 'move']);
    const scope = {
      schemaVersion: 1, taskId: 'TASK-078', baseCommit: fx.base,
      sourceRoot: fs.realpathSync(fx.src), destinationRoot: fs.realpathSync(fx.dst),
      sourceHead: git(fx.src, ['rev-parse', 'HEAD']), destinationHead: scopeHead, targetPaths: ['wanted.txt'],
    };
    const sf = path.join(tmp, 'stale-scope.json');
    fs.writeFileSync(sf, JSON.stringify(scope));
    const r = spawnSync(process.execPath, [LAND, '--scope', sf, '--receipt', path.join(tmp, 'receipts', 'stale.json')], { encoding: 'utf8', timeout: 60000 });
    expect(r.status).toBe(2);
    expect(JSON.parse(r.stdout).reason).toBe('head-drift');
    expect(fs.existsSync(path.join(fx.dst, 'wanted.txt'))).toBe(false);
  });
});
