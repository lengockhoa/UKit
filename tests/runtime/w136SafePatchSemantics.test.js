// @test-size medium
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { applySafePatch } from '../../template_project/.claude/ukit/index/safe-patch.mjs';

const CLI = path.resolve('template_project/.claude/ukit/index/safe-patch.mjs');
const SRC = ['export function a() {', '  return 1;', '}', '', 'export function b() {', '  return 2;', '}', ''].join('\n');
let base; let proj; let file;
beforeEach(() => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w136-sp-')));
  proj = path.join(base, 'proj');
  fs.mkdirSync(path.join(proj, 'src'), { recursive: true });
  file = path.join(proj, 'src', 'm.js');
  fs.writeFileSync(file, SRC);
});
afterEach(() => fs.rmSync(base, { recursive: true, force: true }));
const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const patch = (extra = {}) => applySafePatch({ projectRoot: proj, filePath: 'src/m.js', anchor: 'export function a() {', oldString: 'return 1;', newString: 'return 10;', ...extra });
const cli = (args, env = {}, cwd = proj) => spawnSync(process.execPath, [CLI, ...args], { cwd, env: { ...process.env, CLAUDE_PROJECT_DIR: proj, ...env }, encoding: 'utf8' });

describe('V5-15 supported input and failure semantics are preserved by the narrow patch', () => {
  // V5-15 #88 #284
  it('replacement text with dollar sequences and template literals lands verbatim, and nothing else in the file changes', async () => {
    await patch({ newString: 'return `${x}` + "$&" + "$1";' });
    expect(fs.readFileSync(file, 'utf8')).toBe(SRC.replace('return 1;', () => 'return `${x}` + "$&" + "$1";'));
  });

  // V5-15 #88 #284
  it('CRLF files stay CRLF and BOM files keep their BOM when the caller passes LF text', async () => {
    fs.writeFileSync(file, `﻿${SRC.replace(/\n/g, '\r\n')}`);
    const res = await patch({ oldString: 'return 1;', newString: 'return 1;\nreturn 11;' });
    const bytes = fs.readFileSync(file);
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = bytes.toString('utf8');
    expect(text).toContain('return 1;\r\nreturn 11;');
    expect(text.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
    expect(res.after.profile).toMatchObject({ newline: 'CRLF', hasBom: true });
  });

  // V5-15 #88 #288
  it('every failure class reports its own actual error and leaves the file byte-identical', async () => {
    fs.writeFileSync(file, `${SRC}export function a2() {\n  return 1;\n}\n`);
    const before = sha(file);
    const cases = [
      [{ anchor: 'export function zzz() {' }, /Anchor is not-found/],
      [{ anchor: 'return' }, /Anchor is ambiguous/],
      [{ oldString: 'return 7;' }, /occurrence is 0; expected exactly 1/],
      [{ anchor: 'export function a() {', oldString: 'return 1;', newString: 'x' }, /occurrence is 2; expected exactly 1/],
      [{ oldString: '' }, /Missing --old/],
      [{ expectSha: '0'.repeat(64) }, /Stale snapshot/],
    ];
    for (const [extra, re] of cases) {
      await expect(patch(extra)).rejects.toThrow(re);
      expect(sha(file)).toBe(before);
    }
    fs.writeFileSync(file, Buffer.from([0x61, 0xff, 0xfe, 0x0a]));
    const bin = sha(file);
    await expect(patch({ anchor: 'a', oldString: 'a' })).rejects.toThrow(/not strict UTF-8/);
    expect(sha(file)).toBe(bin);
  });
});

describe('V5-15 validation happens before the write, the only downstream effect', () => {
  // V5-15 #96
  it('the pre-commit step is never reached when any precondition fails, so no downstream effect can start', async () => {
    let reached = 0;
    const beforeCommit = () => { reached += 1; };
    await expect(patch({ anchor: 'nope', beforeCommit })).rejects.toThrow(/Anchor is not-found/);
    await expect(patch({ oldString: 'return 9;', beforeCommit })).rejects.toThrow(/occurrence is 0/);
    await expect(patch({ expectSha: 'f'.repeat(64), beforeCommit })).rejects.toThrow(/Stale snapshot/);
    expect(reached).toBe(0);
    expect(fs.readFileSync(file, 'utf8')).toBe(SRC);
  });

  // V5-15 #96
  it('a valid patch reaches the pre-commit step exactly once with the file still unmodified, then writes', async () => {
    const seen = [];
    await patch({ beforeCommit: () => { seen.push(fs.readFileSync(file, 'utf8')); } });
    expect(seen).toEqual([SRC]);
    expect(fs.readFileSync(file, 'utf8')).toBe(SRC.replace('return 1;', 'return 10;'));
  });

  // V5-15 #96
  it('an edit landing between validation and write is re-validated and refused, keeping the other writer content', async () => {
    const other = SRC.replace('return 2;', 'return 22;');
    await expect(patch({ beforeCommit: () => fs.writeFileSync(file, other) })).rejects.toThrow(/changed while the patch was being prepared/);
    expect(fs.readFileSync(file, 'utf8')).toBe(other);
  });
});

describe('V5-15 the patch records trigger, input, return value and side effects', () => {
  // V5-15 #91
  it('the library return value names the input file and anchor and the digest pair that proves the single side effect', async () => {
    fs.writeFileSync(path.join(proj, 'src', 'sibling.js'), 'keep\n');
    const sib = sha(path.join(proj, 'src', 'sibling.js'));
    const before = sha(file);
    const res = await patch();
    expect(res).toMatchObject({ status: 'patched', file: 'src/m.js', anchor: 'export function a() {', sha256: { before, after: sha(file) } });
    expect(sha(path.join(proj, 'src', 'sibling.js'))).toBe(sib);
  });

  // V5-15 #91 #284
  it('the CLI trigger prints the same receipt as JSON and a readable line without --json; failure exits 1 with the real error', () => {
    const args = ['--file', 'src/m.js', '--anchor', 'export function a() {', '--old', 'return 1;', '--new', 'return 5;'];
    const before = sha(file);
    const ok = cli([...args, '--json']);
    expect(ok.status).toBe(0);
    expect(JSON.parse(ok.stdout)).toMatchObject({ status: 'patched', file: 'src/m.js', sha256: { before, after: sha(file) } });
    const plain = cli(['--file', 'src/m.js', '--anchor', 'export function b() {', '--old', 'return 2;', '--new', 'return 6;']);
    expect(plain.stdout).toBe('[ukit:safe-patch] patched src/m.js anchor="export function b() {" newline=LF bom=no\n');
    const bad = cli(['--file', 'src/m.js', '--anchor', 'export function a() {', '--old', 'return 1;', '--new', 'x']);
    expect(bad.status).toBe(1);
    expect(bad.stderr).toBe('[ukit:safe-patch] ERROR: Patch old text occurrence is 0; expected exactly 1.\n');
  });
});

describe('V5-15 the patch targets the intended root', () => {
  // V5-15 #243
  it('the CLI resolves the file under the bound project root, not the working directory, and refuses a path outside it', () => {
    const decoy = path.join(base, 'decoy');
    fs.mkdirSync(path.join(decoy, 'src'), { recursive: true });
    fs.writeFileSync(path.join(decoy, 'src', 'm.js'), SRC);
    const r = cli(['--file', 'src/m.js', '--anchor', 'export function a() {', '--old', 'return 1;', '--new', 'return 5;', '--json'], {}, decoy);
    expect(r.status).toBe(0);
    expect(fs.readFileSync(file, 'utf8')).toContain('return 5;');
    expect(fs.readFileSync(path.join(decoy, 'src', 'm.js'), 'utf8')).toBe(SRC);
    const out = cli(['--file', '../decoy/src/m.js', '--anchor', 'export function a() {', '--old', 'return 1;', '--new', 'return 9;'], {}, decoy);
    expect(out.status).toBe(1);
    expect(fs.readFileSync(path.join(decoy, 'src', 'm.js'), 'utf8')).toBe(SRC);
  });
});
