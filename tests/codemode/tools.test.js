// Code Mode tools: schemas, read/list/glob/grep/stat behaviour, the optional idempotent writeFile, and batch semantics.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createBroker } from '../../template_project/.claude/ukit/codemode/broker.mjs';
import { createToolSet, globToRegExp, isSensitiveName, regexGuard, toolNames, validateArgs } from '../../template_project/.claude/ukit/codemode/tools.mjs';
import { cleanTemp, call, mkProject } from './_helpers.js';

afterEach(cleanTemp);
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const mk = (p, config = {}, extra = {}) => createBroker({ projectRoot: p.root, session: { sessionId: 's1' }, env: p.env, config, ...extra });
const one = async (b, tool, args) => (await b.dispatch([call(tool, args)]))[0];

describe('tool registry and schemas', () => {
  it('declares name, class, schema and maxResultBytes for every tool', () => {
    for (const t of createToolSet({}).values()) {
      expect(t.class).toBe('read-only');
      expect(typeof t.schema).toBe('object');
      expect(t.maxResultBytes).toBeGreaterThan(0);
    }
    expect(toolNames({})).toEqual(['read', 'list', 'glob', 'grep', 'stat']);
  });
  it('registers writeFile only when config.writes === true', () => {
    expect(toolNames({ writes: false })).not.toContain('writeFile');
    expect(toolNames({ writes: 'yes' })).not.toContain('writeFile');
    expect(toolNames({ writes: true })).toContain('writeFile');
    expect(createToolSet({ writes: true }).get('writeFile').class).toBe('idempotent-write');
  });
  it('has no tool that runs code, a shell or a nested program', () => {
    expect(toolNames({ writes: true }).filter((n) => /exec|run|shell|bash|eval|spawn|program|codemode/i.test(n))).toEqual([]);
  });
  it('validateArgs checks types, bounds, required and unknown keys', () => {
    const s = createToolSet({}).get('read').schema;
    expect(validateArgs(s, { path: 'a' }).ok).toBe(true);
    expect(validateArgs(s, { path: 'a', maxBytes: 0 }).ok).toBe(false);
    expect(validateArgs(s, { path: 'a', maxBytes: 1.5 }).ok).toBe(false);
    expect(validateArgs(s, { path: '' }).ok).toBe(false);
    expect(validateArgs(s, { path: 'a\0b' }).ok).toBe(false);
    expect(validateArgs(s, { path: 'a', nope: 1 }).errors[0]).toMatch(/unknown argument/);
    expect(validateArgs(s, []).ok).toBe(false);
    expect(validateArgs(s, null).ok).toBe(false);
  });
});

describe('read', () => {
  it('truncates at maxBytes and reports it', async () => {
    const p = mkProject({ 'big.txt': 'abcdefghij'.repeat(100) });
    const r = await one(mk(p), 'read', { path: 'big.txt', maxBytes: 50 });
    expect(r.value.text).toHaveLength(50);
    expect(r.value.truncated).toBe(true);
    expect(r.value.bytes).toBe(1000);
  });
  it('reads a line window with offset and lines', async () => {
    const p = mkProject({ 'l.txt': 'a\nb\nc\nd\ne\n' });
    const r = await one(mk(p), 'read', { path: 'l.txt', offset: 1, lines: 2 });
    expect(r.value.text).toBe('b\nc\n');
    expect(r.value.truncated).toBe(true);
  });
  it('rejects binary files, directories and missing files with invalid-args', async () => {
    const p = mkProject({ 'd/x.txt': 'x' });
    fs.writeFileSync(path.join(p.root, 'bin.dat'), Buffer.from([1, 2, 0, 3]));
    const b = mk(p);
    expect((await one(b, 'read', { path: 'bin.dat' })).error.category).toBe('invalid-args');
    expect((await one(b, 'read', { path: 'd' })).error.category).toBe('invalid-args');
    expect((await one(b, 'read', { path: 'nope.txt' })).error.message).toMatch(/not found/);
  });
  it('never cuts a multi-byte character into a replacement character', async () => {
    const p = mkProject({ 'u.txt': 'é'.repeat(100) });
    const r = await one(mk(p), 'read', { path: 'u.txt', maxBytes: 51 });
    expect(r.value.text).not.toContain('\uFFFD');
  });
});

describe('list, glob, stat', () => {
  const files = { 'src/a.js': '1', 'src/b.ts': '2', 'src/deep/c.js': '3', 'node_modules/m/i.js': '4', '.git/config': 'x', 'README.md': 'r' };
  it('list skips node_modules and .git and filters by glob', async () => {
    const p = mkProject(files);
    const r = await one(mk(p), 'list', { dir: '.' });
    expect(r.value.entries.map((e) => e.name)).toEqual(['README.md', 'src']);
    const s = await one(mk(p), 'list', { dir: 'src', glob: '*.js' });
    expect(s.value.entries).toEqual([{ name: 'a.js', type: 'file' }]);
  });
  it('list honours maxEntries', async () => {
    const p = mkProject({ 'a/1': '', 'a/2': '', 'a/3': '' });
    const r = await one(mk(p), 'list', { dir: 'a', maxEntries: 2 });
    expect(r.value.entries).toHaveLength(2);
    expect(r.value.truncated).toBe(true);
  });
  it('glob matches recursively, skips node_modules, is deterministic', async () => {
    const p = mkProject(files);
    const a = await one(mk(p), 'glob', { pattern: '**/*.js' });
    expect(a.value.paths).toEqual(['src/a.js', 'src/deep/c.js']);
    expect((await one(mk(p), 'glob', { pattern: 'src/*.ts' })).value.paths).toEqual(['src/b.ts']);
    expect((await one(mk(p), 'glob', { pattern: '*.{md,ts}' })).value.paths).toEqual(['README.md', 'src/b.ts']);
  });
  it('glob truncates at maxEntries', async () => {
    const p = mkProject(files);
    const r = await one(mk(p), 'glob', { pattern: '**/*.js', maxEntries: 1 });
    expect(r.value.paths).toHaveLength(1);
    expect(r.value.truncated).toBe(true);
  });
  it('stat reports files, directories and absence', async () => {
    const p = mkProject(files);
    const b = mk(p);
    expect((await one(b, 'stat', { path: 'src/a.js' })).value).toMatchObject({ exists: true, type: 'file', size: 1 });
    expect((await one(b, 'stat', { path: 'src' })).value.type).toBe('dir');
    expect((await one(b, 'stat', { path: 'missing' })).value).toEqual({ path: 'missing', exists: false });
  });
  it('globToRegExp and isSensitiveName', () => {
    expect(globToRegExp('**/*.js').test('a/b/c.js')).toBe(true);
    expect(globToRegExp('**/*.js').test('c.js')).toBe(true);
    expect(globToRegExp('a?c').test('abc')).toBe(true);
    expect(globToRegExp('*.js').test('a/b.js')).toBe(false);
    expect(isSensitiveName('.env')).toBe(true);
    expect(isSensitiveName('.env.local')).toBe(true);
    expect(isSensitiveName('.env.example')).toBe(false);
    expect(isSensitiveName('server.pem')).toBe(true);
    expect(isSensitiveName('index.js')).toBe(false);
  });
});

describe('grep', () => {
  const files = { 'a.js': 'const foo = 1;\nfoo(bar);\n', 'b.js': 'Foo\nnothing\n', 'sub/c.txt': 'foo again\n' };
  it('finds literal matches with line numbers', async () => {
    const p = mkProject(files);
    const r = await one(mk(p), 'grep', { pattern: 'foo(' });
    expect(r.value.matches).toEqual([{ path: 'a.js', line: 2, text: 'foo(bar);' }]);
  });
  it('supports flags, globs and regex', async () => {
    const p = mkProject(files);
    const b = mk(p);
    expect((await one(b, 'grep', { pattern: 'foo', flags: 'i', glob: '*.js' })).value.matches.map((m) => m.path)).toEqual(['a.js', 'a.js', 'b.js']);
    expect((await one(b, 'grep', { pattern: '^foo\\(', regex: true })).value.matches).toHaveLength(1);
    expect((await one(b, 'grep', { pattern: 'foo', path: 'sub' })).value.matches.map((m) => m.path)).toEqual(['sub/c.txt']);
  });
  it('caps matches with maxMatches', async () => {
    const p = mkProject(files);
    const r = await one(mk(p), 'grep', { pattern: 'foo', maxMatches: 1 });
    expect(r.value.matches).toHaveLength(1);
    expect(r.value.truncated).toBe(true);
  });
  it('rejects catastrophic and invalid regexes and bad flags', async () => {
    const p = mkProject(files);
    const b = mk(p);
    for (const pattern of ['(a+)+$', '(x*)*y', '(a|a)*b+', '(.)\\1', 'a'.repeat(300)]) {
      expect((await one(b, 'grep', { pattern, regex: true })).error.category, pattern).toBe('invalid-args');
    }
    expect((await one(b, 'grep', { pattern: '[', regex: true })).error.category).toBe('invalid-args');
    expect((await one(b, 'grep', { pattern: 'x', flags: 'g' })).error.category).toBe('invalid-args');
    expect(regexGuard('foo.*bar')).toBeNull();
  });
  it('skips node_modules', async () => {
    const p = mkProject({ 'node_modules/x/i.js': 'needle', 'src/i.js': 'needle' });
    expect((await one(mk(p), 'grep', { pattern: 'needle' })).value.matches.map((m) => m.path)).toEqual(['src/i.js']);
  });
});

describe('writeFile (idempotent-write)', () => {
  const W = { writes: true };
  it('creates a new file atomically and leaves no temp file', async () => {
    const p = mkProject({ 'd/keep.txt': 'k' });
    const r = await one(mk(p, W), 'writeFile', { path: 'd/new.txt', content: 'hello' });
    expect(r.value).toMatchObject({ status: 'written', sha256: sha('hello'), bytes: 5 });
    expect(fs.readFileSync(path.join(p.root, 'd/new.txt'), 'utf8')).toBe('hello');
    expect(fs.readdirSync(path.join(p.root, 'd')).sort()).toEqual(['keep.txt', 'new.txt']);
  });
  it('reports already-applied without writing when the content already matches', async () => {
    const p = mkProject({ 'f.txt': 'same' });
    const before = fs.statSync(path.join(p.root, 'f.txt')).mtimeMs;
    const r = await one(mk(p, W), 'writeFile', { path: 'f.txt', content: 'same' });
    expect(r.value.status).toBe('already-applied');
    expect(fs.statSync(path.join(p.root, 'f.txt')).mtimeMs).toBe(before);
  });
  it('overwrites only when expectSha256 matches the current content', async () => {
    const p = mkProject({ 'f.txt': 'old' });
    const b = mk(p, W);
    const stale = await one(b, 'writeFile', { path: 'f.txt', content: 'new', expectSha256: sha('other') });
    expect(stale.error.message).toMatch(/precondition/);
    expect(fs.readFileSync(path.join(p.root, 'f.txt'), 'utf8')).toBe('old');
    expect((await one(b, 'writeFile', { path: 'f.txt', content: 'new' })).error.message).toMatch(/expectSha256/);
    expect((await one(b, 'writeFile', { path: 'f.txt', content: 'new', expectSha256: sha('old') })).value.status).toBe('written');
    expect(fs.readFileSync(path.join(p.root, 'f.txt'), 'utf8')).toBe('new');
    // replaying the same write is now a no-op
    expect((await one(b, 'writeFile', { path: 'f.txt', content: 'new', expectSha256: sha('old') })).value.status).toBe('already-applied');
  });
  it('refuses a missing parent directory and an expectSha256 for a file that does not exist', async () => {
    const p = mkProject();
    const b = mk(p, W);
    expect((await one(b, 'writeFile', { path: 'no/dir/f.txt', content: 'x' })).ok).toBe(false);
    expect((await one(b, 'writeFile', { path: 'f.txt', content: 'x', expectSha256: sha('y') })).error.message).toMatch(/does not exist/);
  });
  it('journals intent (DISPATCHED) before the write and the outcome after', async () => {
    const p = mkProject();
    const seen = [];
    const journal = { record: (id, f) => seen.push([f.state, fs.existsSync(path.join(p.root, 'j.txt'))]), close() {} };
    await one(mk(p, W, { journal }), 'writeFile', { path: 'j.txt', content: 'x' });
    expect(seen).toEqual([['AUTHORIZED', false], ['DISPATCHED', false], ['SUCCEEDED', true]]);
  });
  it('is blocked for protected targets and outside the project', async () => {
    const p = mkProject({ '.git/config': 'x' });
    const b = mk(p, W);
    expect((await one(b, 'writeFile', { path: '.env', content: 'A=1' })).error.category).toBe('permission-denied');
    expect((await one(b, 'writeFile', { path: '.git/config', content: 'y', expectSha256: sha('x') })).error.category).toBe('permission-denied');
    expect((await one(b, 'writeFile', { path: '../escape.txt', content: 'y' })).error.category).toBe('permission-denied');
  });
  it('rejects overlapping write targets in one batch and serializes the rest', async () => {
    const p = mkProject();
    const b = mk(p, W);
    const out = await b.dispatch([call('writeFile', { path: 'w.txt', content: 'one' }), call('writeFile', { path: './w.txt', content: 'two' }), call('writeFile', { path: 'x.txt', content: 'three' })]);
    expect(out.map((r) => r.ok)).toEqual([true, false, true]);
    expect(out[1].error.message).toMatch(/overlapping/);
    expect(fs.readFileSync(path.join(p.root, 'w.txt'), 'utf8')).toBe('one');
  });
  it('is unknown when writes are disabled', async () => {
    const p = mkProject();
    expect((await one(mk(p), 'writeFile', { path: 'a', content: 'b' })).error.category).toBe('unknown-tool');
  });
});

describe('batches and budgets', () => {
  it('returns results in request order for parallel reads', async () => {
    const p = mkProject(Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`f${i}.txt`, `content-${i}`])));
    const calls = Array.from({ length: 10 }, (_, i) => call('read', { path: `f${9 - i}.txt` }));
    const out = await mk(p).dispatch(calls);
    expect(out.map((r) => r.id)).toEqual(calls.map((c) => c.id));
    expect(out.map((r) => r.value.text)).toEqual(calls.map((_, i) => `content-${9 - i}`));
  });
  it('enforces the cumulative intermediate byte cap with output-too-large', async () => {
    const p = mkProject({ 'a.txt': 'x'.repeat(4000) });
    const b = mk(p, {}, { budgets: { maxIntermediateBytes: 6000, maxToolResultBytes: 1024 * 1024 } });
    const first = await one(b, 'read', { path: 'a.txt' });
    expect(first.ok).toBe(true);
    const later = await one(b, 'read', { path: 'a.txt' });
    expect(later.ok).toBe(true);
    expect(later.value.truncated).toBe(true); // clamped to what is left of the budget instead of loading the whole file
    const last = await one(b, 'read', { path: 'a.txt' });
    expect(last.ok).toBe(false);
    expect(last.error.category).toBe('output-too-large');
    expect(b.stats().intermediateBytes).toBeLessThanOrEqual(6000);
  });
  it('enforces maxToolCalls and maxBatch', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    const b = mk(p, {}, { budgets: { maxToolCalls: 2, maxBatch: 3 } });
    const out = await b.dispatch([call('stat', { path: 'a.txt' }), call('stat', { path: 'a.txt' }), call('stat', { path: 'a.txt' })]);
    expect(out.map((r) => r.ok)).toEqual([true, true, false]);
    expect(out[2].error.category).toBe('tool-call-limit');
    expect((await b.dispatch(Array.from({ length: 4 }, () => call('stat', { path: 'a.txt' }))))[0].error.category).toBe('tool-call-limit');
  });
});
