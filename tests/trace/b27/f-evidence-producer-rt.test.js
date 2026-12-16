// @test-size small
// b27 lane F (command, evidence owner, exact status): real `ukit mission` CLI + capture hook on a temp git project; the engine comes from the host env markers
// (stubbed per case and restored). 8 cases.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanRoots } from '../../mission/_wp3-helpers.js';
import { cli, hash12, hostAs, produce, project, RUN } from './_f-helpers.js';
import { loadGraph } from '../../mission/_wp3-helpers.js';
import { readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { candidateOf } from '../../../template_project/.claude/ukit/runtime/mission/evidence.mjs';

beforeEach(() => { process.exitCode = 0; });
afterEach(() => { cleanRoots(); vi.unstubAllEnvs(); process.exitCode = 0; });

const RT_ROWS = [
  ['V5-14:375', 'Retain command, evidence owner, and exact resulting status for task state, queue, and continuation owner in the existing task record.', 'RT-task-state'],
  ['V5-14:329', 'Retain command, evidence owner, and exact resulting status for existing release and other operation guards in the existing task record.', 'RT-release-guards'],
  ['V5-03:375', 'Retain command, evidence owner, and exact resulting status for candidate proof selection and applicable guards in the existing task record.', 'RT-candidate-proof'],
  ['V5-15:398', 'Retain command, evidence owner, and exact resulting status for applicable obligation scope and actual tests in the existing task record.', 'RT-obligation-scope'],
  ['V5-03:398', 'Retain command, evidence owner, and exact resulting status for V5-14 interaction and guard enforcement in the existing task record.', 'RT-interaction'],
  ['V5-14:352', 'Retain command, evidence owner, and exact resulting status for decision and grant applicability in the existing task record.', 'RT-grant'],
  ['V5-15:352', 'Retain command, evidence owner, and exact resulting status for precise source read and edit on current candidate in the existing task record.', 'RT-source-edit'],
];

describe('b27 F: retained command, evidence owner and status', () => {
  it.each([...RT_ROWS])('[%s] %s [%s]', async (_item, text) => {
    hostAs({ CLAUDECODE: '1' });
    const raw = `claude-session-${_item}`;
    const { c, ac, run } = await produce(text, raw);
    const head = candidateOf(c.projectRoot).head;
    expect(head).toMatch(/^[0-9a-f]{40}$/);
    // the existing journal record keeps the command, the evidence owner and the exact resulting status
    expect(run).toHaveLength(1);
    expect(run[0].data).toMatchObject({
      invocation: RUN,
      status: 'passed',
      evidenceOwner: hash12(raw),
      producer: { engine: 'claude-code', session: hash12(raw), via: 'mission-verify' },
      observed: { exitCode: 0, timedOut: false },
      candidate: { head },
      env: { platform: process.platform, arch: process.arch },
    });
    expect(run[0].data.expected[0]).toMatchObject({ ac: 'AC-1' });
    expect(JSON.stringify(run[0].data)).not.toContain(raw);
    // the task's AC carries the same owner and the exact status it reached
    expect(ac.status).toBe('verified');
    expect(ac.evidence[0]).toMatchObject({ ref: RUN, candidate: { head }, producer: { session: hash12(raw) }, runBound: { exitCode: 0, via: 'run' } });
    expect(ac.evidence[0].env.platform).toBe(process.platform);
  });

  it('[V5-14:375/failed] a failed executed check keeps command, evidence owner and the exact failed status in the journal and records no proof', async () => {
    hostAs({ CLAUDECODE: '1' });
    const raw = 'claude-session-failed';
    const c = await project(RT_ROWS[0][1], raw);
    const fail = await cli(c, 'verify', 'AC-1', 'test', 'node -e "process.exit(3)"', '--run');
    expect(fail.code).toBe(1);
    const ev = readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'verify.run');
    expect(ev).toHaveLength(1);
    expect(ev[0].data).toMatchObject({ invocation: 'node -e "process.exit(3)"', status: 'failed', evidenceOwner: hash12(raw), observed: { exitCode: 3 } });
    expect((await loadGraph(c)).state.acs['AC-1'].evidence || []).toEqual([]);
  });
});
