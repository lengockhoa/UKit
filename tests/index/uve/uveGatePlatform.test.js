import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import { evaluateGate, readGate, gatePath, checkCriteria, readLedger, prebuildKey } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { makeProject } from '../../helpers/uveFixture.mjs';
import { writeShadow, goodResults, cmp } from '../../helpers/uveGateLedger.mjs';

const projects = [];
const mk = () => { const p = makeProject({ 'package.json': '{"name":"@ngockhoale/ukit","version":"9.9.9"}\n' }); projects.push(p); return p; };
afterEach(() => { while (projects.length) projects.pop().cleanup(); });
const native = { nativeProbe: async () => true };
const CUR = prebuildKey();
const OTHER = CUR === 'linux-x64-gnu' ? 'darwin-arm64' : 'linux-x64-gnu';

describe('platform-aware gate', () => {
  it('evidence from another platform opens that platform but not the current one', async () => {
    const p = mk(); writeShadow(p.root, goodResults(), { over: { platform: OTHER } });
    const r = await evaluateGate(p.root, native);
    expect(r.open).toBe(false);
    const g = JSON.parse(fs.readFileSync(gatePath(p.root), 'utf8'));
    expect(g.platforms[OTHER].open).toBe(true);
    expect(g.platforms[CUR].open).toBe(false);
    const rg = readGate(p.root);
    expect(rg.open).toBe(false); expect(rg.reason).toContain(CUR);
  });
  it('current-platform evidence opens the current platform', async () => {
    const p = mk(); writeShadow(p.root, goodResults(), { over: { platform: CUR } });
    expect((await evaluateGate(p.root, native)).open).toBe(true);
    expect(readGate(p.root).open).toBe(true);
  });
  it('legacy entries without platform open nothing', async () => {
    const p = mk(); writeShadow(p.root, goodResults(), { over: { platform: undefined } });
    const r = await evaluateGate(p.root, native);
    expect(r.open).toBe(false);
    const g = JSON.parse(fs.readFileSync(gatePath(p.root), 'utf8'));
    expect(g.platforms.unknown.open).toBe(false);
    expect(g.platforms.unknown.reasons.join(' ')).toMatch(/without a platform/);
    expect(readGate(p.root).open).toBe(false);
  });
  it('a miss on another platform closes the current one', async () => {
    const p = mk(); writeShadow(p.root, goodResults(), { name: 'shadow-cur.json', over: { platform: CUR } });
    expect((await evaluateGate(p.root, native)).open).toBe(true);
    writeShadow(p.root, [cmp(50, 'function', { falseNegatives: ['tests/x.test.js'] })], { name: 'shadow-other.json', over: { platform: OTHER } });
    expect(readGate(p.root).open).toBe(false);
    const r = await evaluateGate(p.root, native);
    expect(r.open).toBe(false);
    expect(r.record.missed).toBe(1);
    expect(r.record.platforms[CUR].reasons.join(' ')).toMatch(/other platform/);
  });
  it('a record without platforms is closed', async () => {
    const p = mk(); writeShadow(p.root, goodResults(), { over: { platform: CUR } });
    const { record } = await evaluateGate(p.root, native);
    const { writeGate } = await import('../../../template_project/.claude/ukit/index/uve.mjs');
    const { platforms, platform, ...rest } = record;
    const { integrity, schema, kind, seeded, missed, recall, rulesHash, createdAt, ...extra } = rest;
    writeGate(p.root, { seeded, missed, extra });
    expect(readGate(p.root)).toMatchObject({ open: false, reason: 'gate record has no platform evidence (re-evaluate)' });
  });
  it('nativeOk=false closes only the current platform', () => {
    const p = mk();
    writeShadow(p.root, goodResults(), { name: 'shadow-cur.json', over: { platform: CUR } });
    writeShadow(p.root, goodResults(), { name: 'shadow-other.json', over: { platform: OTHER } });
    const c = checkCriteria(readLedger(p.root), { nativeOk: false });
    expect(c.platforms[CUR].open).toBe(false);
    expect(c.platforms[CUR].reasons.join(' ')).toMatch(/unavailable now/);
    expect(c.platforms[OTHER].open).toBe(true);
  });
});
