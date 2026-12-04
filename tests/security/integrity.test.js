import { describe, it, expect, afterEach } from 'vitest';
import * as B from '../../template_project/.claude/ukit/security/batch.mjs';
import { normalize, triage } from '../../template_project/.claude/ukit/security/findings.mjs';
import { evaluateGate } from '../../template_project/.claude/ukit/security/gate.mjs';
import { makeRepo, rm, wr, git } from './_fixture.js';

const T = '2026-12-04T00:00:00.000Z';
let root;
afterEach(() => { if (root) rm(root); root = null; });
const SVC = 'export function charge(a) {\n  return a;\n}\nexport function refund(a) {\n  return -a;\n}\n';
const ROUTES = "router.get('/a', (q, s) => s.send(1));\nrouter.post('/b', (q, s) => s.send(2));\n";
const TESTS = 'it("a", () => { expect(1).toBe(1); expect(2).toBe(2); });\n';
const FILES = { 'src/routes/svc.js': SVC, 'src/routes/api.js': ROUTES, 'src/routes/safe.js': 'export function parse(s) {\n  return eval(s);\n}\n', 'tests/svc.test.js': TESTS, 'requirements.txt': 'flask==2.0\nrequests==2.0\n' };
// start a batch over `modify` files committed on top of the shared fixture
function begin(modify, over = {}) {
  root = makeRepo({ userChange: false });
  for (const [p, c] of Object.entries(FILES)) wr(root, p, c);
  git(root, 'add', '-A'); git(root, 'commit', '-qm', 'more');
  const b = B.saveBatch(root, { ...B.proposeBatches([{ id: 'F1', file: 'src/routes/safe.js', title: 't', status: 'open' }], { root }).batches[0], files: { modify, create: [] }, ...over });
  B.approveBatch(root, b.id, { by: 'owner', hash: b.hash });
  expect(B.startBatch(root, b.id).ok).toBe(true);
  return b.id;
}
const types = (id) => B.validateBatch(root, id).violations.map((v) => v.type);

describe('feature-removal detection', () => {
  it('a legit minimal fix (eval -> JSON.parse, same signature) passes', () => {
    const id = begin(['src/routes/safe.js']);
    wr(root, 'src/routes/safe.js', 'export function parse(s) {\n  return JSON.parse(s);\n}\n');
    expect(B.validateBatch(root, id)).toEqual({ ok: true, violations: [] });
  });
  it('removing an exported function -> feature-removed', () => {
    const id = begin(['src/routes/svc.js']);
    wr(root, 'src/routes/svc.js', 'export function charge(a) {\n  return a;\n}\n');
    expect(types(id)).toContain('feature-removed');
  });
  it('removing a route -> endpoint-removed', () => {
    const id = begin(['src/routes/api.js']);
    wr(root, 'src/routes/api.js', "router.get('/a', (q, s) => s.send(1));\n");
    const v = B.validateBatch(root, id).violations.find((x) => x.type === 'endpoint-removed');
    expect(v).toMatchObject({ file: 'src/routes/api.js', removed: ['post /b'] });
  });
  it('commenting out a handler -> feature-disabled', () => {
    const id = begin(['src/routes/api.js']);
    wr(root, 'src/routes/api.js', "router.get('/a', (q, s) => s.send(1));\n// router.post('/b', (q, s) => s.send(2));\n");
    expect(types(id)).toContain('feature-disabled'); expect(types(id)).not.toContain('endpoint-removed');
  });
  it('early return and enabled:false additions -> feature-disabled', () => {
    const id = begin(['src/routes/svc.js']);
    wr(root, 'src/routes/svc.js', SVC.replace('{\n  return a;', '{\n  return;'));
    expect(types(id)).toContain('feature-disabled');
    wr(root, 'src/routes/svc.js', `${SVC}export const cfg = { enabled: false };\n`);
    expect(types(id)).toContain('feature-disabled');
  });
  it('.skip added to a test, and a deleted assertion -> test-weakened', () => {
    const id = begin(['tests/svc.test.js']);
    // 2026-12-04 fixture text, not a real skip: writes a skipped test into the temp repo to prove test-weakened detection
    wr(root, 'tests/svc.test.js', TESTS.replace('it(', 'it.skip('));
    expect(types(id)).toContain('test-weakened');
    wr(root, 'tests/svc.test.js', 'it("a", () => { expect(1).toBe(1); });\n');
    expect(types(id)).toContain('test-weakened');
  });
  it('removing a dependency (package.json or requirements) -> integration-removed', () => {
    const id = begin(['package.json', 'requirements.txt'], { depOps: [{ name: 'other', from: '1.0.0', to: '1.0.1' }] });
    wr(root, 'package.json', '{"name":"f","dependencies":{}}\n');
    wr(root, 'requirements.txt', 'flask==2.0\n');
    const v = B.validateBatch(root, id).violations.filter((x) => x.type === 'integration-removed');
    expect(v.map((x) => x.file).sort()).toEqual(['package.json', 'requirements.txt']);
  });
  it('a declared dep op authorizes a version change, never removing that dependency', () => {
    const id = begin(['requirements.txt'], { depOps: [{ name: 'requests', from: '2.0', to: '2.0.1' }] });
    wr(root, 'requirements.txt', 'flask==2.0\nrequests==2.0.1\n');
    expect(types(id)).not.toContain('integration-removed');
    wr(root, 'requirements.txt', 'flask==2.0\n');
    expect(B.validateBatch(root, id).violations.filter((x) => x.type === 'integration-removed').map((x) => x.detail)).toEqual(['requirements:requests']);
  });
});

describe('bounded snapshot', () => {
  it('a repo over the total hash budget is truncated and never certified', () => {
    const id = begin(['src/routes/safe.js']);
    process.env.UKIT_SECURITY_SNAPSHOT_BYTES = '10';
    try { expect(types(id)).toContain('snapshot-truncated'); } finally { delete process.env.UKIT_SECURITY_SNAPSHOT_BYTES; }
  });
});

describe('npm lockfile is checked against the approved dep op', () => {
  it('approved direct move passes; other direct moves, removals and new install scripts are rejected', () => {
    const lock = (pk) => `${JSON.stringify({ lockfileVersion: 3, packages: { '': { dependencies: { a: '^1', b: '^2' } }, ...pk } })}\n`;
    root = makeRepo({ userChange: false });
    wr(root, 'package-lock.json', lock({ 'node_modules/a': { version: '1.0.0' }, 'node_modules/b': { version: '2.0.0' }, 'node_modules/t': { version: '3.0.0' } }));
    git(root, 'add', '-A'); git(root, 'commit', '-qm', 'lock');
    const b = B.saveBatch(root, { ...B.proposeBatches([{ id: 'F1', dep: { name: 'a', from: '1.0.0', to: '1.0.1' }, depFiles: ['package-lock.json'], status: 'open' }], { root }).batches[0] });
    B.approveBatch(root, b.id, { by: 'owner', hash: b.hash }); expect(B.startBatch(root, b.id).ok).toBe(true);
    const det = () => B.validateBatch(root, b.id).violations.map((v) => v.detail).join();
    wr(root, 'package-lock.json', lock({ 'node_modules/a': { version: '1.0.1' }, 'node_modules/b': { version: '2.0.0' }, 'node_modules/t': { version: '3.0.1' } }));
    expect(det()).not.toMatch(/lock:/);
    wr(root, 'package-lock.json', lock({ 'node_modules/a': { version: '1.0.1' }, 'node_modules/b': { version: '2.9.9' }, 'node_modules/t': { version: '3.0.0', hasInstallScript: true } }));
    expect(det()).toMatch(/lock:b 2\.0\.0 -> 2\.9\.9/); expect(det()).toMatch(/lock:t adds an install script/);
    wr(root, 'package-lock.json', lock({ 'node_modules/a': { version: '1.0.1' } }));
    expect(B.validateBatch(root, b.id).violations.some((v) => v.type === 'integration-removed' && v.detail === 'lock:b')).toBe(true);
  });
});

describe('complete requires functional evidence', () => {
  it('missing functional evidence -> UNVERIFIED; failing -> INVALID + functional-regression + rollback hint', () => {
    const id = begin(['src/routes/safe.js']);
    wr(root, 'src/routes/safe.js', 'export function parse(s) {\n  return JSON.parse(s);\n}\n');
    expect(B.completeBatch(root, id, { verify: { ok: true } })).toMatchObject({ outcome: 'REMEDIATION_BATCH_UNVERIFIED', reason: 'functional-evidence-missing' });
    const r = B.completeBatch(root, id, { verify: { ok: true, functionalOk: false } });
    expect(r).toMatchObject({ outcome: 'REMEDIATION_BATCH_INVALID', recommend: 'batch rollback' });
    expect(r.violations[0].type).toBe('functional-regression');
    expect(B.completeBatch(root, id, { verify: { ok: true, functionalOk: true } }).outcome).toBe('REMEDIATION_BATCH_COMPLETE');
  });
  it('proposals carry an ownerBrief', () => {
    root = makeRepo();
    const b = B.proposeBatches([{ id: 'F1', file: 'src/routes/user.js', status: 'open' }], { root }).batches[0];
    expect(b.ownerBrief).toMatchObject({ resolves: ['F1'], featuresKept: 'all (no feature removal allowed)', integrationsCompatible: 'verify' });
  });
});

describe('gate integrity', () => {
  const bind = { projectId: 'p', taskId: null, artifactId: null, gitHead: 'h', dirtyHash: 'd', scope: 'full', providerVersions: {}, intelSnapshotId: 'i', registryVersion: 'r' };
  const base = (o = {}) => ({ findings: [], coverage: [{ id: 'INJ-CMD', status: 'tested' }], intelSnapshot: { complete: true, sources: [] }, inventory: { gaps: [] }, providers: [{ id: 'x', status: 'ok' }], evidenceBinding: bind, current: bind, ...o });
  const mk = (status, extra = {}) => ({ ...normalize([{ providerId: 'x', category: 'INJ-CMD', title: 't', severity: 'high', file: 'a.js', snippet: 's' }], { now: T, ...extra })[0], status });
  it('invalid batch -> FEATURE_INTEGRITY fails; no batch -> n/a and not fail', () => {
    const g = evaluateGate(base({ batches: [{ id: 'b', validation: { ok: false, violations: [{ type: 'feature-removed' }] }, verify: { ok: true, functionalOk: true } }] }));
    expect(g.outcome).toBe('SECURITY_FAIL'); expect(g.integrity.FEATURE_INTEGRITY_PASS).toBe(false);
    const n = evaluateGate(base());
    expect(n.dimensions['feature-integrity']).toBe('n/a'); expect(n.outcome).toBe('SECURITY_PASS');
    expect(Object.values(n.integrity).every(Boolean)).toBe(true);
  });
  it('mitigated stays open in strict and is labelled TEMPORARY_MITIGATION', () => {
    const t = triage([mk('suspected')], mk('suspected').id, 'mitigated', { note: 'WAF rule' });
    expect(t.ok).toBe(true);
    const g = evaluateGate(base({ findings: t.findings }));
    expect(g.outcome).toBe('SECURITY_FAIL'); expect(g.reasons.join()).toMatch(/TEMPORARY_MITIGATION/);
  });
  it('corporate: not-evaluated without imports, pending while imported are open, reconciled when closed', () => {
    expect(evaluateGate(base()).corporate).toBe('not-evaluated');
    const imp = { ...mk('suspected'), imported: { scanner: 'ext' } };
    expect(evaluateGate(base({ findings: [imp] })).corporate).toBe('pending');
    // a UKit 'verified' never closes a corporate finding; only an independent after-report does
    expect(evaluateGate(base({ findings: [{ ...imp, status: 'verified' }] })).corporate).toBe('pending');
    expect(evaluateGate(base({ findings: [{ ...imp, status: 'verified', reassessed: { by: 'after-report' } }] })).corporate).toBe('reconciled');
  });
  it('a changed binding taskId marks evidence stale', () => {
    const g = evaluateGate(base({ current: { ...bind, taskId: 'T-2' } }));
    expect(g.stale).toBe(true); expect(g.outcome).toBe('SECURITY_INCOMPLETE');
  });
});
