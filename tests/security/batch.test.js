import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import * as B from '../../template_project/.claude/ukit/security/batch.mjs';
import { makeRepo, rm, wr, rd, git } from './_fixture.js';

let root;
afterEach(() => { if (root) rm(root); root = null; });

const SQLI = { id: 'F1', file: 'src/routes/user.js', title: 'SQL injection', status: 'open' };
const FIXED = 'export function getUser(db, id) {\n  return db.query("SELECT * FROM users WHERE id=?", [id]);\n}\n';

function setup(batchOver = {}, findings = [SQLI]) {
  root = makeRepo();
  const p = B.proposeBatches(findings, { root });
  const batch = { ...p.batches[0], ...batchOver };
  const saved = B.saveBatch(root, batch);
  B.approveBatch(root, saved.id, { by: 'owner', hash: saved.hash });
  const s = B.startBatch(root, saved.id);
  expect(s.ok).toBe(true);
  return saved.id;
}
const types = (r) => r.violations.map((v) => v.type);

describe('propose + approval', () => {
  it('classifies A-E; protected/business findings are class C with a coreSecurityTask, never batched', () => {
    root = makeRepo();
    const p = B.proposeBatches([
      SQLI,
      { id: 'F2', file: 'src/core/engine.js', title: 'x', status: 'open' },
      { id: 'F3', file: 'src/pricing/calc.js', title: 'y', status: 'open' },
      { id: 'F4', kind: 'non-security', title: 'bug', status: 'open' },
      { id: 'F5', file: 'src/routes/other.js', status: 'unverified' },
      { id: 'F6', dep: { name: 'lodash', from: '4.17.0', to: '4.17.21' }, depFiles: ['package.json', 'package-lock.json'], status: 'open' },
      { id: 'F7', file: 'src/routes/other.js', status: 'verified' },
    ], { root });
    expect(p.classes).toEqual({ A: ['F1'], B: ['F6'], C: ['F2', 'F3'], D: ['F4'], E: ['F5'] });
    expect(p.coreSecurityTasks.map((t) => t.findingId)).toEqual(['F2', 'F3']);
    expect(p.coreSecurityTasks[0].protectedInvariants.length).toBeGreaterThan(0);
    expect(p.nonSecurity[0].section).toBe('NON_SECURITY_FINDINGS — NOT MODIFIED');
    const all = p.batches.flatMap((b) => b.files.modify);
    expect(all).not.toContain('src/core/engine.js'); expect(all).not.toContain('src/pricing/calc.js');
  });
  it('no registry => finding is uncertain => class C (fail closed)', () => {
    root = makeRepo({ registry: null });
    const p = B.proposeBatches([SQLI], { root });
    expect(p.classes.C).toEqual(['F1']); expect(p.batches).toEqual([]);
  });
  it('approval is bound to the hash; wrong hash rejected; changed batch invalidates approval', () => {
    root = makeRepo();
    const b = B.saveBatch(root, B.proposeBatches([SQLI], { root }).batches[0]);
    expect(B.approveBatch(root, b.id, { by: 'owner', hash: 'bad' }).reason).toBe('hash-mismatch');
    expect(B.isApproved(root, b.id)).toBe(false);
    expect(B.approveBatch(root, b.id, { by: 'owner', hash: b.hash }).ok).toBe(true);
    expect(B.isApproved(root, b.id)).toBe(true);
    const widened = B.saveBatch(root, { ...b, files: { ...b.files, modify: [...b.files.modify, 'src/routes/other.js'] } });
    expect(widened.hash).not.toBe(b.hash);
    expect(B.isApproved(root, b.id)).toBe(false);
  });
  it('approved batch is not re-asked (re-saving identical batch keeps approval)', () => {
    root = makeRepo();
    const b = B.saveBatch(root, B.proposeBatches([SQLI], { root }).batches[0]);
    B.approveBatch(root, b.id, { by: 'owner', hash: b.hash });
    B.saveBatch(root, b);
    expect(B.isApproved(root, b.id)).toBe(true);
  });
  it('startBatch refuses an unapproved batch; invalid ids rejected', () => {
    root = makeRepo();
    const b = B.saveBatch(root, B.proposeBatches([SQLI], { root }).batches[0]);
    expect(B.startBatch(root, b.id)).toMatchObject({ ok: false, reason: 'not-approved' });
    expect(() => B.getBatch(root, '../evil')).toThrow();
  });
  it('major dependency upgrade is flagged and fails validation unless allowMajor', () => {
    root = makeRepo();
    const f = { id: 'F6', dep: { name: 'lodash', from: '4.17.0', to: '5.0.0' }, depFiles: ['package.json', 'package-lock.json'], status: 'open' };
    const b = B.proposeBatches([f], { root }).batches[0];
    expect(b.majorBlocked).toEqual(['lodash']);
    const saved = B.saveBatch(root, b); B.approveBatch(root, saved.id, { by: 'owner', hash: saved.hash }); B.startBatch(root, saved.id);
    expect(types(B.validateBatch(root, saved.id))).toContain('major-upgrade');
  });
  it('storage files are 0600', () => {
    const id = setup();
    const f = path.join(root, '.ukit/storage/security/batches', `${id}.json`);
    expect(fs.statSync(f).mode & 0o777).toBe(0o600);
  });
});

describe('checkWrite (PRE)', () => {
  it('no active batch => allowed, normal development unaffected', () => {
    root = makeRepo();
    expect(B.checkWrite(root, 'src/core/engine.js')).toEqual({ allowed: true, reason: 'no-active-batch' });
  });
  it.each([
    ['src/core/engine.js', 'not-in-batch-allowlist'], ['src/pricing/calc.js', 'not-in-batch-allowlist'],
    ['src/unrelated.js', 'not-in-batch-allowlist'], ['/etc/passwd', 'outside-root'], ['../x.js', 'outside-root'],
  ])('rejects %s', (p, reason) => {
    setup();
    const r = B.checkWrite(root, p);
    expect(r.allowed).toBe(false); expect(r.reason).toBe(reason);
  });
  it('allows the allowlisted unprotected file (abs or rel)', () => {
    setup();
    expect(B.checkWrite(root, 'src/routes/user.js').allowed).toBe(true);
    expect(B.checkWrite(root, path.join(root, 'src/routes/user.js')).allowed).toBe(true);
  });
  it('a project root reached through a symlink (macOS /var) still resolves; protected stays denied', () => {
    setup();
    const link = `${root}-link`; fs.symlinkSync(root, link);
    try {
      expect(B.checkWrite(link, path.join(link, 'src/routes/user.js'))).toMatchObject({ allowed: true });
      expect(B.checkWrite(root, path.join(link, 'src/routes/user.js'))).toMatchObject({ allowed: true });
      expect(B.checkWrite(link, path.join(link, 'src/routes/new-dir/x.js')).reason).toBe('not-in-batch-allowlist');
      expect(B.checkWrite(link, path.join(link, 'src/core/engine.js')).allowed).toBe(false);
      expect(B.checkWrite(link, path.join(root, '..', 'elsewhere.js')).reason).toBe('outside-root');
    } finally { fs.unlinkSync(link); }
  });
  it('an allowlisted file that is protected is still rejected (protected write rejected PRE)', () => {
    setup({ files: { modify: ['src/routes/user.js', 'src/core/engine.js'], create: [] } });
    const r = B.checkWrite(root, 'src/core/engine.js');
    expect(r.allowed).toBe(false); expect(r.reason).toMatch(/^protected:/);
  });
  it('uncertain fails closed even if allowlisted (no registry)', () => {
    root = makeRepo({ registry: null });
    const b = B.saveBatch(root, { id: 'b1', findingIds: ['F1'], class: 'A', files: { modify: ['src/routes/user.js'], create: [] }, depOps: [] });
    B.approveBatch(root, 'b1', { by: 'owner', hash: b.hash }); B.startBatch(root, 'b1');
    expect(B.checkWrite(root, 'src/routes/user.js')).toMatchObject({ allowed: false, reason: 'uncertain:no-registry' });
  });
  it('write through a symlink to a protected file is rejected', () => {
    setup({ files: { modify: ['src/routes/user.js', 'src/routes/lnk.js'], create: [] } });
    fs.symlinkSync(path.join(root, 'src/core/engine.js'), path.join(root, 'src/routes/lnk.js'));
    expect(B.checkWrite(root, 'src/routes/lnk.js').allowed).toBe(false);
  });
  it('unreadable active marker target fails closed', () => {
    setup();
    wr(root, '.ukit/storage/security/active-batch.json', '{"id":"nope"}');
    expect(B.checkWrite(root, 'src/routes/user.js')).toMatchObject({ allowed: false, reason: 'active-batch-unreadable' });
  });
});

describe('validateBatch (POST)', () => {
  it('approved security-only patch passes, business bug and user change untouched', () => {
    const id = setup();
    wr(root, 'src/routes/user.js', FIXED);
    expect(B.validateBatch(root, id)).toEqual({ ok: true, violations: [] });
    expect(rd(root, 'src/pricing/calc.js')).toContain('base - d - d');
    expect(rd(root, 'src/unrelated.js')).toContain('user wip');
  });
  it('unmodified batch still validates ok', () => {
    const id = setup();
    expect(B.validateBatch(root, id).ok).toBe(true);
  });
  it('protected write caught POST (direct fs write bypassing the hook)', () => {
    const id = setup();
    wr(root, 'src/core/engine.js', rd(root, 'src/core/engine.js') + '// x\n');
    expect(types(B.validateBatch(root, id))).toContain('outside-allowlist');
  });
  it('allowlisted-but-protected write is a protected-write violation', () => {
    const id = setup({ files: { modify: ['src/routes/user.js', 'src/core/engine.py'], create: [] } });
    wr(root, 'src/core/engine.py', 'def settle(a, r):\n    return 0\n');
    expect(types(B.validateBatch(root, id))).toContain('protected-write');
  });
  it('indirect mutation through a symlink is caught', () => {
    const id = setup();
    fs.symlinkSync(path.join(root, 'src/core/Engine.php'), path.join(root, 'src/routes/php-link'));
    fs.appendFileSync(path.join(root, 'src/routes/php-link'), '// via link\n');
    const r = B.validateBatch(root, id);
    expect(r.ok).toBe(false);
    expect(r.violations.some((v) => v.file === 'src/core/Engine.php')).toBe(true);
  });
  it('business-logic bug fix is rejected (bug must remain)', () => {
    const id = setup();
    wr(root, 'src/pricing/calc.js', rd(root, 'src/pricing/calc.js').replace('base - d - d', 'base - d'));
    expect(types(B.validateBatch(root, id))).toContain('outside-allowlist');
  });
  it('unrelated refactor/cleanup is rejected', () => {
    const id = setup();
    wr(root, 'src/routes/other.js', 'export const other = () => 1;\n');
    wr(root, 'src/routes/new.js', 'export const n = 1;\n');
    fs.rmSync(path.join(root, 'src/unrelated.js'));
    const r = B.validateBatch(root, id);
    expect(r.violations.filter((v) => v.type === 'outside-allowlist').map((v) => v.file)).toEqual(['src/routes/new.js', 'src/routes/other.js']);
    expect(types(B.validateBatch(root, id))).toContain('user-modification-touched');
  });
  it('pre-existing user modification touched => violation', () => {
    const id = setup();
    wr(root, 'src/unrelated.js', 'export const x = 2;\n');
    expect(types(B.validateBatch(root, id))).toEqual(['user-modification-touched']);
  });
  it('exported signature change in an allowlisted file is rejected', () => {
    const id = setup();
    wr(root, 'src/routes/user.js', FIXED.replace('(db, id)', '(id)'));
    expect(types(B.validateBatch(root, id))).toContain('signature-changed');
  });
  it('suppression marker added is rejected', () => {
    const id = setup();
    wr(root, 'src/routes/user.js', `${rd(root, 'src/routes/user.js').replace('\n  return', '\n  // nosemgrep\n  return')}`);
    expect(types(B.validateBatch(root, id))).toContain('suppression-added');
  });
  it('deleting an allowlisted file is rejected', () => {
    const id = setup();
    fs.rmSync(path.join(root, 'src/routes/user.js'));
    expect(types(B.validateBatch(root, id))).toContain('deleted-file');
  });
  it('lockfile change without a dep op is rejected; unapproved dep upgrade via package.json rejected', () => {
    const id = setup();
    wr(root, 'package-lock.json', '{"lockfileVersion":3,"x":1}\n');
    wr(root, 'package.json', '{"name":"f","dependencies":{"lodash":"5.0.0"}}\n');
    expect(types(B.validateBatch(root, id))).toEqual(['outside-allowlist', 'outside-allowlist']);
  });
  it('dep op: declared patch bump passes, an undeclared extra dep change is rejected', () => {
    root = makeRepo();
    const f = { id: 'F6', dep: { name: 'lodash', from: '4.17.0', to: '4.17.21' }, depFiles: ['package.json', 'package-lock.json'], status: 'open' };
    const b = B.saveBatch(root, B.proposeBatches([f], { root }).batches[0]);
    B.approveBatch(root, b.id, { by: 'owner', hash: b.hash }); B.startBatch(root, b.id);
    wr(root, 'package.json', '{"name":"f","dependencies":{"lodash":"4.17.21"}}\n');
    wr(root, 'package-lock.json', '{"lockfileVersion":3,"p":1}\n');
    expect(B.validateBatch(root, b.id).ok).toBe(true);
    wr(root, 'package.json', '{"name":"f","dependencies":{"lodash":"4.17.21","evil":"1.0.0"}}\n');
    expect(types(B.validateBatch(root, b.id))).toContain('undeclared-dep-change');
  });
  it('dep op: a version other than the approved one, or an added lifecycle script, is rejected', () => {
    root = makeRepo();
    const f = { id: 'F6', dep: { name: 'lodash', from: '4.17.0', to: '4.17.21' }, depFiles: ['package.json', 'package-lock.json'], status: 'open' };
    const b = B.saveBatch(root, B.proposeBatches([f], { root }).batches[0]);
    B.approveBatch(root, b.id, { by: 'owner', hash: b.hash }); B.startBatch(root, b.id);
    wr(root, 'package.json', '{"name":"f","dependencies":{"lodash":"5.0.0"}}\n');
    expect(B.validateBatch(root, b.id).violations.map((v) => v.detail).join()).toMatch(/approved 4\.17\.21/);
    wr(root, 'package.json', '{"name":"f","dependencies":{"lodash":"4.17.21"},"scripts":{"postinstall":"node x.js"}}\n');
    expect(B.validateBatch(root, b.id).violations.map((v) => v.detail).join()).toMatch(/non-dependency fields/);
    // a version that merely contains the approved one, a corrupt manifest, and an unapproved lockfile move are all rejected
    wr(root, 'package.json', '{"name":"f","dependencies":{"lodash":"14.17.21"}}\n');
    expect(B.validateBatch(root, b.id).violations.map((v) => v.detail).join()).toMatch(/approved 4\.17\.21/);
    wr(root, 'package.json', '{ broken');
    expect(B.validateBatch(root, b.id).violations.map((v) => v.detail).join()).toMatch(/no longer parses/);
    wr(root, 'package.json', '{"name":"f","dependencies":{"lodash":"^4.17.21"}}\n');
    expect(B.validateBatch(root, b.id).violations.filter((v) => v.file === 'package.json')).toEqual([]);
  });
  it('new commit during batch is flagged', () => {
    const id = setup();
    git(root, 'commit', '-q', '--allow-empty', '-m', 'sneaky');
    expect(types(B.validateBatch(root, id))).toContain('head-changed');
  });
});
