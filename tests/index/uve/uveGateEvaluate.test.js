import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import { evaluateGate, readGate, gatePath, checkCriteria, readLedger, GATE_CRITERIA, gateForPurpose, purposeFromEnv, rulesHash } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { makeProject } from '../../helpers/uveFixture.mjs';
import { writeShadow, goodResults, cmp } from '../../helpers/uveGateLedger.mjs';

const projects = [];
const mk = () => { const p = makeProject({ 'package.json': '{"name":"@ngockhoale/ukit","version":"9.9.9"}\n' }); projects.push(p); return p; };
afterEach(() => { while (projects.length) projects.pop().cleanup(); });
const native = { nativeProbe: async () => true };

describe('gate evaluate: open', () => {
  it('opens with provenance when every criterion holds', async () => {
    const p = mk(); writeShadow(p.root, goodResults());
    const r = await evaluateGate(p.root, native);
    expect(r.open).toBe(true); expect(r.reasons).toEqual([]);
    const g = JSON.parse(fs.readFileSync(gatePath(p.root), 'utf8'));
    expect(g).toMatchObject({ open: true, missed: 0, producingVersion: '9.9.9', rulesHash: rulesHash() });
    expect(g.evidenceIds).toHaveLength(1); expect(g.snapshotIds[0]).toBe(`${'a'.repeat(40)}:${'b'.repeat(40)}`);
    expect(readGate(p.root).open).toBe(true);
  });
  it('no ledger -> closed record, readGate closed', async () => {
    const p = mk(); const r = await evaluateGate(p.root, native);
    expect(r.open).toBe(false); expect(r.reasons.join(' ')).toMatch(/only 0 comparison/);
    expect(readGate(p.root).open).toBe(false);
  });
});

describe('gate evaluate: each criterion closes it', () => {
  const closed = async (results, over = {}, opts = native) => { const p = mk(); writeShadow(p.root, results, { over }); return { p, r: await evaluateGate(p.root, opts) }; };
  it('too few comparisons', async () => { const { r } = await closed(goodResults(10)); expect(r.open).toBe(false); expect(r.reasons.join(' ')).toMatch(/need >= 20/); });
  it('a required kind is missing', async () => { const { r } = await closed(goodResults().filter((x) => x.category !== 'fixture')); expect(r.reasons.join(' ')).toMatch(/kind fixture/); });
  it('legacy/mutable evidence (no immutable snapshot) does not count', async () => { const { r } = await closed(goodResults(), { snapshot: { head: 'x', tree: 'y', clean: false } }); expect(r.open).toBe(false); expect(r.stats.comparisons).toBe(0); });
  it('evidence recorded under other selection rules does not count', async () => { const { r } = await closed(goodResults(), { rulesHash: 'old' }); expect(r.stats.comparisons).toBe(0); expect(r.open).toBe(false); });
  it('evidence confirmed under an older miss rule (block-ordered reruns) neither opens nor closes the gate', async () => {
    const legacy = goodResults(); legacy[1] = { ...legacy[1], falseNegatives: ['tests/core/stateFileLocks.test.js'] };
    for (const missRule of ['isolation-rerun-v2', undefined]) {
      const { r } = await closed(legacy, { missRule });
      expect(r.stats.comparisons).toBe(0); expect(r.stats.misses).toBe(0); expect(r.open).toBe(false);
    }
  });
  it('untrusted inventory (accounting mismatch)', async () => { const g = goodResults(); g[3].accountingEqual = false; const { r } = await closed(g); expect(r.reasons.join(' ')).toMatch(/inventory not trusted/); });
  it('conservative-authority comparison', async () => { const g = goodResults(); g[2].authority = 'conservative-fallback'; const { r } = await closed(g); expect(r.reasons.join(' ')).toMatch(/native impact authority/); });
  it('a forced full-suite comparison counts regardless of its authority label', async () => {
    const p = mk(); const g = goodResults(); g[2] = { ...g[2], authority: 'conservative-fallback', forcedAll: ['shared-input-changed: vitest.config.js (test runner config)'], selected: 100 };
    writeShadow(p.root, g); const r = await evaluateGate(p.root, native);
    expect(r.open).toBe(true); expect(r.reasons).toEqual([]);
  });
  it('a conservative comparison that did not select the full universe still closes it', async () => {
    const g = goodResults(); g[2] = { ...g[2], authority: 'conservative-fallback', forcedAll: ['x'], selected: 99 }; // forced label but not full: no exemption
    const { r } = await closed(g); expect(r.open).toBe(false); expect(r.reasons.join(' ')).toMatch(/native impact authority/);
  });
  it('a forced full-suite comparison with a miss still closes it (miss count stays 0)', async () => {
    const g = goodResults(); g[2] = { ...g[2], authority: 'conservative-fallback', forcedAll: ['x'], selected: 100, falseNegatives: ['tests/z.test.js'] };
    const { r } = await closed(g); expect(r.open).toBe(false); expect(r.reasons.join(' ')).toMatch(/confirmed miss/);
  });
  it('native impact unavailable now', async () => { const { r } = await closed(goodResults(), {}, { nativeProbe: async () => false }); expect(r.open).toBe(false); expect(r.reasons.join(' ')).toMatch(/unavailable now/); });
  it('recall unproven: too few comparisons where a test failed', async () => { const { r } = await closed(goodResults().map((x) => ({ ...x, detected: false, failingTests: [] }))); expect(r.reasons.join(' ')).toMatch(/recall unproven/); });
  it('errored comparison', async () => { const g = goodResults(); g.push({ id: 99, category: 'function', error: 'anchor' }); const { r } = await closed(g); expect(r.reasons.join(' ')).toMatch(/errored/); });
});

describe('a confirmed miss closes the gate automatically', () => {
  it('evaluate with a miss: closed, missed recorded, previous open gate overwritten', async () => {
    const p = mk(); writeShadow(p.root, goodResults());
    expect((await evaluateGate(p.root, native)).open).toBe(true);
    writeShadow(p.root, [cmp(50, 'function', { detected: true, failingTests: ['tests/x.test.js'], falseNegatives: ['tests/x.test.js'] })], { name: 'shadow-miss.json' });
    const r = await evaluateGate(p.root, native);
    expect(r.open).toBe(false); expect(r.stats.misses).toBe(1);
    expect(JSON.parse(fs.readFileSync(gatePath(p.root), 'utf8')).missed).toBe(1);
    expect(readGate(p.root).open).toBe(false);
  });
  it('a miss appended to the ledger closes an open gate even without re-evaluation', async () => {
    const p = mk(); writeShadow(p.root, goodResults()); await evaluateGate(p.root, native);
    expect(readGate(p.root).open).toBe(true);
    writeShadow(p.root, [cmp(51, 'function', { falseNegatives: ['tests/y.test.js'] })], { name: 'shadow-miss2.json' });
    expect(readGate(p.root)).toMatchObject({ open: false }); expect(readGate(p.root).reason).toMatch(/confirmed miss/);
  });
  it('editing or deleting evidence behind an open gate closes it; hand-edited gate is rejected', async () => {
    const p = mk(); const f = writeShadow(p.root, goodResults()); await evaluateGate(p.root, native);
    const g = JSON.parse(fs.readFileSync(gatePath(p.root), 'utf8')); g.missed = 0; g.open = true; g.seeded = 99; fs.writeFileSync(gatePath(p.root), JSON.stringify(g));
    expect(readGate(p.root).reason).toMatch(/integrity/);
    await evaluateGate(p.root, native); expect(readGate(p.root).open).toBe(true);
    fs.writeFileSync(f, `${fs.readFileSync(f, 'utf8')} `); expect(readGate(p.root).reason).toMatch(/evidence missing or modified/);
  });
});

describe('criteria unit + purpose', () => {
  it('checkCriteria is pure and exposes the thresholds', () => {
    expect(GATE_CRITERIA).toMatchObject({ minComparisons: 20, maxConfirmedMisses: 0 });
    expect(checkCriteria([], { nativeOk: true }).open).toBe(false);
    const p = mk(); writeShadow(p.root, goodResults()); expect(checkCriteria(readLedger(p.root), { nativeOk: true }).open).toBe(true);
  });
  it('release purpose ignores an open gate; daily honours it', () => {
    const open = { open: true, reason: 'x' };
    expect(gateForPurpose(open, 'release').open).toBe(false); expect(gateForPurpose(open, 'daily').open).toBe(true);
    expect(purposeFromEnv({ UKIT_RELEASE_VERIFY: '1' })).toBe('release'); expect(purposeFromEnv({ UKIT_VERIFY_PROGRESS_FILE: '/x' })).toBe('release'); expect(purposeFromEnv({})).toBe('daily');
  });
});
