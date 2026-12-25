// @test-size light
// Every workstream names the accepted text, the work items (T01–T22) and the acceptance cases (A01–A38) it is judged by. These
// tests resolve each name to the text, owner files and passing evidence behind it. Plan: 4 cases, no fixture; committed files only.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { textSha } from '../../../scripts/release/trace-master.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const text = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8'); const json = (f) => JSON.parse(text(f));
const work = json('docs/release/evidence/v5-work-items.json'); const map = json('docs/release/evidence/v5-acceptance-map.json');
const WS = Object.keys(work.slices); const ledger = Object.fromEntries(WS.map((w) => [w, json(`docs/release/v5-trace/${w}.json`)]));
const doc = text('docs/release/v5-acceptance-cases.md'); const cases = new Map(doc.split('\n').filter((l) => /^\| A\d\d /.test(l)).map((l) => [l.slice(2, 5), l.split('|').map((x) => x.trim())]));
const row = (w, id) => ledger[w].requirements.find((r) => r.id === id);
/** The labels a sentence names, with "A13 through A18" written out. */
const named = (s, letter) => {
  const out = []; const n = (x) => `${letter}${String(x).padStart(2, '0')}`;
  for (const m of s.matchAll(new RegExp(`${letter}(\\d\\d)(?: through ${letter}(\\d\\d))?`, 'g'))) for (let i = +m[1]; i <= +(m[2] ?? m[1]); i++) out.push(n(i));
  return [...new Set(out)];
};
/** Sentences that are not, word for word, the accepted ones. */
const changed = (slices) => WS.flatMap((w) => Object.entries(slices[w]).filter(([id, s]) => row(w, id)?.textSha !== textSha(s)).map(([id]) => `${w}:${id}`));
/** Work items a sentence names that have no owner file, or whose test is gone or no longer closes a requirement of its workstreams. */
function unresolved(items, ids) {
  const out = [];
  for (const id of ids) {
    const it = items.find((x) => x.id === id); if (!it) { out.push(`${id}: not defined`); continue; }
    for (const o of it.owners) if (!fs.existsSync(path.join(ROOT, o))) out.push(`${id}: ${o} is gone`);
    if (!it.owners.length || !it.tests.length) out.push(`${id}: no owner or no evidence`);
    for (const t of it.tests) {
      const [, file, title] = /^test:(.+?)#([\s\S]+)$/.exec(t.ref); const [w, q] = t.row.split(':'); const r = it.workstreams.includes(w) ? row(w, q) : null;
      if (!fs.existsSync(path.join(ROOT, file)) || !text(file).includes(title.replace(/'/g, "\\'")) && !text(file).includes(title)) out.push(`${id}: ${file} has no "${title}"`);
      if (r?.status !== 'done' || !r.evidence.some((e) => ledger[w].refs[e] === t.ref)) out.push(`${id}: ${t.row} is not closed by "${title}"`);
    }
  }
  return out;
}

describe('b49: what each workstream is judged by', () => {
  it('[slice-024] each workstream resolves to its accepted text and to acceptance cases with written conditions; another text or case is noticed', () => {
    expect(WS).toHaveLength(20); expect(changed(work.slices)).toEqual([]);
    const source = new Set(WS.map((w) => ledger[w].sources[0].sha256)); for (const s of source) expect(s).toMatch(/^[0-9a-f]{64}$/);
    for (const w of WS) {
      expect(work.slices[w]['024']).toBe(`Resolve the accepted master text and supporting acceptance conditions for ${w} from the current task.`);
      expect(ledger[w].requirements).toHaveLength(ledger[w].sources[0].requirements); // the whole accepted section, not a selection
      const protects = [...cases].filter(([, c]) => new RegExp(`\\b${w}\\b`).test(c[4])); expect(protects.length, w).toBeGreaterThan(0);
      for (const [id, c] of protects) { expect(c[2].length, id).toBeGreaterThan(20); expect(c[3].length, id).toBeGreaterThan(20); expect(map.cases.find((x) => x.id === id).clauses.length, id).toBeGreaterThan(0); }
    }
    const other = structuredClone(work.slices); other['V5-09']['024'] = other['V5-10']['024']; expect(changed(other)).toEqual(['V5-09:024']);
  });

  it('[slice-003] every work item a workstream names leads to its owner files and to tests that close requirements of that work', () => {
    expect(work.items.map((x) => x.id)).toEqual(Array.from({ length: 22 }, (_, i) => `T${String(i + 1).padStart(2, '0')}`));
    for (const w of WS) { const ids = named(work.slices[w]['003'], 'T'); expect(ids.length, w).toBeGreaterThan(0); expect(unresolved(work.items, ids), w).toEqual([]); }
    expect(new Set(WS.flatMap((w) => named(work.slices[w]['003'], 'T'))).size).toBe(22); // no work item is left without a workstream
    expect(named('Use T20 through T22 with T01, T07, and applicable work.', 'T')).toEqual(['T20', 'T21', 'T22', 'T01', 'T07']);
  });

  it('[slice-004] every acceptance case a workstream names has its own conditions, a support level per test and the limit that is still open', () => {
    for (const w of WS) {
      const ids = named(work.slices[w]['004'], 'A'); expect(ids.length, w).toBeGreaterThan(1);
      for (const id of ids) {
        expect(cases.has(id), `${w} ${id}`).toBe(true); const c = map.cases.find((x) => x.id === id);
        for (const k of c.clauses) { expect(k.tests.length, `${id} ${k.asks}`).toBeGreaterThan(0); for (const t of k.tests) { expect(Object.keys(map.levels)).toContain(t.level); expect(text(t.file), `${id} ${t.title}`).toContain(t.title); } }
        if ('open' in c) expect(c.open.length, id).toBeGreaterThan(40);
      }
    }
    expect(new Set(WS.flatMap((w) => named(work.slices[w]['004'], 'A'))).size).toBe(38);
  });

  it('an unknown item, a lost owner file, a renamed test and evidence of another requirement are each reported', () => {
    const broken = (fn) => { const items = structuredClone(work.items); fn(items); return unresolved(items, ['T03', 'T06']); };
    expect(broken(() => {})).toEqual([]);
    expect(broken((x) => x.splice(2, 1))).toEqual(['T03: not defined']);
    expect(broken((x) => { x[2].owners[0] = 'src/none.js'; })).toEqual(['T03: src/none.js is gone']);
    expect(broken((x) => { x[5].tests[0].ref = x[5].tests[0].ref.replace('a receipt', 'no receipt'); })).toHaveLength(2);
    expect(broken((x) => { x[5].tests[0].row = 'V5-08:001'; })).toEqual([expect.stringMatching(/^T06: V5-08:001 is not closed by/)]);
    expect(broken((x) => { x[5].tests = []; })).toEqual(['T06: no owner or no evidence']);
  });
});
