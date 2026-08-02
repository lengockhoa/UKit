import { describe, it, expect } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

import { buildDefaultRuntimeConfig, validateRuntimeConfig } from '../../src/core/runtimeConfig.js';

const require = createRequire(import.meta.url);
const pkg = require('../../package.json');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const runtimeConfigPath = path.join(__dirname, '../../src/core/runtimeConfig.js');

describe('runtime config default version', () => {
  it('default runtime config version equals package.json version', () => {
    expect(buildDefaultRuntimeConfig().version).toBe(pkg.version);
  });

  it('an explicit version override still wins', () => {
    expect(buildDefaultRuntimeConfig({ version: '9.9.9' }).version).toBe('9.9.9');
  });

  it('a non-object override argument falls back to the package version', () => {
    expect(buildDefaultRuntimeConfig(null).version).toBe(pkg.version);
    expect(buildDefaultRuntimeConfig('nope').version).toBe(pkg.version);
  });

  it('the defaults still validate', () => {
    const result = validateRuntimeConfig(buildDefaultRuntimeConfig());
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it('no stale version literal remains in the source', async () => {
    const source = await fs.readFile(runtimeConfigPath, 'utf8');
    expect(source).not.toContain('1.5.2');
  });
});
