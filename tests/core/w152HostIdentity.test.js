// @test-size small
import { describe, expect, it } from 'vitest';
import { detectHost, probeHostAdapter, listHostAdapters, HOST_NAMES } from '../../src/core/agentRuntime/adapters.js';

describe('w152 the installed host and its current supported capabilities', () => {
  // V5-10 #26
  it('each ambient engine marker identifies exactly that host', () => {
    expect(detectHost({ CLAUDECODE: '1' })).toBe('claude-code');
    expect(detectHost({ CODEX_SANDBOX: 'seatbelt' })).toBe('codex');
    expect(detectHost({ OMP_SESSION_ID: 's' })).toBe('omp');
    expect(detectHost({ PI_SESSION_ID: 's' })).toBe('omp');
  });
  // V5-10 #26
  it('explicit UKIT_HOST wins over markers, and markers from two engines resolve to no host instead of a guess', () => {
    expect(detectHost({ UKIT_HOST: 'omp', CLAUDECODE: '1' })).toBe('omp');
    expect(detectHost({ CLAUDECODE: '1', CODEX_CI: '1' })).toBeNull();
    expect(detectHost({})).toBeNull();
  });
  // V5-10 #26
  it('the identified host gets its own capability record: completion api and primitives differ from an unknown host', () => {
    const known = probeHostAdapter(detectHost({ CODEX_CI: '1' }), { platform: 'linux' });
    expect(known).toMatchObject({ name: 'codex', primitives: { spawn: true, processGroupKill: true, livenessProbe: true } });
    expect(known.completionApi).toEqual(expect.any(String));
    expect(probeHostAdapter(detectHost({}))).toMatchObject({ name: null, supported: 'unsupported', reason: 'unknown_host', completionApi: null });
  });
  // V5-10 #26
  it('current capability is probed per platform: win32 has no process group kill and is unsupported with its reason', () => {
    for (const name of HOST_NAMES) {
      expect(probeHostAdapter(name, { platform: 'win32' })).toMatchObject({ supported: 'unsupported', reason: 'process_group_kill_unavailable', primitives: { processGroupKill: false } });
    }
    expect(Object.keys(listHostAdapters({ platform: 'linux' }))).toEqual([...HOST_NAMES]);
  });
  // V5-10 #26
  it('primitive presence alone never claims supported: without live host evidence the status stays unproven with a named reason', () => {
    const p = probeHostAdapter('claude-code', { platform: 'linux' });
    expect(p.supported).not.toBe('supported');
    expect(p.reason).toBe('live_host_e2e_unproven');
    expect(probeHostAdapter('claude-code', { platform: 'linux', liveHostE2E: true })).toMatchObject({ supported: 'supported', reason: null });
  });
});
