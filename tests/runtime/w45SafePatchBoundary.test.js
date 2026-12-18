// V5-15 deterministic scoped operations: safe-patch never writes through a link into another project,
// binds to the exact candidate bytes, records a verifiable receipt and preserves unrelated work.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { applySafePatch } from '../../template_project/.claude/ukit/index/safe-patch.mjs';

const CLI = path.resolve('template_project/.claude/ukit/index/safe-patch.mjs');
const SRC = ['export function a() {', '  return 1;', '}', '', 'export function b() {', '  return 2;', '}', ''].join('\n');

let base; let proj; let other;
beforeEach(() => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w45-sp-')));
  proj = path.join(base, 'proj');
  other = path.join(base, 'other');
  fs.mkdirSync(path.join(proj, 'src'), { recursive: true });
  fs.mkdirSync(other, { recursive: true });
  fs.writeFileSync(path.join(proj, 'src', 'm.js'), SRC);
});
afterEach(() => fs.rmSync(base, { recursive: true, force: true }));
const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const patch = (extra = {}) => applySafePatch({ projectRoot: proj, filePath: 'src/m.js', anchor: 'export function a() {', oldString: 'return 1;', newString: 'return 10;', ...extra });

describe('V5-15 other projects stay outside the write boundary', () => {
  // V5-15 #47
  it('refuses to write through a symlink that points into another project', async () => {
    const outside = path.join(other, 'x.js');
    fs.writeFileSync(outside, SRC);
    fs.symlinkSync(outside, path.join(proj, 'src', 'link.js'));
    await expect(applySafePatch({ projectRoot: proj, filePath: 'src/link.js', anchor: 'export function a() {', oldString: 'return 1;', newString: 'return 99;' }))
      .rejects.toThrow(/escapes project root/);
    expect(fs.readFileSync(outside, 'utf8')).toBe(SRC);
  });

  // V5-15 #47 (2026-12-10 review minor): a link swapped in after the first check is refused right before the write.
  it('refuses when the target becomes a symlink to another project between the first check and the write', async () => {
    const outside = path.join(other, 'x.js');
    fs.writeFileSync(outside, SRC);
    const target = path.join(proj, 'src', 'm.js');
    const swap = () => { fs.rmSync(target); fs.symlinkSync(outside, target); };
    await expect(patch({ beforeCommit: swap })).rejects.toThrow(/escapes project root/);
    expect(fs.readFileSync(outside, 'utf8')).toBe(SRC);
  });

  // V5-15 #124
  it('refuses a symlinked directory that leads outside the project and leaves the external file byte identical', async () => {
    fs.mkdirSync(path.join(other, 'lib'));
    const outside = path.join(other, 'lib', 'm.js');
    fs.writeFileSync(outside, SRC);
    const before = sha(outside);
    fs.symlinkSync(path.join(other, 'lib'), path.join(proj, 'vendor'));
    await expect(applySafePatch({ projectRoot: proj, filePath: 'vendor/m.js', anchor: 'export function a() {', oldString: 'return 1;', newString: 'return 99;' }))
      .rejects.toThrow(/escapes project root/);
    expect(sha(outside)).toBe(before);
  });

  // V5-15 #124
  it('still patches a symlink whose target stays inside the project', async () => {
    fs.symlinkSync(path.join(proj, 'src', 'm.js'), path.join(proj, 'alias.js'));
    const res = await applySafePatch({ projectRoot: proj, filePath: 'alias.js', anchor: 'export function a() {', oldString: 'return 1;', newString: 'return 7;' });
    expect(res.status).toBe('patched');
    expect(fs.readFileSync(path.join(proj, 'src', 'm.js'), 'utf8')).toContain('return 7;');
  });

  // V5-15 #47
  it('refuses a dot dot path that leaves the project root', async () => {
    fs.writeFileSync(path.join(other, 'y.js'), SRC);
    await expect(applySafePatch({ projectRoot: proj, filePath: '../other/y.js', anchor: 'export function a() {', oldString: 'return 1;', newString: 'return 99;' }))
      .rejects.toThrow();
    expect(fs.readFileSync(path.join(other, 'y.js'), 'utf8')).toBe(SRC);
  });
});

describe('V5-15 candidate binding and receipt', () => {
  // V5-15 #154
  it('binds the patch to the candidate bytes via expectSha and refuses a different candidate', async () => {
    const file = path.join(proj, 'src', 'm.js');
    await expect(patch({ expectSha: '0'.repeat(64) })).rejects.toThrow(/Stale snapshot/);
    expect(fs.readFileSync(file, 'utf8')).toBe(SRC);
    const res = await patch({ expectSha: sha(file) });
    expect(res.status).toBe('patched');
  });

  // V5-15 #358
  it('after a corrective change the earlier snapshot is no longer accepted', async () => {
    const file = path.join(proj, 'src', 'm.js');
    const s0 = sha(file);
    await patch({ expectSha: s0 });
    await expect(applySafePatch({ projectRoot: proj, filePath: 'src/m.js', anchor: 'export function b() {', oldString: 'return 2;', newString: 'return 20;', expectSha: s0 }))
      .rejects.toThrow(/Stale snapshot/);
    const res = await applySafePatch({ projectRoot: proj, filePath: 'src/m.js', anchor: 'export function b() {', oldString: 'return 2;', newString: 'return 20;', expectSha: sha(file) });
    expect(res.status).toBe('patched');
  });

  // V5-15 #152
  it('records the input file, anchor, before and after digests and text profile in the result', async () => {
    const file = path.join(proj, 'src', 'm.js');
    const s0 = sha(file);
    const res = await patch();
    expect(res.file).toBe('src/m.js');
    expect(res.anchor).toBe('export function a() {');
    expect(res.sha256.before).toBe(s0);
    expect(res.sha256.after).toBe(sha(file));
    expect(res.sha256.after).not.toBe(s0);
    expect(res.after.profile.newline).toBe('LF');
  });

  // V5-15 #353
  it('the receipt digest matches the real file and only the requested text changed', async () => {
    const file = path.join(proj, 'src', 'm.js');
    const res = await patch();
    const now = fs.readFileSync(file, 'utf8');
    expect(crypto.createHash('sha256').update(now).digest('hex')).toBe(res.sha256.after);
    expect(now).toBe(SRC.replace('return 1;', 'return 10;'));
  });

  // V5-15 #148
  it('a failed precondition leaves the file untouched so the same patch can be retried after re-read', async () => {
    const file = path.join(proj, 'src', 'm.js');
    await expect(patch({ oldString: 'return 3;' })).rejects.toThrow(/occurrence is 0/);
    expect(fs.readFileSync(file, 'utf8')).toBe(SRC);
    expect((await patch()).status).toBe('patched');
  });
});

describe('V5-15 unrelated work preserved', () => {
  // V5-15 #245
  it('keeps unrelated dirty edits in the same file and in sibling files', async () => {
    const file = path.join(proj, 'src', 'm.js');
    const dirty = SRC.replace('return 2;', 'return 2; // user wip');
    fs.writeFileSync(file, dirty);
    fs.writeFileSync(path.join(proj, 'src', 'n.js'), 'wip\n');
    await patch();
    expect(fs.readFileSync(file, 'utf8')).toBe(dirty.replace('return 1;', 'return 10;'));
    expect(fs.readFileSync(path.join(proj, 'src', 'n.js'), 'utf8')).toBe('wip\n');
  });

  // V5-15 #305
  it('touches no other file in the project tree', async () => {
    fs.writeFileSync(path.join(proj, 'src', 'extra.js'), 'x\n');
    const list = () => fs.readdirSync(path.join(proj, 'src')).sort().map((n) => [n, sha(path.join(proj, 'src', n))]);
    const before = list().filter(([n]) => n !== 'm.js');
    await patch();
    expect(list().filter(([n]) => n !== 'm.js')).toEqual(before);
    expect(fs.readdirSync(path.join(proj, 'src')).sort()).toEqual(['extra.js', 'm.js']);
  });
});

describe('V5-15 material input variations', () => {
  // V5-15 #350
  it('keeps CRLF line endings when the caller passes LF text', async () => {
    const file = path.join(proj, 'src', 'm.js');
    fs.writeFileSync(file, SRC.replace(/\n/g, '\r\n'));
    const res = await applySafePatch({ projectRoot: proj, filePath: 'src/m.js', anchor: 'export function a() {', oldString: 'return 1;\n}', newString: 'return 10;\n}' });
    const out = fs.readFileSync(file, 'utf8');
    expect(out).toContain('return 10;\r\n}');
    expect(out.replace(/\r\n/g, '')).not.toContain('\n');
    expect(res.after.profile.newline).toBe('CRLF');
  });

  // V5-15 #350
  it('keeps a UTF-8 BOM and refuses non UTF-8 bytes', async () => {
    const file = path.join(proj, 'src', 'm.js');
    fs.writeFileSync(file, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(SRC)]));
    await patch();
    const bytes = fs.readFileSync(file);
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    fs.writeFileSync(file, Buffer.from([0x65, 0xff, 0xfe, 0x0a]));
    await expect(patch()).rejects.toThrow(/not strict UTF-8/);
  });

  // V5-15 #359
  it('the shipped CLI applies the same symlink refusal through the ordinary command path', () => {
    const outside = path.join(other, 'x.js');
    fs.writeFileSync(outside, SRC);
    fs.symlinkSync(outside, path.join(proj, 'ln.js'));
    const r = spawnSync(process.execPath, [CLI, '--file', 'ln.js', '--anchor', 'export function a() {', '--old', 'return 1;', '--new', 'return 9;', '--json'], { cwd: proj, env: { ...process.env, CLAUDE_PROJECT_DIR: proj }, encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/escapes project root/);
    expect(fs.readFileSync(outside, 'utf8')).toBe(SRC);
    const ok = spawnSync(process.execPath, [CLI, '--file', 'src/m.js', '--anchor', 'export function a() {', '--old', 'return 1;', '--new', 'return 5;', '--json'], { cwd: proj, env: { ...process.env, CLAUDE_PROJECT_DIR: proj }, encoding: 'utf8' });
    expect(JSON.parse(ok.stdout).status).toBe('patched');
  });
});
