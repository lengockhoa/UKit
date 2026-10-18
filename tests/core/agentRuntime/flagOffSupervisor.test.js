import { describe, it, expect } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  buildDefaultRuntimeConfig,
  loadRuntimeConfig,
  resolveConfigStage,
  validateRuntimeConfig,
} from '../../../src/core/runtimeConfig.js';
import { createSupervisor } from '../../../src/core/agentRuntime/supervisor.js';

import { isTerminal } from '../../../src/core/agentRuntime/contract.js';
const FLAG_PATH = 'decisionRuntime.supervisor.stage';
const AGENT_RUNTIME_DIR = path.join('.ukit', 'storage', 'agent-runtime');

describe('decisionRuntime.supervisor flag (G2-FR07/08, shadow default in 3.3.0)', () => {
  it('ships shadow by default and stays valid (3.3.0)', () => {
    const config = buildDefaultRuntimeConfig();

    expect(resolveConfigStage(config, FLAG_PATH)).toBe('shadow');
    expect(validateRuntimeConfig(config).valid).toBe(true);
  });

  it('resolves an enabled stage so createSupervisor is usable', async () => {
    const config = buildDefaultRuntimeConfig({
      decisionRuntime: { supervisor: { stage: 'default' } },
    });

    expect(resolveConfigStage(config, FLAG_PATH)).toBe('default');
    expect(validateRuntimeConfig(config).valid).toBe(true);

    const supervisor = createSupervisor({ runtimeDir: '/nonexistent-ukit-test', config });
    expect(supervisor).toBeTruthy();
    expect(typeof supervisor.start).toBe('function');
    expect(typeof supervisor.reconcile).toBe('function');
    await supervisor.close?.();
  });

  it('a bare project resolves the shipped shadow floor and writes no agent-runtime files', async () => {
    const projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-supflagoff-'));
    const homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-supflagoff-home-'));
    try {
      const config = await loadRuntimeConfig(projectRoot, { homeDir });

      expect(resolveConfigStage(config, FLAG_PATH)).toBe('shadow');
      await expect(fs.stat(path.join(projectRoot, AGENT_RUNTIME_DIR))).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await fs.rm(projectRoot, { recursive: true, force: true });
      await fs.rm(homeDir, { recursive: true, force: true });
    }
  });

  it('treats a malformed stage value as off (never promotes) and reports it', () => {
    const config = buildDefaultRuntimeConfig({ decisionRuntime: { supervisor: { stage: 'bogus' } } });

    const validation = validateRuntimeConfig(config);
    expect(validation.valid).toBe(false);
    expect(validation.errors).toContain(
      `${FLAG_PATH} must be one of: off, shadow, canary, default.`,
    );
    expect(resolveConfigStage(config, FLAG_PATH)).toBe('off');
  });

  it('rejects a non-object supervisor node naming the key itself', () => {
    const config = buildDefaultRuntimeConfig({ decisionRuntime: { supervisor: 'on' } });

    const validation = validateRuntimeConfig(config);
    expect(validation.valid).toBe(false);
    expect(validation.errors).toContain('decisionRuntime.supervisor must be an object.');
    expect(resolveConfigStage(config, FLAG_PATH)).toBe('off');
  });

  it('does not disturb the sibling contract flag', () => {
    const config = buildDefaultRuntimeConfig({
      decisionRuntime: { supervisor: { stage: 'default' } },
    });

    expect(resolveConfigStage(config, 'decisionRuntime.contract.stage')).toBe('shadow');
    expect(resolveConfigStage(config, FLAG_PATH)).toBe('default');
  });

  it('subagent usage stage off completes without touching the recorder', async () => {
    const projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-supflagoff-'));
    const runtimeDir = path.join(projectRoot, '.ukit', 'storage', 'agent-runtime');
    const emitted = [];
    const config = buildDefaultRuntimeConfig({
      decisionRuntime: { supervisor: { stage: 'default' } },
      subagentOrchestrator: { telemetry: { stage: 'off' } },
    });
    const supervisor = createSupervisor({
      runtimeDir,
      config,
      telemetry: { recorder: { emit(record) { emitted.push(record); return { status: 'accepted' }; } }, projectRoot },
    });
    try {
      await supervisor.start({
        operationId: 'op-stage-off',
        command: 'echo ok',
        sideEffectClass: 'read_only',
        attempt: 1,
        subagentUsage: { components: [{ ref: 'f1', text: 'abc' }] },
      });
      const stateFile = path.join(runtimeDir, 'state', 'op-stage-off.json');
      const deadline = Date.now() + 15_000;
      let state;
      while (Date.now() < deadline) {
        try {
          state = JSON.parse(await fs.readFile(stateFile, 'utf8')).state;
          if (isTerminal(state)) break;
        } catch {}
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(state).toBe('completed');
      expect(emitted.some((record) => record.semantic_name === 'subagent.usage')).toBe(false);
      await supervisor.close?.();
    } finally {
      await fs.rm(projectRoot, { recursive: true, force: true });
    }
  });
});
