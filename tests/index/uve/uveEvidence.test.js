import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { buildPlan as buildPlanRaw, buildGraph, createHasher, sharedInputs, evidenceKey, writeEvidence, readEvidence, evidenceDir, projectId, pruneEvidence, integrityOf, recordEvidence, UVE_SCHEMA, ENV_ALLOWLIST } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { makeProject, universeOf, BASIC, withNative } from '../../helpers/uveFixture.mjs';
const buildPlan = withNative(buildPlanRaw);

const projects = [];
const mk = (files = BASIC) => { const p = makeProject(files); projects.push(p); return p; };
afterEach(() => { while (projects.length) projects.pop().cleanup(); });
const keyOf = (p, f = 'tests/b.test.js') => {
  const idx = p.index(); const h = createHasher(p.root);
  return evidenceKey(f, buildGraph(p.root, idx), h, sharedInputs(p.root, h, { name: 'vitest', version: '1' }));
};
const rec = (p, key, over = {}) => ({ schema: UVE_SCHEMA, key, testFile: 'tests/b.test.js', result: 'pass', durationMs: 3, candidate: 'c', createdAt: new Date().toISOString(),
  receipt: { runId: 'run-1', exitCode: 0, resultCount: 2, projectId: projectId(p.root), partial: false }, ...over });

describe('evidence key identity', () => {
  it('stable, and changes with test content, transitive import content, lockfile, config, fixtures', () => {
    const p = mk(); const k0 = keyOf(p); expect(k0).toMatch(/^[0-9a-f]{64}$/); expect(keyOf(p)).toBe(k0);
    p.write('src/leaf.js', 'export const leaf = 99;\n'); const k1 = keyOf(p); expect(k1).not.toBe(k0);
    p.write('tests/b.test.js', '// edited\n' + fs.readFileSync(path.join(p.root, 'tests/b.test.js'), 'utf8')); expect(keyOf(p)).not.toBe(k1);
    const k2 = keyOf(p);
    p.write('yarn.lock', 'a'); const k3 = keyOf(p); expect(k3).not.toBe(k2);
    p.write('vitest.config.js', 'x'); const k4 = keyOf(p); expect(k4).not.toBe(k3);
    p.write('tests/fixtures/f.json', '{}'); expect(keyOf(p)).not.toBe(k4);
  });
  it('unrelated file change does not change the key', () => {
    const p = mk(); const k = keyOf(p); p.write('src/other.js', 'export const other = 7;\n'); expect(keyOf(p)).toBe(k);
  });
  it('only allow-listed env vars enter the key (their values as hashes); others never do', () => {
    const p = mk(); const k = keyOf(p);
    process.env.UVE_SECRET_TEST = 'hunter2'; const k2 = keyOf(p); delete process.env.UVE_SECRET_TEST;
    expect(k2).toBe(k);
    const had = process.env.TZ; process.env.TZ = 'UTC'; const a = keyOf(p); process.env.TZ = 'Asia/Tokyo'; const b = keyOf(p);
    if (had === undefined) delete process.env.TZ; else process.env.TZ = had;
    expect(a).not.toBe(b); // allow-listed VALUE is hashed into the key (b23)
    expect(ENV_ALLOWLIST).toContain('TZ');
  });
  it('unresolvable import => no key (never cached)', () => {
    const p = mk({ ...BASIC, 'tests/u.test.js': "import '../src/missing.js';\n" });
    expect(keyOf(p, 'tests/u.test.js')).toBeNull();
  });
});

describe('evidence store: authority + integrity', () => {
  it('valid UVE-written record is reusable and the file name is the key', () => {
    const p = mk(); const key = keyOf(p); writeEvidence(p.root, rec(p, key));
    expect(fs.existsSync(path.join(evidenceDir(p.root), `${key}.json`))).toBe(true);
    expect(readEvidence(p.root, key).ok).toBe(true);
  });
  it('write is atomic: no tmp files remain', () => {
    const p = mk(); writeEvidence(p.root, rec(p, keyOf(p)));
    expect(fs.readdirSync(evidenceDir(p.root)).some((n) => n.endsWith('.tmp'))).toBe(false);
  });
  const bad = (name, mutate, reason) => it(`rejects ${name}`, () => {
    const p = mk(); const key = keyOf(p); const f = writeEvidence(p.root, rec(p, key));
    const file = path.join(evidenceDir(p.root), `${key}.json`);
    fs.writeFileSync(file, JSON.stringify(mutate(f, p)));
    const log = []; const r = readEvidence(p.root, key, { log });
    expect(r.ok).toBe(false); expect(r.reason).toBe(reason); expect(log.length).toBe(1);
  });
  bad('tampered body (forged pass)', (f) => ({ ...f, durationMs: 1 }), 'integrity-mismatch');
  bad('planted record with a recomputed hash but no receipt', (f) => { const r = { ...f }; delete r.receipt; r.integrity = integrityOf(r); return r; }, 'receipt-missing-or-partial');
  bad('record from another project', (f) => { const r = { ...f, receipt: { ...f.receipt, projectId: 'deadbeef' } }; r.integrity = integrityOf(r); return r; }, 'other-project');
  bad('partial receipt', (f) => { const r = { ...f, receipt: { ...f.receipt, partial: true } }; r.integrity = integrityOf(r); return r; }, 'receipt-missing-or-partial');
  bad('zero results receipt', (f) => { const r = { ...f, receipt: { ...f.receipt, resultCount: 0 } }; r.integrity = integrityOf(r); return r; }, 'receipt-missing-or-partial');
  bad('non-zero exit receipt', (f) => { const r = { ...f, receipt: { ...f.receipt, exitCode: 1 } }; r.integrity = integrityOf(r); return r; }, 'receipt-missing-or-partial');
  bad('schema mismatch', (f) => { const r = { ...f, schema: 99 }; r.integrity = integrityOf(r); return r; }, 'schema-mismatch');
  bad('non-pass result', (f) => { const r = { ...f, result: 'fail' }; r.integrity = integrityOf(r); return r; }, 'not-pass');
  bad('record whose key does not match its file', (f) => { const r = { ...f, key: 'x'.repeat(64) }; r.integrity = integrityOf(r); return r; }, 'key-mismatch');
  it('rejects unparseable and treats absent as absent', () => {
    const p = mk(); const key = keyOf(p); fs.mkdirSync(evidenceDir(p.root), { recursive: true });
    fs.writeFileSync(path.join(evidenceDir(p.root), `${key}.json`), '{not json');
    expect(readEvidence(p.root, key).reason).toBe('unparseable');
    expect(readEvidence(p.root, 'f'.repeat(64)).reason).toBe('absent');
  });
  it('record holds no env values or secrets', () => {
    const p = mk(); process.env.UVE_SECRET_TEST = 'hunter2-secret'; const f = writeEvidence(p.root, rec(p, keyOf(p))); delete process.env.UVE_SECRET_TEST;
    expect(JSON.stringify(f)).not.toContain('hunter2');
  });
  it('input change (fixture) makes the old record unreachable by key', () => {
    const p = mk(); const key = keyOf(p); writeEvidence(p.root, rec(p, key));
    p.write('tests/fixtures/new.json', '{}');
    expect(readEvidence(p.root, keyOf(p)).ok).toBe(false);
  });
  it('LRU prune keeps the newest entries', () => {
    const p = mk(); fs.mkdirSync(evidenceDir(p.root), { recursive: true });
    for (let i = 0; i < 6; i += 1) { const f = path.join(evidenceDir(p.root), `${String(i).repeat(64)}.json`); fs.writeFileSync(f, '{}'); fs.utimesSync(f, new Date(1000 + i * 1000), new Date(1000 + i * 1000)); }
    expect(pruneEvidence(p.root, 4)).toBe(2);
    expect(fs.readdirSync(evidenceDir(p.root)).sort()[0]).toBe(`${'2'.repeat(64)}.json`);
  });
});

describe('cached status in the plan', () => {
  it('a changed-closure test with valid evidence is cached; a forged one stays required', () => {
    const p = mk(); const idx = p.index(); p.write('src/other.js', 'export const other = 2;\n');
    const idx2 = { ...idx, files: p.index().files };
    const h = createHasher(p.root); const g = buildGraph(p.root, idx2);
    const key = evidenceKey('tests/c.test.js', g, h, sharedInputs(p.root, h, {}));
    writeEvidence(p.root, rec(p, key, { testFile: 'tests/c.test.js' }));
    let pl = buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['src/other.js'], index: idx2, lastEnv: null });
    expect(pl.files['tests/c.test.js'].status).toBe('cached');
    expect(pl.counts.cached + pl.counts.required + pl.counts.unaffected).toBe(4);
    const file = path.join(evidenceDir(p.root), `${key}.json`); const j = JSON.parse(fs.readFileSync(file, 'utf8')); j.durationMs = 0; fs.writeFileSync(file, JSON.stringify(j));
    pl = buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['src/other.js'], index: idx2, lastEnv: null });
    expect(pl.files['tests/c.test.js'].status).toBe('required');
  });
  it('recordEvidence writes only passing files with a full receipt', () => {
    const p = mk(); const summary = { runId: 'r1', fileResults: { 'tests/a.test.js': { count: 2, passed: 2, failed: 0, batchComplete: true, batchExit: 0 }, 'tests/b.test.js': { count: 0, batchExit: 0 } } };
    const r = recordEvidence(p.root, { candidate: 'c' }, summary, ['tests/a.test.js', 'tests/b.test.js'], { index: p.index() });
    expect(r.written).toBe(1);
    expect(fs.readdirSync(evidenceDir(p.root)).length).toBe(1);
  });
});
