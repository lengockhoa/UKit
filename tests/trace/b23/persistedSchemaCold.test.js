// @test-size small
// UVE-P2 L436 (section 20): schema versioning of EVERY persisted store UVE reads. For each store a record carrying an
// unknown schema is discarded as cold (never used as warm/valid state), while the same record with the current schema is
// accepted (control). Real product readers on temp projects. 9 cases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import * as uve from '../../../template_project/.claude/ukit/index/uve.mjs';
import { readHistory, updateHistory, HISTORY_SCHEMA } from '../../../template_project/.claude/ukit/index/test-batches.mjs';
import { workerMbFromHistory } from '../../../template_project/.claude/ukit/index/uve-resources.mjs';
import { computeImpact } from '../../../template_project/.claude/ukit/index/lib/impact.mjs';
import { makeProject, universeOf, BASIC, nativeProvesAll } from '../../helpers/uveFixture.mjs';

const projects = [];
const dirs = [];
afterEach(() => { while (projects.length) projects.pop().cleanup(); while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });
const mk = () => { const p = makeProject(BASIC); projects.push(p); return p; };
const tmp = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'b23-schema-'))); dirs.push(d); return d; };
const ok = { count: 1, passed: 1, failed: 0, batchComplete: true, batchExit: 0, durationMs: 2 };
const plan = (p, extra = {}) => uve.buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['src/leaf.js'], index: p.index(), impact: nativeProvesAll(universeOf(p.root)), ...extra });

describe('UVE-P2 L436 schema versioning of persisted stores', () => {
  it('schema versioning: evidence with an unknown schema is rejected as schema-mismatch and its test is not cached', () => {
    const p = mk(); p.write('src/leaf.js', 'export const leaf = 2;\n');
    uve.recordEvidence(p.root, plan(p, { lastEnv: null }), { runId: 'r1', fileResults: { 'tests/a.test.js': ok } }, ['tests/a.test.js'], { index: p.index() });
    expect(plan(p, { lastEnv: null }).files['tests/a.test.js'].status).toBe('cached'); // control: the current schema is warm
    const dir = uve.evidenceDir(p.root);
    const f = path.join(dir, fs.readdirSync(dir)[0]);
    const rec = JSON.parse(fs.readFileSync(f, 'utf8'));
    const bumped = { ...rec, schema: 99 }; bumped.integrity = uve.integrityOf(bumped); // integrity valid: only the schema is foreign
    fs.writeFileSync(f, JSON.stringify(bumped));
    expect(uve.readEvidence(p.root, rec.key)).toEqual({ ok: false, reason: 'schema-mismatch' });
    expect(plan(p, { lastEnv: null }).files['tests/a.test.js'].status).toBe('required');
  });

  it('schema versioning: a gate record with an unknown schema is invalid and never opens the gate', () => {
    const p = mk();
    const rec = uve.writeGate(p.root, { seeded: 30, missed: 0 });
    expect(uve.readGate(p.root).reason).not.toMatch(/invalid/); // control: current schema passes the schema/integrity check
    const bumped = { ...rec, schema: 99 }; bumped.integrity = uve.integrityOf(bumped);
    fs.writeFileSync(uve.gatePath(p.root), JSON.stringify(bumped));
    expect(uve.readGate(p.root)).toMatchObject({ open: false, reason: expect.stringMatching(/gate file invalid \(schema\/integrity\)/) });
  });

  it('schema versioning: a shadow ledger record with an unknown schema is not counted as evidence', async () => {
    const p = mk();
    const results = Array.from({ length: 3 }, (_, i) => ({ id: i + 1, category: 'shared-core', kind: 'x', file: `src/f${i}.js`, universe: 2, accountingEqual: true, selected: 1, detected: true, failingTests: [], falseNegatives: [] }));
    const shadow = (schema) => ({ schema, kind: 'uve-shadow', platform: uve.prebuildKey(), rulesHash: uve.rulesHash(), missRule: uve.SHADOW_MISS_RULE, snapshot: { head: 'a'.repeat(40), tree: 'b'.repeat(40), clean: true }, universe: 2, results });
    const dir = path.join(p.root, 'ledger'); fs.mkdirSync(dir);
    const gate = path.join(p.root, 'gate.json');
    fs.writeFileSync(path.join(dir, 'shadow-current.json'), JSON.stringify(shadow(2)));
    expect((await uve.evaluateGate(p.root, { nativeProbe: () => true, file: gate, dir })).stats.evidenceFiles).toBe(1);
    fs.writeFileSync(path.join(dir, 'shadow-current.json'), JSON.stringify(shadow(99)));
    const r = await uve.evaluateGate(p.root, { nativeProbe: () => true, file: gate, dir });
    expect(r.stats.evidenceFiles).toBe(0);
    expect(r.open).toBe(false);
  });

  it('schema versioning: an index whose artifacts disagree on the schema is rejected', () => {
    const p = mk();
    const dir = path.join(p.root, '.cache', 'index'); fs.mkdirSync(dir, { recursive: true });
    const at = new Date().toISOString();
    const write = (n, o) => fs.writeFileSync(path.join(dir, n), JSON.stringify(o));
    write('meta.json', { schemaVersion: 1, generatedAt: at }); write('imports.json', { schemaVersion: 1, generatedAt: at, items: [] }); write('files.json', { schemaVersion: 1, items: [] });
    expect(uve.loadIndex(p.root).ok).toBe(true); // control
    write('imports.json', { schemaVersion: 99, generatedAt: at, items: [] });
    expect(uve.loadIndex(p.root)).toMatchObject({ ok: false, reason: expect.stringMatching(/index meta mismatch/) });
  });

  it('schema versioning: an environment fingerprint from another schema forces a cold full run', () => {
    const p = mk();
    const dir = path.join(p.root, '.ukit', 'storage', 'uve'); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'env.json'), `${JSON.stringify(uve.envFingerprint())}\n`);
    expect(plan(p).forcedAll).toBeNull(); // control: the recorded fingerprint matches
    fs.writeFileSync(path.join(dir, 'env.json'), `${JSON.stringify({ ...uve.envFingerprint(), schema: 99 })}\n`);
    const cold = plan(p);
    expect(cold.forcedAll?.[0]).toMatch(/^environment-changed/);
    expect(cold.counts.required).toBe(cold.universe);
  });

  it('schema versioning: a native impact checkpoint pointer with an unknown schema is cold', () => {
    const root = tmp(); fs.writeFileSync(path.join(root, 'a.js'), 'a'); fs.writeFileSync(path.join(root, 'b.js'), 'b');
    const q = { root, stateDir: path.join(root, '.state'), projectId: 'p', edges: [{ from: 'a.js', to: './b', kind: 'import' }], files: ['a.js', 'b.js'] };
    expect(computeImpact(q).commit).toBe('committed');
    expect(computeImpact({ ...q, persist: false }).cold).toBe(false); // control: warm
    const ptr = path.join(q.stateDir, 'cache', 'checkpoint-p.json');
    fs.writeFileSync(ptr, JSON.stringify({ ...JSON.parse(fs.readFileSync(ptr, 'utf8')), schema: 99 }));
    const r = computeImpact({ ...q, persist: false });
    expect(r.cold).toBe(true);
    expect(r.reasons).toContain('cold-reason:schema-incompatible');
  });

  it('schema versioning: the test-history file is written with a schema and a history of an unknown schema is discarded as cold', () => {
    const storage = tmp();
    const hist = updateHistory({ files: {} }, [{ files: ['tests/a.test.js'], complete: true, peakRss: 80 * 1048576, durationMs: 120, fileMs: { 'tests/a.test.js': 110 }, results: [] }]);
    expect(hist.schema).toBe(HISTORY_SCHEMA);
    fs.writeFileSync(path.join(storage, 'history.json'), JSON.stringify(hist));
    expect(readHistory(storage).files['tests/a.test.js']).toMatchObject({ isolatedPeakMb: 80 }); // control
    fs.writeFileSync(path.join(storage, 'history.json'), JSON.stringify({ ...hist, schema: 99 }));
    expect(readHistory(storage)).toEqual({ files: {} });
  });

  it('schema versioning: a legacy history without a schema is still read (upgrade keeps measurements)', () => {
    const storage = tmp();
    fs.writeFileSync(path.join(storage, 'history.json'), JSON.stringify({ files: { 'tests/a.test.js': { isolatedPeakMb: 70, ms: 5 } } }));
    expect(readHistory(storage).files['tests/a.test.js']).toMatchObject({ isolatedPeakMb: 70 });
  });

  it('schema versioning: the resource coordinator ignores per-file memory from a history of an unknown schema', () => {
    const storage = tmp();
    const file = path.join(storage, 'history.json');
    fs.writeFileSync(file, JSON.stringify({ schema: HISTORY_SCHEMA, files: { 'tests/a.test.js': { isolatedPeakMb: 500 } } }));
    const measured = workerMbFromHistory(storage);
    expect(measured).toBe(600);
    fs.writeFileSync(file, JSON.stringify({ schema: 99, files: { 'tests/a.test.js': { isolatedPeakMb: 500 } } }));
    expect(workerMbFromHistory(storage)).not.toBe(600);
  });
});
