// b48 lane 5: a master with more requirements than the restore list shows. Plan: 1 light case, the CLI of this tree in a temp project.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { REPO, mkBase } from './l5-installed.js';

it('restore gives the real number of requirements of a long master, and where the full text is', () => {
  const root = mkBase('long-master'); fs.mkdirSync(path.join(root, '.ukit/storage'), { recursive: true }); const env = { ...process.env, HOME: root, CODEX_HOME: path.join(root, '.codex') };
  const run = (...a) => spawnSync(process.execPath, [path.join(REPO, 'bin/ukit'), 'mission', ...a, '--session', 's1'], { cwd: root, env, encoding: 'utf8', timeout: 60_000 });
  fs.writeFileSync(path.join(root, 'master.md'), Array.from({ length: 75 }, (_, i) => `${i + 1}. Add field f${i} to src/model.js.`).join('\n'));
  expect(run('capture', '--master', 'master.md').status).toBe(0);
  const out = run('restore').stdout; const count = JSON.parse(run('close-check', '--json').stdout).unverified.length; expect(count).toBe(75);
  expect(out).toContain('ACTIVE REQUIREMENTS (75, showing 12; the full text: ukit mission raw P-1):');
}, 120_000);
