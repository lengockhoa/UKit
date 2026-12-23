// @test-size medium
// Part 2 natural-language flow, step 8: a failure is named while the rest of the run is still going. The second test file cannot
// finish before this test has read the name of the failed one in the runner's output, so the order is not a matter of timing.
import { spawn } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { batchProgress } from '../../../template_project/.claude/ukit/index/test-batches.mjs';
import { CLI, makeRepo } from './l2-project.mjs';

let p;
beforeAll(async () => {
  p = await makeRepo({
    'package.json': '{"name":"prompt","version":"1.0.0","type":"module"}\n', '.gitignore': 'node_modules\n.cache\n.ukit\n.home\n',
    'vitest.config.js': "export default { test: { include: ['tests/**/*.test.js'], cache: false, testTimeout: 60000 } };\n", 'src/half.js': 'export const half = (n) => n / 3;\n',
    'tests/a.test.js': "import { it, expect } from 'vitest';\nimport { half } from '../src/half.js';\nit('half of eight', () => { expect(half(8)).toBe(4); });\n",
    'tests/b.test.js': "import { it, expect } from 'vitest';\nimport fs from 'node:fs';\nit('waits until the failure was read', async () => { while (!fs.existsSync('.home/read')) await new Promise((r) => setTimeout(r, 50)); expect(1).toBe(1); });\n",
  });
}, 120_000);
afterAll(() => p?.cleanup());

describe('UVE part 2: prompt failure report', () => {
  for (const mode of [['run'], ['run', '--changed']]) {
    it(`UVE-P2:L392 "${mode.join(' ')}" names the failed test before the next batch ends, then finishes the rest`, async () => {
      const c = spawn(process.execPath, [CLI, ...mode, '--batch-files', '1', '--framework', 'vitest', '--root', p.root, '--json'], { cwd: p.root, env: { ...p.env, UKIT_UVE_SLOTS: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
      let err = ''; let out = ''; let named = null;
      c.stdout.on('data', (d) => { out += d; });
      c.stderr.on('data', (d) => { err += d; if (!named && /FAILED tests\/a\.test\.js > half of eight/.test(err)) { named = err; p.write('.home/read', 'x'); } });
      const code = await new Promise((ok) => c.once('close', ok));
      expect(named, err).toMatch(/batch 1\/2/); expect(named).not.toMatch(/batch 2\/2/); // still running when it was named
      expect(code).toBe(1); expect(err).toMatch(/batch 2\/2: 1 results/);
      expect(JSON.parse(out)).toMatchObject({ verdict: 'FAIL', counts: { passed: 1, failed: 1 } });
      const fs = await import('node:fs'); fs.rmSync(p.abs('.home/read'), { force: true });
    }, 120_000);
  }
  it('UVE-P2:L392 a batch of passed tests adds no line, a file that cannot be loaded is named, and a long list is cut with its count', () => {
    const b = { index: 1, results: [{ id: 'x', outcome: 'passed' }, { id: 'y', outcome: 'skipped' }], fileErrors: [], durationMs: 1000, peakRss: null, complete: true };
    expect(batchProgress(b, 3).trimEnd().split('\n')).toHaveLength(1);
    expect(batchProgress({ ...b, fileErrors: [{ file: 'tests/z.test.js', message: 'cannot load\nstack' }] }, 3)).toMatch(/FAILED tests\/z\.test\.js: cannot load\n$/);
    const many = batchProgress({ ...b, results: Array.from({ length: 14 }, (_, i) => ({ id: `t${i}`, outcome: 'failed' })) }, 3);
    expect(many.match(/FAILED/g)).toHaveLength(10); expect(many).toContain('4 more failed');
  });
});
