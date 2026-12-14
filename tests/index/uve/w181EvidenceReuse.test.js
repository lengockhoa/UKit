// @test-size medium
// Batch 9 (UVE evidence reuse): fingerprint inputs and reuse conditions via real buildPlan/recordEvidence. 11 cases, temp fs only.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { buildPlan, recordEvidence, evidenceDir, buildGraph, createHasher, sharedInputs, evidenceKey, ENV_ALLOWLIST } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { makeProject, universeOf, BASIC, nativeProvesAll } from '../../helpers/uveFixture.mjs';

const projects = [];
afterEach(() => { while (projects.length) projects.pop().cleanup(); });
const mk = () => { const p = makeProject(BASIC); projects.push(p); return p; };
const plan = (p, changed, extra = {}) => buildPlan({ root: p.root, universe: universeOf(p.root), changed, index: p.index(), lastEnv: null, impact: nativeProvesAll(universeOf(p.root)), ...extra });
const ok = { count: 2, passed: 2, failed: 0, batchComplete: true, batchExit: 0, durationMs: 4 };
const record = (p, pl, files, runId = 'run-1', over = {}) => recordEvidence(p.root, pl, { runId, fileResults: Object.fromEntries(files.map((f) => [f, { ...ok, ...over }])) }, files, { index: p.index() });
const keyOf = (p, runner, f = 'tests/b.test.js') => { const h = createHasher(p.root); return evidenceKey(f, buildGraph(p.root, p.index()), h, sharedInputs(p.root, h, runner)); };

describe('verified reuse (w181)', () => {
  it('a recorded pass is reused as cached, with the matching key and run id explained; unchanged tests are not re-run', () => {
    const p = mk(); p.write('src/leaf.js', 'export const leaf = 2;\n');
    const pl1 = plan(p, ['src/leaf.js']);
    expect(pl1.files['tests/b.test.js'].status).toBe('required');
    expect(record(p, pl1, ['tests/a.test.js', 'tests/b.test.js']).written).toBe(2);
    const pl2 = plan(p, ['src/leaf.js']);
    const e = pl2.files['tests/b.test.js'];
    expect(e.status).toBe('cached');
    expect(e.key).toMatch(/^[0-9a-f]{64}$/);
    expect(e.reasons[0]).toContain(e.key.slice(0, 12)); expect(e.reasons[0]).toContain('run run-1');
    expect(fs.existsSync(path.join(evidenceDir(p.root), `${e.key}.json`))).toBe(true); // content-addressed by key
    const sel = (x) => x;
    expect(sel(pl2.counts)).toMatchObject({ cached: 2, required: 0 });
  });
  it('a cache miss names its cause: no evidence means plain required with the dependency chain', () => {
    const p = mk(); p.write('src/leaf.js', 'export const leaf = 2;\n');
    const log = []; const pl = plan(p, ['src/leaf.js'], { evidenceLog: log });
    expect(pl.files['tests/a.test.js'].reasons.join(' ')).toContain('src/leaf.js');
    expect(pl.files['tests/a.test.js'].status).toBe('required');
  });
  it('a matching name is not enough: evidence for another content is not reused after the source changes again', () => {
    const p = mk(); p.write('src/leaf.js', 'export const leaf = 2;\n');
    record(p, plan(p, ['src/leaf.js']), ['tests/a.test.js']);
    p.write('src/leaf.js', 'export const leaf = 3;\n');
    expect(plan(p, ['src/leaf.js']).files['tests/a.test.js'].status).toBe('required');
  });
  it('modifying the test itself invalidates its evidence', () => {
    const p = mk(); p.write('src/leaf.js', 'export const leaf = 2;\n');
    record(p, plan(p, ['src/leaf.js']), ['tests/a.test.js']);
    p.write('tests/a.test.js', "import { leaf } from '../src/leaf.js';\n// edited\n");
    const pl = plan(p, ['src/leaf.js']);
    expect(pl.files['tests/a.test.js'].status).toBe('required');
  });
  it('failed, partial, empty or incomplete results never become evidence', () => {
    const p = mk(); p.write('src/leaf.js', 'export const leaf = 2;\n');
    const pl = plan(p, ['src/leaf.js']);
    for (const over of [{ failed: 1 }, { count: 0 }, { passed: 0 }, { batchComplete: false }, { batchExit: 1 }, { collectionError: true }]) {
      expect(record(p, pl, ['tests/a.test.js'], 'r', over).written).toBe(0);
    }
    expect(fs.existsSync(evidenceDir(p.root)) ? fs.readdirSync(evidenceDir(p.root)).filter((n) => n.endsWith('.json')) : []).toEqual([]);
  });
  it('a corrupted or tampered evidence object is rejected, logged, and the test is required again', () => {
    const p = mk(); p.write('src/leaf.js', 'export const leaf = 2;\n');
    record(p, plan(p, ['src/leaf.js']), ['tests/a.test.js']);
    const f = path.join(evidenceDir(p.root), fs.readdirSync(evidenceDir(p.root)).find((n) => n.endsWith('.json')));
    const rec = JSON.parse(fs.readFileSync(f, 'utf8')); rec.durationMs = 999999; fs.writeFileSync(f, JSON.stringify(rec));
    const log = []; const pl = plan(p, ['src/leaf.js'], { evidenceLog: log });
    expect(pl.files['tests/a.test.js'].status).toBe('required');
    expect(log.map((l) => l.reason)).toContain('integrity-mismatch');
    fs.writeFileSync(f, '{not json');
    const log2 = []; plan(p, ['src/leaf.js'], { evidenceLog: log2 });
    expect(log2.map((l) => l.reason)).toContain('unparseable');
  });
  it('a record without a UVE receipt is not accepted as a pass even when key and integrity match', () => {
    const p = mk(); p.write('src/leaf.js', 'export const leaf = 2;\n');
    record(p, plan(p, ['src/leaf.js']), ['tests/a.test.js']);
    const f = path.join(evidenceDir(p.root), fs.readdirSync(evidenceDir(p.root)).find((n) => n.endsWith('.json')));
    fs.rmSync(f);
    expect(plan(p, ['src/leaf.js']).files['tests/a.test.js'].status).toBe('required');
  });
  it('a test linked only through a non-import seed (text reference) is never cached', () => {
    const p = makeProject({ ...BASIC, 'tests/txt.test.js': "// reads leaf.js via fs\nimport fs from 'node:fs';\nfs.readFileSync('src/leaf.js');\n" }); projects.push(p);
    p.write('src/leaf.js', 'export const leaf = 2;\n');
    const pl = plan(p, ['src/leaf.js']);
    expect(pl.files['tests/txt.test.js'].status).toBe('required');
    record(p, pl, ['tests/txt.test.js']);
    expect(plan(p, ['src/leaf.js']).files['tests/txt.test.js'].status).toBe('required');
  });
});

describe('fingerprint inputs (w181)', () => {
  it('key covers test, transitive production source, fixtures, lockfile, package metadata and runner config', () => {
    const p = mk(); const seen = new Set([keyOf(p)]);
    for (const [file, text] of [['src/mid.js', 'export const mid = 5;\n'], ['tests/fixtures/f.json', '{}'], ['tests/helpers/h.js', 'export {};\n'], ['yarn.lock', 'lock-a'], ['package.json', '{"name":"x"}'], ['vitest.config.js', 'export default {};']]) {
      p.write(file, text); const k = keyOf(p); expect(seen.has(k)).toBe(false); seen.add(k);
    }
    expect(seen.size).toBe(7);
  });
  it('runner/adapter identity, schema and platform environment are part of the key', () => {
    const p = mk();
    expect(keyOf(p, { name: 'vitest', version: '1' })).not.toBe(keyOf(p, { name: 'vitest', version: '2' }));
    expect(keyOf(p, { name: 'vitest', version: '1' })).not.toBe(keyOf(p, { name: 'jest', version: '1' }));
    const h = createHasher(p.root); const s = sharedInputs(p.root, h, {});
    expect(s).toMatchObject({ schema: 1 });
    expect(s.env).toMatchObject({ platform: process.platform, arch: process.arch });
    expect(s.env.modules).toBe(process.versions.modules);
    const g = buildGraph(p.root, p.index());
    const other = evidenceKey('tests/b.test.js', g, h, { ...s, env: { ...s.env, platform: s.env.platform === 'win32' ? 'linux' : 'win32' } });
    expect(other).not.toBe(evidenceKey('tests/b.test.js', g, h, s));
  });
  it('presence of allowlisted environment variables changes the key; unrelated ones do not', () => {
    const p = mk(); const saved = process.env.TZ; const noise = process.env.W181_NOISE;
    try {
      expect(ENV_ALLOWLIST).toContain('TZ');
      delete process.env.TZ; const a = keyOf(p);
      process.env.TZ = 'Asia/Tokyo'; const b = keyOf(p);
      expect(b).not.toBe(a); // presence of an allowlisted name is fingerprinted (values are not)
      process.env.W181_NOISE = '1'; expect(keyOf(p)).toBe(b);
    } finally {
      if (saved === undefined) delete process.env.TZ; else process.env.TZ = saved;
      if (noise === undefined) delete process.env.W181_NOISE; else process.env.W181_NOISE = noise;
    }
  });
});
