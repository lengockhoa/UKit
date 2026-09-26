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
import { validateTransition } from '../../../src/core/agentRuntime/contract.js';

const FLAG_PATH = 'decisionRuntime.contract.stage';
const AGENT_RUNTIME_DIR = path.join('.ukit', 'storage', 'agent-runtime');

describe('decisionRuntime.contract flag (G1-FR07, shadow default in 3.3.0)', () => {
  it('ships shadow by default and stays valid (3.3.0)', () => {
    const config = buildDefaultRuntimeConfig();

    expect(resolveConfigStage(config, FLAG_PATH)).toBe('shadow');
    expect(validateRuntimeConfig(config).valid).toBe(true);
  });

  it('resolves an enabled stage so the contract module is usable', () => {
    const config = buildDefaultRuntimeConfig({
      decisionRuntime: { contract: { stage: 'default' } },
    });

    expect(resolveConfigStage(config, FLAG_PATH)).toBe('default');
    expect(validateRuntimeConfig(config).valid).toBe(true);
    // Flag on → contract module is loadable and functional.
    expect(validateTransition('queued', 'starting', { fencingEpoch: 1, ownerEpoch: 1 }).ok).toBe(true);
  });

  it('a bare project resolves the shipped shadow floor and writes no agent-runtime files', async () => {
    const projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-flagoff-'));
    const homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-flagoff-home-'));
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
    const config = buildDefaultRuntimeConfig({ decisionRuntime: { contract: { stage: 'bogus' } } });

    const validation = validateRuntimeConfig(config);
    expect(validation.valid).toBe(false);
    expect(validation.errors).toContain(
      `${FLAG_PATH} must be one of: off, shadow, canary, default.`,
    );
    expect(resolveConfigStage(config, FLAG_PATH)).toBe('off');
  });

  it('rejects a non-object contract node naming the key itself', () => {
    const config = buildDefaultRuntimeConfig({ decisionRuntime: { contract: 'on' } });

    const validation = validateRuntimeConfig(config);
    expect(validation.valid).toBe(false);
    expect(validation.errors).toContain('decisionRuntime.contract must be an object.');
    expect(resolveConfigStage(config, FLAG_PATH)).toBe('off');
  });
});
