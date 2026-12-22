// One installed project: a stopped, resumed and corrected goal, its waits, its proof and its hand-over, through the shipped commands and hooks.
import fs from 'node:fs';
import path from 'node:path';
import { at, world } from './l4-memory-drive.mjs';

export function ownerDrive() {
  const W = world('l4-turnb-'); const p = W.install('turns'); const m = at(W.w, p); const id = 's-o'; const o = { close: W.close };
  const js = (...a) => JSON.parse(m.mis(id, ...a).stdout); const check = () => js('close-check', '--json'); const next = () => m.plan(id).nextStep;
  const ledger = (s) => { const d = path.join(p, '.ukit/storage/cache/exec-ledger'); const f = fs.readdirSync(d).find((x) => x.includes(s)); return JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')); };
  const stop = (active, s = id) => m.hook('Stop', '', { session_id: s, stop_hook_active: active, last_assistant_message: 'I looked. I will continue later.' }).map((x) => x.out).join('\n');
  fs.writeFileSync(path.join(p, 'ok.js'), "process.exit(require('./a.js') ? 0 : 1)\n"); fs.writeFileSync(path.join(p, 'bad.js'), "console.log('total is 3, wanted 6'); process.exit(1)\n");
  m.hook('SessionStart', '', { session_id: id, source: 'startup' });
  m.prompt(id, 'Fix the total in a.js and add a regression test for it.'); o.first = check();
  const f = path.join(W.base, 'plan.json'); fs.writeFileSync(f, JSON.stringify({ objective: 'right totals', milestones: [{ id: 'M1', title: 'fix a.js' }, { id: 'M2', title: 'its caller' }] })); m.mis(id, 'plan', 'set', f);
  // what the work waits for, each kind counted on its own
  const waits = [['w1', 'approval'], ['w2', 'preference'], ['w3', 'confirmation'], ['w4', 'confirmation'], ['w5', 'provider']];
  for (const [w, r] of waits) { m.mis(id, 'delay', 'start', w, r); m.mis(id, 'delay', 'end', w); } o.waits = js('delay', 'report'); o.badWait = m.mis(id, 'delay', 'start', 'w9', 'boredom');
  // ready, waiting, stopped, ready again
  o.ready = next(); m.mis(id, 'plan', 'blocker', 'set', 'M1', 'waiting for the price list'); o.waiting = next(); m.mis(id, 'plan', 'blocker', 'clear', 'M1');
  m.prompt(id, 'STOP. dừng lại ngay, đừng làm gì thêm'); o.stopped = next(); o.stoppedCheck = check(); o.stopAllowed = stop(false); m.prompt(id, 'tiếp tục làm milestone M1'); o.resumed = next();
  // a stop without progress asks once and then lets the turn end
  m.hook('SessionStart', '', { session_id: 's-idle', source: 'startup' }); m.prompt('s-idle', 'Fix the total in a.js and add a regression test for it.'); o.stops = [false, true, false, true].map((x) => stop(x, 's-idle')); o.ledger = ledger('s-idle');
  // failed, repeated and passing proof
  const verify = (...a) => m.mis(id, 'verify', 'AC-1', 'test', ...a, '--run', '--files', 'a.js');
  o.failed = verify('node', 'bad.js'); o.afterFailed = check(); o.passed = verify('node', 'ok.js'); o.evidence = js('detail', 'AC-1').evidence; o.afterPassed = check(); o.metrics = js('metrics', '--json');
  const a = path.join(p, 'a.js'); const was = fs.readFileSync(a, 'utf8'); fs.writeFileSync(a, `${was}// later\n`); o.fileMoved = check(); fs.writeFileSync(a, was); o.fileBack = check();
  // a decision about the first request, then more work and a real replacement
  m.mis(id, 'plan', 'decision', 'D1', 'only a.js changes', '--task', 'T-1', '--req', 'R-1', '--scope', 'a.js'); o.decided = check();
  m.prompt(id, 'Also change the caller in b.js to use the new total.'); o.added = check(); o.other = at(W.w, p).mis('s-two', 'restore');
  m.prompt(id, 'Ngoài ra đổi hàm gọi trong c.js sang dùng total mới.'); o.addedVi = check();
  m.prompt(id, 'Change the total in a.js to use cents and add a regression test for it.'); o.replaced = check(); o.r1 = js('detail', 'R-1');
  // a goal that only mentions an earlier release
  m.prompt('s-hist', 'Fix the total in a.js; it broke after we published 1.2.0 to npm last week.'); o.historic = JSON.parse(m.mis('s-hist', 'close-check', '--json').stdout);
  return o;
}
