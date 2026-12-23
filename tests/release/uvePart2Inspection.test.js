// UVE Part 2, continuation contract: what the engine's own document said about its state while Part 1 was being
// finished, sorted into the eight categories, and what the ledger says about each point today.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { load } from '../../scripts/release/uve-final-report.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const inspection = JSON.parse(readFileSync(path.join(ROOT, 'docs/release/evidence/uve-part2-inspection.json'), 'utf8'));
const bytes = readFileSync(path.join(ROOT, inspection.state.file));
const flat = (s) => s.replace(/\s+/g, ' ');
const { ledger } = load(ROOT);

const CATEGORIES = [
  ['L010', 'completed'], ['L011', 'partial'], ['L012', 'defects'], ['L013', 'coverage'],
  ['L014', 'integration'], ['L015', 'performance'], ['L016', 'migration'], ['L017', 'blockers'],
];
const unique = (id) => [...ledger[id.startsWith('UVE-P2:') ? 'UVE-P2' : 'UVE'].rows.values()].find((r) => r.id === id.split(':')[1]);

describe('inspection of the engine before Part 2 went on', () => {
  it('UVE-P2:L008 the inspected state is the document of that day, byte for byte', () => {
    const blob = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
    expect(blob).toBe(inspection.state.blob);
    expect(inspection.state.date.slice(0, 10)).toBe('2026-12-07');
  });

  it.each(CATEGORIES)('UVE-P2:%s names what that state said under "%s", in its own words', (_, category) => {
    const items = inspection.items.filter((i) => i.category === category);
    expect(items.length).toBeGreaterThan(0);
    for (const item of items) expect(flat(bytes.toString()), item.vi).toContain(item.quote);
  });

  it('UVE-P2:L018 no point was left at the analysis: each has either its proof or a named remainder', () => {
    for (const item of inspection.items) {
      for (const id of item.rows) {
        const row = unique(id);
        expect(row, id).toBeTruthy();
        if (row.status !== 'done') { expect((row.gap ?? '').length, id).toBeGreaterThan(20); continue; }
        expect(row.evidence.length, id).toBeGreaterThan(0);
      }
    }
    const proved = inspection.items.filter((i) => i.rows.every((id) => unique(id).status === 'done'));
    expect(proved.length).toBeGreaterThan(inspection.items.length / 2);
  });
});
