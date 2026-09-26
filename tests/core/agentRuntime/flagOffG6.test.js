import { describe, it, expect, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createSupervisor } from '../../../src/core/agentRuntime/supervisor.js';
import { createScheduler } from '../../../src/decision/runtimeScheduler.js';
import {
  buildDefaultRuntimeConfig,
  loadRuntimeConfig,
  resolveConfigStage,
  validateRuntimeConfig,
} from '../../../src/core/runtimeConfig.js';

const FLAG_KEYS = ['promotion', 'resourcePolicy'];
const flagPath = (key) => `decisionRuntime.${key}.stage`;
const AGENT_RUNTIME_DIR = path.join('.ukit', 'storage', 'agent-runtime');

function fakeSpawn() {
  return (argv) => {
    const proc = new EventEmitter();
    proc.pid = 4242;
    proc.stdout = new PassThrough();
    proc.stderr = new PassThrough();
    proc.killed = false;
    proc.exitCode = null;
    queueMicrotask(() => proc.emit('exit', 0, null));
    return proc;
  };
}

const SPEC = {
  operationId: 'op-g6',
  command: 'echo ok',
  sideEffectClass: 'read_only',
  attempt: 1,
};

async function tmpdir(prefix) {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

describe('decisionRuntime.{promotion,resourcePolicy} flags (G6-FR05, off default)', () => {
  it('ships both at shadow by default and stays valid (3.3.0 zero-config)', () => {
    const config = buildDefaultRuntimeConfig();

    for (const key of FLAG_KEYS) {
      expect(resolveConfigStage(config, flagPath(key))).toBe('shadow');
    }
    expect(validateRuntimeConfig(config).valid).toBe(true);
  });

  it('off/absent promotion → supervisor wait path byte-identical; selectWaitPolicy never invoked', async () => {
    for (const promotion of [undefined, { stage: 'off' }]) {
      const runtimeDir = await tmpdir('ukit-g6-off-');
      try {
        const waitPolicyFn = vi.fn(() => ({ mode: 'handle', reason: 'spy' }));
        const sup = createSupervisor({
          runtimeDir,
          spawnImpl: fakeSpawn(),
          config: {
            enabled: true,
            decisionRuntime: { supervisor: { stage: 'shadow' }, ...(promotion ? { promotion } : {}) },
          },
          waitPolicyFn,
          durationProfile: { version: 1, classes: { read_only: { promoteAfterMs: 1 } } },
        });
        const handle = await sup.start(SPEC, {});
        expect(handle.operationId).toBe('op-g6');
        expect(handle.state).toBe('running');
        expect(waitPolicyFn).not.toHaveBeenCalled();
        expect(sup.waitPolicyReceipts()).toEqual([]);
        await sup.close();
      } finally {
        await fs.rm(runtimeDir, { recursive: true, force: true });
      }
    }
  });

  it('treats malformed stage values as off (never promotes) and reports them', () => {
    for (const key of FLAG_KEYS) {
      for (const stage of ['bogus', 42]) {
        const config = buildDefaultRuntimeConfig({
          decisionRuntime: { [key]: { stage } },
        });
        const validation = validateRuntimeConfig(config);
        expect(validation.valid).toBe(false);
        expect(validation.errors).toContain(
          `${flagPath(key)} must be one of: off, shadow, canary, default.`,
        );
        expect(resolveConfigStage(config, flagPath(key))).toBe('off');
      }
    }
  });

  it('rejects a non-object node naming the key itself', () => {
    for (const key of FLAG_KEYS) {
      const config = buildDefaultRuntimeConfig({ decisionRuntime: { [key]: 'on' } });
      const validation = validateRuntimeConfig(config);
      expect(validation.valid).toBe(false);
      expect(validation.errors).toContain(`decisionRuntime.${key} must be an object.`);
      expect(resolveConfigStage(config, flagPath(key))).toBe('off');
    }
  });

  it('defaults ship shadow and a bare project writes no agent-runtime files', async () => {
    const projectRoot = await tmpdir('ukit-g6flagoff-');
    const homeDir = await tmpdir('ukit-g6flagoff-home-');
    try {
      const config = await loadRuntimeConfig(projectRoot, { homeDir });
      for (const key of FLAG_KEYS) {
        expect(resolveConfigStage(config, flagPath(key))).toBe('shadow');
      }
      await expect(fs.stat(path.join(projectRoot, AGENT_RUNTIME_DIR))).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await fs.rm(projectRoot, { recursive: true, force: true });
      await fs.rm(homeDir, { recursive: true, force: true });
    }
  });

  it('pinning a G6 key leaves sibling stages at the shipped floor', () => {
    const config = buildDefaultRuntimeConfig({
      decisionRuntime: { promotion: { stage: 'default' } },
    });
    expect(resolveConfigStage(config, 'decisionRuntime.promotion.stage')).toBe('default');
    for (const key of ['contract', 'supervisor', 'scheduler', 'vm', 'adapters', 'context', 'completion', 'quality', 'resourcePolicy']) {
      expect(resolveConfigStage(config, `decisionRuntime.${key}.stage`)).toBe('shadow');
    }
  });

  it('rollback: flipping both keys off mid-suite restores prior behavior with pending truth preserved', async () => {
    const runtimeDir = await tmpdir('ukit-g6-rollback-');
    try {
      const config = {
        enabled: true,
        decisionRuntime: {
          supervisor: { stage: 'shadow' },
          promotion: { stage: 'shadow' },
          resourcePolicy: { stage: 'shadow' },
        },
      };
      const waitPolicyFn = vi.fn(() => ({ mode: 'foreground', reason: 'spy' }));
      const resourcePolicyFn = vi.fn(() => ({ action: 'emit', reason: 'spy' }));
      const emitted = [];
      const scheduler = createScheduler({
        config,
        resourcePolicyFn,
        decideFn: async () => ({ decidedBy: 'model', decision: 'ok' }),
        emitFn: (item) => emitted.push(item),
      });
      const sup = createSupervisor({
        runtimeDir,
        config,
        spawnImpl: fakeSpawn(),
        waitPolicyFn,
      });

      // staged on → policies consulted, receipts recorded
      await sup.start({ ...SPEC, operationId: 'op-on' }, {});
      scheduler.submit({ action: 'x', priority: 'decision', decisionKey: 'k', id: 'on-1' });
      expect(waitPolicyFn).toHaveBeenCalledTimes(1);
      expect(resourcePolicyFn).toHaveBeenCalledTimes(1);
      expect(sup.waitPolicyReceipts().length).toBe(1);
      expect(scheduler.resourcePolicyReceipts().length).toBe(1);

      // flip both keys off mid-suite → prior wait/enqueue behavior
      config.decisionRuntime.promotion.stage = 'off';
      config.decisionRuntime.resourcePolicy.stage = 'off';

      await sup.start({ ...SPEC, operationId: 'op-off' }, {});
      scheduler.submit({ action: 'x', priority: 'decision', decisionKey: 'k', id: 'off-1' });
      expect(waitPolicyFn).toHaveBeenCalledTimes(1);
      expect(resourcePolicyFn).toHaveBeenCalledTimes(1);

      // pending truth preserved: submitted item still enqueued/emitted
      const report = await scheduler.flush();
      expect(report.emitted).toBe(2);
      expect(emitted).toHaveLength(2);
      await sup.close();
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true });
    }
  });
});
