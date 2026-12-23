// b48 lane 5: `ukit mission guard` (the hookless path, also Codex) honours an owner STOP of the mission in a project without a plan,
// also when it is asked from a session that never spoke in that mission. Packed package, isolated prefix and HOME.
import { expect, it } from 'vitest';
import { host, task } from './l5-admission.js';
import { mkBase, packPrefix } from './l5-installed.js';

it('mission guard refuses an external effect while the owner STOP stands, from every session, and allows it again after the owner resumes', () => {
  const base = mkBase('guard-stop'); const p = packPrefix(base); const root = task(base, 'halted', p); const a = host(p, root, 'session-a');
  a.say('Fix the retry limit in src/retry.js and add tests.');
  const ask = (sid) => { const r = host(p, root, sid).mission('guard', 'git push origin v1.0.1'); return [r.exit, r.stdout.includes('owner STOP is in effect'), r.stdout.includes('allowed')]; };
  expect(ask('session-b')).toEqual([0, false, true]); // the same question without a STOP
  a.say('Dừng lại ngay, không làm gì thêm.');
  expect(ask('session-a')).toEqual([1, true, false]); expect(ask('session-b')).toEqual([1, true, false]);
  a.say('tiếp tục'); expect(ask('session-b')).toEqual([0, false, true]);
}, 300_000);
