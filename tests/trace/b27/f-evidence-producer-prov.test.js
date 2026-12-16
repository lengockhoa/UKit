// @test-size small
// b27 lane F (distinct source, host, artifact provenance): real `ukit mission` CLI + capture hook on a temp git project; the engine comes from the host env markers
// (stubbed per case and restored). 4 cases.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanRoots } from '../../mission/_wp3-helpers.js';
import { hash12, hostAs, produce, project } from './_f-helpers.js';

beforeEach(() => { process.exitCode = 0; });
afterEach(() => { cleanRoots(); vi.unstubAllEnvs(); process.exitCode = 0; });

const PROV_ROWS = [
  ['V5-17:069', 'Retain distinct source, host, or artifact provenance for evidence produced by project identity and supported relocation.', 'PROV-identity'],
  ['V5-17:100', 'Retain distinct source, host, or artifact provenance for evidence produced by supersession, source version, and owner direction.', 'PROV-supersession'],
  ['V5-03:130', 'Retain distinct source, host, or artifact provenance for evidence produced by ordinary task classification and applicable guidance.', 'PROV-classification'],
  ['V5-19:191', 'Retain distinct source, host, or artifact provenance for evidence produced by authentic owner events and gate observations.', 'PROV-owner-events'],
];


describe('b27 F: provenance fields', () => {
  it.each(PROV_ROWS)('[%s] %s [%s]', async (_item, text) => {
    hostAs({ CLAUDECODE: '1' });
    const raw = `claude-session-${_item}`;
    const { ac, run } = await produce(text, raw);
    const ev = ac.evidence[0];
    // distinct host (engine), source (hashed session) and artifact (candidate revision + via) on the evidence record
    expect(ev.producer).toMatchObject({ engine: 'claude-code', session: hash12(raw), via: 'mission-verify' });
    expect(ev.candidate.head).toMatch(/^[0-9a-f]{40}$/);
    expect(ev.env).toEqual({ platform: process.platform, arch: process.arch });
    expect(run[0].data.producer).toEqual(ev.producer);
  });
});
