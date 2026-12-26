// The rows that were once read by title only: each has a literal statement, taken from the body of a test or from a recorded run.
// This test keeps the quotes true: a proof that is rewritten or deleted later shows up here with the rows that relied on it.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

const { files, rows } = JSON.parse(fs.readFileSync('docs/release/evidence/v5-body-quotes.json', 'utf8'));
const norm = (s) => s.replace(/\\(['"`])/g, '$1').replace(/\s+/g, ' ').trim();
const texts = files.map((f) => (fs.existsSync(f) ? norm(fs.readFileSync(f, 'utf8')) : null));
const ledger = (w) => JSON.parse(fs.readFileSync(`docs/release/v5-trace/${w}.json`, 'utf8'));
const lost = (all, source) => Object.entries(all).filter(([, q]) => !q.length || q.some(([i, t]) => norm(t).length < 8 || !source[i]?.includes(norm(t)))).map(([id]) => id);

describe('quotes behind the requirements', () => {
  it('all 1691 rows have a quote and every quote is still in its file', () => {
    expect(Object.keys(rows)).toHaveLength(1691); expect(lost(rows, texts)).toEqual([]);
  });
  it('the ledger points at the file of every quote', () => {
    const by = {}; const wrong = [];
    for (const [id, q] of Object.entries(rows)) {
      const [w, n] = [id.slice(0, id.lastIndexOf(':')), id.slice(id.lastIndexOf(':') + 1)]; by[w] ??= ledger(w); const r = by[w].requirements.find((x) => x.id === n);
      if (r?.status !== 'done' || !q.every(([i]) => r.evidence.some((e) => by[w].refs[e].includes(files[i])))) wrong.push(id);
    }
    expect(wrong).toEqual([]);
  });
  it('a changed statement, a deleted file and a row without a quote are found', () => {
    const id = Object.keys(rows)[0]; const [[i, t]] = rows[id]; const cut = texts.map((x, n) => (n === i ? x.replaceAll(norm(t), '') : x));
    expect(lost({ [id]: rows[id] }, cut)).toEqual([id]); expect(lost({ [id]: rows[id] }, texts.map(() => null))).toEqual([id]); expect(lost({ [id]: [] }, texts)).toEqual([id]);
  });
});
