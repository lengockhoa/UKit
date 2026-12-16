// @test-size small
// b27 lane F (engines, generation, old records, detail): real `ukit mission` CLI + capture hook on a temp git project; the engine comes from the host env markers
// (stubbed per case and restored). 7 cases.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanRoots } from '../../mission/_wp3-helpers.js';
import { cli, hash12, hostAs, produce, project, RUN } from './_f-helpers.js';
import { loadGraph } from '../../mission/_wp3-helpers.js';
import { appendEvent } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { acquireController } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { producerOf, producerLabel } from '../../../template_project/.claude/ukit/runtime/mission/evidence.mjs';

beforeEach(() => { process.exitCode = 0; });
afterEach(() => { cleanRoots(); vi.unstubAllEnvs(); process.exitCode = 0; });

const ROW0 = 'Identify the canonical evidence producer for task recovery across compaction and keep diagnostic observations linked to that producer.';
describe('b27 F: producer across engines and old records', () => {
  it('[generation] with a controller lease held by this session the producer carries its integer generation', async () => {
    hostAs({ CLAUDECODE: '1' });
    const c = await project(ROW0, 'lease-session');
    const lease = await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
    expect(lease.ok).toBe(true);
    expect((await cli(c, 'verify', 'AC-1', 'test', RUN, '--run')).code).toBe(0);
    const ac = (await loadGraph(c)).state.acs['AC-1'];
    expect(ac.evidence[0].producer.generation).toBe(lease.generation);
    expect(Number.isInteger(lease.generation)).toBe(true);
    const rep = JSON.parse((await cli(c, 'close-check', '--json')).out);
    expect(rep.evidence[0].producer).toBe(`claude-code/${hash12('lease-session')} gen ${lease.generation}`);
  });

  it('[engine-codex] under a Codex host the producer engine is codex and the session is still the hash', async () => {
    hostAs({ CODEX_SANDBOX: 'seatbelt' });
    const { ac } = await produce(ROW0, 'codex-session-1');
    expect(ac.evidence[0].producer).toMatchObject({ engine: 'codex', session: hash12('codex-session-1') });
  });

  it('[engine-omp] under an omp host the producer engine is omp', async () => {
    hostAs({ OMP_SESSION_ID: 'x' });
    const { ac } = await produce(ROW0, 'omp-session-1');
    expect(ac.evidence[0].producer).toMatchObject({ engine: 'omp', session: hash12('omp-session-1') });
  });

  it('[engine-unknown] with no host marker the engine is unknown and nothing throws', async () => {
    hostAs({});
    const { ac, ok } = await produce(ROW0, 'plain-session-1');
    expect(ok.code).toBe(0);
    expect(ac.evidence[0].producer.engine).toBe('unknown');
  });

  it('[producerOf] is bounded: no key gives a null session, a non-integer generation gives null, and no input throws', () => {
    expect(producerOf({ env: {} })).toEqual({ engine: 'unknown', session: null, generation: null, via: 'mission-verify' });
    expect(producerOf({ sessionKey: 'k', generation: '7', env: { CLAUDECODE: '1' } })).toMatchObject({ engine: 'claude-code', generation: null });
    expect(producerOf({ sessionKey: 'k', generation: 7, env: { CODEX_HOME: '/x' } })).toMatchObject({ engine: 'codex', generation: 7 });
    expect(() => producerOf()).not.toThrow();
  });

  it('[old-record] an evidence record written before the producer field still loads and renders as unknown (pre-5.2.70)', async () => {
    hostAs({ CLAUDECODE: '1' });
    const c = await project(ROW0, 'legacy-session');
    const taskId = (await loadGraph(c)).state.acs['AC-1'].taskId;
    // an old-format ac.update event (no producer field) appended to the real journal
    await appendEvent(c.projectRoot, c.missionId, { kind: 'ac.update', dedupeKey: 'legacy:1', sessionKey: c.sessionKey, data: { id: 'AC-1', evidence: { kind: 'test', ref: 'legacy-check', ts: 1, taskId, taskRevision: 1 } } });
    const ev = (await loadGraph(c)).state.acs['AC-1'].evidence;
    expect(ev).toHaveLength(1);
    expect(ev[0].producer).toBeUndefined();
    const rep = JSON.parse((await cli(c, 'close-check', '--json')).out);
    expect(rep.evidence).toEqual([expect.objectContaining({ ref: 'legacy-check', producer: 'unknown (pre-5.2.70)' })]);
  });

  it('[detail] mission detail AC shows each evidence producer label and labels rejected records diagnostic (not proof)', async () => {
    hostAs({ CLAUDECODE: '1' });
    const { c } = await produce(ROW0, 'detail-session');
    const d = JSON.parse((await cli(c, 'detail', 'AC-1')).out);
    expect(d.evidence[0].producerLabel).toBe(`claude-code/${hash12('detail-session')} gen n/a`);
    expect(d.rejected[0]).toMatchObject({ label: 'diagnostic (not proof)', reason: 'unavailable-evidence' });
  });
});
