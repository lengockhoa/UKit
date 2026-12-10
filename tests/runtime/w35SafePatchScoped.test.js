// V5-15 deterministic scoped operations: safe minimal patch with stale-precondition detection, user edits kept,
// failure left exact and recoverable, and the narrow correction run through the real CLI caller.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { applySafePatch } from '../../template_project/.claude/ukit/index/safe-patch.mjs';

const CLI = path.resolve('template_project/.claude/ukit/index/safe-patch.mjs');
const SRC = [
  '// user header: keep me',
  'export function total(items) {',
  '  let sum = 0;',
  '  for (const x of items) sum += x.price;',
  '  return sum;',
  '}',
  '',
  'export function label(n) {',
  "  return `n=${n}`;",
  '}',
  '',
].join('\n');

let root; let file;
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w35-patch-')));
  file = path.join(root, 'lib', 'cart.mjs');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, SRC);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
const sha = () => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const fix = (extra = {}) => applySafePatch({ projectRoot: root, filePath: 'lib/cart.mjs', anchor: 'export function total(items) {', oldString: 'sum += x.price;', newString: 'sum += x.price * (x.qty ?? 1);', ...extra });
const load = async () => import(`${pathToFileURL(file).href}?v=${Date.now()}${Math.random()}`);

describe('V5-15 safe minimal patch', () => {
  // V5-15 #282 #286
  it('reproduces the defect, then the narrow fix corrects it and keeps the legitimate behaviour', async () => {
    const before = await load();
    expect(before.total([{ price: 2, qty: 3 }])).toBe(2); // the controlled defect: quantity ignored
    await fix();
    const after = await load();
    expect(after.total([{ price: 2, qty: 3 }])).toBe(6);
    expect(after.total([{ price: 5 }])).toBe(5); // items without qty still work
    expect(after.label(4)).toBe('n=4');
  });

  // V5-15 #147 #284
  it('after the edit the actual affected behaviour is verified and the diff is exactly one line', async () => {
    const r = await fix();
    const a = SRC.split('\n'); const b = fs.readFileSync(file, 'utf8').split('\n');
    const changed = a.map((l, i) => (l === b[i] ? null : i)).filter((i) => i !== null);
    expect(changed).toEqual([3]);
    expect(r.sha256.after).toBe(sha());
    expect(r.sha256.before).not.toBe(r.sha256.after);
  });

  // V5-15 #343 #144
  it('a file changed after discovery is detected as a stale precondition and left untouched', async () => {
    const discovered = sha();
    fs.appendFileSync(file, '// someone else edited after discovery\n');
    const content = fs.readFileSync(file, 'utf8');
    await expect(fix({ expectSha: discovered })).rejects.toThrow(/Stale snapshot: file changed since expectSha/);
    expect(fs.readFileSync(file, 'utf8')).toBe(content);
  });

  // V5-15 #360
  it('a change landing while the patch is prepared is refused at the final recheck', async () => {
    await expect(fix({ beforeCommit: () => fs.appendFileSync(file, '// concurrent\n') })).rejects.toThrow(/changed while the patch was being prepared/);
    expect(fs.readFileSync(file, 'utf8')).toBe(`${SRC}// concurrent\n`);
  });

  // V5-15 #345
  it('user-owned unrelated edits made before the patch remain intact', async () => {
    const userEdited = SRC.replace('// user header: keep me', '// user header: keep me (edited by owner)').replace('n=${n}', 'n=${n}!');
    fs.writeFileSync(file, userEdited);
    await fix({ expectSha: sha() });
    const out = fs.readFileSync(file, 'utf8');
    expect(out).toContain('// user header: keep me (edited by owner)');
    expect(out).toContain('n=${n}!');
    expect(out).toContain('x.qty ?? 1');
  });

  // V5-15 #146
  it('an ambiguous anchor is refused, and a more specific anchor recovers through the same safe path', async () => {
    await expect(fix({ anchor: 'export function' })).rejects.toThrow(/Anchor is ambiguous/);
    expect(fs.readFileSync(file, 'utf8')).toBe(SRC);
    const r = await fix({ anchor: 'export function total(items) {' });
    expect(r.status).toBe('patched');
  });

  // V5-15 #149 #357
  it('missing inputs and non-unique old text keep their explicit failure messages', async () => {
    await expect(applySafePatch({ projectRoot: root, filePath: 'lib/cart.mjs', anchor: 'x', newString: 'y' })).rejects.toThrow('Missing --old.');
    await expect(applySafePatch({ projectRoot: root, filePath: 'lib/cart.mjs', oldString: 'x' })).rejects.toThrow('Missing --anchor.');
    await expect(fix({ oldString: 'no such text' })).rejects.toThrow('Patch old text occurrence is 0; expected exactly 1.');
    await expect(fix({ anchor: 'export function label(n) {', contextLines: 1 })).rejects.toThrow('outside the bounded anchor window');
    expect(fs.readFileSync(file, 'utf8')).toBe(SRC);
  });

  // V5-15 #283
  it('the narrow correction runs through the real CLI caller and reports the patched file', () => {
    const out = execFileSync(process.execPath, [CLI, '--file', 'lib/cart.mjs', '--anchor', 'export function total(items) {', '--old', 'sum += x.price;', '--new', 'sum += x.price * (x.qty ?? 1);', '--expect-sha', sha(), '--json'], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, encoding: 'utf8' });
    expect(JSON.parse(out)).toMatchObject({ status: 'patched', file: 'lib/cart.mjs' });
    expect(fs.readFileSync(file, 'utf8')).toContain('x.qty ?? 1');
    const stale = spawnSync(process.execPath, [CLI, '--file', 'lib/cart.mjs', '--anchor', 'export function total(items) {', '--old', 'x.price * (x.qty ?? 1)', '--new', 'x.price', '--expect-sha', '0'.repeat(64)], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, encoding: 'utf8' });
    expect(stale.status).toBe(1);
    expect(stale.stderr).toContain('[ukit:safe-patch] ERROR: Stale snapshot');
  });
});
