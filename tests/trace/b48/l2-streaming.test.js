// Results and logs far larger than the memory of the process that reads them: every reader keeps one entry at a time, and the
// removal of secrets works on a file of any size. Each reader runs in a process whose heap is smaller than half of the file.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { itemsOf, linesOf, tagsOf, tailOf } from '../../../template_project/.claude/ukit/index/lib/batch-kit.mjs';
import { redactFile } from '../../../template_project/.claude/ukit/index/lib/saved-text.mjs';

const ENGINE = path.resolve(import.meta.dirname, '../../../template_project/.claude/ukit/index');
const MB = 1 << 20; const HEAP = 40; const NOISE = 'x'.repeat(4000);
let dir; beforeAll(() => { dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l2-stream-'))); }); afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
/** A file of about 100 MB from pieces, written without holding it. */
function big(name, head, piece, tail, n = 25_000) { const f = path.join(dir, name); const fd = fs.openSync(f, 'w'); let held = head; for (let i = 0; i < n; i += 1) { held += piece(i); if (held.length > MB) { fs.writeSync(fd, held); held = ''; } } fs.writeSync(fd, held + tail); fs.closeSync(fd); return f; }
/** Runs `code` (the module is `m`) with a small heap; returns { status, value }. */
function small(module, code) {
  const r = spawnSync(process.execPath, [`--max-old-space-size=${HEAP}`, '--input-type=module', '-e', `import fs from 'node:fs'; import * as m from ${JSON.stringify(pathToFileURL(path.join(ENGINE, module)).href)}; const out = await (async () => { ${code} })(); fs.writeSync(1, JSON.stringify(out));`], { encoding: 'utf8', timeout: 120_000, maxBuffer: 64 * MB });
  let value = null; try { value = JSON.parse(r.stdout); } catch { /* it died */ } return { status: r.status, value, err: r.stderr.slice(-400) };
}
const sum = (rows) => ({ n: rows.length, failed: rows.filter((r) => r.outcome === 'failed').map((r) => r.id) }); const SUM = `const sum = ${sum};`;

describe('reports larger than memory', () => {
  it('UVE:603 a JSON report on one line is read entry by entry; reading it in one piece fails with the same memory', () => {
    const f = big('jest.json', '{"numTotalTests":25000,"testResults":[', (i) => `${i ? ',' : ''}{"name":"${dir}/t.test.js","status":"passed","assertionResults":[{"ancestorTitles":[],"title":"c${i}","status":"${i === 20_000 ? 'failed' : 'passed'}","failureMessages":["${NOISE}"]}]}`, '],"success":false}'); expect(fs.statSync(f).size).toBeGreaterThan(2 * HEAP * MB);
    const r = small('test-batches-adapters.mjs', `${SUM} const p = m.ADAPTERS.vitest.parseReport({ root: ${JSON.stringify(dir)} }, ['t.test.js'], ${JSON.stringify(f)}); return { ok: p.ok, ...sum(p.results) };`); expect(r).toMatchObject({ status: 0, value: { ok: true, n: 25_000, failed: ['t.test.js > c20000'] } });
    expect(small('lib/batch-kit.mjs', `return JSON.parse(fs.readFileSync(${JSON.stringify(f)}, 'utf8')).testResults.length;`)).toMatchObject({ value: null });
  }, 180_000);

  it('UVE:603 a line report (pytest) and an XML result with the output of its tests (JUnit) are read the same way', () => {
    const lines = big('py.jsonl', '', (i) => `${JSON.stringify({ event: 'noise', i, text: NOISE })}\n`, '{"last":true}\n'); expect(small('lib/batch-kit.mjs', `let n = 0; let last; for (const l of m.linesOf(${JSON.stringify(lines)})) { n += 1; last = l; } return { n, last };`)).toMatchObject({ status: 0, value: { n: 25_001, last: '{"last":true}' } });
    const xml = big('r.xml', '<testsuite name="a.B">', (i) => `<testcase name="c${i}" classname="a.B" time="0">${i === 9 ? '<failure/>' : ''}<system-out><![CDATA[${NOISE}<testcase name="printed"/>]]></system-out></testcase>`, '</testsuite>');
    expect(small('test-batches-junit.mjs', `let n = 0; const bad = []; for (const c of m.junitCases(${JSON.stringify(xml)})) { n += 1; if (c.outcome === 'failed') bad.push(c.name); } return { n, bad };`)).toMatchObject({ status: 0, value: { n: 25_000, bad: ['c9'] } });
  }, 180_000);

  it('UVE:603 a secret is removed from a log larger than memory, wherever it stands, and nothing else changes', () => {
    const secret = ['hv', 's-l2-', 'q'.repeat(30)].join(''); const f = big('out.log', '', (i) => (i % 5000 === 7 ? `token ${secret} end\n` : `${NOISE} ${i}\n`), '');
    const r = small('lib/saved-text.mjs', `return m.redactFile(${JSON.stringify(f)}, { L2_API_TOKEN: ${JSON.stringify(secret)} });`); expect(r).toMatchObject({ status: 0, value: true });
    let n = 0; let marks = 0; for (const l of linesOf(f)) { if (l.includes(secret)) throw new Error(`line ${n} still has it`); if (l === 'token [REDACTED:L2_API_TOKEN] end') marks += 1; else if (l !== `${NOISE} ${n}`) throw new Error(`line ${n} changed`); n += 1; } expect([n, marks]).toEqual([25_000, 5]);
  }, 180_000);
});

describe('where one block ends and the next begins', () => {
  const at = (name, text) => { const f = path.join(dir, name); fs.writeFileSync(f, text); return f; };

  it('UVE:603 a secret, also one of many lines, is found at every place around the end of a block', () => {
    const secret = `S3cr${'et'.repeat(9)}`; const key = `-----BEGIN ${'PRIVATE'} KEY-----\n${'QUJD'.repeat(12)}\n${'REVG'.repeat(12)}\n-----END ${'PRIVATE'} KEY-----`; const block = 80 * 1024; const cut = block - 32 * 1024; // where a block is cut first
    for (const what of [secret, key]) for (const from of [cut - what.length - 1, cut - what.length + 1, cut - (what.length >> 1), cut - 1, cut, block - 5]) {
      const text = `${'a '.repeat(from >> 1)}${what}${' b'.repeat(60_000)}\u{1F600}é`; const f = at('seam.log', text); expect(redactFile(f, { L2_PASSWORD: secret }, block), `${from}`).toBe(true); const out = fs.readFileSync(f, 'utf8');
      expect(out.includes(what === key ? 'QUJD' : secret), `${from}`).toBe(false); expect(out.endsWith(`${' b'.repeat(60_000)}\u{1F600}é`), `${from}`).toBe(true); expect(out.startsWith('a '.repeat(from >> 1)), `${from}`).toBe(true);
    }
    const clean = at('clean.log', 'é\u{1F600}'.repeat(40_000)); const { mtimeMs, ino } = fs.statSync(clean); expect(redactFile(clean, {}, 64 * 1024)).toBe(false); expect([fs.statSync(clean).mtimeMs, fs.statSync(clean).ino]).toEqual([mtimeMs, ino]);
  });

  it('UVE:603 the entry reader gives what JSON.parse gives, whatever stands at the seam, and refuses a torn file', () => {
    for (let pad = 65_500; pad < 65_545; pad += 1) {
      const value = { before: { testResults: [1] }, pad: 'p'.repeat(pad), testResults: [{ a: '],[{"\\', b: [1, [2]] }, 'x,]', 3, null, { testResults: ['é\u{1F600}'] }], after: [{ deep: '"testResults":[' }] }; const f = at('seam.json', JSON.stringify(value));
      let rest; const list = [...itemsOf(f, 'testResults', (o) => { rest = o; })]; expect(list, `${pad}`).toEqual(value.testResults); expect(rest, `${pad}`).toEqual({ ...value, testResults: [] });
    }
    const f = at('torn.json', '{"testResults":[{"a":1},{"a"'); expect(() => [...itemsOf(f, 'testResults')]).toThrow(); expect(() => [...itemsOf(at('none.json', 'no json'), 'testResults')]).toThrow(); expect([...itemsOf(at('empty.json', '{"testResults": [ ] }'), 'testResults')]).toEqual([]);
  });

  it('UVE:603 the tag reader and the reader of the end of a file do the same', () => {
    for (let pad = 65_480; pad < 65_545; pad += 1) expect([...tagsOf(at('seam.xml', `<a t="${'p'.repeat(pad)}"/><![CDATA[<no/>]]><!-- <no/> --><b x='1 &gt; 0'>text</b>`))].map((t) => [t.name, t.open, t.close, t.attrs.x]), `${pad}`).toEqual([['a', true, true, undefined], ['b', true, false, '1 > 0'], ['b', false, true, undefined]]);
    expect(() => [...tagsOf(at('torn.xml', '<a><b x="'))]).toThrow('ends inside a tag'); expect(tailOf(at('tail.log', `${'a'.repeat(100)}end`), 3)).toBe('end'); expect(tailOf(path.join(dir, 'nowhere'))).toBe(null);
  });
});
