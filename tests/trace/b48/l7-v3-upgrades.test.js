// @test-size small
// Real published v3 versions updated to this product by their own `ukit update`. The runs need the npm registry, so they are recorded;
// the record is read against the harness, so an assertion that is added, renamed or lost asks for a new run.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_VERSIONS } from '../../../scripts/release/migration-e2e.mjs';

const REPO = path.resolve(import.meta.dirname, '../../..'); const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
const rec = JSON.parse(read('docs/release/evidence/v5-b48-l7-v3-upgrades.json'));
const names = [...read('scripts/release/migration-e2e.mjs').matchAll(/^ +A\('([^']+)'/gm)].map((m) => m[1]).filter((n) => n !== 'old-install-global'); // that one is only written when npm fails
const num = (v) => v.split('.').reduce((n, x) => n * 1000 + Number(x), 0);

describe('real v3 projects reach this product through their own update command', () => {
  it('UVE:742 UVE:743 UVE:751 UVE:752 UVE:753 every old version passes every check of the harness, with owner edits in place', () => {
    expect(rec.migration.cohorts.map((c) => c.from)).toEqual(DEFAULT_VERSIONS); expect(names.length).toBeGreaterThan(18);
    for (const c of rec.migration.cohorts) {
      // 3.10.4 no longer had a file that was retired later, so there was none to edit
      const legacy = c.customizations.includes('modified-legacy-file'); expect(legacy, c.from).toBe(c.from !== '3.10.4');
      expect(c.failed, c.from).toEqual([]); expect([...c.passed].sort(), c.from).toEqual(names.filter((n) => legacy || n !== 'modified-legacy-file-kept').sort());
      expect(c.customizations).toEqual(expect.arrayContaining(['managed-skill-edit', 'user-skill', 'third-party-hooks', 'memory-doc']));
    }
  });

  it('V5-06:363 the normal update keeps owner files and the second one changes nothing', () => {
    expect(rec.upgrade.failed).toEqual([]); expect(num(rec.upgrade.from)).toBeLessThan(num('4.0.0')); expect(rec.upgrade.to).toBe(rec.candidate);
    for (const part of [/second update idempotent/, /real HOME untouched/]) expect(rec.upgrade.passed.some((n) => part.test(n)), String(part)).toBe(true);
    expect(num(rec.candidate)).toBeLessThanOrEqual(num(JSON.parse(read('package.json')).version)); expect(rec.candidate).toMatch(/^5\./);
  });
});
