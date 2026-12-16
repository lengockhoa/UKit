// @test-size small
// b24 lane E: the completion evaluator (`mission verify --run` + close-check) records the actual environment, invocation,
// expected result, observed result and terminal status; a failing run is recorded (as a run record, never as evidence) and refused (446, V5-10). 2 cases, real CLI in-process.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, feed, loadGraph } from '../../mission/_wp3-helpers.js';
import { closureCheck } from '../../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { candidateOf, envOf } from '../../../template_project/.claude/ukit/runtime/mission/evidence.mjs';
import { readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const git = (c, ...a) => execFileSync('git', a, { cwd: c.projectRoot, encoding: 'utf8' }).trim();
const cli = async (c, ...argv) => { const lines = []; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); return lines.join('\n'); };
async function repo() {
  const c = await setup();
  git(c, 'init', '-q'); git(c, 'config', 'user.email', 'b24@example.invalid'); git(c, 'config', 'user.name', 'b24');
  fs.writeFileSync(path.join(c.projectRoot, '.gitignore'), '.ukit\n');
  fs.writeFileSync(path.join(c.projectRoot, 'a.js'), 'x\n');
  git(c, 'add', '.'); git(c, 'commit', '-qm', 'init');
  await feed(c, 'Add pagination to the audit table.');
  return c;
}
const runRecords = (c) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'verify.run').map((e) => e.data);
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });

describe('the evaluator run record', () => {
  it('[b24-446-pass] a run that passes records environment, the executed command, the AC it must satisfy, the observed exit and sha, and a verified terminal status', async () => {
    const c = await repo();
    const g0 = await loadGraph(c);
    const ac0 = Object.values(g0.state.acs)[0];
    const expected = g0.acText(ac0); // the expected result: what the AC demands
    expect(expected).toMatch(/pagination/i);
    const cmd = 'node -e "console.log(\'pagination 2 passed\')"';
    const out = await cli(c, 'verify', ac0.id, 'test', cmd, '--run');
    expect(out).toContain(`verified ${ac0.id} by test ${cmd}`);
    const ev = (await loadGraph(c)).state.acs[ac0.id].evidence[0];
    expect(ev.env).toEqual(envOf()); // environment
    expect(ev.candidate).toEqual(candidateOf(c.projectRoot));
    expect(ev.ref).toBe(cmd); // invocation
    expect(ev.runBound).toMatchObject({ exitCode: 0, via: 'run' }); // observed result: the exit code of the run that was executed here
    expect(ev.runBound.sha256).toMatch(/^[0-9a-f]{12}$/);
    expect((await loadGraph(c)).state.acs[ac0.id].status).toBe('verified'); // terminal status
    const [rec] = runRecords(c); // the durable run record carries all five facts
    expect(runRecords(c)).toHaveLength(1);
    expect(rec).toMatchObject({ target: ac0.id, invocation: cmd, env: envOf(), candidate: candidateOf(c.projectRoot), status: 'passed',
      observed: { exitCode: 0, timedOut: false, sha256: ev.runBound.sha256 }, expected: [{ ac: ac0.id, text: expected.slice(0, 200) }] });
    expect(await check(c)).toMatchObject({ verdict: 'closable', audit: [expect.objectContaining({ outcome: 'satisfied' })] });
  });
  it('[b24-446-fail] a run that fails is refused with its observed exit code, is recorded as a failed run (env, invocation, expected, observed, status) yet never as evidence, and the AC stays unverified', async () => {
    const c = await repo();
    const ac0 = Object.values((await loadGraph(c)).state.acs)[0];
    const out = await cli(c, 'verify', ac0.id, 'test', 'node -e "process.exit(3)"', '--run');
    expect(out).toMatch(/refused - `node -e "process.exit\(3\)"` exited 3; no evidence recorded/);
    expect(process.exitCode).toBe(1);
    const ac = (await loadGraph(c)).state.acs[ac0.id];
    expect(ac.status).not.toBe('verified');
    expect(ac.evidence || []).toHaveLength(0); // never evidence
    const recs = runRecords(c); // but the failing run itself is durably recorded
    expect(recs).toHaveLength(1);
    expect(recs[0]).toMatchObject({ target: ac0.id, invocation: 'node -e "process.exit(3)"', env: envOf(), candidate: candidateOf(c.projectRoot), status: 'failed',
      observed: { exitCode: 3, timedOut: false, sha256: expect.stringMatching(/^[0-9a-f]{12}$/) }, expected: [{ ac: ac0.id, text: expect.stringMatching(/pagination/i) }] });
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.audit[0]).toMatchObject({ outcome: 'unverified' });
  });
});
