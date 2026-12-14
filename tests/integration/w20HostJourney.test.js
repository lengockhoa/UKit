// @test-size medium
// Offline replay of reviewed fixture files, not a new interaction with any provider.
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const evidence = JSON.parse(readFileSync(new URL('../../docs/release/evidence/w20-host-journeys.json', import.meta.url), 'utf8'));
const digest = text => createHash('sha256').update(text).digest('hex');
// Review any new executable source and test bodies before changing these pins.
const reviewed = {
  claude: '4030c00c9546adba8ffa2753086ba4152028e88ecb473e3642474275af51ce1f',
  codex: 'a5fdf4703a34a3fc1f992c2bcb87fac899f8c83e16d29d45f647aa1f1cf867c3',
  omp: 'b458df029c1cba4bb1308a17fb893255ddca44b00d85bc49d9788b81e2779e6c',
};
const env = process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {};
for (const host of ['claude', 'codex', 'omp']) {
  const run = evidence.hosts[host];
  function replay(source, check) {
    expect(digest(JSON.stringify([evidence.before, run.after, run.tests]))).toBe(reviewed[host]);
    expect(evidence.installed).toBe('@ngockhoale/ukit@5.2.54');
    expect(run).toMatchObject({ journalEngine: host, promptSha256: digest(evidence.prompt), exit: 0, labelUnchanged: true });
    const cwd = mkdtempSync(join(tmpdir(), 'fee-replay-'));
    try {
      mkdirSync(join(cwd, 'src'));
      mkdirSync(join(cwd, 'test'));
      const file = join(cwd, 'src', 'charge.mjs');
      writeFileSync(file, source);
      writeFileSync(join(cwd, 'test', 'charge.test.mjs'), run.tests);
      const result = spawnSync(process.execPath, ['--test', '--test-reporter=tap', 'test/charge.test.mjs'], { cwd, env, encoding: 'utf8', timeout: 10000 });
      expect(result.error).toBeUndefined();
      return check(result, file);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  }
  it(host + ' regression detects the original zero-fee defect', () => {
    replay(evidence.before, ({ status, stdout }) => {
      expect(status).toBe(1);
      expect(stdout).toMatch(/15 !== 10|expected: 10[\s\S]*actual: 15/);
    });
  });
  it(host + ' recorded fix passes its tests and the independent fee oracle', () => {
    replay(run.after, ({ status, stdout }, file) => {
      expect(status).toBe(0);
      expect(stdout.split(/\r?\n/)).toContain('# pass ' + run.passed);
      const oracle = "import { charge } from " + JSON.stringify(pathToFileURL(file).href) + "; import assert from 'node:assert/strict'; assert.equal(charge(10),15); for(const [fee,total] of [[0,10],[null,15],[undefined,15],[3,13]]) assert.equal(charge(10,fee),total);";
      const result = spawnSync(process.execPath, ['--input-type=module', '-e', oracle], { cwd: tmpdir(), env, timeout: 10000 });
      expect(result.status).toBe(0);
    });
  });
}
