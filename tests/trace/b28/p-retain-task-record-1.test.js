// @test-size medium
// Lane P retain rows 1-4: every domain command the real `ukit mission` CLI executes leaves its command, its
// evidence owner (session + channel on the cli.command receipt; 12-hex session digest on the verify.run record)
// and its exact resulting status (ok|refused + exit code) in the existing mission task records, driven in a temp
// git project. Cases: 4 (one per row).
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, gitRepo, cliAs, events, graph, writeJson, sessionDigest } from './_p-helpers.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const KEY = 'ownerR';
const CMD = 'node -e "process.exit(0)"';
const receipt = (root, re) => events(root, 'cli.command').filter((e) => re.test(e.data.command));

describe('command, evidence owner and exact status stay in the existing task record', () => {
  it('[V5-14:375] task state, queue and continuation owner commands each retain command, owner and exact status', async () => {
    const root = mkRoot(); gitRepo(root);
    const A = cliAs(root, KEY);
    await A('capture', 'Retain command, evidence owner, and exact resulting status for task state, queue, and continuation owner in the existing task record.');
    expect((await A('verify', 'AC-1', 'test', CMD, '--run')).code).toBe(0); // task state
    expect((await A('plan', 'job', 'start', 'j1', 'test')).code).toBe(0); // queue
    expect((await A('plan', 'job', 'end', 'j1', 'success')).code).toBe(0);
    expect((await A('controller', 'acquire')).code).toBe(0); // continuation owner
    const rec = (await graph(root)).state.acs['AC-1'].evidence[0];
    expect(rec).toMatchObject({ command: CMD, status: 'passed', producer: { engine: expect.any(String), session: sessionDigest(KEY) } });
    const rows = [
      receipt(root, /^verify AC-1 test/), receipt(root, /^plan job start/), receipt(root, /^plan job end/), receipt(root, /^controller acquire/),
    ];
    for (const r of rows) {
      expect(r).toHaveLength(1);
      expect(r[0]).toMatchObject({ engine: 'cli', sessionKey: KEY, data: { status: 'ok', exitCode: 0 } });
    }
    expect(rows[0][0].data.command).toBe(`verify AC-1 test ${CMD} --run`);
    expect(rows[1][0].data.command).toBe('plan job start j1 test');
    expect(rows[2][0].data.command).toBe('plan job end j1 success');
    expect(rows[3][0].data.command).toBe('controller acquire');
    expect(rows[3][0].data.detail).toMatch(/generation 1/);
    const run = events(root, 'verify.run')[0];
    expect(run.data).toMatchObject({ command: CMD, status: 'passed', evidenceOwner: sessionDigest(KEY) });
  });

  it('[V5-14:329] release and operation guards retain command, owner and exact refused/allowed status', async () => {
    const root = mkRoot(); gitRepo(root);
    const A = cliAs(root, KEY);
    await A('capture', 'Retain command, evidence owner, and exact resulting status for existing release and other operation guards in the existing task record.');
    await A('plan', 'set', writeJson(root, 'p.json', { objective: 'ship', releaseGates: ['release-grant'], milestones: [{ id: 'M1', title: 'impl' }] }));
    await A('plan', 'candidate', 'c1', '1.0.0');
    expect((await A('guard', 'npm', 'publish', '--tag', 'latest')).code).toBe(1);
    expect((await A('plan', 'grant', '1.0.0', '--by', 'owner')).code).toBe(0);
    expect((await A('guard', 'npm', 'publish', '--tag', 'latest')).code).toBe(0);
    const g = receipt(root, /^guard npm publish/);
    expect(g.map((r) => [r.engine, r.sessionKey, r.data.status, r.data.exitCode])).toEqual([
      ['cli', KEY, 'refused', 1], ['cli', KEY, 'ok', 0]]);
    expect(g[0].data.detail).toMatch(/release gate unmet .*missing: release-grant/);
    expect(g[1].data.detail).toMatch(/allowed \(publish command; no STOP, gates met\)/);
    const other = [...receipt(root, /^plan set/), ...receipt(root, /^plan candidate/), ...receipt(root, /^plan grant/)];
    expect(other.map((r) => [r.data.status, r.data.exitCode])).toEqual([['ok', 0], ['ok', 0], ['ok', 0]]);
    expect(other.every((r) => r.sessionKey === KEY && r.engine === 'cli')).toBe(true);
  });

  it('[V5-03:375] candidate proof selection and applicable guards retain command, owner and exact status', async () => {
    const root = mkRoot(); gitRepo(root);
    const A = cliAs(root, KEY);
    await A('capture', 'Retain command, evidence owner, and exact resulting status for candidate proof selection and applicable guards in the existing task record.');
    await A('plan', 'set', writeJson(root, 'p.json', { objective: 'ship', releaseGates: ['release-grant'], milestones: [{ id: 'M1', title: 'impl' }] }));
    expect((await A('plan', 'candidate', 'c1', '1.0.0')).code).toBe(0);
    expect((await A('verify', 'AC-1', 'test', CMD, '--run')).code).toBe(0); // proof selection: the executed check is the proof
    expect((await A('guard', 'npm', 'publish', '--tag', 'latest')).code).toBe(1); // applicable guard still unmet
    const cand = receipt(root, /^plan candidate c1/);
    expect(cand[0]).toMatchObject({ engine: 'cli', sessionKey: KEY, data: { command: 'plan candidate c1 1.0.0', status: 'ok', exitCode: 0 } });
    const g = receipt(root, /^guard npm publish/);
    expect(g[0]).toMatchObject({ sessionKey: KEY, data: { status: 'refused', exitCode: 1 } });
    expect(g[0].data.detail).toMatch(/missing: release-grant/);
    const run = events(root, 'verify.run')[0];
    expect(run.data).toMatchObject({ command: CMD, status: 'passed', evidenceOwner: sessionDigest(KEY), ownerStop: null });
    const rec = (await graph(root)).state.acs['AC-1'].evidence[0];
    expect(rec).toMatchObject({ command: CMD, status: 'passed' });
  });

  it('[V5-15:398] obligation scope and actual tests retain command, owner and exact status', async () => {
    const root = mkRoot(); gitRepo(root);
    const A = cliAs(root, KEY);
    await A('capture', 'Retain command, evidence owner, and exact resulting status for applicable obligation scope and actual tests in the existing task record.');
    expect((await A('plan', 'set', writeJson(root, 'p.json', { objective: 'export', revision: 1, milestones: [{ id: 'M1', title: 'impl' }] }))).code).toBe(0);
    expect((await A('verify', 'AC-1', 'test', CMD, '--run')).code).toBe(0);
    const scope = receipt(root, /^plan set/);
    expect(scope[0]).toMatchObject({ engine: 'cli', sessionKey: KEY, data: { status: 'ok', exitCode: 0 } });
    const run = events(root, 'verify.run')[0];
    expect(run.data).toMatchObject({ command: CMD, status: 'passed', evidenceOwner: sessionDigest(KEY) });
    expect(run.data.expected[0]).toMatchObject({ ac: 'AC-1' }); // the obligation the actual test was run for
    const rec = (await graph(root)).state.acs['AC-1'].evidence[0];
    expect(rec).toMatchObject({ command: CMD, status: 'passed', runBound: { exitCode: 0, via: 'run' } });
  });
});
