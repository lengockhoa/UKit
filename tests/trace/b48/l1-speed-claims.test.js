// No statement that UVE became faster or smaller without a record of both sides behind it.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { durations, onLanes, tailLoss } from '../../../scripts/bench/uve-speed-claims.mjs';
import * as engine from '../../../template_project/.claude/ukit/index/test-batches.mjs';

const ROOT = path.resolve(import.meta.dirname, '../../..'); const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8'); const json = (f) => JSON.parse(read(f));
const list = json('docs/release/evidence/v5-b48-l1-speed-claims.json'); const measures = json('docs/release/evidence/v5-b48-l1-speed-measures.json');
const WORDS = /[0-9.]+ ?x (faster|fewer|less|cheaper)|x cheaper|faster|speedup|speed-up|quicker|saving|reduced|-[0-9.]+ ?%|[0-9.]+ ?(s|ms|min|MB) ?(→|->|to) ?(about )?[0-9.]+ ?(s|ms|min|MB)\b|nhanh hơn|giảm|sublinear|% smaller/i;
const inFolder = (dir, re) => fs.readdirSync(path.join(ROOT, dir)).filter((n) => re.test(n)).map((n) => `${dir}/${n}`);
const texts = [...inFolder('docs/release', /^uve.*\.md$/), ...inFolder('docs/design', /^UVE.*\.md$/)]; const logs = ['CHANGELOG.md', ...inFolder('docs/archive', /^CHANGELOG-.*\.md$/)];
export const statements = (file, text) => text.split('\n').filter((l) => WORDS.test(l) && (!/CHANGELOG/.test(file) || /UVE|uve|test-batches|impact/.test(l)));
const at = (o, p) => p.split('.').reduce((v, k) => v?.[k], o);
const change = { 'less%': (b, a) => (1 - a / b) * 100, times: (b, a) => b / a, 'times-up': (b, a) => a / b };
const known = [...list.claims.flatMap((c) => c.at.map(([file, quote]) => ({ file, quote }))), ...list.notClaims];

describe('statements of improvement', () => {
  it('UVE:040 every one in the UVE documents and the changelogs is either backed by a record or marked as no claim', () => {
    const open = []; let seen = 0;
    for (const f of [...texts, ...logs]) for (const l of statements(f, read(f))) { seen += 1; if (!known.some((k) => k.file === f && l.includes(k.quote))) open.push(`${f}: ${l.trim().slice(0, 160)}`); }
    expect(open).toEqual([]); expect(seen).toBeGreaterThan(25);
    for (const k of known) expect(read(k.file).includes(k.quote), `${k.file}: ${k.quote}`).toBe(true);
    for (const n of list.notClaims) expect(n.reason.length).toBeGreaterThan(5);
  });

  it('UVE:040 a new sentence without a record is noticed', () => {
    for (const s of ['The plan is now 3x faster.', 'Collection went from 9 s to 4 s.', 'Lần chạy nhanh hơn 20 %.', 'Wall time -12%.']) expect(statements('docs/release/uve.md', s), s).toHaveLength(1);
    expect(statements('CHANGELOG.md', '- UVE: the checkpoint is read 2x faster.')).toHaveLength(1);
  });

  it.each(list.claims.map((c) => [c.at[0][1], c]))('UVE:040 both sides are on record and give the figure: %s', (_, c) => {
    for (const f of c.figures) {
      const r = json(f.record); const [b, a] = [at(r, f.before), at(r, f.after)]; expect([typeof b, typeof a]).toEqual(['number', 'number']);
      expect(Math.abs(change[f.kind](b, a) - f.stated), `${f.record} ${f.before} ${b} -> ${a}`).toBeLessThanOrEqual(f.tolerance);
      for (const [x, y] of f.same ?? []) { expect(at(r, x), x).toBeDefined(); expect(at(r, x), `${x} = ${y}`).toEqual(at(r, y)); }
      const words = c.at.map(([file, quote]) => read(file).split('\n').find((l) => l.includes(quote))).join(' ');
      if (c.statedAs) { if (!/^no figure/.test(c.statedAs)) expect(c.statedAs.match(/[\d.]+/g).every((n) => words.includes(n) || read(c.at[0][0]).includes(n))).toBe(true); } else expect(words).toContain(String(f.stated));
    }
  });

  it('UVE:040 the packing figure of the current code is computed again here and matches the record', () => {
    expect(Object.keys(durations(300, 7))).toHaveLength(300); expect(onLanes([3, 3, 2, 2], 2)).toBe(5);
    for (const p of measures.packing.filter((x) => x.files === 300)) { const now = tailLoss(engine, p.files, p.seed, p.workers); expect(now).toBeLessThan(p.beforePct / 2); expect(now).toBeCloseTo(p.afterPct, 1); }
    expect(measures.startup.with).toHaveLength(measures.startup.without.length);
  });
});
