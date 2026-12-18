import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Real v3 -> v4 migration harness. Needs the npm registry, so it is opt-in:
//   UKIT_MIGRATION_E2E=1 [UKIT_MIGRATION_VERSIONS=3.4.79,3.9.0,3.10.4] npx vitest run tests/release/migrationE2e.test.js
const enabled = process.env.UKIT_MIGRATION_E2E === '1';
const script = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'scripts', 'release', 'migration-e2e.mjs');

describe.skipIf(!enabled)('v3 -> v4 migration e2e (real published versions)', () => {
  it('every cohort passes every assertion', () => {
    const args = [script];
    if (process.env.UKIT_MIGRATION_VERSIONS) args.push('--versions', process.env.UKIT_MIGRATION_VERSIONS);
    const r = spawnSync(process.execPath, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 1_700_000 });
    const result = JSON.parse(r.stdout);
    const failed = result.cohorts.flatMap((c) => Object.entries(c.assertions ?? {})
      .filter(([, a]) => !a.ok).map(([name, a]) => `${c.version}:${name} ${JSON.stringify(a.detail)}`));
    expect(failed).toEqual([]);
    expect(result.cohorts.every((c) => c.error === undefined)).toBe(true);
    expect(r.status).toBe(0);
  }, 1_800_000);
});
