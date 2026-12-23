// b48 lane 5, V5-01: what Sol is told after a takeover. Found in a live run: in the second session the packet held only "tiếp tục",
// so the live reviewer answered that P-1 was missing, and `--resolve` of the first session's finding changed nothing.
// Plan: 4 cases on one installed package with a stand-in reviewer (the packet it received is what is checked).
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { CODE, MASTER, TESTS, host, parts, reviewer, task } from './l5-admission.js';
import { mkBase, packPrefix, readJson, sha256, write } from './l5-installed.js';

const STEER = 'Also keep the function name retry in src/retry.js exactly as it is.';
const LATE = 'Use the word ZEBRA_LATE in every test title of tests/retry.test.mjs.';
const TITLE = 'EFATAL_Q9 incorrectly triggers another attempt';
const at = {};
beforeAll(() => {
  const base = mkBase('sol-ctx'); const prefix = packPrefix(base); const root = task(base, 'main', prefix); const dir = path.join(base, 'standin'); const rv = reviewer(prefix, dir);
  const advice = (items) => fs.writeFileSync(path.join(dir, 'answer'), JSON.stringify({ assessment: items.length ? 'adjust' : 'on-track', summary: 'read the packet', items }));
  const text = () => { const p = rv.last(); return p.prompt + Object.values(p.files).join('\n'); };
  const file = (sid) => path.join(root, '.ukit/storage/sol-review/advisor/v2', `${sid}.json`); const found = (sid) => Object.values(readJson(file(sid)).advisor).flatMap((l) => l.findings);
  const ask = (h, q, ...a) => h.sol('advise', '--json', '--stage', 'review', '--question', q, ...a);
  const a = host(prefix, root, 'first', rv.env); a.command(MASTER); a.edit('src/retry.js', CODE.missed); a.edit('tests/retry.test.mjs', TESTS); a.say(STEER);
  rv.answer('CẦN SỬA', [parts.finding('new', 'open')]); a.sol('final');
  advice([{ kind: 'critical', title: TITLE, why: 'the owner asked for one call', evidence: 'src/retry.js:4', fix: 'rethrow at once', confidence: 'confirmed' }]); at.asked = ask(a, 'Is the colleague version right?'); at.id = found('first')[0]?.id;
  const before = sha256(file('first')); const b = host(prefix, root, 'second', rv.env); b.say('tiếp tục'); a.say(LATE); // the first terminal is still open and is told something else afterwards
  b.edit('src/retry.js', CODE.fixed); b.edit('tests/retry.test.mjs', TESTS + parts.FATAL); advice([]);
  at.settled = ask(b, 'Is the corrected version right?', '--resolve', at.id); at.advise = text(); at.second = found('second'); at.untouched = sha256(file('first')) === before;
  at.again = ask(b, 'Anything else?', '--resolve', at.id); at.count = found('second').length;
  rv.answer('ĐẠT', []); const ev = write(root, '.ukit/in/evidence.txt', '$ npm test\nexit 0\n'); at.reviewed = b.sol('final', '--evidence-file', ev); at.final = text();
  // a session that took nothing over sees nothing of the others
  const c = host(prefix, root, 'third', rv.env); c.say('Sửa lỗi chính tả trong README'); advice([]); at.foreign = ask(c, 'Is the README right?', '--resolve', at.id); at.foreignText = text();
}, 600_000);

const prompts = (t) => t.slice(t.indexOf('# USER PROMPTS'), t.indexOf('# CANDIDATE REVISION'));
describe('V5-01 the reviewer packet and advisor findings after a takeover', () => {
  it('V5-01:401 the advisor of the second session reads the complete original master, the steering and the restrictions', () => {
    expect(at.asked).toMatchObject({ status: 'done' }); const p = prompts(at.advise);
    expect(p).toMatch(/## P-1 ORIGINAL/); expect(p).toContain(MASTER.trim()); expect(p).toContain(STEER); expect(p).toMatch(/P-3 STEERING LATEST/); expect(p).toContain('tiếp tục');
    expect(at.advise).toMatch(/Restrictions the user set:[\s\S]*Do not publish/); expect(at.advise).toMatch(/prompt revisions: P-1, P-2, P-3\n/);
  });

  it('V5-01:401 its final review gets the same owner words', () => {
    expect(at.reviewed.status, JSON.stringify(at.reviewed)).toBe('counter-review-required'); const p = prompts(at.final); expect(p).toMatch(/## P-1 ORIGINAL/); expect(p).toContain(MASTER.trim()); expect(p).toContain(STEER);
  });

  it('V5-01:401 the finding of the first session is settled in the second one, once, and the earlier ledger is left alone', () => {
    expect(at.id).toMatch(/^F-/); expect(at.settled).toMatchObject({ status: 'done', disposition: { updated: [at.id], unmatched: [] } });
    expect(at.second).toHaveLength(1); expect(at.second[0]).toMatchObject({ id: at.id, title: TITLE, status: 'resolved', carriedFrom: 'first' }); expect(at.untouched).toBe(true);
    expect(at.again.disposition).toMatchObject({ updated: [], unchanged: [at.id] }); expect(at.count).toBe(1);
  });

  it('V5-01:381 what the first session is told after the takeover stays out, and a session that took nothing over sees none of it', () => {
    for (const t of [at.advise, at.final]) expect(t).not.toContain('ZEBRA_LATE');
    expect(at.foreign.disposition).toMatchObject({ updated: [], unmatched: [at.id] }); const p = prompts(at.foreignText); expect(p).toContain('README'); expect(p).not.toContain('EFATAL_Q9'); expect(p).not.toContain('ZEBRA_LATE');
  });
});
