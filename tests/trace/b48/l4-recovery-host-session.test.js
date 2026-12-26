// V5-08, found by a recorded live run: Claude Code exports its session to the shell, but every `ukit mission ...` it typed ran as one
// shared session, so its background test never joined the task's goal and two sessions could hold the same lease. Packed package,
// installed hooks and command; nothing here passes --session unless the case says so.
import { beforeAll, describe, expect, it } from 'vitest';
import { hostSessionOf } from '../../../src/cli/commands/mission.js';
import { host } from './l5-admission.js';
import { mkBase, packPrefix, ukit } from './l5-installed.js';
import { MASTER, shipProject } from './l5-recovery-drive.js';

const at = {};
beforeAll(() => {
  const base = mkBase('hosts'); const prefix = packPrefix(base); const { root } = shipProject(base, 'app', prefix); const [a, b] = ['claude-a', 'claude-b'].map((n) => host(prefix, root, n));
  const typed = (env, ...x) => { const r = ukit(prefix, root, ['mission', ...x], env); return { exit: r.status, out: r.stdout + r.stderr }; }; const claude = (sid) => ({ CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: sid });
  a.say(MASTER); a.agent('d1', 'Add sum'); b.hook('SessionStart', null, { source: 'startup' }); b.say('tiếp tục'); at.mission = [a.active(), b.active()];
  at.job = typed(claude('claude-a'), 'job', 'start', 'soak', 'npm run test:soak', '--pid', String(process.pid)); at.jobEvent = a.events().find((e) => e.kind === 'goal.job'); at.seenByB = typed(claude('claude-b'), 'job', 'status');
  at.codex = typed({ ...claude('claude-a'), CODEX_THREAD_ID: 't1' }, 'job', 'start', 'cx', 'npm test'); at.unknown = typed(claude('never-seen'), 'job', 'start', 'un', 'npm test'); at.named = typed(claude('claude-b'), 'job', 'start', 'nm', 'npm run test:sum', '--session', 'claude-a');
  at.lease = [typed(claude('claude-a'), 'controller', 'acquire'), typed(claude('claude-b'), 'controller', 'acquire'), typed(claude('claude-b'), 'plan', 'intent', 'M1', 'send mail', 'mail')]; at.status = typed(claude('claude-b'), 'controller', 'status');
}, 600_000);

describe('V5-08 commands typed inside a Claude Code session', () => {
  it('V5-08:080 the background test an agent registers joins the goal of its own session, and the next session sees whose it is', () => {
    expect(at.job).toMatchObject({ exit: 0, out: expect.stringContaining('job soak started on goal') }); expect(at.jobEvent).toMatchObject({ sessionKey: 'claude-a', engine: 'claude', data: { taskId: 'soak', command: 'npm run test:soak' } });
    expect(at.mission[1]).toBe(at.mission[0]); expect(at.seenByB.out).toContain('job soak (started by session claude-a) running');
  });
  it('V5-08:336 two Claude Code sessions are two holders: the second gets neither the lease nor the side effect', () => {
    expect(at.lease.map((r) => r.exit)).toEqual([0, 1, 1]); expect(at.status.out).toContain('claude-a');
  });
  it('V5-08 a Codex thread, a session UKit never saw and an explicit --session behave as before', () => {
    for (const r of [at.codex, at.unknown]) expect(r.out).toContain('not attached (no-goal'); expect(at.named.out).toContain('job nm started on goal');
  });
  it('V5-08 the caller is taken from what the host exports, and two hosts at once name nobody', () => {
    const c = { CLAUDE_CODE_SESSION_ID: 'c' }; expect(hostSessionOf(c)).toEqual({ key: 'c', engine: 'claude' }); for (const k of ['OMP_SESSION_ID', 'PI_SESSION_ID']) expect(hostSessionOf({ [k]: 'o' })).toEqual({ key: 'o', engine: 'omp' });
    for (const e of [{}, { ...c, OMP_SESSION_ID: 'o' }, { ...c, PI_SESSION_ID: 'o' }, { PI_SESSION_ID: '' }, { ...c, CODEX_THREAD_ID: 't' }, { ...c, UKIT_HARNESS: 'codex' }, { ...c, UKIT_HARNESS: 'omp' }]) expect(hostSessionOf(e)).toBe(null); expect(hostSessionOf({ ...c, OMP_SESSION_ID: 'o', UKIT_HARNESS: 'claude-code' })).toEqual({ key: 'c', engine: 'claude' });
  });
});
