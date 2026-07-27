import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const pkg = require('../../package.json');

describe('package.json version', () => {
  it('version is 1.6.4', () => {
    expect(pkg.version).toBe('1.6.4');
  });

  it('version is valid semver major.minor.patch and starts with 1.6.', () => {
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(pkg.version.startsWith('1.6.')).toBe(true);
  });
});
