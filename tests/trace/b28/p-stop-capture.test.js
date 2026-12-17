// @test-size small
// Lane P capture rows: when a verified owner STOP stands for the exact task, the real `ukit mission verify --run`
// capture record retains the actual candidate (fixture HEAD), the host/environment, the inputs (invocation) and
// the terminal result, bound to the standing STOP (ownerStop prompt); the STOP control itself stays effective and
// every refused guard keeps its exact recorded status (no false release by a bare acknowledgement). Cases: 2.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, gitRepo, cliAs, withEnv, events, graph, sessionDigest } from './_p-helpers.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const KEY = 'sess-stop';
const CMD = 'node -e "process.exit(0)"';

async function stoppedMission() {
  const root = mkRoot();
  const head = gitRepo(root);
  const A = cliAs(root, KEY);
  await A('capture', 'Add the export dialog to src/export.js and wire the import view in src/import.js');
  await A('capture', 'stop'); // verified owner STOP stands for this exact mission
  fs.writeFileSync(path.join(root, 'f.js'), 'const marker = "v1";\n');
  await withEnv({ UKIT_HARNESS: 'omp' }, async () => {
    expect((await A('verify', 'AC-1', 'test', CMD, '--run')).code).toBe(0);
  });
  return { root, head, A };
}

describe('capture under a standing owner STOP', () => {
  it('[V5-09:253] the verify.run capture retains actual candidate, host, inputs and terminal result, bound to the exact STOP', async () => {
    const { root, head } = await stoppedMission();
    const run = events(root, 'verify.run');
    expect(run).toHaveLength(1);
    const d = run[0].data;
    expect(d.ownerStop).toBe('P-2'); // the standing owner STOP prompt, bound to this exact capture
    expect(d.candidate.head).toBe(head); // actual candidate = the real fixture HEAD
    expect(d.env.platform).toBe(process.platform); // host/environment
    expect(d.invocation).toBe(CMD); // inputs
    expect(d.observed).toMatchObject({ exitCode: 0, timedOut: false }); // terminal result
    expect(d.status).toBe('passed');
    expect(d.producer).toMatchObject({ engine: 'omp', session: sessionDigest(KEY) });
    const rec = (await graph(root)).state.acs['AC-1'].evidence[0];
    expect(rec.ownerStop).toBe('P-2'); // the persisted evidence carries the same binding
    expect(rec.candidate.head).toBe(head);
    expect(rec.status).toBe('passed');
  });

  it('[V5-09:428] the control stays effective across the capture: refusals keep their exact status, a bare acknowledgement releases nothing', async () => {
    const { root, A } = await stoppedMission();
    expect((await A('guard', 'git', 'push', 'origin', 'main')).code).toBe(1); // effective under the standing STOP
    await A('capture', 'ok'); // bare acknowledgement: no resume verb, the STOP stays
    expect((await A('guard', 'git', 'push', 'origin', 'main')).code).toBe(1);
    await A('capture', 'continue: implement the export dialog now'); // a real work order lifts the STOP
    expect((await A('guard', 'git', 'push', 'origin', 'main')).code).toBe(0);
    const g = events(root, 'cli.command').filter((e) => /^guard git push/.test(e.data.command));
    expect(g.map((r) => [r.sessionKey, r.data.status, r.data.exitCode])).toEqual([['sess-stop', 'refused', 1], ['sess-stop', 'refused', 1], ['sess-stop', 'ok', 0]]);
    expect(g[0].data.detail).toMatch(/owner STOP is in effect/);
    expect(g[1].data.detail).toMatch(/owner STOP is in effect/); // the ack produced no false release
    expect(g[2].data.detail).toMatch(/allowed/);
    // the capture record and the refusals share one journal order: STOP bound before the guards
    const run = events(root, 'verify.run')[0];
    expect(run.data.ownerStop).toBe('P-2');
    const stopReleases = events(root, 'prompt').filter((e) => e.data.origin === 'user').length;
    expect(stopReleases).toBe(4); // work order, STOP, bare ack, real resume — all journaled, only the last resumes
  });
});
