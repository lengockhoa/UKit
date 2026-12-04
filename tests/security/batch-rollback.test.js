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

describe('rollback + complete', () => {
  it('restores only batch files, preserves unrelated user change', () => {
    const id = setup();
    wr(root, 'src/routes/user.js', FIXED);
    expect(B.validateBatch(root, id).ok).toBe(true);
    const r = B.rollbackBatch(root, id);
    expect(r).toMatchObject({ ok: true, restored: ['src/routes/user.js'] });
    expect(rd(root, 'src/routes/user.js')).toContain('"SELECT * FROM users WHERE id=" + id');
    expect(rd(root, 'src/unrelated.js')).toContain('user wip');
    expect(fs.existsSync(path.join(root, '.ukit/storage/security/active-batch.json'))).toBe(false);
    // the overwritten content stays recoverable (a sealed path cannot prove who wrote it)
    expect(fs.readFileSync(path.join(root, r.savedCopies, 'src/routes/user.js'), 'utf8')).toBe(FIXED);
  });
  it('does not touch out-of-batch edits and reports them', () => {
    const id = setup();
    wr(root, 'src/routes/user.js', FIXED);
    wr(root, 'src/routes/other.js', 'export const other = () => 9;\n');
    B.validateBatch(root, id);
    const r = B.rollbackBatch(root, id);
    expect(r.untouchedOutside).toContain('src/routes/other.js');
    expect(rd(root, 'src/routes/other.js')).toContain('=> 9');
  });
  it('concurrent change after validation => conflict reported, nothing restored', () => {
    const id = setup();
    wr(root, 'src/routes/user.js', FIXED);
    B.validateBatch(root, id);
    wr(root, 'src/routes/user.js', `${FIXED}// edited by someone else\n`);
    const r = B.rollbackBatch(root, id);
    expect(r).toMatchObject({ ok: false, reason: 'conflict', restored: [] });
    expect(r.conflicts[0].file).toBe('src/routes/user.js');
    expect(rd(root, 'src/routes/user.js')).toContain('someone else');
  });
  it('rollback without validate refuses (needs-validate) and preserves the file', () => {
    const id = setup();
    wr(root, 'src/routes/user.js', 'export const userEdit = 1;\n');
    const r = B.rollbackBatch(root, id);
    expect(r).toMatchObject({ ok: false, reason: 'needs-validate', restored: [] });
    expect(rd(root, 'src/routes/user.js')).toContain('userEdit');
  });
  it('a user file created after validation at an allowed create path is kept (conflict), not deleted', () => {
    const id = setup({ files: { modify: ['src/routes/user.js'], create: ['tests/sec/user.sec.test.js'] } });
    wr(root, 'src/routes/user.js', FIXED);
    expect(B.validateBatch(root, id).ok).toBe(true);
    wr(root, 'tests/sec/user.sec.test.js', 'it("user", () => {});\n');
    const r = B.rollbackBatch(root, id);
    expect(r).toMatchObject({ ok: false, reason: 'conflict', restored: [] });
    expect(rd(root, 'tests/sec/user.sec.test.js')).toContain('user');
  });
  it('re-starting an active batch is refused and keeps the original baseline', () => {
    const id = setup();
    wr(root, 'src/routes/user.js', FIXED);
    expect(B.startBatch(root, id)).toMatchObject({ ok: false, reason: 'already-active' });
    B.validateBatch(root, id);
    expect(B.rollbackBatch(root, id).ok).toBe(true);
    expect(rd(root, 'src/routes/user.js')).toContain('"SELECT * FROM users WHERE id=" + id');
  });
  it('batch-created test file is deleted on rollback', () => {
    const id = setup({ files: { modify: ['src/routes/user.js'], create: ['tests/sec/user.sec.test.js'] } });
    wr(root, 'tests/sec/user.sec.test.js', 'it("sec", () => {});\n');
    expect(B.validateBatch(root, id).ok).toBe(true);
    B.rollbackBatch(root, id);
    expect(fs.existsSync(path.join(root, 'tests/sec/user.sec.test.js'))).toBe(false);
  });
  it('complete: REMEDIATION_BATCH_COMPLETE only when validate and verify pass; clears marker', () => {
    const id = setup();
    wr(root, 'src/routes/user.js', FIXED);
    expect(B.completeBatch(root, id, { verify: false }).outcome).toBe('REMEDIATION_BATCH_UNVERIFIED');
    expect(B.completeBatch(root, id, { verify: { ok: true } }).reason).toBe('functional-evidence-missing');
    expect(B.completeBatch(root, id, { verify: { ok: true, functionalOk: true } }).outcome).toBe('REMEDIATION_BATCH_COMPLETE');
    expect(fs.existsSync(path.join(root, '.ukit/storage/security/active-batch.json'))).toBe(false);
    expect(B.checkWrite(root, 'src/core/engine.js').reason).toBe('no-active-batch');
  });
  it('complete refuses an invalid batch and keeps it active', () => {
    const id = setup();
    wr(root, 'src/core/engine.js', 'x');
    expect(B.completeBatch(root, id, { verify: true }).outcome).toBe('REMEDIATION_BATCH_INVALID');
    expect(fs.existsSync(path.join(root, '.ukit/storage/security/active-batch.json'))).toBe(true);
  });
});
