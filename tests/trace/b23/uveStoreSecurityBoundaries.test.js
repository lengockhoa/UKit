// @test-size small
// UVE-P2 L535: every security boundary the UVE persisted store enforces in code, driven through the real product
// functions on temp projects: key traversal, symlinked store, symlinked ancestor escaping root, outside-root writes by
// recordEvidence/env.json/prune/impact-state, forged receipt, tampered integrity, another project's receipt. 12 cases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import * as uve from '../../../template_project/.claude/ukit/index/uve.mjs';
import { makeProject, universeOf, BASIC, nativeProvesAll } from '../../helpers/uveFixture.mjs';

const projects = []; const dirs = [];
afterEach(() => { while (projects.length) projects.pop().cleanup(); while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });
const mk = () => { const p = makeProject(BASIC); projects.push(p); return p; };
const outside = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'b23-out-'))); dirs.push(d); return d; };
const ok = { count: 1, passed: 1, failed: 0, batchComplete: true, batchExit: 0, durationMs: 2 };
const plan = (p) => uve.buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['src/leaf.js'], index: p.index(), impact: nativeProvesAll(universeOf(p.root)), lastEnv: null });
const record = (p) => { uve.recordEvidence(p.root, plan(p), { runId: 'r1', fileResults: { 'tests/a.test.js': ok } }, ['tests/a.test.js'], { index: p.index() }); const d = uve.evidenceDir(p.root); return path.join(d, fs.readdirSync(d)[0]); };
const link = (target, at) => { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.symlinkSync(target, at, 'junction'); };

describe('UVE-P2 L535 store security boundaries', () => {
  it('security boundary: path-traversal and separator keys are refused on read and write', () => {
    const p = mk();
    for (const key of ['../../evil', '..', 'a/b', 'a\\b', '/abs', '', 'x'.repeat(129)]) {
      expect(uve.readEvidence(p.root, key)).toEqual({ ok: false, reason: 'unsafe-key' });
      expect(() => uve.writeEvidence(p.root, { key, schema: 1 })).toThrow(/unsafe key or store location/);
    }
    expect(fs.existsSync(path.join(p.root, '..', 'evil.json'))).toBe(false);
  });

  it('security boundary: a symlinked evidence store is refused for read and write and the target stays untouched', () => {
    const p = mk(); const out = outside();
    const file = record(p); const rec = JSON.parse(fs.readFileSync(file, 'utf8'));
    fs.copyFileSync(file, path.join(out, path.basename(file)));
    fs.rmSync(uve.evidenceDir(p.root), { recursive: true });
    link(out, uve.evidenceDir(p.root));
    expect(uve.readEvidence(p.root, rec.key)).toEqual({ ok: false, reason: 'unsafe-store' });
    expect(() => uve.writeEvidence(p.root, { ...rec, key: 'fresh' })).toThrow(/unsafe/);
    expect(fs.readdirSync(out)).toEqual([path.basename(file)]);
  });

  it('security boundary: a symlinked ancestor (.ukit/storage) that resolves outside the root is refused', () => {
    const p = mk(); const out = outside();
    link(out, path.join(p.root, '.ukit', 'storage'));
    expect(uve.stateDirSafe(p.root, uve.evidenceDir(p.root))).toBe(false);
    expect(uve.readEvidence(p.root, 'k1')).toEqual({ ok: false, reason: 'unsafe-store' });
  });

  it('security boundary: recordEvidence never writes outside the root through a linked store (nothing cached, nothing leaked)', () => {
    const p = mk(); const out = outside();
    link(out, path.join(p.root, '.ukit', 'storage', 'uve'));
    const r = uve.recordEvidence(p.root, plan(p), { runId: 'r1', fileResults: { 'tests/a.test.js': ok } }, ['tests/a.test.js'], { index: p.index() });
    expect(r.written).toBe(0);
    expect(fs.readdirSync(out)).toEqual([]);
    expect(plan(p).files['tests/a.test.js'].status).toBe('required');
  });

  it('security boundary: the environment fingerprint is not written through a linked state directory', () => {
    const p = mk(); const out = outside();
    link(out, path.join(p.root, '.ukit', 'storage', 'uve'));
    uve.recordEvidence(p.root, plan(p), { runId: 'r1', fileResults: {} }, [], { index: p.index() });
    expect(fs.existsSync(path.join(out, 'env.json'))).toBe(false);
  });

  it('security boundary: pruning refuses a linked store and never deletes files outside the root', () => {
    const p = mk(); const out = outside();
    fs.writeFileSync(path.join(out, 'a.json'), '{}'); fs.writeFileSync(path.join(out, 'b.json'), '{}');
    link(out, uve.evidenceDir(p.root));
    expect(uve.pruneEvidence(p.root, 0)).toBe(0);
    expect(fs.readdirSync(out).sort()).toEqual(['a.json', 'b.json']);
  });

  it('security boundary: the impact state directory under a link is refused before any native call', async () => {
    const p = mk(); const out = outside();
    link(out, path.join(p.root, '.ukit', 'storage', 'uve'));
    let called = false;
    const r = await uve.resolveImpact({ root: p.root, changed: ['src/leaf.js'], index: p.index(), nativeImpactImpl: async () => { called = true; return { ok: true }; } });
    expect(r).toEqual({ ok: false, backend: null, reason: 'state-dir-unsafe' });
    expect(called).toBe(false);
  });

  it('security boundary: a path outside the project root is never a safe state dir', () => {
    const p = mk(); const out = outside();
    expect(uve.stateDirSafe(p.root, out)).toBe(false);
    expect(uve.stateDirSafe(p.root, p.root)).toBe(false);
    expect(uve.stateDirSafe(p.root, path.join(p.root, '..', 'sibling'))).toBe(false);
  });

  it('security boundary: a tampered evidence record fails the integrity check and the test is required again', () => {
    const p = mk(); const file = record(p);
    const rec = JSON.parse(fs.readFileSync(file, 'utf8'));
    fs.writeFileSync(file, JSON.stringify({ ...rec, testFile: 'tests/other.test.js' }));
    expect(uve.readEvidence(p.root, rec.key)).toEqual({ ok: false, reason: 'integrity-mismatch' });
    expect(plan(p).files['tests/a.test.js'].status).toBe('required');
  });

  it('security boundary: a forged receipt with a valid integrity but no run proof is rejected', () => {
    const p = mk(); const file = record(p);
    const rec = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const receipt of [undefined, { ...rec.receipt, exitCode: 1 }, { ...rec.receipt, partial: true }, { ...rec.receipt, resultCount: 0 }]) {
      const forged = { ...rec }; if (receipt) forged.receipt = receipt; else delete forged.receipt; forged.integrity = uve.integrityOf(forged);
      fs.writeFileSync(file, JSON.stringify(forged));
      expect(uve.readEvidence(p.root, rec.key)).toEqual({ ok: false, reason: 'receipt-missing-or-partial' });
    }
  });

  it('security boundary: a receipt written for another project is not honoured', () => {
    const p = mk(); const file = record(p);
    const rec = JSON.parse(fs.readFileSync(file, 'utf8'));
    const foreign = { ...rec, receipt: { ...rec.receipt, projectId: 'someone-elses-project' } }; foreign.integrity = uve.integrityOf(foreign);
    fs.writeFileSync(file, JSON.stringify(foreign));
    expect(uve.readEvidence(p.root, rec.key)).toEqual({ ok: false, reason: 'other-project' });
  });

  it('security boundary: an unparseable or mismatched-key file in the store is rejected, not trusted', () => {
    const p = mk(); const file = record(p);
    const rec = JSON.parse(fs.readFileSync(file, 'utf8'));
    fs.writeFileSync(file, '{not json');
    expect(uve.readEvidence(p.root, rec.key)).toEqual({ ok: false, reason: 'unparseable' });
    const moved = { ...rec, key: 'other' }; moved.integrity = uve.integrityOf(moved);
    fs.writeFileSync(file, JSON.stringify(moved));
    expect(uve.readEvidence(p.root, rec.key)).toEqual({ ok: false, reason: 'key-mismatch' });
  });
});
