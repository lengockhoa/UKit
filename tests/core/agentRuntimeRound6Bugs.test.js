import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { resolveSeamStages, resolveSeamConfig } from '../../src/core/observability/rollout.js';
import { detectHost, probeHostAdapter } from '../../src/core/agentRuntime/adapters.js';
import { registryCode } from '../../src/core/agentRuntime/telemetry.js';
import { SCHEMA_VERSION } from '../../src/core/observability/schema/constants.js';
import { validateSemanticRecord } from '../../src/core/observability/schema/validate.js';
import { compileRuntimeContext } from '../../src/core/agentRuntime/context.js';
import { reconcileOwnedOperations } from '../../src/core/agentRuntime/recovery.js';
import { writeOperationState, deriveOperationState } from '../../src/core/agentRuntime/eventStore.js';

const rec = (o = {}) => ({
  record_type: 'fact', semantic_name: 'execution.started', schema_version: SCHEMA_VERSION,
  record_id: 'r1', trace_id: 't1', span_id: 's1', parent_span_id: null, execution_id: 'e1',
  session_id: 's', project_ref: 'p', boot_id: 'b', writer_id: 'w', sequence: 1,
  wall_time_utc: '2026-01-01T00:00:00.010Z', monotonic_ns: 1, importance: 'normal',
  privacy_class: 'internal', payload: { operation: 'task' }, ...o,
});

let dir;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-r6-'));
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe('round 6: prototype-key lookups', () => {
  it('rollout: seam stage override "toString" is invalid -> seam off (not crash/NaN)', () => {
    const cfg = { observability: { stage: 'default', seams: { recorder: { stage: 'toString' } } } };
    const s = resolveSeamStages(cfg);
    expect(s.recorder).toBe('off');
  });
  it('rollout: seam stage override "constructor" -> off', () => {
    const cfg = { observability: { stage: 'default', seams: { analytics: { stage: 'constructor' } } } };
    expect(resolveSeamStages(cfg).analytics).toBe('off');
    expect(resolveSeamConfig(cfg, 'analytics').observability.stage).toBe('off');
  });
  it('detectHost: UKIT_HOST=constructor is not a host', () => {
    expect(detectHost({ UKIT_HOST: 'constructor' })).toBe(null);
    expect(detectHost({ UKIT_AGENT_ID: 'toString' })).toBe(null);
  });
  it('probeHostAdapter("constructor") is unknown_host', () => {
    const p = probeHostAdapter('constructor');
    expect(p.reason).toBe('unknown_host');
    expect(p.name).toBe(null);
  });
  it('registryCode("constructor") falls back to HOST_BLIND', () => {
    expect(registryCode('constructor')).toBe('HOST_BLIND');
    expect(registryCode('__proto__')).toBe('HOST_BLIND');
  });
  it('validate: semantic_name "constructor" is unknown', () => {
    const r = validateSemanticRecord(rec({ semantic_name: 'constructor' }));
    expect(r.ok).toBe(false);
    expect(r.errors.join('|')).toContain('unknown semantic name');
  });
  it('validate: reason code "constructor" is not in the registry', () => {
    const r = validateSemanticRecord(rec({ payload: { operation: 'task', error_code: 'constructor' } }));
    expect(r.errors.join('|')).toContain('reason-code registry');
  });
});

describe('round 6: context + recovery', () => {
  const task = { id: 't', goal: 'g' };
  it('compileRuntimeContext: ttlMs NaN does not disable staleness', () => {
    const now = 1_700_000_000_000;
    const res = compileRuntimeContext({
      task, budget: 4096, now,
      evidence: [{ source: 's', ref: 'r', content: 'old', observedAt: now - 3 * 3600_000, ttlMs: NaN }],
    });
    expect(res.ok).toBe(true);
    expect(JSON.stringify(res)).not.toContain('old');
  });
  it('reconcile: state file terminal + empty journal still backfills terminal', async () => {
    await writeOperationState(dir, 'op-x', { state: 'completed' });
    const out = await reconcileOwnedOperations({
      runtimeDir: dir, processTable: {}, fencingEpoch: 5, launchDisabled: false,
    });
    const r = out.results.find((x) => x.operationId === 'op-x');
    expect(r?.resolution).toBe('terminal_appended');
  });
});
