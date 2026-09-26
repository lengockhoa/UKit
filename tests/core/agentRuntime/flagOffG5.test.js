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

const FLAG_KEYS = ['adapters', 'context', 'completion', 'quality'];
const flagPath = (key) => `decisionRuntime.${key}.stage`;
const AGENT_RUNTIME_DIR = path.join('.ukit', 'storage', 'agent-runtime');

describe('decisionRuntime.{adapters,context,completion,quality} flags (G5-FR07, shadow default in 3.3.0)', () => {
  it('ships all four at shadow by default and stays valid (3.3.0)', () => {
    const config = buildDefaultRuntimeConfig();

    for (const key of FLAG_KEYS) {
      expect(resolveConfigStage(config, flagPath(key))).toBe('shadow');
    }
    expect(validateRuntimeConfig(config).valid).toBe(true);
  });

  it('a bare project resolves the shipped shadow floor and writes no agent-runtime files', async () => {
    const projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-g5flagoff-'));
    const homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-g5flagoff-home-'));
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

  it('treats a malformed stage value as off (never promotes) and reports it', () => {
    for (const key of FLAG_KEYS) {
      const config = buildDefaultRuntimeConfig({
        decisionRuntime: { [key]: { stage: 'bogus' } },
      });

      const validation = validateRuntimeConfig(config);
      expect(validation.valid).toBe(false);
      expect(validation.errors).toContain(
        `${flagPath(key)} must be one of: off, shadow, canary, default.`,
      );
      expect(resolveConfigStage(config, flagPath(key))).toBe('off');
    }
  });

  it('rejects a non-object node naming the key itself', () => {
    const config = buildDefaultRuntimeConfig({ decisionRuntime: { quality: 'on' } });

    const validation = validateRuntimeConfig(config);
    expect(validation.valid).toBe(false);
    expect(validation.errors).toContain('decisionRuntime.quality must be an object.');
    expect(resolveConfigStage(config, 'decisionRuntime.quality.stage')).toBe('off');
  });

  it('pinning a key leaves siblings at the shipped shadow floor', () => {
    const config = buildDefaultRuntimeConfig({
      decisionRuntime: { quality: { stage: 'default' } },
    });

    expect(resolveConfigStage(config, 'decisionRuntime.quality.stage')).toBe('default');
    // siblings stay at the shipped floor
    for (const key of ['contract', 'supervisor', 'scheduler', 'vm', 'adapters', 'context', 'completion']) {
      expect(resolveConfigStage(config, `decisionRuntime.${key}.stage`)).toBe('shadow');
    }
  });
});
