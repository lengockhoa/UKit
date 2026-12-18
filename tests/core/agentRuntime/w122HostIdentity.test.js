// @test-size small
// V5-18/V5-19 #26: identify the exact installed host or adapter and its current supported capabilities.
import { describe, it, expect } from 'vitest';
import {
  detectHost, HOST_NAMES, probeHostAdapter, listHostAdapters, probeSubagentCapabilities,
} from '../../../src/core/agentRuntime/adapters.js';

const linux = { platform: 'linux' };
const status = (host, opts = {}) => Object.fromEntries(
  Object.entries(probeSubagentCapabilities(host, { ...linux, ...opts }).capabilities).map(([k, v]) => [k, v.status]),
);

describe('exact host identification from the installed environment', () => {
  // V5-18 #26 / V5-19 #26
  it('each engine is identified from its own session markers and nothing else', () => {
    expect(detectHost({ CLAUDECODE: '1' })).toBe('claude-code');
    expect(detectHost({ CLAUDE_CODE_ENTRYPOINT: 'cli' })).toBe('claude-code');
    expect(detectHost({ CODEX_CI: '1' })).toBe('codex');
    expect(detectHost({ OMP_SESSION_ID: 's' })).toBe('omp');
    expect(detectHost({})).toBeNull();
  });

  // V5-18 #26 / V5-19 #26
  it('an explicit host identity wins over ambient markers of another engine', () => {
    expect(detectHost({ UKIT_HOST: 'omp', CLAUDECODE: '1' })).toBe('omp');
    expect(detectHost({ UKIT_AGENT_ID: 'codex', CLAUDECODE: '1' })).toBe('codex');
  });

  // V5-18 #26 / V5-19 #26
  it('markers from two engines or an unknown explicit name never guess a host', () => {
    expect(detectHost({ CLAUDECODE: '1', CODEX_CI: '1' })).toBeNull();
    expect(detectHost({ UKIT_HOST: 'vim' })).toBeNull();
    for (const name of HOST_NAMES) expect(probeHostAdapter(name, linux).name).toBe(name);
    expect(probeHostAdapter('vim', linux)).toMatchObject({ name: null, supported: 'unsupported', reason: 'unknown_host' });
  });

  // V5-18 #26 / V5-19 #26
  it('the capability probe resolves the ambient host when no host is passed and reports it', () => {
    expect(probeSubagentCapabilities(undefined, { ...linux, env: { CODEX_CI: '1' } }).host).toBe('codex');
    expect(probeSubagentCapabilities(undefined, { ...linux, env: { OMP_HOME: '/x' } }).host).toBe('omp');
    const none = probeSubagentCapabilities(undefined, { ...linux, env: {} });
    expect(none.host).toBeNull();
    expect(none.capabilities.spawn).toMatchObject({ status: 'unverified', reason: 'host_unresolved' });
  });
});

describe('current supported capabilities differ per identified host', () => {
  // V5-18 #26 / V5-19 #26
  it('codex reports the controls it lacks as unsupported while claude-code and omp report them advisory', () => {
    const codex = status('codex');
    expect(codex).toMatchObject({ toolFiltering: 'unsupported', writeScope: 'unsupported', modelBind: 'unsupported', usageCache: 'unsupported' });
    for (const host of ['claude-code', 'omp']) {
      expect(status(host)).toMatchObject({ toolFiltering: 'advisory', writeScope: 'advisory', modelBind: 'advisory', usageCache: 'advisory' });
    }
  });

  // V5-18 #26 / V5-19 #26
  it('no engine claims a real fork and the owned completion journal is supported on all three', () => {
    for (const host of HOST_NAMES) {
      const s = status(host);
      expect(s.fork).toBe('unsupported');
      expect(s.completionSignal).toBe('supported');
    }
  });

  // V5-18 #26 / V5-19 #26
  it('spawn is supported only with declared live host evidence and an evidence ref', () => {
    for (const host of HOST_NAMES) {
      expect(status(host).spawn).toBe('unverified');
      expect(status(host, { liveHostE2E: true }).spawn).toBe('unverified');
      expect(status(host, { liveHostE2E: true, evidence: { spawn: 'ref://live-run' } }).spawn).toBe('supported');
    }
    const probe = probeSubagentCapabilities('codex', { ...linux, liveHostE2E: true, evidence: { spawn: 'ref://live-run' } });
    expect(probe.capabilities.spawn.evidenceRef).toBe('ref://live-run');
  });

  // V5-18 #26 / V5-19 #26
  it('primitive presence alone never marks a host lane supported and a missing primitive marks it unsupported', () => {
    for (const [name, probe] of Object.entries(listHostAdapters(linux))) {
      expect(probe.supported, name).toBe('unsupported-probe');
      expect(probe.reason).toBe('live_host_e2e_unproven');
    }
    expect(probeHostAdapter('omp', { ...linux, liveHostE2E: true }).supported).toBe('supported');
    expect(probeHostAdapter('omp', { ...linux, spawnImpl: null })).toMatchObject({ supported: 'unsupported', reason: 'host_spawn_unavailable' });
    expect(probeHostAdapter('claude-code', { platform: 'win32', liveHostE2E: true })).toMatchObject({ supported: 'unsupported', reason: 'process_group_kill_unavailable' });
  });
});
