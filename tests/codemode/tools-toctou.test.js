// Path authorization happens before open/rename; the tools re-check the real path after opening and before renaming (fail closed).
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createToolSet, stillConfined } from '../../template_project/.claude/ukit/codemode/tools.mjs';
import { cleanTemp, mkProject } from './_helpers.js';

afterEach(cleanTemp);

const ctxFor = (p, rel, more = {}) => { const real = path.join(p.root, rel); return { projectRoot: p.root, paths: [{ abs: real, real, rel, kind: 'file' }], allowFile: () => true, limit: 1 << 20, signal: null, now: Date.now, ...more }; };
const tools = createToolSet({ writes: true });

describe('stillConfined', () => {
  it('accepts a real path inside the project and rejects a path that resolves elsewhere', () => {
    const p = mkProject({ 'd/a.txt': 'x' });
    const outside = mkProject({ 'o.txt': 'secret' });
    expect(stillConfined(p.root, path.join(p.root, 'd'))).toBe(true);
    fs.symlinkSync(outside.root, path.join(p.root, 'swap'));
    expect(stillConfined(p.root, path.join(p.root, 'swap'))).toBe(false); // resolves outside
    fs.symlinkSync(path.join(p.root, 'd'), path.join(p.root, 'inner'));
    expect(stillConfined(p.root, path.join(p.root, 'inner'))).toBe(false); // no longer its own real path
    expect(stillConfined(p.root, path.join(p.root, 'missing'))).toBe(false);
  });
});

describe('read after a symlink swap', () => {
  it('denies a file that became a symlink after authorization', async () => {
    const p = mkProject({ 'a.txt': 'inside' });
    const outside = mkProject({ 'o.txt': 'secret' });
    const ctx = ctxFor(p, 'a.txt');
    fs.rmSync(path.join(p.root, 'a.txt'));
    fs.symlinkSync(path.join(outside.root, 'o.txt'), path.join(p.root, 'a.txt')); // swapped between authorize and open
    await expect(tools.get('read').run({ path: 'a.txt' }, ctx)).rejects.toMatchObject({ category: expect.stringMatching(/permission-denied|invalid-args|internal/) });
  });
  it('denies a parent directory swapped for a link to outside', async () => {
    const p = mkProject({ 'd/a.txt': 'inside' });
    const outside = mkProject({ 'a.txt': 'secret' });
    const ctx = ctxFor(p, 'd/a.txt');
    fs.rmSync(path.join(p.root, 'd'), { recursive: true });
    fs.symlinkSync(outside.root, path.join(p.root, 'd'));
    await expect(tools.get('read').run({ path: 'd/a.txt' }, ctx)).rejects.toMatchObject({ category: expect.any(String) });
  });
  it('still reads an untouched file', async () => {
    const p = mkProject({ 'a.txt': 'inside' });
    expect((await tools.get('read').run({ path: 'a.txt' }, ctxFor(p, 'a.txt'))).text).toBe('inside');
  });
});

describe('write after a parent swap', () => {
  it('writes nothing outside the project when the directory became a link', async () => {
    const p = mkProject({ 'd/keep.txt': 'k' });
    const outside = mkProject({});
    const ctx = ctxFor(p, 'd/new.txt', { paths: [{ abs: path.join(p.root, 'd/new.txt'), real: path.join(p.root, 'd/new.txt'), rel: 'd/new.txt', kind: 'file' }] });
    fs.rmSync(path.join(p.root, 'd'), { recursive: true });
    fs.symlinkSync(outside.root, path.join(p.root, 'd'));
    await expect(tools.get('writeFile').run({ path: 'd/new.txt', content: 'pwn' }, ctx)).rejects.toMatchObject({ category: 'permission-denied', effect: 'none' });
    expect(fs.readdirSync(outside.root)).toEqual([]);
  });
  it('an ordinary write still works and leaves no temp file', async () => {
    const p = mkProject({ 'd/keep.txt': 'k' });
    const ctx = ctxFor(p, 'd/new.txt');
    expect((await tools.get('writeFile').run({ path: 'd/new.txt', content: 'ok' }, ctx)).status).toBe('written');
    expect(fs.readdirSync(path.join(p.root, 'd')).sort()).toEqual(['keep.txt', 'new.txt']);
  });
});
