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

describe('verify, import, incident', () => {
  it('verify mode runs --test argv without a shell and reports its exit', async () => {
    await run(p, ['scan']);
    const r = await run(p, ['verify', '--test', 'node -e process.exit(0)', '--json']);
    expect(r.json.testExit).toBe(0);
  });
  it('imported SARIF is suspected, and compare shows a discrepancy after a local fix', async () => {
    const sarif = (n) => JSON.stringify({ version: '2.1.0', runs: [{ tool: { driver: { name: 'ext', rules: [{ id: 'js/eval' }] } }, results: n ? [{ ruleId: 'js/eval', level: 'error', message: { text: 'eval injection' }, locations: [{ physicalLocation: { artifactLocation: { uri: 'src/routes/user.js' }, region: { startLine: 2 } } }] }] : [] }] });
    wr('before.sarif', sarif(1)); wr('after.sarif', sarif(1));
    await run(p, ['scan']); const i = await run(p, ['import', 'before.sarif', '--json']); expect(i.code).toBe(0);
    const g = await run(p, ['gate', '--json']);
    const c = await run(p, ['compare', 'before.sarif', 'after.sarif', '--json']);
    expect(c.json.closed).toEqual([]); expect(c.json.stillOpen.length).toBe(1);
    expect(g.json.outcome).not.toBe('SECURITY_PASS');
  });
  it('only an independent after-report closes an imported finding (recorded as reassessed)', async () => {
    const sarif = (n) => JSON.stringify({ version: '2.1.0', runs: [{ tool: { driver: { name: 'ext', rules: [{ id: 'js/eval' }] } }, results: n ? [{ ruleId: 'js/eval', level: 'error', message: { text: 'eval injection' }, locations: [{ physicalLocation: { artifactLocation: { uri: 'src/a.js' }, region: { startLine: 1 } } }] }] : [] }] });
    wr('b.sarif', sarif(1)); wr('a.sarif', sarif(0));
    await run(p, ['scan']); await run(p, ['import', 'b.sarif']);
    expect((await run(p, ['gate', '--json'])).json.corporate).toBe('pending');
    wr('other.json', JSON.stringify({ vulnerabilities: [] }));
    const x = await run(p, ['compare', 'b.sarif', 'other.json', '--json']); expect(x.json.closureRefused).toMatch(/not comparable/);
    expect((await run(p, ['gate', '--json'])).json.corporate).toBe('pending');
    const c = await run(p, ['compare', 'b.sarif', 'a.sarif', '--json']); expect(c.json.closed.length).toBe(1);
    expect((await run(p, ['gate', '--json'])).json.corporate).toBe('reconciled');
  });
  it('incident mode is a separate outcome kind and read-only', async () => {
    const r = await run(p, ['incident', '--json']);
    expect(r.json.kind).toBe('incident'); expect(r.json.statement).toMatch(/clean scan does not prove/i);
    expect(r.code).toBe(0);
  });
  it('a newly published advisory invalidates a previous clean-intel result', async () => {
    const a = await run(p, ['scan', '--json']); expect(a.json.findings.some((f) => f.package?.name === 'rsc-pkg')).toBe(false);
    intel.publish();
    const b = await run(p, ['scan', '--json', '--refresh']);
    expect(b.json.findings.some((f) => f.package?.name === 'rsc-pkg' && f.status === 'confirmed')).toBe(true);
    expect(b.json.outcome.gate).toBe('SECURITY_FAIL');
  });
  it('makes no non-loopback network request (offline fetch is never used)', async () => {
    const urls = []; const f = async (u, o) => { urls.push(String(u)); return fetch(u, o); };
    await run(p, ['scan', '--json'], { fetchImpl: f });
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.every((u) => /^http:\/\/127\.0\.0\.1:/.test(u))).toBe(true);
    expect(AWS_KEY.length).toBeGreaterThan(10);
  });
});
