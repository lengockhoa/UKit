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

describe('decisionRuntime.{adapters,context,completion,quality} flags (G5-FR07, off default)', () => {
  it('ships all four off by default and stays valid', () => {
    const config = buildDefaultRuntimeConfig();

    for (const key of FLAG_KEYS) {
      expect(resolveConfigStage(config, flagPath(key))).toBe('off');
    }
    expect(validateRuntimeConfig(config).valid).toBe(true);
  });

  it('treats absent flags as off and writes no agent-runtime files', async () => {
    const projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-g5flagoff-'));
    const homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-g5flagoff-home-'));
    try {
      const config = await loadRuntimeConfig(projectRoot, { homeDir });

      for (const key of FLAG_KEYS) {
        expect(resolveConfigStage(config, flagPath(key))).toBe('off');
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

  it('resolves a pinned stage and leaves harness output at zero when off', () => {
    const config = buildDefaultRuntimeConfig({
      decisionRuntime: { quality: { stage: 'shadow' } },
    });

    expect(resolveConfigStage(config, 'decisionRuntime.quality.stage')).toBe('shadow');
    // siblings untouched
    for (const key of ['contract', 'supervisor', 'scheduler', 'vm', 'adapters', 'context', 'completion']) {
      expect(resolveConfigStage(config, `decisionRuntime.${key}.stage`)).toBe('off');
    }
  });
});
