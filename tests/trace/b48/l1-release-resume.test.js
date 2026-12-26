// Lane 1: a failed release phase does not make the finished ones run again. The real verifier in a small git project, with stand-ins
// for yarn and npm that write down every phase they are asked for. Category: integration, one project per case.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { carriedPhases } from '../../../scripts/release/release-dag.mjs';
import { releaseSteps } from '../../../scripts/release/release-steps.mjs';
import { fakeCoreLaneShell } from '../../helpers/fakeCoreLanes.mjs';
import { cleanup, fixture, guard, tool, verify } from '../../release/w152VerifierHarness.js';

afterAll(cleanup);
const always = releaseSteps.filter((s) => /^(Test design audit|Security check)/.test(s.label)).map((s) => s.label);
const labels = releaseSteps.map((s) => s.label); const core = labels.filter((l) => l.startsWith('Core test suite'));
function project({ lanes = fakeCoreLaneShell() } = {}) {
  const { root, bin } = fixture(); const asked = path.join(bin, 'asked'); const broken = path.join(bin, 'broken'); fs.writeFileSync(asked, '');
  fs.writeFileSync(path.join(root, 'yarn.lock'), 'a@1\n'); fs.mkdirSync(path.join(root, 'node_modules')); fs.writeFileSync(path.join(root, 'node_modules/.yarn-integrity'), 'one\n'); fs.writeFileSync(path.join(root, '.gitignore'), 'node_modules\n');
  execFileSync('git', ['-C', root, 'add', '-A'], { timeout: 20_000 }); execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'one'], { timeout: 20_000 });
  const body = (head) => `${head}\necho "$*" >> '${asked}'\nif [ -f '${broken}' ]; then case "$*" in *"$(cat '${broken}')"*) exit 7;; esac; fi\nexit 0`;
  tool(bin, 'yarn', body(lanes)); tool(bin, 'npm', body(':'));
  // Everything runs and every failure is noted, so that the phase that fails is the only one left open.
  const run = (argv = []) => { fs.writeFileSync(asked, ''); const v = verify(root, bin, { UKIT_VERIFY_NO_TMP_PREFLIGHT: '1', UKIT_VERIFY_NO_LOCK: '1' }, ['--collect-all', ...argv]); return { ...v, asked: fs.readFileSync(asked, 'utf8').split('\n').filter(Boolean), file: path.join(v.evidence, 'result.json') }; };
  return { root, broken, run };
}
const commandOf = (l) => { const s = releaseSteps.find((x) => x.label === l); return s.args.join(' '); };

describe.skipIf(process.platform === 'win32')('a release verification that goes on where it stopped', () => {
  it('UVE:337 when one phase failed, the next run on the same bytes runs that phase and what is always asked again, and its record satisfies the publish guard', () => {
    const p = project(); fs.writeFileSync(p.broken, 'skill:audit:template'); const first = p.run(); expect(first.r.status).not.toBe(0); expect(first.asked).toHaveLength(labels.length);
    expect(first.r.stderr).toContain(`--resume ${first.file}`); fs.rmSync(p.broken);
    const skill = labels.find((l) => l.startsWith('Skill audit')); const second = p.run(['--resume', first.file]); expect(second.r.status, second.r.stderr).toBe(0);
    expect([...second.asked].sort()).toEqual([skill, ...always].map(commandOf).sort());
    expect(second.run.phases.map((x) => x.label)).toEqual(labels); expect(second.run.resumed.carried).toEqual(labels.filter((l) => l !== skill && !always.includes(l)));
    const kept = second.run.phases.find((x) => x.label === core[0]); expect(kept.carriedFrom).toBe(first.file); expect(kept.finishedAt).toBe(first.run.phases.find((x) => x.label === core[0]).finishedAt);
    // The guard accepts the phases and stops at the next requirement, the independent review.
    expect(guard(p.root, second.file).out).toContain('review receipt not found'); expect(guard(p.root, first.file).out).toContain("result is 'failed'");
    // A second failure of the open phase: the run after it still takes the core lanes from where they really ran.
    fs.writeFileSync(p.broken, 'skill:audit:template'); const third = p.run(['--resume', first.file]); expect(third.r.status).not.toBe(0); fs.rmSync(p.broken);
    expect(p.run(['--resume', third.file]).asked.some((a) => a.includes('release-core-batch'))).toBe(false);
  }, 170_000);

  it('UVE:337 nothing is carried over when the files, the installed dependencies or the commit are others', () => {
    const p = project(); fs.writeFileSync(p.broken, 'skill:audit:template'); const first = p.run(); fs.rmSync(p.broken);
    fs.writeFileSync(path.join(p.root, 'node_modules/.yarn-integrity'), 'two\n'); const other = p.run(['--resume', first.file]); expect(other.asked).toHaveLength(labels.length); expect(other.run.resumed).toMatchObject({ carried: [], reason: 'installed is not the same as in the earlier run' });
    fs.writeFileSync(path.join(p.root, 'new.txt'), 'x'); const changed = p.run(['--resume', first.file]); expect(changed.asked).toHaveLength(labels.length); expect(changed.run.resumed.reason).toBe('the files changed since the earlier run'); expect(changed.r.status).toBe(0);
  }, 170_000);

  it('UVE:337 the core lanes stand together: a lane that failed, or a file no lane finished, brings all of them back', () => {
    const p = project(); fs.writeFileSync(p.broken, 'test:release-core-batch 2'); const first = p.run(); fs.rmSync(p.broken);
    const second = p.run(['--resume', first.file]); expect(second.r.status).toBe(0); expect([...second.asked].sort()).toEqual([...core, ...always].map(commandOf).sort());
    const q = project({ lanes: fakeCoreLaneShell(3, 2) }); fs.writeFileSync(q.broken, 'skill:audit:template'); const open = q.run(); fs.rmSync(q.broken);
    expect(q.run(['--resume', open.file]).asked.filter((a) => a.includes('release-core-batch'))).toHaveLength(core.length);
  }, 170_000);
});

describe('which phase of an earlier run counts', () => {
  const at = 1_800_000_000_000; const invocation = { node: 'v1', platform: 'p', arch: 'a', osRelease: '1', gitHead: 'h', installed: 'i', config: {} };
  const passed = (s) => ({ label: s.label, command: s.command, args: s.args, nativeExitCode: 0, terminationReason: 'native-exit', signal: null, candidate: 'c', candidateBefore: 'c', candidateAfter: 'c', finishedAt: new Date(at - 1000).toISOString() });
  const ask = (change = (r) => r, o = {}) => { const previous = change({ result: 'failed', candidate: 'c', invocation: { ...invocation }, phases: releaseSteps.map(passed) }); return carriedPhases({ steps: releaseSteps, previous, candidate: 'c', invocation, coreDone: () => true, now: at, ...o }); };
  const count = (r) => r.phases.filter(Boolean).length; const all = labels.length - always.length; const one = labels.indexOf(labels.find((l) => l.startsWith('Artifact smoke')));
  it('UVE:337 a phase counts only with a native pass of the same command on the same bytes, not older than a day', () => {
    expect(count(ask())).toBe(all);
    for (const bad of [{ nativeExitCode: 1 }, { nativeExitCode: null }, { terminationReason: 'phase-deadline' }, { signal: 'SIGTERM' }, { candidateAfter: 'd' }, { candidateBefore: 'd' }, { candidate: 'd' }, { args: ['other'] }, { command: 'other' }, { finishedAt: new Date(at - 25 * 3600 * 1000).toISOString() }, { finishedAt: new Date(at + 60_000).toISOString() }, { finishedAt: 'x' }]) {
      const r = ask((p) => { Object.assign(p.phases[one], bad); return p; }); expect([r.phases[one], count(r)], JSON.stringify(bad)).toEqual([null, all - 1]);
    }
  });
  it('UVE:337 another toolchain, other settings, a run that passed or a record without phases carries nothing', () => {
    for (const k of ['node', 'platform', 'arch', 'osRelease', 'gitHead', 'installed']) { expect(count(ask((p) => { p.invocation[k] = 'x'; return p; })), k).toBe(0); expect(count(ask((p) => { delete p.invocation[k]; return p; })), k).toBe(0); }
    expect(count(ask((p) => { p.invocation.config = { UKIT_VERIFY_X: '1' }; return p; }))).toBe(0); expect(count(ask((p) => ({ ...p, result: 'passed' })))).toBe(0); expect(count(ask(() => ({})))).toBe(0); expect(count(ask(() => null))).toBe(0);
    expect(count(ask(undefined, { coreDone: () => false }))).toBe(all - core.length);
    // The core tests of a run that took them from GitHub do not count for one that runs them here.
    expect(count(ask((p) => { p.invocation.coreTests = 'whole suite on GitHub'; return p; }, { invocation: { ...invocation, coreTests: 'this machine' } }))).toBe(all - core.length);
  });
});
