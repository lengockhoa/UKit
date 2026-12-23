// @test-size light
// The owner's acceptance cases A01–A38 against their evidence: every observation a case asks for points to named tests of this tree,
// and what has not been seen is written next to it. Plan: 4 cases, no fixture; reads committed files only.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const text = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const map = JSON.parse(text('docs/release/evidence/v5-acceptance-map.json')); const doc = text('docs/release/v5-acceptance-cases.md');
const table = new Map(doc.split('\n').filter((l) => /^\| A\d\d /.test(l)).map((l) => l.split('|').map((x) => x.trim())).map(([, name, , asked]) => [name.slice(0, 3), asked]));
const words = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** The labels each workstream has to link, as its item 482 lists them ("through" written out). */
const LABELS = {
  '01': 'A01 A02 A03 A36 A37 A38', '02': 'A01 A03 A04 A05 A16 A19 A20 A21 A22', '03': 'A06 A07 A08 A11 A13 A25', '04': 'A09 A10 A11 A24', '05': 'A11 A12 A33', '06': 'A06 A13 A20 A26 A33',
  '07': 'A04 A14 A15 A18', '08': 'A02 A03 A16 A17 A18 A19 A22 A33', '09': 'A05 A08 A17 A19 A20 A21 A22 A33 A35', '10': 'A01 A13 A14 A15 A16 A17 A18 A20 A21 A35 A38', '11': 'A12 A18 A21 A33 A34 A35 A38',
  '12': 'A09 A10 A22 A23 A24 A27', '13': 'A23 A24 A27 A33 A34', '14': 'A06 A07 A08 A21 A25', '15': 'A08 A10 A20 A23 A25 A27 A30', '16': 'A24 A26 A27 A29 A33 A34', '17': 'A02 A28 A31 A33', '18': 'A27 A29 A30',
  '19': 'A16 A17 A19 A22 A31 A32', '20': 'A01 A02 A03 A14 A36 A37 A38',
};
/** What is wrong with a map, read against the owner's table and the tests in this tree. */
function problems(m) {
  const out = []; const files = new Map(); const read = (f) => { if (!files.has(f)) files.set(f, fs.existsSync(path.join(ROOT, f)) ? text(f) : null); return files.get(f); };
  const byId = new Map(m.cases.map((c) => [c.id, c])); for (const id of table.keys()) if (!byId.has(id)) out.push(`${id}: missing`);
  for (const c of m.cases) {
    const asked = words(table.get(c.id) ?? ''); let left = asked;
    for (const k of c.clauses) {
      const w = words(k.asks); if (!w || !asked.includes(w)) out.push(`${c.id}: "${k.asks}" is not what the case asks`); else left = left.replace(w, ' ');
      if (!k.tests.length) out.push(`${c.id}: "${k.asks}" has no evidence`);
      for (const t of k.tests) { const src = read(t.file); if (src === null) out.push(`${c.id}: ${t.file} is gone`); else if (!src.includes(t.title)) out.push(`${c.id}: ${t.file} has no "${t.title}"`); if (!m.levels[t.level]) out.push(`${c.id}: unknown level ${t.level}`); }
    }
    const rest = left.split(/\s+/).filter((x) => x && !['and', 'the', 'with', 'or', 'a'].includes(x)); if (rest.length) out.push(`${c.id}: nothing covers "${rest.join(' ')}"`);
    if ('open' in c && !(c.open.length > 40)) out.push(`${c.id}: the open part is not described`);
  }
  return out;
}

describe('the owner acceptance cases and their evidence', () => {
  it('V5-01:482 V5-02:482 V5-04:482 V5-05:482 V5-06:482 V5-07:482 V5-08:482 V5-09:482 V5-10:482 V5-11:482 V5-13:482 V5-14:482 V5-15:482 V5-16:482 V5-17:482 V5-18:482 V5-19:482 every case of the workstream points to its evidence or says what is open', () => {
    expect(table.size).toBe(38); expect(problems(map)).toEqual([]);
    const ids = new Set(map.cases.map((c) => c.id));
    for (const [ws, labels] of Object.entries(LABELS)) for (const id of labels.split(' ')) { expect(ids.has(id), `V5-${ws} ${id}`).toBe(true); const c = map.cases.find((x) => x.id === id); expect(c.clauses.length, `V5-${ws} ${id}`).toBeGreaterThan(0); }
    expect(new Set(Object.values(LABELS).flatMap((l) => l.split(' '))).size).toBe(38); // no case is left without a workstream
  });
  it('the table is the owner\'s: every case names the workstreams it protects', () => {
    expect(doc).toContain('9d9333c19fc6b245523244fd5618cd99af82a483d0204cb3d82799537ae8545f');
    for (const l of doc.split('\n').filter((x) => /^\| A\d\d /.test(x))) expect(l.split('|')[4], l.slice(0, 12)).toMatch(/V5-\d\d/);
  });
  it('a missing case, a dropped part, an invented wording, a vanished test and an empty open note are each reported', () => {
    const broken = (fn) => { const m = structuredClone(map); fn(m); return problems(m); };
    expect(broken((m) => m.cases.splice(3, 1))).toEqual(['A04: missing']);
    expect(broken((m) => m.cases[0].clauses.pop())[0]).toMatch(/^A01: nothing covers/);
    expect(broken((m) => { m.cases[1].clauses[0].asks = 'all is well'; })[0]).toBe('A02: "all is well" is not what the case asks');
    expect(broken((m) => { m.cases[2].clauses[0].tests[0].title = 'no such title'; })).toEqual([expect.stringMatching(/^A03: tests\/.* has no "no such title"$/)]);
    expect(broken((m) => { m.cases[2].clauses[0].tests = []; })[0]).toMatch(/^A03: .* has no evidence$/);
    expect(broken((m) => { m.cases.find((c) => c.open).open = 'n/a'; })).toEqual([expect.stringMatching(/the open part is not described$/)]);
  });
  it('evidence from a replay is never presented as a live or registry run', () => {
    // A live or registry level is only given where the test reads such a record; the words are checked in the test itself.
    for (const t of map.cases.flatMap((c) => c.clauses).flatMap((k) => k.tests).filter((x) => x.level === 'live' || x.level === 'registry')) expect(text(t.file), `${t.file} ${t.title}`).toMatch(t.level === 'live' ? /live/i : /registry|published/i);
  });
});
