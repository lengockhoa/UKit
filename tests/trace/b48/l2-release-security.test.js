// @test-size large
// The security checks of a release. The real verifier runs its official phases in a small git project whose core lanes run
// the real lane script and the real test runner over security test files; the other phases are stand-ins that only exit 0.
import { afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { listCoreFiles } from '../../../scripts/release/run-core-batch.mjs';
import { REPO } from './l2-project.mjs';

describe.skipIf(process.platform === 'win32')('UVE part 2: the security checks of a release', () => {
  const dirs = []; afterAll(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });
  const verify = async (failing) => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'l2-sec-'))); dirs.push(root); const spans = path.join(root, '.cache', 'spans');
    const put = (rel, text, mode) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text, { mode }); };
    put('package.json', '{"name":"ukit-fixture","version":"3.4.72","type":"module"}\n'); put('.gitignore', '.cache\nnode_modules\n');
    put('vitest.config.js', "export default { test: { include: ['tests/**/*.test.js'], cache: false } };\n");
    fs.symlinkSync(path.join(REPO, 'node_modules'), path.join(root, 'node_modules')); fs.mkdirSync(spans, { recursive: true });
    fs.mkdirSync(path.join(root, '.cache', 'on')); // each test waits here until a test of another lane has started
    const names = ['secrets', 'inputs', 'gate', 'paths']; const timing = {};
    for (const n of names) {
      put(`tests/security/${n}.test.js`, `import fs from 'node:fs';\nimport { expect, it } from 'vitest';\nit('${n}', async () => { const a = Date.now(); fs.writeFileSync('.cache/on/' + process.ppid, ''); for (let i = 0; i < 100 && fs.readdirSync('.cache/on').length < 2; i += 1) await new Promise((r) => setTimeout(r, 200)); fs.writeFileSync('.cache/spans/${n}.json', JSON.stringify([a, Date.now(), process.ppid])); expect('${n}').not.toBe('${failing}'); }, 30000);\n`);
      timing[`tests/security/${n}.test.js`] = { ms: 30_000 }; // long enough that each file is a unit of its own
    }
    put('.cache/release-core/timing.json', JSON.stringify({ files: timing }));
    put('.cache/bin/npm', '#!/bin/sh\nexit 0\n', 0o755);
    put('.cache/bin/yarn', `#!/bin/sh\n[ "$1" = "--silent" ] && shift\ncase "$1" in\n  test:release-core-batch) shift; exec "${process.execPath}" "${REPO}/scripts/release/run-core-batch.mjs" "$@";;\n  vitest) case "$*" in *tests/security/*|*filesOnly*) shift; exec "${process.execPath}" "${REPO}/node_modules/vitest/vitest.mjs" "$@";; esac;;\nesac\nexit 0\n`, 0o755);
    execFileSync('git', ['init', '-q', root]); execFileSync('git', ['-C', root, 'add', '-A']);
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(VITEST|UKIT_CORE|UKIT_TEST_PRIORITY)/.test(k)));
    const out = await new Promise((ok) => { const c = spawn(process.execPath, [path.join(REPO, 'scripts/release/verify-release.mjs')], { cwd: root, env: { ...env, PATH: `${path.join(root, '.cache/bin')}:${process.env.PATH}`, UKIT_VERIFY_CONCURRENCY: '4', UKIT_VERIFY_NO_TMP_PREFLIGHT: '1', UKIT_VERIFY_NO_LOCK: '1' } }); let t = ''; c.stdout.on('data', (d) => { t += d; }); c.stderr.on('data', (d) => { t += d; }); c.on('close', (status) => ok({ status, t })); });
    const evidence = /run evidence (\S+)/.exec(out.t)?.[1]; if (evidence) dirs.push(evidence);
    return { ...out, result: JSON.parse(fs.readFileSync(path.join(evidence, 'result.json'), 'utf8')), ran: Object.fromEntries(fs.readdirSync(spans).map((f) => [f.slice(0, -5), JSON.parse(fs.readFileSync(path.join(spans, f), 'utf8'))])) };
  };

  it('UVE-P2:L595 every security test file of this repository is in the suite the release lanes run', () => {
    const mine = fs.readdirSync(path.join(REPO, 'tests/security')).filter((f) => f.endsWith('.test.js')).map((f) => `tests/security/${f}`);
    expect(mine.length).toBeGreaterThan(20);
    const listed = new Set(listCoreFiles(REPO)); expect(mine.filter((f) => !listed.has(f))).toEqual([]);
  }, 180_000);
  it('UVE-P2:L356 UVE-P2:L595 security checks run beside one another and the release passes only when all ran', async () => {
    const r = await verify('none');
    expect({ status: r.status, result: r.result.result, gate: r.result.gate?.decision }, r.t.slice(-3000)).toEqual({ status: 0, result: 'passed', gate: 'pass' });
    const spans = Object.values(r.ran); expect(spans).toHaveLength(4); // a[2]: the test runner a file ran in, one per lane
    expect(spans.some((a) => spans.some((b) => a[2] !== b[2] && a[0] < b[1] && b[0] < a[1]))).toBe(true);
  }, 300_000);
  it('UVE-P2:L595 one failing security check refuses the release and names the phase', async () => {
    const r = await verify('gate');
    expect(r.status).not.toBe(0); expect(r.result.result).toBe('failed');
    expect(r.result.gate).toEqual({ decision: 'refuse', reason: expect.stringMatching(/^phase failed: Core test suite/) });
    expect(r.t).toContain('tests/security/gate.test.js');
  }, 300_000);
});
