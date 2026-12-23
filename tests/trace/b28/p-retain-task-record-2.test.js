// @test-size medium
// Lane P retain rows 5-7: V5-14 interaction/guard enforcement, decision and grant applicability, configured
// review policy — each domain command retains command, evidence owner and exact status in the existing records.
// Cases: 3.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, gitRepo, cliAs, events, graph, writeJson, sessionDigest } from './_p-helpers.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const KEY = 'ownerR2';
const receipt = (root, re) => events(root, 'cli.command').filter((e) => re.test(e.data.command));

describe('command, evidence owner and exact status stay in the existing task record', () => {
  it('[V5-03:398] controller interaction and guard enforcement retain owner and refused/allowed status per session', async () => {
    const root = mkRoot(); gitRepo(root);
    const A = cliAs(root, KEY); const B = cliAs(root, 'intruder2');
    await A('capture', 'Retain command, evidence owner, and exact resulting status for V5-14 interaction and guard enforcement in the existing task record.');
    expect((await A('controller', 'acquire')).code).toBe(0);
    expect((await B('controller', 'acquire')).code).toBe(1);
    expect((await B('verify', 'AC-1', 'test', 'node -e "process.exit(0)"', '--run')).code).toBe(1);
    expect((await A('guard', 'git', 'push', 'origin', 'main')).code).toBe(0);
    const bAcq = receipt(root, /controller acquire/).filter((e) => e.sessionKey === 'intruder2');
    expect(bAcq[0]).toMatchObject({ engine: 'cli', sessionKey: 'intruder2', data: { status: 'refused', exitCode: 1 } });
    expect(bAcq[0].data.detail).toMatch(/held by/);
    const bVerify = receipt(root, /^verify AC-1/).filter((e) => e.sessionKey === 'intruder2');
    expect(bVerify[0]).toMatchObject({ data: { status: 'refused', exitCode: 1 } });
    expect(bVerify[0].data.detail).toMatch(/another session holds the controller lease/);
    const aGuard = receipt(root, /^guard git push/).filter((e) => e.sessionKey === KEY);
    expect(aGuard[0]).toMatchObject({ engine: 'cli', sessionKey: KEY, data: { command: 'guard git push origin main', status: 'ok', exitCode: 0 } });
    expect(events(root, 'verify.run')).toHaveLength(0); // the refused foreign verify never ran, never recorded
  });

  it('[V5-14:352] decision and grant applicability retain command, owner and exact refused/allowed status', async () => {
    const root = mkRoot(); gitRepo(root);
    const A = cliAs(root, KEY);
    await A('capture', 'Retain command, evidence owner, and exact resulting status for decision and grant applicability in the existing task record.');
    await A('plan', 'set', writeJson(root, 'p.json', { objective: 'ship', releaseGates: ['release-grant'], milestones: [{ id: 'M1', title: 'impl' }] }));
    await A('plan', 'candidate', 'c1', '1.0.0');
    expect((await A('guard', 'npm', 'publish', '--tag', 'latest')).code).toBe(1);
    expect((await A('plan', 'decision', 'D1', 'ship export first', '--task', 'T-1', '--req', 'R-1')).code).toBe(0);
    expect((await A('plan', 'grant', '1.0.0', '--by', 'owner')).code).toBe(0);
    expect((await A('guard', 'npm', 'publish', '--tag', 'latest')).code).toBe(0);
    const g = receipt(root, /^guard npm publish/);
    expect(g.map((r) => [r.sessionKey, r.data.status, r.data.exitCode])).toEqual([[KEY, 'refused', 1], [KEY, 'ok', 0]]);
    expect(g[0].data.detail).toMatch(/missing: release-grant/);
    const dec = receipt(root, /^plan decision D1/);
    expect(dec[0]).toMatchObject({ sessionKey: KEY, data: { command: 'plan decision D1 ship export first --task T-1 --req R-1', status: 'ok', exitCode: 0 } });
    const grant = receipt(root, /^plan grant 1\.0\.0/);
    expect(grant[0]).toMatchObject({ sessionKey: KEY, data: { status: 'ok', exitCode: 0 } });
    // the grant itself is applicability-bound: it names the version it authorizes
    expect(events(root, 'evidence.add').some((e) => e.data.kind === 'release-grant' && e.data.ref === 'publish@1.0.0')).toBe(true);
  });

  it('[V5-07:375] configured review policy and close verdicts retain command, owner and exact status', async () => {
    const root = mkRoot(); gitRepo(root);
    const A = cliAs(root, KEY);
    await A('capture', 'Retain command, evidence owner, and exact resulting status for configured plugin availability and review policy in the existing task record.');
    await A('plan', 'set', writeJson(root, 'p.json', { objective: 'ship', releaseGates: ['review'], milestones: [{ id: 'M1', title: 'impl' }] }));
    expect((await A('close-check')).code).toBe(1); // the configured review gate is unmet
    expect((await A('verify', 'all', 'review', 'owner reviewed export and import')).code).toBe(0);
    expect((await A('close-check')).code).toBe(0);
    const cc = receipt(root, /^close-check/);
    expect(cc.map((r) => [r.sessionKey, r.engine, r.data.status, r.data.exitCode])).toEqual([[KEY, 'cli', 'refused', 1], [KEY, 'cli', 'ok', 0]]);
    expect(cc[0].data.detail).toMatch(/not-closable .*no verified AC evidence/);
    expect(cc[1].data.detail).toMatch(/closable/);
    const rev = receipt(root, /^verify all review/);
    expect(rev[0]).toMatchObject({ sessionKey: KEY, data: { status: 'ok', exitCode: 0 } });
    const ev = (await graph(root)).state.acs['AC-1'].evidence[0];
    expect(ev.kind).toBe('review'); // a review record carries its producer too; words alone are 'claimed', never an observed result
    expect(ev.status).toBe('claimed');
    expect(ev.producer.session).toBe(sessionDigest(KEY));
    expect(events(root, 'cli.command').find((e) => /^plan set/.test(e.data.command)).data.status).toBe('ok');
  });
});
