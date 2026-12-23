// The shipped runner inside a host sandbox that denies `/usr/bin/time` its statistics (seen live in Codex workspace-write:
// "time: sysctl kern.clockrate: Operation not permitted", exit 1). Tests that pass must pass, tests that fail must fail.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { timeWrapper, usableTimeWrapper } from '../../../template_project/.claude/ukit/index/test-batches.mjs';
import { CLI, makeRepo } from './l2-project.mjs';

const SANDBOX = '/usr/bin/sandbox-exec';
// everything allowed except the one read `time` reports with
const PROFILE = '(version 1)(allow default)(deny sysctl-read (sysctl-name "kern.clockrate"))';
const usable = process.platform === 'darwin' && fs.existsSync(SANDBOX) && spawnSync(SANDBOX, ['-p', PROFILE, '/usr/bin/true']).status === 0;
const T = (n, v) => `import { it, expect } from 'vitest';\nit('${n}', () => { expect(1).toBe(${v}); });\n`;

describe('UVE part 2: an unusable time wrapper never decides the verdict', () => {
  it('a wrapper that cannot run a succeeding command is not used, a working one is', () => {
    const w = { cmd: 'time-stand-in', flag: '-l' }; const seen = [];
    const run = (status) => (cmd, args) => { seen.push([cmd, args[0]]); return { status }; };
    expect(usableTimeWrapper(w, run(1))).toBeNull();
    expect(usableTimeWrapper(w, run(null))).toBeNull(); // killed or missing
    expect(usableTimeWrapper(w, run(0))).toBe(w);
    expect(seen).toEqual([['time-stand-in', '-l'], ['time-stand-in', '-l'], ['time-stand-in', '-l']]);
    expect(usableTimeWrapper(null, run(0))).toBeNull();
  });

  describe.skipIf(!usable)('under a real macOS sandbox', () => {
    let p; const cli = (sandboxed) => {
      const args = [process.execPath, CLI, 'run', '--framework', 'vitest', '--root', p.root, '--json'];
      const r = spawnSync(sandboxed ? SANDBOX : args[0], sandboxed ? ['-p', PROFILE, ...args] : args.slice(1), { cwd: p.root, env: { ...p.env, UKIT_UVE_SLOTS_DIR: path.join(p.root, '.home', 'slots') }, encoding: 'utf8', timeout: 200_000 });
      return { exit: r.status, ...JSON.parse(r.stdout) };
    };
    beforeAll(async () => {
      p = await makeRepo({ 'package.json': '{"name":"boxed","version":"1.0.0","type":"module"}\n', '.gitignore': 'node_modules\n.cache\n.ukit\n.home\n',
        'vitest.config.js': "export default { test: { include: ['tests/**/*.test.js'], cache: false } };\n", 'tests/ok.test.js': T('ok', 1) });
    }, 120_000);
    afterAll(() => p?.cleanup());

    it('the sandbox really breaks the wrapper', () => {
      const w = timeWrapper();
      const r = spawnSync(SANDBOX, ['-p', PROFILE, w.cmd, w.flag, '/usr/bin/true'], { encoding: 'utf8' });
      expect(r.status).not.toBe(0); expect(r.stderr).toMatch(/kern\.clockrate/);
    });
    it('passing tests pass there, and the peak memory is unknown instead of zero', () => {
      const r = cli(true);
      expect(r).toMatchObject({ verdict: 'PASS', exit: 0, counts: { passed: 1, failed: 0 } });
      expect(r.batchDetail.map((b) => b.peakRssMb ?? null).every((v) => v !== 0)).toBe(true);
    }, 200_000);
    it('a failing test still fails there', () => {
      p.write('tests/bad.test.js', T('bad', 2));
      const r = cli(true);
      fs.rmSync(p.abs('tests/bad.test.js'));
      expect(r.verdict).not.toBe('PASS'); expect(r.exit).not.toBe(0);
      expect(r.failedIds.join()).toContain('tests/bad.test.js');
    }, 200_000);
  });
});
