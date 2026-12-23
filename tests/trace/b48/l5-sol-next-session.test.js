// b48 lane 5, V5-01: the host session ends while a Sol finding is open, and a new session only hears "tiếp tục". Found in a live run:
// the open task stayed with the dead session, so its finding could never be settled. Installed package, stand-in reviewer.
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { CODE, MASTER, TESTS, host, parts, reviewer, suite, task } from './l5-admission.js';
import { mkBase, packPrefix, readJson, sha256, write } from './l5-installed.js';

const solFile = (root, sid) => path.join(root, '.ukit/storage/sol-review', `${sid}.json`);
const live = (root, sid) => { const f = solFile(root, sid); if (!fs.existsSync(f)) return null; const s = readJson(f); return s.tasks[s.activeTaskId] ?? null; };
const at = {};
beforeAll(() => {
  const base = mkBase('sol-next'); const prefix = packPrefix(base);
  const start = (name) => {
    const root = task(base, name, prefix); const rv = reviewer(prefix, path.join(base, `standin-${name}`)); const a = host(prefix, root, 'first', rv.env); a.command(MASTER);
    a.edit('src/retry.js', CODE.missed); a.edit('tests/retry.test.mjs', TESTS); rv.answer('CẦN SỬA', [parts.finding('new', 'open')]); const id = a.sol('final').findings?.[0]?.id;
    return { root, rv, a, id, next: (sid, text = 'tiếp tục') => { const h = host(prefix, root, sid, rv.env); h.hook('SessionStart', null, { source: 'startup' }); return { h, text: h.say(text).raw }; } };
  };
  const m = start('main'); const before = sha256(solFile(m.root, 'first')); const b = m.next('second'); at.id = m.id; at.said = b.text; at.taken = live(m.root, 'second'); at.old = live(m.root, 'first'); at.route = readJson(path.join(m.root, '.ukit/storage/cache/route-state/second.json')).taskInstanceId; at.active = readJson(solFile(m.root, 'second')).activeTaskId;
  b.h.edit('src/retry.js', CODE.fixed); b.h.edit('tests/retry.test.mjs', TESTS + parts.FATAL); const r = suite(m.root, prefix.env); const ev = write(m.root, '.ukit/in/evidence.txt', `$ npm test\n${r.stdout}\nexit ${r.status}\n`);
  const counter = write(m.root, '.ukit/in/counter.json', JSON.stringify([{ id: m.id, decision: 'ALREADY_RESOLVED', evidence: 'src/retry.js stops at EFATAL_Q9; the test counts one call' }]));
  m.rv.answer('ĐẠT', [parts.finding(m.id, 'closed')]); at.final = b.h.sol('final', '--evidence-file', ev, '--counter-file', counter); at.packet = m.rv.last(); at.untouched = sha256(solFile(m.root, 'first')) === before;
  at.third = (m.next('third'), live(m.root, 'third')); // settled: nothing left to take along
  // the cases in which the task must stay where it is
  const n = start('stays'); const f = solFile(n.root, 'first'); const kept = fs.readFileSync(f, 'utf8'); const edit = (fn) => { const s = JSON.parse(kept); fn(s.tasks[s.activeTaskId]); fs.writeFileSync(f, JSON.stringify(s)); };
  n.next('asks-else', 'Sửa lỗi chính tả trong README'); edit((t) => { t.jobs.push({ id: 'x', phase: 'final', status: 'running', pid: process.pid }); }); n.next('still-running');
  edit((t) => { t.cancelled = true; }); n.next('cancelled'); fs.writeFileSync(f, kept); at.stays = ['asks-else', 'still-running', 'cancelled'].map((s) => live(n.root, s));
  n.a.say('dừng lại'); n.next('stopped'); at.stays.push(live(n.root, 'stopped'));
  const other = host(prefix, task(base, 'elsewhere', prefix), 'other'); other.say('tiếp tục'); at.stays.push(live(other.root, 'other'));
}, 900_000);

describe('V5-01 an open Sol task in the next session of the same mission', () => {
  it('V5-01:381 a new session that only hears "tiếp tục" takes the open Sol task along: goals, finding and history, bound to its own route', () => {
    expect(at.id).toMatch(/^R-/); expect(at.said).toContain(at.id); expect(at.said).toContain('--session second');
    expect(at.active).toBe(at.route); expect(at.taken.adoptedFrom.sessionId).toBe('first'); expect(at.taken.goals).toEqual(at.old.goals); expect(at.taken.goals[0].text).toContain('EFATAL_Q9');
    expect(at.taken.review).toEqual(at.old.review); expect(at.old).toMatchObject({ cancelled: false }); expect(at.untouched).toBe(true);
  });

  it('V5-01:401 the finding raised in the first session is settled by a review of the final source in the second one', () => {
    expect(at.final).toMatchObject({ exit: 0, round: 2 }); expect(at.final.findings).toHaveLength(1); expect(at.final.findings[0]).toMatchObject({ id: at.id, status: 'VERIFIED', resolution: { round: 2, candidate: at.final.candidate } });
    const sent = at.packet.prompt + Object.values(at.packet.files).join('\n'); expect(sent).toContain(at.id); expect(sent).toContain('=== "EFATAL_Q9") break');
    expect(at.third).toBe(null);
  });

  it('V5-01:381 it stays where it is after another request, while its review still runs, once cancelled or stopped, and never reaches another project', () => {
    expect(at.stays).toEqual([null, null, null, null, null]);
  });
});
