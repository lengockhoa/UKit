// find-polluter.sh reported "all tests clean" without running any test (bug hunt 24).
import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../template_project/.claude/skills/systematic-debugging/references/find-polluter.sh');
const dirs = [];
afterAll(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });

function search(files, pattern) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-polluter-'));
  dirs.push(dir);
  for (const name of files) fs.writeFileSync(path.join(dir, name), '');
  return spawnSync('bash', [SCRIPT, 'leftover', pattern], { cwd: dir, encoding: 'utf8', timeout: 60_000 });
}

describe.skipIf(process.platform === 'win32')('find-polluter.sh', () => {
  it('fails when the pattern matches no test file', () => {
    expect(search(['a.test.js'], '*.spec.js').status).toBe(2);
  });

  it('fails when the pollution is there before the search starts', () => {
    expect(search(['a.test.js', 'leftover'], '*.test.js').status).toBe(2);
  });
});
