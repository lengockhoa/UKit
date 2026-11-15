import { describe, it, expect, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createSupervisor } from '../../../src/core/agentRuntime/supervisor.js';
import { selectWaitPolicy } from '../../../src/core/agentRuntime/promotion.js';

function fakeSpawn() {
  const calls = [];
  const impl = (argv) => {
    const proc = new EventEmitter();
    proc.pid = 4242;
    proc.stdout = new PassThrough();
    proc.stderr = new PassThrough();
    proc.killed = false;
    proc.exitCode = null;
    calls.push(proc);
    queueMicrotask(() => proc.emit('exit', 0, null));
    return proc;
  };
  impl.calls = calls;
  return impl;
}

const SPEC = {
  operationId: 'op-g6wire',
  command: 'echo ok',
  sideEffectClass: 'read_only',
  attempt: 1,
};

const PROMO_CONFIG = (promotionStage, extra = {}) => ({
  enabled: true,
  decisionRuntime: {
    supervisor: { stage: 'shadow' },
    promotion: { stage: promotionStage },
    ...extra,
  },
});

async function tmpdir(prefix) {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

describe('promotion shadow wiring (G6-FR01/05)', () => {
  it('shadow stage evaluates selectWaitPolicy, records a bounded receipt, serves prior wait semantics', async () => {
    const runtimeDir = await tmpdir('ukit-g6wire-');
    try {
      const profile = { version: 1, classes: { read_only: { promoteAfterMs: 50 } } };
      const spy = vi.fn(selectWaitPolicy);
      const sup = createSupervisor({
        runtimeDir,
        config: PROMO_CONFIG('shadow'),
        spawnImpl: fakeSpawn(),
        waitPolicyFn: spy,
        durationProfile: profile,
        resourcesFn: () => ({ pressure: 'normal' }),
      });

      const handle = await sup.start(SPEC, {});
      // prior semantics: start() returns the same handle surface
      expect(handle.operationId).toBe('op-g6wire');
      expect(handle.state).toBe('running');
      expect(handle).not.toHaveProperty('waitMode');

      expect(spy).toHaveBeenCalledTimes(1);
      const receipts = sup.waitPolicyReceipts();
      expect(receipts.length).toBe(1);
      expect(receipts[0].operationId).toBe('op-g6wire');
      expect(receipts[0].policy).toEqual({ mode: 'handle', reason: 'class:read_only:promoteAfterMs:50' });
      expect(Object.isFrozen(receipts[0])).toBe(true);
      await sup.close();
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true });
    }
  });

  it('receipts stay bounded under many consults', async () => {
    const runtimeDir = await tmpdir('ukit-g6wire-cap-');
    try {
      const sup = createSupervisor({
        runtimeDir,
        config: PROMO_CONFIG('shadow'),
        spawnImpl: fakeSpawn(),
        killImpl: () => {},
        waitPolicyFn: () => ({ mode: 'foreground', reason: 'x' }),
      });
      for (let i = 0; i < 140; i++) {
        await sup.start({ ...SPEC, operationId: `op-${i}`, attempt: 1 }, {});
      }
      const receipts = sup.waitPolicyReceipts();
      expect(receipts.length).toBeLessThanOrEqual(128);
      expect(receipts.length).toBeGreaterThan(0);
      await sup.close();
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true });
    }
  }, 20_000);

  it('policy throw → deterministic fallback to prior path; start still succeeds', async () => {
    const runtimeDir = await tmpdir('ukit-g6wire-throw-');
    try {
      const sup = createSupervisor({
        runtimeDir,
        config: PROMO_CONFIG('shadow'),
        spawnImpl: fakeSpawn(),
        waitPolicyFn: () => { throw new Error('boom'); },
      });
      const handle = await sup.start(SPEC, {});
      expect(handle.state).toBe('running');
      // throw recorded as a receipt, never propagated
      expect(sup.waitPolicyReceipts().length).toBe(1);
      await sup.close();
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true });
    }
  });

  it('malformed policy decision → receipt recorded, prior path served', async () => {
    const runtimeDir = await tmpdir('ukit-g6wire-mal-');
    try {
      const sup = createSupervisor({
        runtimeDir,
        config: PROMO_CONFIG('shadow'),
        spawnImpl: fakeSpawn(),
        waitPolicyFn: () => undefined,
      });
      const handle = await sup.start(SPEC, {});
      expect(handle.state).toBe('running');
      expect(sup.waitPolicyReceipts().length).toBe(1);
      await sup.close();
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true });
    }
  });
});

