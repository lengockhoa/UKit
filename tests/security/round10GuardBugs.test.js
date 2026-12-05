import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as B from '../../template_project/.claude/ukit/security/batch.mjs';
import { classifyDetail, loadRegistry, matchGlob } from '../../template_project/.claude/ukit/security/protect.mjs';
import { closureOf } from '../../template_project/.claude/ukit/security/gate.mjs';
import { authorizeTarget } from '../../template_project/.claude/ukit/security/scope.mjs';
import { planCoverage } from '../../template_project/.claude/ukit/security/registry.mjs';
import { makeRepo, rm, wr, rd } from './_fixture.js';

let root;
afterEach(() => { if (root) rm(root); root = null; });
const SQLI = { id: 'F1', file: 'src/routes/user.js', title: 'SQL injection', status: 'open' };
function setup(batchOver = {}, findings = [SQLI]) {
  root = makeRepo();
  const batch = { ...B.proposeBatches(findings, { root }).batches[0], ...batchOver };
  const saved = B.saveBatch(root, batch);
  B.approveBatch(root, saved.id, { by: 'owner', hash: saved.hash });
  expect(B.startBatch(root, saved.id).ok).toBe(true);
  return saved.id;
}
const BROAD = { protected: [], businessLogic: [], unprotected: ['*.js', '*.json', '**'] };

describe('case-insensitive filesystems (macOS/Windows)', () => {
  it.each(['.Claude/hooks/x.js', '.GIT/hooks/pre-commit', '.Ukit/security/protected-core.json', 'Migrations/001.js', '.GitHub/Workflows/ci.yml', 'Node_Modules/a/i.js', 'DIST/a.js'])('always-protected dir %s', (p) => {
    expect(classifyDetail(p, BROAD).class).toBe('protected');
  });
  it.each(['Package.json', 'PACKAGE-LOCK.JSON', 'Yarn.Lock', 'sub/PACKAGE.JSON'])('manifest/lockfile %s', (p) => {
    expect(classifyDetail(p, BROAD).class).toBe('protected');
  });
  it('existing test file under a different-case dir stays protected', () => {
    expect(classifyDetail('Tests/user.test.js', BROAD).class).toBe('protected');
    expect(classifyDetail('src/Auth.TEST.js', BROAD).class).toBe('protected');
  });
  it('registry protected glob matches regardless of case, and wins over a broad unprotected glob', () => {
    const reg = { protected: ['src/core/**'], businessLogic: ['src/pricing/**'], unprotected: ['**'] };
    expect(classifyDetail('SRC/Core/engine.js', reg).class).toBe('protected');
    expect(classifyDetail('Src/Pricing/calc.js', reg).class).toBe('business-logic');
    expect(classifyDetail('src/routes/a.js', reg).class).toBe('unprotected');
  });
});

describe('glob edge cases', () => {
  it('leading-slash (gitignore style) protected pattern still protects', () => {
    const reg = { protected: ['/src/core/**'], businessLogic: [], unprotected: ['src/**'] };
    expect(classifyDetail('src/core/engine.js', reg).class).toBe('protected');
    expect(matchGlob('/src/core', 'src/core/a.js')).toBe(true);
  });
  it('registry with a non-array protected field fails closed instead of silently protecting nothing', () => {
    root = makeRepo({ registry: null, userChange: false });
    wr(root, '.ukit/security/protected-core.json', JSON.stringify({ version: 1, protected: 'src/core/**', unprotected: ['src/**'] }));
    const reg = loadRegistry(root);
    expect(reg === null || reg.protected.includes('src/core/**')).toBe(true);
    expect(classifyDetail('src/core/engine.js', reg).class).not.toBe('unprotected');
  });
  it('a NEW test file inside a registry-protected tree is still protected', () => {
    const reg = { protected: ['src/core/**'], businessLogic: [], unprotected: ['**'] };
    expect(classifyDetail('src/core/new.test.js', reg, { createTests: ['src/core/new.test.js'] }).class).toBe('protected');
    expect(classifyDetail('src/routes/new.test.js', reg, { createTests: ['src/routes/new.test.js'] }).class).toBe('unprotected');
  });
});

describe('batch state / guard', () => {
  it('checkWrite fails closed (no throw) when the active batch record has no batch', () => {
    const id = setup();
    fs.writeFileSync(path.join(root, '.ukit/storage/security/batches', `${id}.json`), '{}');
    expect(() => B.checkWrite(root, 'src/routes/user.js')).not.toThrow();
    expect(B.checkWrite(root, 'src/routes/user.js').allowed).toBe(false);
  });
  it('re-saving a widened batch while active does not widen the enforced allowlist (approval is hash-bound)', () => {
    const id = setup();
    const b = B.getBatch(root, id);
    B.saveBatch(root, { ...b, files: { ...b.files, modify: [...b.files.modify, 'src/routes/other.js'] } });
    expect(B.checkWrite(root, 'src/routes/other.js').allowed).toBe(false);
    expect(B.checkWrite(root, 'src/routes/user.js').allowed).toBe(false);
  });
  it('startBatch will not silently replace a corrupt active marker', () => {
    root = makeRepo();
    const p = B.proposeBatches([SQLI], { root }).batches[0];
    const s = B.saveBatch(root, p); B.approveBatch(root, s.id, { by: 'o', hash: s.hash });
    wr(root, '.ukit/storage/security/active-batch.json', '{"id":"batch-A-x"');
    expect(B.startBatch(root, s.id).ok).toBe(false);
    expect(rd(root, '.ukit/storage/security/active-batch.json')).toBe('{"id":"batch-A-x"');
  });
  it('startBatch rejects batch file entries that escape the root and writes nothing outside the baseline', () => {
    root = makeRepo();
    const outer = path.join(path.dirname(root), `victim-${path.basename(root)}`);
    fs.writeFileSync(outer, 'SECRET');
    const p = B.proposeBatches([SQLI], { root }).batches[0];
    const evil = `../../../../../../../${outer.replace(/^\//, '')}`;
    const s = B.saveBatch(root, { ...p, files: { modify: [...p.files.modify, evil], create: [] } });
    B.approveBatch(root, s.id, { by: 'o', hash: s.hash });
    const r = B.startBatch(root, s.id);
    fs.rmSync(outer, { force: true });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('invalid-batch-path');
    expect(fs.existsSync(path.join(root, '.ukit/storage/security/active-batch.json'))).toBe(false);
  });
  it('startBatch on a batch without a files section returns a reason instead of throwing', () => {
    root = makeRepo();
    const s = B.saveBatch(root, { id: 'nofiles', findingIds: ['F1'], class: 'A', depOps: [] });
    B.approveBatch(root, s.id, { by: 'o', hash: s.hash });
    let r; expect(() => { r = B.startBatch(root, s.id); }).not.toThrow();
    expect(r.ok).toBe(false);
  });
  it('rollback never writes through a symlink the batch planted at an owned path', () => {
    const id = setup();
    const outer = path.join(os.tmpdir(), `outside-${path.basename(root)}`);
    fs.writeFileSync(outer, 'OUTSIDE ORIGINAL');
    fs.rmSync(path.join(root, 'src/routes/user.js'));
    fs.symlinkSync(outer, path.join(root, 'src/routes/user.js'));
    B.validateBatch(root, id);
    const r = B.rollbackBatch(root, id);
    const outsideNow = fs.readFileSync(outer, 'utf8');
    fs.rmSync(outer, { force: true });
    expect(r.ok).toBe(true);
    expect(outsideNow).toBe('OUTSIDE ORIGINAL');
    expect(fs.lstatSync(path.join(root, 'src/routes/user.js')).isSymbolicLink()).toBe(false);
    expect(rd(root, 'src/routes/user.js')).toContain('SELECT * FROM users');
  });
  it('a rolled-back batch cannot be completed afterwards', () => {
    const id = setup();
    wr(root, 'src/routes/user.js', 'export function getUser(db, id) {\n  return db.query("SELECT 1", [id]);\n}\n');
    B.validateBatch(root, id);
    expect(B.rollbackBatch(root, id).ok).toBe(true);
    const r = B.completeBatch(root, id, { verify: { ok: true, functionalOk: true } });
    expect(r.outcome).not.toBe('REMEDIATION_BATCH_COMPLETE');
    expect(B.batchEvidence(root, id)).toEqual({});
  });
});

describe('gate / scope / registry input handling', () => {
  it('not-applicable with only a justification (no evidence) is not a closure', () => {
    const f = { id: 'F', status: 'not-applicable', notAffected: { source: 'triage', justification: 'trust me' } };
    expect(closureOf(f)).toBeNull();
    expect(closureOf({ ...f, notAffected: { ...f.notAffected, evidence: { withdrawn: '2026' } } })).toBe('NOT_AFFECTED_WITH_EVIDENCE');
  });
  it('authorizeTarget tolerates discovery:null', async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'home-'));
    const r = await authorizeTarget('http://localhost:3000', { discovery: null, homeDir: home });
    fs.rmSync(home, { recursive: true, force: true });
    expect(r.ok).toBe(false);
    expect(r.code).toBe('unauthorized-target');
  });
  it('planCoverage with asvsLevel null/NaN falls back to the default level', () => {
    for (const lvl of [null, NaN, 'abc']) {
      const plan = planCoverage({ signals: ['http-server'], asvsLevel: lvl });
      expect(plan.find((c) => c.id === 'API-RACE').status).toBe('not-applicable');
      expect(plan.find((c) => c.id === 'ACC-BOLA').status).not.toBe('not-applicable');
    }
  });
});
