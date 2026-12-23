// Two installed projects do the same request; the shipped metrics and comparison say what each cost and whether they may be compared.
import fs from 'node:fs';
import path from 'node:path';
import { at, world } from './l4-memory-drive.mjs';

const ASK = 'Fix the total in a.js and add a regression test for it.';
export function measureDrive() {
  const W = world('l4-meas-'); const o = { close: W.close }; const id = 's-m'; const js = (r) => { try { return JSON.parse(r.stdout); } catch { return null; } };
  const arm = (name, ask = ASK) => { const p = W.install(name); fs.writeFileSync(path.join(p, 'ok.js'), "process.exit(require('./a.js') ? 0 : 1)\n"); fs.writeFileSync(path.join(p, 'ok2.js'), "require('./ok.js')\n"); const m = at(W.w, p); m.hook('SessionStart', '', { session_id: id, source: 'startup' }); m.prompt(id, ask); return { p, m, mis: (...a) => m.mis(id, ...a) }; };
  const journal = (a) => { const d = path.join(a.p, '.ukit/storage/mission'); return fs.readdirSync(d, { recursive: true }).filter((f) => /\.jsonl$/.test(f)).sort().map((f) => fs.readFileSync(path.join(d, f), 'utf8')).join(''); };
  const metrics = (a, ...x) => js(a.mis('metrics', '--json', ...x)); const prove = (a, f = 'ok.js') => a.mis('verify', 'AC-1', 'test', 'node', f, '--run', '--files', 'a.js');
  const A = arm('before'); const B = arm('after'); const C = arm('elsewhere', 'Fix the total in b.js and add a regression test for it.');
  o.refused = B.mis('close-check', '--close', '--json'); prove(A); prove(A, 'ok2.js'); prove(B); const open = metrics(B);
  // the owner of the numbers is the journal: reading it twice changes nothing and says the same
  const bytes = journal(B); o.twice = [metrics(B), metrics(B)]; o.readOnly = journal(B) === bytes && bytes.length > 0;
  o.a = metrics(A); o.b = metrics(B);
  const at2 = (n, v) => { fs.writeFileSync(path.join(B.p, n), JSON.stringify(v)); return n; }; const cmp = (x, y, ...f) => js(B.mis('metrics', '--compare', x, y, '--json', ...f));
  const base = at2('before.json', o.a); const cand = at2('after.json', o.b); const kept = fs.readFileSync(path.join(B.p, base), 'utf8');
  o.same = cmp(base, cand); o.again = cmp(base, cand); o.text = B.mis('metrics', '--compare', base, cand).out; o.keptBaseline = fs.readFileSync(path.join(B.p, base), 'utf8') === kept;
  o.byId = cmp(o.b.missionId, base);
  // what makes an earlier result unusable
  o.host = cmp(base, at2('host.json', { ...o.b, host: { ...o.b.host, cpus: 2 } })); o.noHost = cmp(base, at2('nohost.json', { ...o.b, host: undefined }));
  o.replay = metrics(B, '--replay'); o.mixed = cmp(base, at2('replay.json', o.replay)); o.workload = cmp(base, at2('else.json', metrics(C))); o.open = cmp(base, at2('open.json', { ...open, completion: { closed: true, closedAt: 1, turnsToCompletion: 1 } })); o.foreign = cmp(base, o.a.missionId); o.incomplete = cmp(base, at2('part.json', { ...o.b, latency: null, duplicates: null })); o.partText = B.mis('metrics', '--compare', base, 'else.json').out;
  o.unreadable = B.mis('metrics', '--compare', base, 'none.json'); o.one = B.mis('metrics', '--compare', base);
  o.evidence = js(B.mis('detail', 'AC-1')).evidence; o.closed = js(B.mis('close-check', '--json')); o.otherSession = js(at(W.w, B.p).mis('s-late', 'metrics', '--json', '--all'));
  // the very same check, run again on unchanged code
  prove(C); o.firstRun = metrics(C).duplicates; prove(C); o.sameRunAgain = metrics(C).duplicates; o.rerunEvidence = js(C.mis('detail', 'AC-1')).evidence.length;
  o.missionIds = [o.a.missionId, o.b.missionId]; o.requirement = js(B.mis('detail', 'R-1')); o.ask = ASK; return o;
}
