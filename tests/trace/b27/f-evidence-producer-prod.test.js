// @test-size small
// b27 lane F (canonical producer + linked diagnostics): real `ukit mission` CLI + capture hook on a temp git project; the engine comes from the host env markers
// (stubbed per case and restored). 7 cases.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanRoots } from '../../mission/_wp3-helpers.js';
import { cli, hash12, hostAs, produce, project, RUN } from './_f-helpers.js';
import { loadGraph } from '../../mission/_wp3-helpers.js';

beforeEach(() => { process.exitCode = 0; });
afterEach(() => { cleanRoots(); vi.unstubAllEnvs(); process.exitCode = 0; });

const ROWS = [
  ['V5-17:175', 'Identify the canonical evidence producer for task recovery across compaction and keep diagnostic observations linked to that producer.', 'PROD-recovery'],
  ['V5-19:053', 'Identify the canonical evidence producer for authoritative state and telemetry ownership and keep diagnostic observations linked to that producer.', 'PROD-state'],
  ['V5-17:236', 'Identify the canonical evidence producer for integrated validation and report and keep diagnostic observations linked to that producer.', 'PROD-report'],
  ['V5-14:236', 'Identify the canonical evidence producer for complete four-case acceptance and keep diagnostic observations linked to that producer.', 'PROD-four-case'],
  ['V5-15:053', 'Identify the canonical evidence producer for project and master binding and keep diagnostic observations linked to that producer.', 'PROD-binding'],
  ['V5-15:114', 'Identify the canonical evidence producer for scope expansion handling and keep diagnostic observations linked to that producer.', 'PROD-expansion'],
  ['V5-15:175', 'Identify the canonical evidence producer for authorized alternatives and waits and keep diagnostic observations linked to that producer.', 'PROD-alternatives'],
];

describe('b27 F: canonical evidence producer, diagnostics linked to it', () => {
  it.each(ROWS)('[%s] %s [%s]', async (_item, text) => {
    hostAs({ CLAUDECODE: '1' });
    const raw = `claude-session-${_item}`;
    const { c, rej, ok, ac, run } = await produce(text, raw);
    expect(ok.code).toBe(0);
    expect(rej.code).toBe(1);
    // canonical producer on the proof record: engine, hashed session (never the raw key), generation, path
    const p = ac.evidence[0].producer;
    expect(p).toEqual({ engine: 'claude-code', session: hash12(raw), generation: null, via: 'mission-verify' });
    expect(p.session).toMatch(/^[0-9a-f]{12}$/);
    expect(JSON.stringify(ac)).not.toContain(raw);
    // the rejected observation is kept as diagnostic and linked to the SAME producer
    expect(ac.status).toBe('verified');
    expect(ac.rejected).toEqual([expect.objectContaining({ reason: 'unavailable-evidence', diagnostic: true, producer: p })]);
    // close-check shows the producer per evidence item and labels the rejected record as not proof
    const cc = await cli(c, 'close-check', '--json');
    const rep = JSON.parse(cc.out);
    expect(rep.evidence).toEqual([expect.objectContaining({ ac: 'AC-1', producer: `claude-code/${p.session} gen n/a` })]);
    expect(rep.diagnostics).toEqual([expect.objectContaining({ ac: 'AC-1', label: 'diagnostic (not proof)', producer: `claude-code/${p.session} gen n/a` })]);
    expect(run).toHaveLength(1);
    // the plain-text close-check prints the same producer line (opt-in --producers) and the diagnostic label
    const txt = (await cli(c, 'close-check', '--producers')).out;
    expect(txt).toContain(`evidence: AC-1 test ${RUN} producer: claude-code/${p.session} gen n/a`);
    expect(txt).toContain('diagnostic (not proof): AC-1 test unknown: live run not available (unavailable-evidence) producer: claude-code/');
  });
});
