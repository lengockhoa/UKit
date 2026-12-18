// @test-size medium
// Wave 13 (N=3) V5-13: the test portfolio is inventoried per suite, consolidation in the lean audit names scoped proof
// that still exists, and every removal row carries concise evidence.
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { buildInventory, BUDGETS } from '../../scripts/audit/test-speed-inventory.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const audit = fs.readFileSync(path.join(ROOT, 'docs/release/v5-lean-audit.md'), 'utf8');
const inv = buildInventory({ root: ROOT });
const bySuite = (dir) => inv.rows.filter((r) => r.file.startsWith(`tests/${dir}/`));

describe('V5-13 test portfolio audit', () => {
  // V5-13 #121
  it('every existing regression, integration, migration, security and release suite is inventoried with its category and case count', () => {
    for (const dir of ['security', 'release', 'integration', 'core', 'audit']) {
      const rows = bySuite(dir);
      expect(rows.length, dir).toBeGreaterThan(0);
      for (const r of rows) {
        expect(Object.keys(BUDGETS), r.file).toContain(r.category);
        expect(r.cases, r.file).toBeGreaterThan(0);
      }
    }
    // migration coverage is present among the inventoried files
    expect(inv.rows.some((r) => /migrat/i.test(r.file))).toBe(true);
    expect(inv.totals.files).toBe(inv.rows.length);
    expect(inv.totals.cases).toBe(inv.rows.reduce((a, r) => a + r.cases, 0));
  });

  // V5-13 #125
  it('consolidation is scoped: tests the audit says were deleted are gone and tests it says were re-pointed still exist', () => {
    const section = audit.slice(audit.indexOf('## Tests'), audit.indexOf('## Further candidates'));
    const paths = [...section.matchAll(/`(tests\/[^`]+)`/g)].map((m) => m[1]);
    const deletedLine = section.split('\n').find((l) => l.startsWith('Deleted'));
    const keptLine = section.split('\n').find((l) => l.startsWith('Kept and re-pointed'));
    const expand = (line) => [...line.matchAll(/`(tests\/[^`]+)`/g)].flatMap((m) => {
      const b = m[1].match(/^(.*)\{(.*)\}(.*)$/);
      return b ? b[2].split(',').map((x) => b[1] + x + b[3]) : [m[1]];
    });
    expect(paths.length).toBeGreaterThan(8);
    const gone = expand(deletedLine); const kept = expand(keptLine);
    expect(gone.length).toBe(4);
    for (const f of gone) expect(fs.existsSync(path.join(ROOT, f)), `${f} should be deleted`).toBe(false);
    for (const f of kept) {
      expect(fs.existsSync(path.join(ROOT, f)), `${f} should be retained`).toBe(true);
      expect(inv.rows.find((r) => r.file === f)?.cases, f).toBeGreaterThan(0);
    }
  });

  // V5-13 #491
  it('each removal row in the lean audit carries concise current evidence and none of its modules is still present', () => {
    const rows = audit.split('\n').filter((l) => /^\| `src\//.test(l) && /\bDELETED\b/.test(l)).map((l) => l.split('|').map((s) => s.trim()));
    expect(rows.length).toBeGreaterThanOrEqual(18);
    for (const c of rows) {
      const mod = c[1].replace(/`/g, '');
      expect(fs.existsSync(path.join(ROOT, mod)), mod).toBe(false);
      expect(c[5].length, `${mod} evidence`).toBeGreaterThan(20);
      expect(c[5].length, `${mod} evidence is concise`).toBeLessThan(700);
    }
  });
});
