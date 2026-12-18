// @test-size small
// Proves: the host detected from each engine's real ambient marker is the host whose current capability record is produced (3 cases).
import { describe, expect, it } from 'vitest';
import { detectHost, probeHostAdapter, probeSubagentCapabilities } from '../../../src/core/agentRuntime/adapters.js';

const ENGINES = [
  { host: 'claude-code', env: { CLAUDECODE: '1' }, toolFiltering: 'advisory', writeScope: 'advisory', modelBind: 'advisory', usageCache: 'advisory' },
  { host: 'codex', env: { CODEX_SANDBOX: 'seatbelt' }, toolFiltering: 'unsupported', writeScope: 'unsupported', modelBind: 'unsupported', usageCache: 'unsupported' },
  { host: 'omp', env: { OMP_SESSION_ID: 's' }, toolFiltering: 'advisory', writeScope: 'advisory', modelBind: 'advisory', usageCache: 'advisory' },
];

describe('b24 detected host carries its own current capability record', () => {
  for (const e of ENGINES) {
    it(`[b24-026-capability] ${e.host}: ambient marker -> detected host -> that host's capability record`, () => {
      const detected = detectHost(e.env);
      expect(detected).toBe(e.host);

      // Ambient probe (no host name passed) must resolve to the same detected host.
      const ambient = probeSubagentCapabilities(undefined, { env: e.env, platform: 'linux' });
      expect(ambient.host).toBe(e.host);
      expect(ambient).toEqual(probeSubagentCapabilities(detected, { platform: 'linux' }));
      const c = ambient.capabilities;
      expect(c.toolFiltering.status).toBe(e.toolFiltering);
      expect(c.writeScope.status).toBe(e.writeScope);
      expect(c.modelBind.status).toBe(e.modelBind);
      expect(c.usageCache.status).toBe(e.usageCache);
      expect(c.fork.status).toBe('unsupported');
      expect(c.completionSignal.status).toBe('supported');
      // Unproven live spawn is never claimed as supported.
      expect(c.spawn.status).toBe('unverified');

      // Lane record for the detected host.
      expect(probeHostAdapter(detected, { platform: 'linux' })).toMatchObject({ name: e.host, completionApi: expect.any(String), primitives: { spawn: true } });
      // Current (win32) capability is probed live, not copied from a table.
      expect(probeSubagentCapabilities(undefined, { env: e.env, platform: 'win32' }).capabilities.spawn.status).toBe('unsupported');
    });
  }
});
