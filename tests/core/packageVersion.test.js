import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const pkg = require('../../package.json');

describe('package.json version', () => {
  it('version is 2.0.3', () => {
    expect(pkg.version).toBe('2.0.3');
  });

  it('version is valid semver major.minor.patch and starts with 2.0.', () => {
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(pkg.version.startsWith('2.0.')).toBe(true);
  });
});
