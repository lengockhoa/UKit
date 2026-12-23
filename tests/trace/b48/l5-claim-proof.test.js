// b48 lane 5: a sentence without a run behind it does not renew proof that a source change made stale. Packed package, isolated prefix and HOME.
import path from 'node:path';
import fs from 'node:fs';
import { expect, it } from 'vitest';
import { host, task } from './l5-admission.js';
import { mkBase, packPrefix } from './l5-installed.js';

it('a stale test result stays stale after a later free-text receipt and is renewed only by running the check again', () => {
  const base = mkBase('claim'); const p = packPrefix(base); const root = task(base, 'proj', p); const h = host(p, root, 'owner');
  h.say('Export limit from src/limit.js and keep it at 5.');
  fs.writeFileSync(path.join(root, 'src/limit.js'), 'export const limit = 5;\n');
  const check = "node -e \"process.exit(require('fs').readFileSync('src/limit.js','utf8').includes('limit = 5')?0:1)\"";
  const verdict = () => { const c = h.closure(); return [c.verdict, c.requirements.satisfied, c.stale.map((s) => s.id)]; };
  expect(h.mission('verify', 'all', 'test', check, '--run', '--files', 'src/limit.js').exit).toBe(0); const total = h.closure().requirements.total;
  expect(verdict()).toEqual(['closable', total, []]);
  fs.appendFileSync(path.join(root, 'src/limit.js'), '// touched\n'); const stale = verdict(); expect(stale[0]).toBe('not-closable'); expect(stale[2]).toHaveLength(total);
  expect(h.mission('verify', 'all', 'receipt', 'I looked at it again and it is still fine').exit).toBe(0);
  expect(verdict()).toEqual(stale); // recorded, but it proves nothing
  expect(h.mission('verify', 'all', 'test', check, '--run', '--files', 'src/limit.js').exit).toBe(0); expect(verdict()).toEqual(['closable', total, []]);
}, 300_000);
