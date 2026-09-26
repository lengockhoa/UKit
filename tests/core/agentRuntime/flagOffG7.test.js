import { describe, it, expect } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  buildDefaultRuntimeConfig,
  resolveConfigStage,
  validateRuntimeConfig,
} from '../../../src/core/runtimeConfig.js';

const FLAG = 'decisionRuntime.diagnostics.stage';
const AGENT_RUNTIME_DIR = path.join('.ukit', 'storage', 'agent-runtime');

describe('decisionRuntime.diagnostics flag (G7-FR04/07, default on in 3.3.0)', () => {
  it('ships default in 3.3.0 zero-config and stays valid', () => {
    const config = buildDefaultRuntimeConfig();
    expect(resolveConfigStage(config, FLAG)).toBe('default');
    expect(validateRuntimeConfig(config).valid).toBe(true);
  });

  it('accepts stage shadow without validation errors', () => {
    const config = buildDefaultRuntimeConfig({
      decisionRuntime: { diagnostics: { stage: 'shadow' } },
    });
    expect(resolveConfigStage(config, FLAG)).toBe('shadow');
    expect(validateRuntimeConfig(config).valid).toBe(true);
  });

  it('treats a malformed stage value as off and reports it', () => {
    const config = buildDefaultRuntimeConfig({
      decisionRuntime: { diagnostics: { stage: 'bogus' } },
    });
    const result = validateRuntimeConfig(config);
    expect(result.valid).toBe(false);
    expect(
      result.errors.some((e) => e.startsWith('decisionRuntime.diagnostics.stage must be one of:')),
    ).toBe(true);
    expect(resolveConfigStage(config, FLAG)).toBe('off');
  });

  it('rejects a non-object node naming the key itself', () => {
    const config = buildDefaultRuntimeConfig({
      decisionRuntime: { diagnostics: 'yes' },
    });
    const result = validateRuntimeConfig(config);
    expect(result.valid).toBe(false);
    expect(result.errors).toContain('decisionRuntime.diagnostics must be an object.');
    expect(resolveConfigStage(config, FLAG)).toBe('off');
  });

  it('absent diagnostics key resolves off and writes no agent-runtime files', async () => {
    const config = buildDefaultRuntimeConfig();
    delete config.decisionRuntime.diagnostics;
    expect(resolveConfigStage(config, FLAG)).toBe('off');

    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-g7-flagoff-'));
    try {
      const cwd = process.cwd();
      process.chdir(dir);
      try {
        // Resolving the flag performs zero writes by construction.
        resolveConfigStage(config, FLAG);
        const exists = await fs
          .access(AGENT_RUNTIME_DIR)
          .then(() => true)
          .catch(() => false);
        expect(exists).toBe(false);
      } finally {
        process.chdir(cwd);
      }
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('pinning diagnostics off leaves siblings at the shipped floor', () => {
    const config = buildDefaultRuntimeConfig({
      decisionRuntime: { diagnostics: { stage: 'off' } },
    });
    expect(resolveConfigStage(config, FLAG)).toBe('off');
    for (const key of [
      'contract', 'supervisor', 'scheduler', 'vm', 'adapters',
      'context', 'completion', 'quality', 'promotion', 'resourcePolicy',
    ]) {
      expect(resolveConfigStage(config, `decisionRuntime.${key}.stage`)).toBe('shadow');
    }
  });
});
