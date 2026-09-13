import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pkg = require('../../package.json');

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const runtimeConfigPath = path.join(repoRoot, '.ukit', 'storage', 'config.json');

describe('package.json version', () => {
  it('version is 2.3.24', () => {
    expect(pkg.version).toBe('2.3.24');
  });

  it('version is valid semver major.minor.patch and starts with 2.', () => {
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(pkg.version.startsWith('2.')).toBe(true);
  });

  it('runtime config version tracks the package version', (ctx) => {
    if (!existsSync(runtimeConfigPath)) {
      ctx.skip(`no runtime config at ${runtimeConfigPath} in this checkout`);
      return;
    }

    const runtimeConfig = JSON.parse(readFileSync(runtimeConfigPath, 'utf8'));
    expect(runtimeConfig.version).toBe(pkg.version);
  });
});
