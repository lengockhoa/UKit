// Tools parity (340, 700): list/glob/grep/writeFile results equal an independent reference (plain fs walk / regex / sha256) on a fixture. ~9 cases.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createBroker } from '../../template_project/.claude/ukit/codemode/broker.mjs';
import { cleanTemp, call, mkProject } from './_helpers.js';

afterEach(cleanTemp);
const mk = (p, config = {}) => createBroker({ projectRoot: p.root, session: { sessionId: 's1' }, env: p.env, config });
const one = async (b, tool, args) => (await b.dispatch([call(tool, args)]))[0];
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

const FILES = {
  'README.md': '# title\nfoo here\n', 'package.json': '{"name":"x"}\n', 'src/a.js': 'const foo = 1;\nfoo(bar);\n', 'src/b.ts': 'let Foo: number;\n',
  'src/deep/c.js': 'foo\nbaz\nfoo\n', 'src/deep/deeper/d.txt': 'nothing\n', 'docs/guide.md': 'Foo and foo\n', 'empty/.keep': '',
  'node_modules/m/i.js': 'foo\n', '.git/config': 'foo\n',
};
const SKIP = new Set(['node_modules', '.git']);

// ---- reference implementation: plain recursion over fs, no code shared with tools.mjs ----
function walk(root, rel = '') {
  const out = [];
  for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walk(root, r)); else out.push(r);
  }
  return out.sort();
}
const refList = (root, dir) => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).filter((e) => !SKIP.has(e.name)).map((e) => ({ name: e.name, type: e.isDirectory() ? 'dir' : 'file' })).sort((a, b) => (a.name < b.name ? -1 : 1));
const refGrep = (root, needle, { ignoreCase = false, under = '' } = {}) => {
  const hits = [];
  for (const f of walk(root).filter((x) => !under || x.startsWith(`${under}/`))) {
    fs.readFileSync(path.join(root, f), 'utf8').split('\n').forEach((line, i) => {
      if (ignoreCase ? line.toLowerCase().includes(needle.toLowerCase()) : line.includes(needle)) hits.push({ path: f, line: i + 1, text: line });
    });
  }
  return hits;
};

describe('list parity', () => {
  it('matches a readdir reference for the root and a nested directory', async () => {
    const p = mkProject(FILES); const b = mk(p);
    for (const dir of ['.', 'src', 'src/deep', 'docs']) expect((await one(b, 'list', { dir })).value.entries, dir).toEqual(refList(p.root, dir));
  });
});

describe('glob parity', () => {
  it.each([['**/*.js', /\.js$/], ['**/*.md', /\.md$/], ['src/*.ts', /^src\/[^/]*\.ts$/], ['**/deep/**/*.txt', /(?:^|\/)deep\/.*\.txt$/], ['*.json', /^[^/]*\.json$/]])('pattern %s equals filtering the reference walk', async (pattern, re) => {
    const p = mkProject(FILES);
    const r = await one(mk(p), 'glob', { pattern });
    expect(r.value.paths).toEqual(walk(p.root).filter((f) => re.test(f)));
    expect(r.value.truncated).toBe(false);
  });
});

describe('grep parity', () => {
  it('literal, case-insensitive and path-scoped searches equal a line-scan reference', async () => {
    const p = mkProject(FILES); const b = mk(p);
    expect((await one(b, 'grep', { pattern: 'foo' })).value.matches).toEqual(refGrep(p.root, 'foo'));
    expect((await one(b, 'grep', { pattern: 'foo', flags: 'i' })).value.matches).toEqual(refGrep(p.root, 'foo', { ignoreCase: true }));
    expect((await one(b, 'grep', { pattern: 'foo', path: 'src' })).value.matches).toEqual(refGrep(p.root, 'foo', { under: 'src' }));
  });
  it('regex search equals a RegExp reference over the same walk', async () => {
    const p = mkProject(FILES);
    const re = /^foo\(|^let /;
    const ref = [];
    for (const f of walk(p.root)) fs.readFileSync(path.join(p.root, f), 'utf8').split('\n').forEach((line, i) => { if (re.test(line)) ref.push({ path: f, line: i + 1, text: line }); });
    expect((await one(mk(p), 'grep', { pattern: '^foo\\(|^let ', regex: true })).value.matches).toEqual(ref);
  });
});

describe('writeFile parity', () => {
  const W = { writes: true };
  it('writes exactly the requested bytes (incl. multi-byte), reports the reference sha256/bytes, and leaves no temp file', async () => {
    const p = mkProject({ 'd/keep.txt': 'k' });
    const content = 'héllo\nwörld ✓\n';
    const r = await one(mk(p, W), 'writeFile', { path: 'd/new.txt', content });
    expect(fs.readFileSync(path.join(p.root, 'd/new.txt'))).toEqual(Buffer.from(content, 'utf8'));
    expect(r.value).toMatchObject({ status: 'written', sha256: sha(content), bytes: Buffer.byteLength(content) });
    expect(fs.readdirSync(path.join(p.root, 'd')).sort()).toEqual(['keep.txt', 'new.txt']);
  });
  it('is atomic for an overwrite: the old content stays intact when the precondition fails, and a reader never sees a partial file', async () => {
    const p = mkProject({ 'f.txt': 'old-content' });
    const b = mk(p, W);
    const failed = await one(b, 'writeFile', { path: 'f.txt', content: 'NEW', expectSha256: sha('not-it') });
    expect(failed.ok).toBe(false);
    expect(fs.readFileSync(path.join(p.root, 'f.txt'), 'utf8')).toBe('old-content');
    const big = 'x'.repeat(200_000);
    const seen = new Set();
    const w = one(b, 'writeFile', { path: 'f.txt', content: big, expectSha256: sha('old-content') });
    for (let i = 0; i < 20; i += 1) { seen.add(fs.readFileSync(path.join(p.root, 'f.txt'), 'utf8').length); await new Promise((r) => setImmediate(r)); }
    expect((await w).value.status).toBe('written');
    seen.add(fs.readFileSync(path.join(p.root, 'f.txt'), 'utf8').length);
    expect([...seen].every((n) => n === 'old-content'.length || n === big.length)).toBe(true);
    expect(fs.readdirSync(p.root)).toEqual(['f.txt']);
  });
  it('honours the precondition like a reference compare-and-set and is idempotent on replay', async () => {
    const p = mkProject({ 'f.txt': 'v1' });
    const b = mk(p, W);
    expect((await one(b, 'writeFile', { path: 'f.txt', content: 'v2', expectSha256: sha('v1') })).value.status).toBe('written');
    expect((await one(b, 'writeFile', { path: 'f.txt', content: 'v3', expectSha256: sha('v1') })).ok).toBe(false); // stale
    expect(fs.readFileSync(path.join(p.root, 'f.txt'), 'utf8')).toBe('v2');
    expect((await one(b, 'writeFile', { path: 'f.txt', content: 'v2' })).value.status).toBe('already-applied');
  });
});
