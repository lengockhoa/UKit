// @test-size large
// b48 lane 5: `test-batches.mjs run -- <files>` on an installed package runs every selected case once, however many batches there are.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { batches, commitAll, linkDeps, mkBase, packPrefix, project, readJson, REPO, sha256, suiteFiles, write } from './l5-installed.js';
import { ADAPTERS, batchExtra } from '../../../template_project/.claude/ukit/index/test-batches-adapters.mjs';

const pytest = spawnSync('python3', ['-m', 'pytest', '--version'], { encoding: 'utf8' }).status === 0;
const T = Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map((n) => [n, { cases: 2 }]));
const pick = ['a', 'b', 'c', 'd'].map((n) => `tests/s/${n}.test.js`);
let base; let prefix; let root;
beforeAll(() => {
  base = mkBase('scope'); prefix = packPrefix(base);
  root = project(base, 'vt', suiteFiles(T), prefix); linkDeps(root); commitAll(root);
}, 400_000);
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));
const starts = (r) => r.ops.map((o) => o.n).filter((n) => !n.endsWith(':end')).sort();
const once = ['a', 'b', 'c', 'd'].flatMap((n) => [`${n}#0`, `${n}#1`]);

describe('b48 l5: selected files run once', () => {
  it('V5-13:417 the runner that executes is the packed one of this version, called by its installed path, and it runs each case once', () => {
    const R = '.claude/ukit/index/test-batches-adapters.mjs'; const packed = path.join(prefix.pkg, 'template_project', R);
    expect(sha256(path.join(root, R))).toBe(sha256(packed)); expect(sha256(packed)).toBe(sha256(path.join(REPO, 'template_project', R)));
    expect(readJson(path.join(prefix.pkg, 'package.json')).version).toBe(readJson(path.join(REPO, 'package.json')).version);
    const go = () => batches(root, ['run', '--json', '--batch-files', '1', '--', ...pick.slice(0, 2)], prefix.env);
    expect(starts(go())).toEqual(once.slice(0, 4));
    // the project's own copy is the one that is called: change that file only and the call changes with it
    const keep = fs.readFileSync(path.join(root, R)); fs.appendFileSync(path.join(root, R), "\nthrow new Error('installed copy was loaded');\n");
    try { const r = go(); expect(r.err).toContain('installed copy was loaded'); expect(r.ops).toEqual([]); } finally { fs.writeFileSync(path.join(root, R), keep); }
  }, 100_000);

  it('named files, a folder and a name fragment each run once across several batches', () => {
    const r = batches(root, ['run', '--json', '--batch-files', '2', '--', ...pick], prefix.env);
    expect([r.code, r.json.verdict, r.json.batches.completed]).toEqual([0, 'PASS', 2]);
    expect(starts(r)).toEqual(once); // e is not selected; nothing runs twice
    expect(r.json.batchDetail.map((b) => b.reported)).toEqual([4, 4]);
    const part = batches(root, ['run', '--json', '--batch-files', '1', '--', 's/a.test', 's/b.test'], prefix.env);
    expect([part.json.batches.completed, starts(part)]).toEqual([2, once.slice(0, 4)]);
    const dir = batches(root, ['run', '--json', '--batch-files', '2', '--', 'tests/s'], prefix.env);
    expect([dir.json.verdict, starts(dir).length, new Set(starts(dir)).size]).toEqual(['PASS', 10, 10]);
  }, 200_000);

  it('flags after the files still reach every batch, and a failing case still fails the run once', () => {
    const r = batches(root, ['run', '--json', '--batch-files', '2', '--', ...pick, '-t', 'case 1'], prefix.env);
    expect([r.json.verdict, starts(r)]).toEqual(['PASS', ['a#1', 'b#1', 'c#1', 'd#1']]);
    // 2026-12-23: the skipped case is source text of the fixture, not a case of this suite.
    write(root, 'tests/s/f.test.js', "import { it, expect } from 'vitest';\nit('ok', () => {});\nit.skip('later', () => {});\nit('broken', () => { expect(1).toBe(2); });\n");
    const bad = batches(root, ['run', '--json', '--batch-files', '2', '--', ...pick, 'tests/s/f.test.js'], prefix.env);
    fs.rmSync(path.join(root, 'tests/s/f.test.js'));
    expect([bad.code, bad.json.verdict, bad.json.failedIds]).toEqual([1, 'FAIL', ['tests/s/f.test.js > broken']]);
    expect(bad.json.counts).toMatchObject({ passed: 9, failed: 1, skipped: 1 }); expect(starts(bad)).toEqual(once);
  }, 200_000);

  it('V5-16:406 V5-13:423 under load beside it the same cases give the same result; without enough free memory nothing starts and nothing passes', () => {
    const args = (...x) => ['run', '--json', '--batch-files', '2', '--workers', '4', ...x, '--', ...pick, 'tests/s/g.test.js'];
    // 2026-12-23: the skipped case is source text of the fixture, not a case of this suite.
    const G = (n) => `import { it, expect } from 'vitest';\nit.skip('later', () => {});\nit('checked', () => { expect(1).toBe(${n}); });\n`;
    const seen = (r) => [r.code, r.json.verdict, r.json.failedIds, r.json.counts.passed, r.json.counts.failed, r.json.counts.skipped, starts(r)];
    write(root, 'tests/s/g.test.js', G(1));
    // real pressure: separate processes that hold 300 MB each and never stop computing
    const hog = "const b = Buffer.alloc(300 * 1048576, 1); let i = 0; process.stdout.write('up'); for (;;) b[(i += 4096) % b.length] += 1;";
    const calm = seen(batches(root, args(), prefix.env));
    const hogs = Array.from({ length: Math.min(8, os.cpus().length) }, () => spawn(process.execPath, ['-e', hog], { stdio: 'ignore' }));
    try {
      expect(seen(batches(root, args(), prefix.env))).toEqual(calm); expect(calm.slice(0, 2)).toEqual([0, 'PASS']);
      write(root, 'tests/s/g.test.js', G(2));
      expect(seen(batches(root, args(), prefix.env))).toEqual([1, 'FAIL', ['tests/s/g.test.js > checked'], 8, 1, 1, once]);
      expect(hogs.every((p) => p.exitCode === null && p.signalCode === null)).toBe(true); // the runner left the other work alone
    } finally { for (const p of hogs) p.kill('SIGKILL'); fs.rmSync(path.join(root, 'tests/s/g.test.js')); }
    // the installed memory check itself, asked for more than this machine has: it waits, then stops without a green result
    const t = Date.now(); const low = batches(root, ['run', '--json', '--critical-free-mb', '99999999', '--', ...pick], prefix.env);
    expect(Date.now() - t).toBeGreaterThan(100_000); expect([low.code, low.json.verdict, low.ops, low.json.batches.completed]).toEqual([2, 'INCOMPLETE', [], 0]);
    expect(JSON.stringify(low.json)).toMatch(/available memory \d+ MB stayed below 99999999 MB/);
  }, 420_000);

  it.skipIf(!pytest)('pytest: the same rule in a real run', () => {
    const body = (n) => `import os\ndef test_one():\n    open(os.path.join(os.path.dirname(__file__), '..', 'ran.log'), 'a').write('${n}\\n')\n`;
    const py = project(base, 'py', { 'pytest.ini': '[pytest]\n', ...Object.fromEntries(['a', 'b', 'c'].map((n) => [`tests/test_${n}.py`, body(n)])) }, prefix);
    const r = batches(py, ['run', '--json', '--framework', 'pytest', '--batch-files', '1', '--', 'tests/test_a.py', 'tests/test_b.py'], prefix.env);
    expect([r.json.verdict, r.json.batches.completed]).toEqual(['PASS', 2]);
    expect(fs.readFileSync(path.join(py, 'ran.log'), 'utf8').trim().split('\n').sort()).toEqual(['a', 'b']);
  }, 100_000);

  it('only leading paths are left out: selectors inside a file, flags and flag values stay', () => {
    expect(batchExtra(['tests/a.test.js', './tests'])).toEqual([]);
    expect(batchExtra(['a.py::t', 'b.py', 'c.test.ts:12', '-k', 'x', 'b.py'])).toEqual(['a.py::t', 'c.test.ts:12', '-k', 'x', 'b.py']);
    expect(batchExtra(['--config', 'vitest.other.js'])).toEqual(['--config', 'vitest.other.js']);
    const args = ADAPTERS.jest.batchCommand({ root, workers: 1, extra: ['x.test.js', 'y.test.js', '--ci'] }, ['x.test.js'], 'r.json').args;
    expect(args.slice(args.indexOf('--passWithNoTests'))).toEqual(['--passWithNoTests', '--ci', '--runTestsByPath', 'x.test.js']);
  });
});
