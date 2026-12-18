// @test-size medium
// V5-15 deterministic scoped operations (wave 9): exact-evidence selection, validation placed right before the write,
// receipt digests that match the bytes on disk, inapplicable cases with their condition, and the real CLI caller.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { applySafePatch } from '../../template_project/.claude/ukit/index/safe-patch.mjs';

const CLI = path.resolve('template_project/.claude/ukit/index/safe-patch.mjs');
const SRC = ['// owner note', 'export function rate(a) {', '  return a * 2;', '}', '', 'export function tag(a) {', '  return a * 2;', '}', ''].join('\n');

let root; let file;
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w91-patch-')));
  file = path.join(root, 'src', 'calc.mjs');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, SRC);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
const sha = (p = file) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const patch = (extra = {}) => applySafePatch({ projectRoot: root, filePath: 'src/calc.mjs', anchor: 'export function rate(a) {', oldString: '  return a * 2;\n}\n\nexport function tag', newString: '  return a * 3;\n}\n\nexport function tag', ...extra });

describe('V5-15 scoped patch: current candidate and exact evidence', () => {
  // V5-15 #141
  it('receipt before digest equals the current file bytes and after digest equals the written bytes', async () => {
    const before = sha();
    const r = await patch();
    expect(r.status).toBe('patched');
    expect(r.sha256.before).toBe(before);
    expect(r.sha256.after).toBe(sha());
    expect(r.sha256.after).not.toBe(before);
  });

  // V5-15 #142
  it('selects only by exact source text and refuses a near-miss that differs in whitespace', async () => {
    await expect(patch({ oldString: 'return a*2;' })).rejects.toThrow(/occurrence is 0/);
    expect(fs.readFileSync(file, 'utf8')).toBe(SRC);
  });

  // V5-15 #355
  it('inspects case selection: a duplicated old text is refused instead of patching the first hit', async () => {
    await expect(patch({ oldString: '  return a * 2;', newString: '  return a * 9;' })).rejects.toThrow(/occurrence is 2; expected exactly 1/);
    expect(fs.readFileSync(file, 'utf8')).toBe(SRC);
  });

  // V5-15 #355
  it('inspects result scope: an anchor that is ambiguous is refused before any write', async () => {
    fs.writeFileSync(file, `${SRC}export function rate(a) {\n  return 0;\n}\n`);
    const snap = sha();
    await expect(patch({ oldString: '  return 0;', newString: '  return 1;' })).rejects.toThrow(/Anchor is ambiguous/);
    expect(sha()).toBe(snap);
  });

  // V5-15 #153
  it('produces a minimal diff: exactly one line differs and the owner note and sibling function stay intact', async () => {
    await patch();
    const a = SRC.split('\n'); const b = fs.readFileSync(file, 'utf8').split('\n');
    expect(b.length).toBe(a.length);
    const changed = a.map((l, i) => (l === b[i] ? null : i)).filter((i) => i !== null);
    expect(changed).toEqual([2]);
    expect(b[2]).toBe('  return a * 3;');
    expect(b[0]).toBe('// owner note');
    expect(b[6]).toBe('  return a * 2;');
  });

  // V5-15 #354
  it('receipt references the observed operation: file, anchor and the after digest of the real bytes', async () => {
    const r = await patch();
    expect(r.file).toBe('src/calc.mjs');
    expect(r.anchor).toBe('export function rate(a) {');
    expect(crypto.createHash('sha256').update(fs.readFileSync(path.join(root, r.file))).digest('hex')).toBe(r.sha256.after);
  });
});

describe('V5-15 scoped patch: validation placement and evidence reuse', () => {
  // V5-15 #157
  it('re-validates the bytes right before the write: a concurrent edit during preparation is refused', async () => {
    const userEdit = `${SRC}// concurrent user edit\n`;
    await expect(patch({ beforeCommit: () => fs.writeFileSync(file, userEdit) })).rejects.toThrow(/changed while the patch was being prepared/);
    expect(fs.readFileSync(file, 'utf8')).toBe(userEdit);
  });

  // V5-15 #158
  it('reuses an unchanged earlier read: the expectSha taken before still authorizes the patch', async () => {
    const earlier = sha();
    const r = await patch({ expectSha: earlier.toUpperCase() });
    expect(r.sha256.before).toBe(earlier);
  });

  // V5-15 #158
  it('does not reuse a read invalidated by a later change: a stale expectSha is refused and nothing is written', async () => {
    const earlier = sha();
    fs.appendFileSync(file, '// later\n');
    const now = fs.readFileSync(file, 'utf8');
    await expect(patch({ expectSha: earlier })).rejects.toThrow(/Stale snapshot: file changed since expectSha/);
    expect(fs.readFileSync(file, 'utf8')).toBe(now);
  });

  // V5-15 #351 #156
  it('states the inapplicable case with its condition: non UTF-8 bytes are refused and left untouched', async () => {
    const bin = Buffer.from([0x63, 0x6f, 0x6e, 0x73, 0x74, 0xff, 0xfe, 0x0a]);
    fs.writeFileSync(file, bin);
    await expect(patch({ anchor: 'const', oldString: 'const', newString: 'let' })).rejects.toThrow(/not strict UTF-8 text/);
    expect(fs.readFileSync(file).equals(bin)).toBe(true);
  });

  // V5-15 #159
  it('keeps the requested scope: an old text outside the bounded anchor window is refused', async () => {
    await expect(patch({ anchor: '// owner note', oldString: '  return a * 2;\n}\n', newString: 'x', contextLines: 0 })).rejects.toThrow(/occurrence is 2|outside the bounded anchor window/);
    const far = ['// top', ...Array.from({ length: 30 }, (_, i) => `// filler ${i}`), 'const far = 1;', ''].join('\n');
    fs.writeFileSync(file, far);
    await expect(patch({ anchor: '// top', oldString: 'const far = 1;', newString: 'const far = 2;', contextLines: 3 })).rejects.toThrow(/outside the bounded anchor window/);
    expect(fs.readFileSync(file, 'utf8')).toBe(far);
  });

  // V5-15 #159
  it('keeps the requested scope: a path that escapes the project root is refused', async () => {
    const outside = path.join(path.dirname(root), `w91-outside-${path.basename(root)}.txt`);
    fs.writeFileSync(outside, 'secret = 1\n');
    try {
      fs.symlinkSync(outside, path.join(root, 'src', 'link.txt'));
      await expect(applySafePatch({ projectRoot: root, filePath: 'src/link.txt', anchor: 'secret', oldString: 'secret = 1', newString: 'secret = 2' })).rejects.toThrow(/escapes project root/);
      expect(fs.readFileSync(outside, 'utf8')).toBe('secret = 1\n');
    } finally { fs.rmSync(outside, { force: true }); }
  });

  // V5-15 #349
  it('preserves CRLF and BOM profile so the proof matches the supported input semantics', async () => {
    const crlf = `﻿${SRC.replace(/\n/g, '\r\n')}`;
    fs.writeFileSync(file, crlf);
    const r = await patch();
    const out = fs.readFileSync(file, 'utf8');
    expect(out.startsWith('﻿')).toBe(true);
    expect(out).toContain('  return a * 3;\r\n}\r\n\r\nexport function tag');
    expect(out.split('\r\n').length).toBe(crlf.split('\r\n').length);
    expect(r.after.profile.newline).toBe(r.before.profile.newline);
  });
});

describe('V5-15 scoped patch: real installed CLI caller', () => {
  const run = (args) => spawnSync(process.execPath, [CLI, ...args], { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH, CLAUDE_PROJECT_DIR: root } });

  // V5-15 #341 #347
  it('the CLI applies the transform and prints a JSON receipt whose after digest is the file on disk', () => {
    const r = run(['--file', 'src/calc.mjs', '--anchor', 'export function rate(a) {', '--old', '  return a * 2;\n}\n\nexport function tag', '--new', '  return a * 4;\n}\n\nexport function tag', '--json']);
    expect(r.status).toBe(0);
    const receipt = JSON.parse(r.stdout.trim());
    expect(receipt.status).toBe('patched');
    expect(receipt.sha256.after).toBe(sha());
    expect(fs.readFileSync(file, 'utf8')).toContain('return a * 4;');
  });

  // V5-15 #348
  it('the CLI resolves the target against CLAUDE_PROJECT_DIR, not an unrelated cwd', () => {
    const other = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w91-cwd-'));
    try {
      const r = spawnSync(process.execPath, [CLI, '--file', 'src/calc.mjs', '--anchor', 'export function rate(a) {', '--old', '  return a * 2;\n}\n\nexport function tag', '--new', '  return a * 5;\n}\n\nexport function tag', '--json'], { cwd: other, encoding: 'utf8', env: { PATH: process.env.PATH, CLAUDE_PROJECT_DIR: root } });
      expect(r.status).toBe(0);
      expect(fs.readFileSync(file, 'utf8')).toContain('return a * 5;');
    } finally { fs.rmSync(other, { recursive: true, force: true }); }
  });

  // V5-15 #357 #351
  it('the CLI reports the exact refusal and a non-zero status when the precondition fails', () => {
    const r = run(['--file', 'src/calc.mjs', '--anchor', 'export function rate(a) {', '--old', 'nope', '--new', 'x', '--expect-sha', '0'.repeat(64), '--json']);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/\[ukit:safe-patch\] ERROR: Stale snapshot/);
    expect(fs.readFileSync(file, 'utf8')).toBe(SRC);
  });
});
