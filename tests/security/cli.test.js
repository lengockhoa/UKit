import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { inferMode } from '../../template_project/.claude/ukit/security/security.mjs';
import { startIntel, makeProject, run, treeHash } from './_cli.js';

let intel; let p;
beforeEach(async () => { intel = await startIntel(); p = makeProject(); });
afterEach(async () => { await intel.close(); p.cleanup(); });
const ROOT = path.resolve(import.meta.dirname, '../..');

describe('manifest + mode inference', () => {
  it('registers the command, orchestrator and skill references', () => {
    const m = fs.readFileSync(path.join(ROOT, 'manifests/platform.full.yaml'), 'utf8');
    for (const s of ['command-security', 'ukit-security-scripts', 'discover-security-references']) expect(m).toContain(s);
  });
  it.each([
    ['quét bảo mật nhanh', 'quick'], ['security scan', 'scan'], ['deep pentest of the app', 'deep'], ['sửa lỗi bảo mật', 'fix'],
    ['verify the fix', 'verify'], ['kiểm tra lại', 'verify'], ['my server was hacked', 'incident'], ['bị hack rồi', 'incident'], ['hello', 'scan'],
  ])('inferMode(%s) = %s', (t, m) => { expect(inferMode(t)).toBe(m); });
});

describe('default scan', () => {
  it('is read-only (only .ukit/storage/security changes) and partial coverage exits 2', async () => {
    const before = treeHash(p.root);
    const r = await run(p, ['scan', '--json']);
    expect(treeHash(p.root)).toBe(before);
    expect(r.json.findings.length).toBeGreaterThan(0);
    expect(r.json.outcome.gate).not.toBe('SECURITY_PASS');
    expect(r.code).toBe(2);
    expect(fs.existsSync(path.join(p.root, '.ukit/storage/security/reports/latest.json'))).toBe(true);
  });
  it('prints separate assessment/gate/production outcomes in <= 60 lines', async () => {
    const r = await run(p, ['scan']);
    expect(r.out).toMatch(/Assessment: ASSESSMENT_\w+\s+Gate: SECURITY_\w+\s+Production: PRODUCTION_VERIFICATION_PENDING/);
    expect(r.out.split('\n').length).toBeLessThanOrEqual(61);
  });
  it('never reports SECURITY_PASS with open findings (confirmed low blocks strict)', async () => {
    const r = await run(p, ['scan', '--json']);
    expect(r.json.findings.some((f) => ['confirmed', 'suspected'].includes(f.status))).toBe(true);
    const g = await run(p, ['gate', '--json']);
    expect(g.json.outcome).not.toBe('SECURITY_PASS'); expect(g.code).toBe(2);
  });
  it('unknown command exits 4', async () => { expect((await run(p, ['bogus'])).code).toBe(4); });
  it('--help prints usage without scanning', async () => {
    const r = await run(p, ['--help']);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/Usage: security\.mjs/);
    expect(fs.existsSync(path.join(p.root, '.ukit', 'storage', 'security', 'state.json'))).toBe(false);
  });
});

describe('owner STOP', () => {
  it('exits 3 and starts no scan when the owner stopped the session', async () => {
    const dir = path.join(p.root, '.ukit/storage/cache/route-state'); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 's1.json'), JSON.stringify({ sessionId: 's1', session_id: 's1', ownerControl: { kind: 'stop', sessionId: 's1', session_id: 's1' } }));
    const r = await run(p, ['scan', '--session', 's1']);
    expect(r.code).toBe(3);
    expect(fs.existsSync(path.join(p.root, '.ukit/storage/security/reports'))).toBe(false);
  });
});

describe('cache + scoping', () => {
  it('second identical scan hits the cache; changed lockfile invalidates it', async () => {
    const a = await run(p, ['scan', '--json']); expect(a.json.providers.every((x) => x.status !== 'cache-hit')).toBe(true);
    const b = await run(p, ['scan', '--json']); expect(b.json.providers.some((x) => x.status === 'cache-hit')).toBe(true);
    fs.appendFileSync(path.join(p.root, 'package-lock.json'), '\n');
    const c = await run(p, ['scan', '--json']); expect(c.json.providers.every((x) => x.status !== 'cache-hit')).toBe(true);
  });
  it('--changed scopes the scan to changed files', async () => {
    await run(p, ['scan', '--json']);
    fs.writeFileSync(path.join(p.root, 'src/routes/other.js'), 'export const y = eval(process.argv[2]);\n');
    const r = await run(p, ['scan', '--changed', '--json']);
    expect(r.json.scope).toMatch(/^changed:/);
    expect(r.json.findings.some((f) => f.location?.file === 'src/routes/other.js')).toBe(true);
  });
});

describe('intel freshness', () => {
  it('offline with no cache is incomplete, never a pass', async () => {
    const r = await run(p, ['scan', '--offline', '--json']);
    expect(r.json.intel.complete).toBe(false);
    expect(r.json.gate.reasons.join(' ')).toMatch(/intel/);
    expect(r.json.outcome.gate).not.toBe('SECURITY_PASS');
  });
  it('failing intel source marks the snapshot incomplete', async () => {
    intel.fail = true;
    const r = await run(p, ['scan', '--json']);
    expect(r.json.intel.complete).toBe(false); expect(r.code).toBe(2);
  });
  it('live advisory becomes a finding', async () => {
    intel.publish();
    const r = await run(p, ['scan', '--json']);
    expect(r.json.findings.some((f) => f.package?.name === 'rsc-pkg')).toBe(true);
  });
});

describe('batches', () => {
  it('proposes class A batch for unprotected code and C tasks for protected core without editing', async () => {
    const r = await run(p, ['scan', '--json']);
    expect(r.json.proposal.classes.A.length).toBeGreaterThan(0);
    expect(r.json.outcome.next).toBe('WAITING_FOR_OWNER_AUTHORIZATION');
    expect(fs.readFileSync(path.join(p.root, 'src/routes/user.js'), 'utf8')).toContain('eval');
  });
  it('fix mode never edits source', async () => {
    const before = treeHash(p.root); const r = await run(p, ['fix']);
    expect(treeHash(p.root)).toBe(before); expect(r.out).toMatch(/no source was edited/);
  });
  it('batch check denies without approval flow only inside an active batch', async () => {
    expect((await run(p, ['batch', 'check', 'src/routes/user.js'])).code).toBe(0);
  });
});

describe('records', () => {
  it('AI record stays suspected and non-security is labelled not modified', async () => {
    const f = path.join(p.root, 'ai.json');
    fs.writeFileSync(f, JSON.stringify({ findings: [{ file: 'src/routes/user.js', line: 2, category: 'INJ-CODE', title: 'ai claim', severity: 'high', snippet: 'eval(req.query.code)' }], reviewedChecks: [] }));
    const r = await run(p, ['record', f, '--json']); expect(r.json.status).toBe('suspected');
    fs.writeFileSync(f, JSON.stringify({ findings: [{ file: 'src/pricing/calc.js', line: 2, title: 'double discount', severity: 'low', snippet: 'b - d - d' }] }));
    const n = await run(p, ['record', f, '--kind', 'non-security']); expect(n.out).toMatch(/NON_SECURITY_FINDINGS — NOT MODIFIED/);
  });
  it('brief lists hotspots and recording instructions', async () => {
    const r = await run(p, ['brief', '--json']); expect(r.json.instructions).toMatch(/suspected/); expect(Array.isArray(r.json.hotspots)).toBe(true);
  });
});
