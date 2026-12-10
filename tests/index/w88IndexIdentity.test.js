// W8-8: index snapshot identity, incremental attribution, installed entry points and managed Skill wiring (V5-18).
// Temp project roots only; no network.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../..');
const TP = path.join(ROOT, 'template_project');
const IDX = path.join(TP, '.claude/ukit/index');
const core = await import(path.join(IDX, 'lib/index-core.mjs'));

let base; let n = 0;
beforeAll(() => { base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w88i-'))); });
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));
const mk = (files) => {
  const d = path.join(base, `p${n++}`); fs.mkdirSync(d, { recursive: true });
  for (const [f, c] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), c); }
  return d;
};
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const art = (d, name) => JSON.parse(fs.readFileSync(path.join(d, '.cache/index', name), 'utf8'));
const run = (script, args, cwd) => {
  const r = spawnSync(process.execPath, [path.join(IDX, script), ...args], { cwd, encoding: 'utf8', timeout: 60000, env: { ...process.env, UKIT_MEMORY_TOPICS: '0' } });
  return { code: r.status, out: r.stdout, err: r.stderr };
};
const SRC = { 'src/a.js': 'export function alpha() { return 1; }\n', 'src/b.js': 'import { alpha } from "./a.js";\nexport const beta = () => alpha();\n' };

describe('V5-18 worktree and snapshot identity', () => {
  // V5-18 #61
  it('each indexed file is identified by its root-relative path and the sha256 of its current bytes, and a dirty edit moves the fingerprint', async () => {
    const d = mk(SRC);
    await core.buildCodeIndex({ rootDir: d });
    const items = art(d, 'files.json').items;
    expect(items.map((i) => i.filePath)).toEqual(['src/a.js', 'src/b.js']);
    for (const i of items) expect(i.sha256).toBe(sha(fs.readFileSync(path.join(d, i.filePath))));
    const before = art(d, 'meta.json').sourceFingerprint;
    fs.writeFileSync(path.join(d, 'src/a.js'), 'export function alpha() { return 2; }\n');
    const snap = (await core.inspectIndexStaleness({ rootDir: d })).snapshot;
    const after = core.createSourceFingerprint(d, snap.files);
    expect(core.areSourceFingerprintsEqual(before, after)).toBe(false);
    expect(after.fileCount).toBe(before.fileCount);
  });

  // V5-18 #73
  it('the staleness reader writes nothing and only the builder owns the artifacts under the root index dir', async () => {
    const d = mk(SRC);
    await core.buildCodeIndex({ rootDir: d });
    const dir = core.getIndexDir(d);
    expect(dir).toBe(path.join(d, '.cache', 'index'));
    const snapshotOf = () => Object.fromEntries(fs.readdirSync(dir).sort().map((f) => [f, sha(fs.readFileSync(path.join(dir, f)))]));
    const s1 = snapshotOf();
    fs.writeFileSync(path.join(d, 'src/a.js'), 'export function alpha() { return 3; }\n');
    expect((await core.inspectIndexStaleness({ rootDir: d })).stale).toBe(true);
    expect(snapshotOf()).toEqual(s1);
    await core.buildCodeIndex({ rootDir: d });
    expect(snapshotOf()['files.json']).not.toBe(s1['files.json']);
    expect(fs.readdirSync(d).sort()).toEqual(['.cache', 'src']);
  });

  // V5-18 #80
  it('the installed refresh CLI writes the current schema and the same fingerprint the library computes, then reports fresh', async () => {
    const d = mk(SRC);
    const r = run('refresh-index.mjs', ['--root', d], base);
    expect(r.code).toBe(0);
    expect(r.out).toContain('[ukit:index:refresh] completed');
    const meta = art(d, 'meta.json');
    expect(meta.schemaVersion).toBe(core.INDEX_SCHEMA_VERSION);
    const snap = (await core.inspectIndexStaleness({ rootDir: d })).snapshot;
    expect(meta.sourceFingerprint).toEqual(core.createSourceFingerprint(d, snap.files));
    expect(run('refresh-index.mjs', ['--root', d], base).out).toContain('[ukit:index:refresh] skipped (cache fresh)');
  });
});

describe('V5-18 incremental index changes stay attributable', () => {
  // V5-18 #90
  it('a changed-file refresh names its hint and parses only that file; a deleted hint is reported as removed', async () => {
    const d = mk(SRC);
    await core.buildCodeIndex({ rootDir: d });
    fs.writeFileSync(path.join(d, 'src/a.js'), 'export function alpha() { return 2; }\nexport function gamma() {}\n');
    const s = await core.buildCodeIndex({ rootDir: d, changedFiles: ['src/a.js'] });
    expect(s).toMatchObject({ mode: 'incremental', parsedFiles: ['src/a.js'], removedFiles: [] });
    expect(art(d, 'symbols.json').items.map((x) => x.name)).toContain('gamma');
    fs.rmSync(path.join(d, 'src/b.js'));
    const del = await core.buildCodeIndex({ rootDir: d, changedFiles: ['src/b.js'] });
    expect(del).toMatchObject({ mode: 'incremental', removedFiles: ['src/b.js'] });
    expect(art(d, 'files.json').items.map((i) => i.filePath)).toEqual(['src/a.js']);
    const cli = run('refresh-index.mjs', ['--root', d, '--changed', 'src/a.js'], base);
    expect(cli.out).toContain('mode: incremental');
    expect(cli.out).toContain('changed-files-hint: src/a.js');
  });

  // V5-18 #219
  it('a full rebuild reuses unchanged file records and reparses only the file whose bytes changed', async () => {
    const d = mk(SRC);
    await core.buildCodeIndex({ rootDir: d });
    const bRecord = art(d, 'files.json').items.find((i) => i.filePath === 'src/b.js');
    fs.writeFileSync(path.join(d, 'src/a.js'), 'export function alpha() { return 9; }\n');
    const s = await core.buildCodeIndex({ rootDir: d });
    expect(s).toMatchObject({ mode: 'full', parsedCodeFileCount: 1, reusedCodeFileCount: 1 });
    expect(art(d, 'files.json').items.find((i) => i.filePath === 'src/b.js')).toEqual(bRecord);
  });

  // V5-18 #208
  it('artifacts written under an older schema are not merged: the incremental request falls back to a full rebuild with the reason', async () => {
    const d = mk(SRC);
    await core.buildCodeIndex({ rootDir: d });
    for (const f of ['meta.json', 'files.json']) {
      const p = path.join(d, '.cache/index', f);
      fs.writeFileSync(p, JSON.stringify({ ...JSON.parse(fs.readFileSync(p, 'utf8')), schemaVersion: core.INDEX_SCHEMA_VERSION - 1 }));
    }
    const s = await core.buildCodeIndex({ rootDir: d, changedFiles: ['src/a.js'] });
    expect(s).toMatchObject({ mode: 'full', incrementalFallbackReason: 'previous-artifacts-unusable', reusedCodeFileCount: 0, parsedCodeFileCount: 2 });
    expect(art(d, 'files.json').schemaVersion).toBe(core.INDEX_SCHEMA_VERSION);
  });

  // V5-18 #240
  it('an unsafe changed-file hint never merges and falls back to full discovery with an exact reason', async () => {
    const d = mk(SRC);
    await core.buildCodeIndex({ rootDir: d });
    for (const hint of [['../outside.js'], [path.join(d, 'src/a.js')], ['bad\0name.js']]) {
      expect(await core.buildCodeIndex({ rootDir: d, changedFiles: hint })).toMatchObject({ mode: 'full', incrementalFallbackReason: 'unsafe-changed-file-hints' });
    }
    expect(art(d, 'files.json').items.map((i) => i.filePath)).toEqual(['src/a.js', 'src/b.js']);
  });
});

describe('V5-18 discovery and production callers through the installed entry', () => {
  // V5-18 #49 #53
  it('the installed query CLI builds a missing index and ranks the defining file first with the symbol evidence that produced it', () => {
    const d = mk(SRC);
    const r = run('query-index.mjs', ['alpha', '--root', d], base);
    expect(r.code).toBe(0);
    expect(fs.existsSync(path.join(d, '.cache/index/symbols.json'))).toBe(true);
    const lines = r.out.split('\n');
    const first = lines.findIndex((l) => /^1\. /.test(l));
    expect(lines[first]).toMatch(/^1\. src\/a\.js \(score=\d+\)$/);
    expect(lines[first + 1]).toContain('symbol_exact:alpha');
    expect(r.out).toMatch(/2\. src\/b\.js[^\n]*\n\s+reasons: imports_match:src\/a\.js/);
  });

  // V5-18 #54
  it('a second process continues from the persisted index without rebuilding and answers from the same artifacts', () => {
    const d = mk(SRC);
    expect(run('refresh-index.mjs', ['--root', d], base).code).toBe(0);
    const metaBefore = fs.readFileSync(path.join(d, '.cache/index/meta.json'), 'utf8');
    const q = run('query-index.mjs', ['beta', '--root', d], base);
    expect(q.out).toMatch(/1\. src\/b\.js/);
    expect(fs.readFileSync(path.join(d, '.cache/index/meta.json'), 'utf8')).toBe(metaBefore);
  });

  // V5-18 #204
  it('symbol extraction keeps each language own declaration forms', () => {
    expect(core.extractSymbols('m.py', 'def py_func(x):\n    return x\nclass PyK:\n    pass\n').map((s) => [s.name, s.type, s.line])).toEqual([['py_func', 'function', 1], ['PyK', 'class', 3]]);
    expect(core.extractSymbols('g.go', 'package main\nfunc GoFn() {}\n').map((s) => [s.name, s.type])).toEqual([['GoFn', 'function']]);
    const ts = core.extractSymbols('x.ts', 'export interface Foo {}\nexport type Bar = 1;\nexport class Baz {}\n');
    expect(Object.fromEntries(ts.map((s) => [s.name, s.type]))).toEqual({ Foo: 'type', Bar: 'type', Baz: 'class' });
  });
});

describe('V5-18 installed command and managed Skills reach canonical tooling', () => {
  // V5-18 #202
  it('every runtime helper a managed Skill tells the agent to run ships in the installed template', () => {
    const skillsDir = path.join(TP, '.claude/skills');
    const refs = new Set();
    const walk = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name.endsWith('.md')) for (const m of fs.readFileSync(p, 'utf8').matchAll(/node (\.claude\/ukit\/(?:index|runtime)\/[A-Za-z0-9_./-]+\.mjs)/g)) refs.add(m[1]);
      }
    };
    walk(skillsDir);
    expect(refs.size).toBeGreaterThanOrEqual(5);
    expect([...refs].filter((r) => !fs.existsSync(path.join(TP, r)))).toEqual([]);
    expect(refs).toContain('.claude/ukit/index/source-snapshot.mjs');
    expect(refs).toContain('.claude/ukit/index/refresh-index.mjs');
  });
});
