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
  it('version is at least 2.4.2 (no hardcoded pin — release bumps must not break this suite)', () => {
    const [major, minor, patch] = pkg.version.split('.').map(Number);
    const atLeast242 = major > 2 || (major === 2 && (minor > 4 || (minor === 4 && patch >= 2)));
    expect(atLeast242).toBe(true);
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
