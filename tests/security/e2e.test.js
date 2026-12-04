import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { startIntel, makeProject, run, AWS_KEY } from './_cli.js';

let intel; let p;
beforeEach(async () => { intel = await startIntel(); p = makeProject(); });
afterEach(async () => { await intel.close(); p.cleanup(); });
const rd = (f) => fs.readFileSync(path.join(p.root, f), 'utf8');
const wr = (f, c) => fs.writeFileSync(path.join(p.root, f), c);

async function proposeA() {
  const r = await run(p, ['scan', '--json']);
  const b = r.json.proposal.batches.find((x) => x.class === 'A');
  return { r, b };
}
const approve = async (id) => {
  const pr = await run(p, ['batch', 'propose', '--json']);
  return run(p, ['batch', 'approve', id, '--hash', pr.json.batches.find((x) => x.id === id).hash, '--by', 'owner', '--json']);
};

describe('batch lifecycle', () => {
  it('propose -> approve -> start -> patch -> validate -> complete verifies findings', async () => {
    const { b } = await proposeA(); expect(b).toBeTruthy();
    expect((await approve(b.id)).code).toBe(0);
    expect((await run(p, ['batch', 'start', b.id])).code).toBe(0);
    expect((await run(p, ['batch', 'check', 'src/routes/user.js'])).code).toBe(0);
    wr('src/routes/user.js', 'export function run(req) {\n  return String(req.query.code);\n}\n');
    wr('src/routes/key.js', 'export const KEY = process.env.KEY;\n');
    expect((await run(p, ['batch', 'validate', b.id])).code).toBe(0);
    const c = await run(p, ['batch', 'complete', b.id, '--json', '--test', 'node -e 0']);
    expect(c.json.outcome).toBe('REMEDIATION_BATCH_COMPLETE');
    const s = await run(p, ['scan', '--json']);
    const ids = s.json.findings.filter((f) => b.findingIds?.includes(f.id) || f.location?.file?.startsWith('src/routes/'));
    expect(ids.every((f) => ['verified', 'fixed'].includes(f.status))).toBe(true);
  });
  it('an approved batch is not re-proposed as awaiting approval on rescan', async () => {
    const { b } = await proposeA(); await approve(b.id);
    const s = await run(p, ['scan', '--json']);
    expect(s.json.proposal.batches.find((x) => x.id === b.id).status).toBe('approved');
  });
  it('start refuses an unapproved batch', async () => {
    const { b } = await proposeA();
    expect((await run(p, ['batch', 'start', b.id])).code).toBe(4);
  });
  it('a protected-core edit makes validate fail and the pre-write check denies it', async () => {
    const { b } = await proposeA(); await approve(b.id); await run(p, ['batch', 'start', b.id]);
    expect((await run(p, ['batch', 'check', 'src/core/engine.js'])).code).toBe(5);
    wr('src/core/engine.js', 'export function settle(a, r) {\n  return a + r;\n}\n');
    const v = await run(p, ['batch', 'validate', b.id]);
    expect(v.code).toBe(2); expect(v.out).toMatch(/outside-allowlist/);
    const c = await run(p, ['batch', 'complete', b.id, '--json']);
    expect(c.json.outcome).toBe('REMEDIATION_BATCH_INVALID');
  });
  it('rollback restores batch files and preserves the user change', async () => {
    const { b } = await proposeA(); await approve(b.id);
    wr('src/pricing/calc.js', 'export function price(b, d) {\n  return b - d - d; // wip\n}\n');
    await run(p, ['batch', 'start', b.id]);
    wr('src/routes/user.js', 'export function run() {\n  return 1;\n}\n');
    await run(p, ['batch', 'validate', b.id]);
    const r = await run(p, ['batch', 'rollback', b.id, '--json']);
    expect(r.code).toBe(0); expect(rd('src/routes/user.js')).toContain('eval');
    expect(rd('src/pricing/calc.js')).toContain('wip');
  });
  it('a suppression comment is rejected by validate', async () => {
    const { b } = await proposeA(); await approve(b.id); await run(p, ['batch', 'start', b.id]);
    wr('src/routes/user.js', 'export function run(req) {\n  // eslint-disable-next-line\n  return eval(req.query.code); // nosec\n}\n');
    const v = await run(p, ['batch', 'validate', b.id]);
    expect(v.code).toBe(2); expect(v.out).toMatch(/suppression-added/);
  });
});
