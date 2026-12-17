// @test-size medium
// b28 lane R (UVE:478): users receive concise progress and failure reporting driven by REAL runs of the test-batches
// CLI — a real failing vitest run reports each failure as one per-file line naming the file and the failing case (and
// nothing else), with batch progress on the way; and the UVE plan text (renderPlan lines) tells the user per file what
// is required and why, with actionable human reasons — no UVE internals needed to act on it. Cases: 2
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { afterAll, describe, expect, it } from 'vitest';
import { REPO, CLI } from '../b27/_uve-fixture.js';

const dirs = [];
const outLines = (t) => t.split('\n').filter((l) => l.startsWith('  '));
const mkVitestProject = ({ pass, fail }) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b28-r5-')));
  dirs.push(root);
  fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ name: 'fx-478', type: 'module', devDependencies: { vitest: '^2.1.9' } })}\n`);
  fs.writeFileSync(path.join(root, 'vitest.config.js'), 'export default {};\n');
  fs.mkdirSync(path.join(root, 'tests'));
  if (pass) fs.writeFileSync(path.join(root, 'tests', 'pass.test.js'), "import { it, expect } from 'vitest';\nit('ok one', () => { expect(1).toBe(1); });\nit('ok two', () => { expect(2).toBe(2); });\n");
  if (fail) fs.writeFileSync(path.join(root, 'tests', 'broken.test.js'), "import { it, expect } from 'vitest';\nit('good part', () => { expect(1).toBe(1); });\nit('bad part', () => { expect(1).toBe(2); });\n");
  fs.symlinkSync(path.join(REPO, 'node_modules'), path.join(root, 'node_modules'));
  return root;
};
const run = (root, args) => spawnSync(process.execPath, [CLI, ...args, '--root', root], { cwd: root, encoding: 'utf8', timeout: 180000, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, HOME: os.tmpdir() } });

afterAll(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });

describe('b28 lane R: concise progress and failure reporting from real runs', () => {
  it('[UVE:478] a real failing run reports every failure as one concise per-file line naming the file and the failing case, plus counts and in-flight progress, without dumping internals', () => {
    const root = mkVitestProject({ pass: true, fail: true });
    const r = run(root, ['run']);
    expect(r.status).toBe(1); // the real failure decides the verdict, not a synthetic one
    // in-flight progress: the batch line reports what ran while running
    expect(r.stderr).toMatch(/\[test-batches\] batch 1\/1: 4 results, \d+ MB, \d+ s/);
    // concise failure report: verdict + counts, then exactly one FAILED line per failed case, named file > case
    expect(r.stdout).toMatch(/\[test-batches\] FAIL vitest 2\.\d+\.\d+ run run-\S+/);
    expect(r.stdout).toContain('  passed 3 · failed 1 · error 0 · skipped 0 · xfailed 0 · xpassed 0');
    const failed = outLines(r.stdout).filter((l) => l.startsWith('  FAILED '));
    expect(failed).toEqual(['  FAILED tests/broken.test.js > bad part']); // only the real failure, file and case named
    // conciseness: the two passing cases of the failing file and the passing file are not reported line by line
    expect(r.stdout).not.toContain('good part');
    expect(r.stdout).not.toContain('tests/pass.test.js > ok');
    expect(r.stdout).toContain('  inventory: 2 files, 4 tests · reported 4');
  });

  it('[UVE:478] the plan text (renderPlan lines) driven by a real changed tree gives per-file progress with plain, actionable reasons — no UVE internals needed to understand what will run and why', () => {
    const root = mkVitestProject({ pass: true, fail: false });
    fs.mkdirSync(path.join(root, 'src'));
    fs.writeFileSync(path.join(root, 'src', 'widget.js'), 'export function widget() { return 1; }\n');
    fs.writeFileSync(path.join(root, 'tests', 'widget.test.js'), "import { it, expect } from 'vitest';\nimport { widget } from '../src/widget.js';\nit('uses widget', () => { expect(widget()).toBe(1); });\n");
    const git = (a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' });
    git(['init', '-q']);
    git(['-c', 'user.email=p@e.invalid', '-c', 'user.name=p', 'add', '-A']);
    git(['-c', 'user.email=p@e.invalid', '-c', 'user.name=p', 'commit', '-qm', 'init']);
    // a REAL change to a source file, then the plan over the changed tree with per-file reasons
    fs.writeFileSync(path.join(root, 'src', 'widget.js'), 'export function widget() { return 2; }\n');
    const r = run(root, ['plan', '--changed', '--explain']);
    expect(r.status).toBe(0);
    const L = r.stdout;
    expect(L).toMatch(/^Verification candidate: \S+ \(HEAD \S+, 1 changed file\(s\) vs HEAD\)$/m);
    expect(L).toContain('Discovered tests: 2');
    expect(L).toContain('Required fresh execution: 2');
    expect(L).toContain('Valid reusable evidence: 0');
    expect(L).toContain('Proven unaffected: 0');
    expect(L).toContain('Unknown: 0 (unprovable files are counted as required)');
    expect(L).toContain('Per-file reasons (required/cached):');
    // every discovered test file gets one status line, with a plain reason the user can act on
    const reasons = L.split('\n').filter((l) => /^  (required|cached|executed|unaffected) tests\//.test(l));
    expect(reasons.map((l) => l.replace(/^  \S+ /, '').split(':')[0]).sort()).toEqual(['tests/pass.test.js', 'tests/widget.test.js']);
    for (const line of reasons) {
      expect(line).toMatch(/^  required /);
      expect(line).toContain('index-unavailable');
      expect(line).toContain('run: node .claude/ukit/index/refresh-index.mjs'); // the fix is stated, not hidden
    }
    // and the same plan text drives a real gated run: progress lines in flight, then the concise verdict
    const runChanged = run(root, ['run', '--changed']);
    expect(runChanged.stdout).toContain('Verification candidate:');
    expect(runChanged.stdout).toContain('Required fresh execution: 2');
    expect(runChanged.stderr).toMatch(/\[test-batches\] batch 1\/1: 3 results/);
    expect(runChanged.status).toBe(1); // the edited source really broke the dependent test
    // the concise verdict line names each problem file with its kind (the broken batch poisons the whole batch)
    expect(runChanged.stdout).toMatch(/\[test-batches\] FAIL: 2 problem\(s\): .*tests\/widget\.test\.js \(failed\)/);
  });
});
