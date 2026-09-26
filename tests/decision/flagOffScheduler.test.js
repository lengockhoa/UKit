import { describe, it, expect } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  buildDefaultRuntimeConfig,
  loadRuntimeConfig,
  resolveConfigStage,
  validateRuntimeConfig,
} from '../../src/core/runtimeConfig.js';
import { createScheduler } from '../../src/decision/runtimeScheduler.js';

const FLAG_PATH = 'decisionRuntime.scheduler.stage';
const AGENT_RUNTIME_DIR = path.join('.ukit', 'storage', 'agent-runtime');

describe('decisionRuntime.scheduler flag (G3-FR05, shadow default in 3.3.0)', () => {
  it('ships shadow by default and stays valid (3.3.0)', () => {
    const config = buildDefaultRuntimeConfig();

    expect(resolveConfigStage(config, FLAG_PATH)).toBe('shadow');
    expect(validateRuntimeConfig(config).valid).toBe(true);
  });

  it('resolves an enabled stage so the scheduler library is usable', async () => {
    const config = buildDefaultRuntimeConfig({
      decisionRuntime: { scheduler: { stage: 'default' } },
    });

    expect(resolveConfigStage(config, FLAG_PATH)).toBe('default');
    expect(validateRuntimeConfig(config).valid).toBe(true);

    const scheduler = createScheduler({});
    expect(scheduler).toBeTruthy();
    expect(typeof scheduler.submit).toBe('function');
    expect(typeof scheduler.flush).toBe('function');
    await scheduler.close();
  });

  it('a bare project resolves the shipped shadow floor and writes no agent-runtime files', async () => {
    const projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-schedflagoff-'));
    const homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-schedflagoff-home-'));
    try {
      const config = await loadRuntimeConfig(projectRoot, { homeDir });

      expect(resolveConfigStage(config, FLAG_PATH)).toBe('shadow');
      await expect(
        fs.stat(path.join(projectRoot, AGENT_RUNTIME_DIR)),
      ).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await fs.rm(projectRoot, { recursive: true, force: true });
      await fs.rm(homeDir, { recursive: true, force: true });
    }
  });

  it('treats a malformed stage value as off (never promotes) and reports it', () => {
    const config = buildDefaultRuntimeConfig({
      decisionRuntime: { scheduler: { stage: 'bogus' } },
    });

    const validation = validateRuntimeConfig(config);
    expect(validation.valid).toBe(false);
    expect(validation.errors).toContain(
      `${FLAG_PATH} must be one of: off, shadow, canary, default.`,
    );
    expect(resolveConfigStage(config, FLAG_PATH)).toBe('off');
  });

  it('rejects a non-object scheduler node naming the key itself', () => {
    const config = buildDefaultRuntimeConfig({
      decisionRuntime: { scheduler: 'on' },
    });

    const validation = validateRuntimeConfig(config);
    expect(validation.valid).toBe(false);
    expect(validation.errors).toContain('decisionRuntime.scheduler must be an object.');
    expect(resolveConfigStage(config, FLAG_PATH)).toBe('off');
  });

  it('does not disturb the sibling contract/supervisor flags', () => {
    const config = buildDefaultRuntimeConfig({
      decisionRuntime: { scheduler: { stage: 'default' } },
    });

    expect(resolveConfigStage(config, 'decisionRuntime.contract.stage')).toBe('shadow');
    expect(resolveConfigStage(config, 'decisionRuntime.supervisor.stage')).toBe('shadow');
    expect(resolveConfigStage(config, FLAG_PATH)).toBe('default');
  });
});
