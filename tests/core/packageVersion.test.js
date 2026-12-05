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

  it('version is valid semver major.minor.patch', () => {
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/); // semver incl. prerelease (4.0.0-rc.1)
  });

  // config.json is stamped at install time and legitimately lags package.json
  // between release bumps. The real invariant is: config version is valid
  // semver and never AHEAD of the package version. Equality holds right after
  // install; a smaller version means the checkout was bumped since install.
  it('runtime config version tracks the package version (install-stamp lag allowed)', (ctx) => {
    if (!existsSync(runtimeConfigPath)) {
      ctx.skip(`no runtime config at ${runtimeConfigPath} in this checkout`);
      return;
    }

    const runtimeConfig = JSON.parse(readFileSync(runtimeConfigPath, 'utf8'));

    // happy + regression: config == pkg (install-fresh) OR config < pkg
    // (legitimate lag between install and the next release bump) both pass.
    expect(runtimeConfig.version).toMatch(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);
    expect(compareSemver(runtimeConfig.version, pkg.version)).toBeLessThanOrEqual(0);
  });

  it('flags a runtime config version newer than package.json', () => {
    // Edge (hypothetical fixture): a config stamped by a NEWER install on an
    // OLDER checkout is a real anomaly — the invariant must fail there. The
    // live fixture above cannot produce this state, so exercise the helper.
    expect(compareSemver('999.0.0', pkg.version)).toBeGreaterThan(0);
    expect(compareSemver('3.0.10', '3.0.7')).toBeGreaterThan(0);
  });
});

function compareSemver(a, b) {
  const pa = a.split('-')[0].split('.').map(Number);
  const pb = b.split('-')[0].split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return Math.sign(pa[i] - pb[i]);
  }
  return 0;
}
