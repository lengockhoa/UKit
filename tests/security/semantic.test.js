import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { startIntel, makeProject, run } from './_cli.js';
import { normalize } from '../../template_project/.claude/ukit/security/findings.mjs';
import { evaluateGate } from '../../template_project/.claude/ukit/security/gate.mjs';

const T = '../../template_project/.claude';
const EXTRA = { 'src/routes/legacy.js': "router.get('/legacy', (req, res) => res.send(1));\n", 'src/core/api.js': "app.get('/core', (req, res) => res.send(1));\n" };
let intel; let p;
beforeEach(async () => { intel = await startIntel(); p = makeProject({ extra: EXTRA }); });
afterEach(async () => { await intel.close(); p.cleanup(); });
const rec = async (o) => { fs.writeFileSync(path.join(p.root, 'r.json'), JSON.stringify(o)); return run(p, ['record', 'r.json', '--json']); };
const extra = () => JSON.parse(fs.readFileSync(path.join(p.root, '.ukit/storage/security/extra.json'), 'utf8'));
const F1 = { file: 'src/routes/user.js', line: 2, category: 'INJ-CMD', title: 'eval of request data', severity: 'high', snippet: 'semantic: eval(req.query.code)' };

describe('brief', () => {
  it('full scope includes a pre-existing vuln; --changed is incremental and excludes it', async () => {
    const f = await run(p, ['brief', '--json']);
    expect(f.json).toMatchObject({ provider: 'semantic-review', methodology: 'references/semantic-review.md', methodologyVersion: '1', scope: 'full' });
    expect(f.json.hotspots.map((h) => h.file)).toContain('src/routes/legacy.js');
    fs.writeFileSync(path.join(p.root, 'src/routes/other.js'), "router.get('/x', (req, res) => res.send(2));\n");
    const c = await run(p, ['brief', '--changed', '--json']);
    expect(c.json.scope).toBe('changed:1');
    expect(c.json.hotspots.map((h) => h.file)).toEqual(['src/routes/other.js']);
  });
  it('protected-core hotspots are readOnly', async () => {
    const h = (await run(p, ['brief', '--json'])).json.hotspots;
    expect(h.find((x) => x.file === 'src/core/api.js').readOnly).toBe(true);
    expect(h.find((x) => x.file === 'src/routes/legacy.js').readOnly).toBeUndefined();
  });
  it('status and tools expose the independent semantic reviewer', async () => {
    await run(p, ['scan']);
    expect((await run(p, ['status', '--json'])).json.semanticReviewer).toEqual({ provider: 'semantic-review', native: 'independent' });
    expect((await run(p, ['tools', '--json'])).json.semanticReviewer.native).toBe('independent');
  });
});

describe('record + disagreement', () => {
  it('records providerId semantic-review as suspected with extra.json metadata', async () => {
    expect((await rec({ scope: 'full', findings: [F1], reviewedChecks: ['INJ-CMD'] })).json.status).toBe('suspected');
    const ex = extra();
    expect(ex.findings[0]).toMatchObject({ status: 'suspected', origin: 'ai' });
    expect(ex.findings[0].provenance[0].providerId).toBe('semantic-review');
    expect(ex.semanticReview).toMatchObject({ scope: 'full', reviewedChecks: ['INJ-CMD'], findings: 1 });
  });
  it('an incremental record is not reviewed-full: coverage says incremental', async () => {
    await rec({ scope: 'changed:1', findings: [], reviewedChecks: ['INJ-RCE'] });
    const s = await run(p, ['scan', '--json']);
    expect(s.json.coverage.find((c) => c.id === 'INJ-RCE').status).not.toBe('ai-reviewed');
  });
  it('corroboration with a scanner finding does not auto-confirm', async () => {
    await run(p, ['scan']); await rec({ scope: 'full', findings: [F1], reviewedChecks: ['INJ-CMD'] });
    const s = await run(p, ['scan', '--json']);
    const sem = s.json.findings.find((f) => f.origin === 'ai');
    expect(sem).toMatchObject({ agreement: 'corroborated', status: 'suspected' });
    expect(s.json.findings.find((f) => f.origin === 'scanner' && f.checkId === 'INJ-CMD').agreement).toBe('corroborated');
  });
  it('scanner-only disagreement is flagged and counted in the summary', async () => {
    await run(p, ['scan']); await rec({ scope: 'full', findings: [], reviewedChecks: ['INJ-CMD'] });
    const s = await run(p, ['scan', '--json']);
    expect(s.json.findings.find((f) => f.origin === 'scanner' && f.checkId === 'INJ-CMD').disagreement).toBe('scanner-only');
    expect((await run(p, ['scan'])).out).toMatch(/Disagreements: 1 \(investigate; neither side auto-wins\)/);
  });
  it('an upstream-excluded category (DoS / rate limit) is recorded, not dropped', async () => {
    await rec({ scope: 'full', findings: [{ file: 'src/routes/key.js', line: 1, category: 'API-RATE-LIMIT', title: 'No rate limit (DoS)', severity: 'low', snippet: 'no limiter' }] });
    const s = await run(p, ['scan', '--json']);
    expect(s.json.findings.some((f) => f.origin === 'ai' && /rate limit/i.test(f.title))).toBe(true);
  });
  it('an empty semantic review never yields PASS', async () => {
    await run(p, ['scan']); const r = await rec({ scope: 'full', findings: [], reviewedChecks: [] });
    expect(r.code).toBe(0);
    const g = await run(p, ['gate', '--json']);
    expect(g.json.outcome).not.toBe('SECURITY_PASS');
  });
});

describe('gate + independence', () => {
  it('a low-severity semantic finding blocks the strict gate', () => {
    const f = normalize([{ providerId: 'semantic-review', category: 'INJ-CMD', title: 't', severity: 'low', file: 'a.js', snippet: 'x' }], { now: '2026-12-04T00:00:00.000Z', aiOrigin: true })[0];
    const bind = { gitHead: 'h', dirtyHash: 'd', scope: 'full', providerVersions: {}, intelSnapshotId: 'i', registryVersion: 'r' };
    const g = evaluateGate({ findings: [f], coverage: [], intelSnapshot: { complete: true, sources: [] }, inventory: { gaps: [] }, providers: [], evidenceBinding: bind, current: bind });
    expect(g.outcome).toBe('SECURITY_FAIL');
  });
  it('an intel CVE appears with no semantic record at all', async () => {
    intel.publish();
    const s = await run(p, ['scan', '--json']);
    expect(s.json.findings.some((f) => f.package?.name === 'rsc-pkg')).toBe(true);
  });
  it('template ships no security-review file and never instructs running /security-review', () => {
    const names = [];
    const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (/security-review/.test(e.name)) names.push(e.name); if (e.isDirectory()) walk(path.join(d, e.name)); } };
    for (const d of ['commands', 'skills']) walk(path.join(import.meta.dirname, T, d));
    expect(names).toEqual([]);
    for (const f of ['ukit/security/security.mjs', 'skills/discover-security/SKILL.md', 'commands/ukit/security.md']) {
      for (const l of fs.readFileSync(path.join(import.meta.dirname, T, f), 'utf8').split('\n')) if (/\/security-review/.test(l)) expect(l).toMatch(/independen|never|not /i);
    }
  });
});
