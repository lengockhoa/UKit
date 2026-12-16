// @test-size small
// b27 lane E: drives the real `ukit mission guard|controller|verify|dispatch|plan next` CLI in-process with the real mission
// journal in a temp project. Proves operation guards under STOP and release gates (V5-14:340), shared root ownership of
// admission/decision/execution through the controller lease (V5-14:384) and the recorded step result variation (V5-14:373). 3 cases.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, cliAs, WORK, writeJson } from '../b25/_e-helpers.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });

describe('b27 E: operation guards, controller ownership and step results', () => {
  it('[e-14-340] guard refuses commit/push and publish while an owner STOP stands, allows git after the owner resumes, still refuses a publish whose release gates are unmet, and ignores non-guarded commands', async () => {
    const root = mkRoot(); const A = cliAs(root, 'ownerA');
    await A('capture', WORK);
    await A('plan', 'set', writeJson(root, 'plan.json', { objective: 'export', milestones: [{ id: 'M1', title: 'build' }] }));
    await A('plan', 'candidate', 'cand-1', '1.0.0');
    await A('capture', 'stop');
    for (const cmd of [['git', 'push', 'origin', 'main'], ['git', 'commit', '-m', 'x'], ['npm', 'publish', '--tag', 'next']]) {
      const r = await A('guard', ...cmd);
      expect([cmd[0], r.code]).toEqual([cmd[0], 1]);
      expect(r.out).toContain('REFUSED - owner STOP is in effect');
    }
    expect((await A('guard', 'ls', '-la')).code).toBe(0);
    await A('capture', 'implement the settings page in src/settings.js');
    const push = await A('guard', 'git', 'push', 'origin', 'main');
    expect([push.code, push.out]).toEqual([0, '[UKit] mission guard: allowed (git command; no STOP, gates met).']);
    // The release gate is a different guard: without the required evidence a publish stays refused although no STOP stands.
    const pub = await A('guard', 'npm', 'publish', '--tag', 'next');
    expect(pub.code).toBe(1);
    expect(pub.out).toContain('REFUSED - release gate unmet (not-eligible; missing:');
    expect(pub.out).not.toContain('owner STOP');
  });

  it('[e-14-384] only the controller lease holder admits (dispatch), decides (plan write) and executes (verify) on the mission: a second session is refused at each of the three and the holder is allowed', async () => {
    const root = mkRoot(); const A = cliAs(root, 'ownerA'); const B = cliAs(root, 'ownerB');
    await A('capture', WORK);
    expect((await A('controller', 'acquire')).out).toContain('controller acquire ok (generation 1)');
    const admission = await B('dispatch', 'start', 'x1', 'blocked brief');
    expect(admission.out).toContain('not recorded (controller-held)');
    const decision = await B('plan', 'next', 'do the thing');
    expect(decision.code).toBe(1);
    expect(decision.out).toContain('another session holds the controller lease');
    const exec = await B('verify', 'all', 'receipt', 'looks-fine');
    expect(exec.code).toBe(1);
    expect(exec.out).toContain('refused (controller-held): another session holds the controller lease for this mission; only the controller may record evidence.');
    // the holder acts on the very same mission: admission, decision and execution all pass for it
    expect((await A('dispatch', 'start', 'x1', 'owner brief')).out).toContain('dispatch x1 on goal');
    expect((await A('plan', 'next', 'do the thing')).out).toContain('next action set');
    expect((await A('verify', 'all', 'receipt', 'looks-fine')).out).not.toContain('refused (controller-held)');
    expect((await A('controller', 'status')).out).toContain('controller ownerA generation 1 active');
  });

  it('[e-14-373] the step result is a material input: --result fail and --result ok leave different trace and last-step lines, a missing --verified or an unknown result is refused', async () => {
    const root = mkRoot(); const cli = cliAs(root, 'ownerA');
    await cli('capture', WORK);
    await cli('plan', 'set', writeJson(root, 'plan.json', { objective: 'export', milestones: [{ id: 'M1', title: 'build' }] }));
    expect((await cli('plan', 'next', 'run the suite', '--verified', 'ran the suite once', '--result', 'fail')).out).toContain('next action set');
    expect((await cli('plan', 'trace')).out).toContain('1. [fail] next: (none recorded) -> executed: ran the suite once');
    expect((await cli('plan', 'show')).out).toContain('-> executed "ran the suite once" -> fail');
    expect((await cli('plan', 'next', 'run the suite again', '--verified', 'ran the suite twice', '--result', 'ok')).out).toContain('next action set');
    const trace = (await cli('plan', 'trace')).out;
    expect(trace).toContain('2. [ok] next: run the suite -> executed: ran the suite twice');
    expect(trace).toContain('1. [fail]');
    expect((await cli('plan', 'show')).out).toContain('-> executed "ran the suite twice" -> ok');
    // validation of the input itself
    const bad = await cli('plan', 'next', 'x', '--verified', 'y', '--result', 'maybe');
    expect([bad.code, bad.out]).toEqual([1, '[UKit] mission: plan next action set failed (invalid-result).']);
    const bare = await cli('plan', 'next', 'x', '--result', 'ok');
    expect(bare.code).toBe(1);
    expect(bare.out).toContain('invalid-result');
    expect((await cli('plan', 'trace')).out.split('\n')).toHaveLength(2);
  });
});
