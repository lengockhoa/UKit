// @test-size small
// A file git ignores is in no change list: a test that loads one must not be skipped after it changes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildPlan, recordEnvironment, recordEvidence } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { buildIndex, makeProject, nativeProvesAll } from '../../helpers/uveFixture.mjs';

const made = [];
afterEach(() => { for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

// status of `test` before and after `change`, with the environment record of one passing run of the first state
function statuses(p, test, change) {
  p.write('src/other.js', 'export const other = 1;\n'); // the change every plan below is about: no test here reaches it
  execFileSync('git', ['-C', p.root, 'init', '-q']);
  const index = buildIndex(p.root);
  recordEnvironment(p.root, [test], { index });
  const status = () => buildPlan({ root: p.root, universe: [test], changed: ['src/other.js'], index, lastEnv: null, impact: nativeProvesAll([test]) }).files[test].status;
  const before = status();
  change();
  return [before, status()];
}
const linkDep = (p, target) => {
  fs.mkdirSync(path.join(p.root, 'node_modules'), { recursive: true });
  fs.symlinkSync(target, path.join(p.root, 'node_modules', 'dep'), 'junction');
};

describe('UVE inputs git does not report', () => {
  it('runs a Python test again after an ignored generated module changes', () => {
    const p = makeProject({ '.gitignore': 'build_info.py\n', 'build_info.py': 'LIMIT = 5\n', 'tests/test_limit.py': 'import build_info\n' });
    made.push(p.root);
    expect(statuses(p, 'tests/test_limit.py', () => p.write('build_info.py', 'LIMIT = 7\n'))).toEqual(['unaffected', 'required']);
  });

  it('runs a test again after the ignored build output of a workspace package changes', () => {
    const p = makeProject({
      '.gitignore': 'build-out/\nnode_modules/\n',
      'packages/dep/package.json': '{"name":"dep","version":"1.0.0","main":"build-out/index.js"}\n',
      'packages/dep/build-out/index.js': 'module.exports = 5;\n',
      'tests/e.test.js': "import 'dep';\n",
    });
    made.push(p.root);
    linkDep(p, path.join(p.root, 'packages', 'dep'));
    expect(statuses(p, 'tests/e.test.js', () => p.write('packages/dep/build-out/index.js', 'module.exports = 7;\n'))).toEqual(['unaffected', 'required']);
  });

  it('runs a test again after an ignored nearer node_modules folder takes over a package', () => {
    const p = makeProject({
      '.gitignore': 'node_modules/\n',
      'node_modules/dep/index.js': 'module.exports = 5;\n',
      'src/a.js': "module.exports = require('dep');\n",
      'tests/e.test.js': "import '../src/a.js';\n",
    });
    made.push(p.root);
    expect(statuses(p, 'tests/e.test.js', () => p.write('src/node_modules/dep/index.js', 'module.exports = 7;\n'))).toEqual(['unaffected', 'required']);
  });

  it('does not reuse a pass from before a nearer node_modules folder took over a package', () => {
    const p = makeProject({ '.gitignore': 'node_modules/\n', 'node_modules/dep/index.js': '1', 'src/a.js': "require('dep');\n", 'tests/e.test.js': "import '../src/a.js';\n" });
    made.push(p.root);
    execFileSync('git', ['-C', p.root, 'init', '-q']);
    const test = 'tests/e.test.js';
    recordEvidence(p.root, null, { runId: 'r1', fileResults: { [test]: { count: 1, failed: 0, passed: 1, skipped: 0, batchComplete: true, batchExit: 0, collectionError: false, durationMs: 1 } } }, [test], { index: buildIndex(p.root) });
    const status = () => buildPlan({ root: p.root, universe: [test], changed: ['src/a.js'], index: buildIndex(p.root), lastEnv: null, impact: nativeProvesAll([test]) }).files[test].status;
    expect(status()).toBe('cached');
    p.write('src/node_modules/dep/index.js', '2');
    expect(status()).toBe('required');
  });

  it('reads a nearer package folder as often for four tests as for one, and an over-long package name costs no other test its pass', () => {
    const reads = (count) => {
      const tests = Array.from({ length: count }, (_, i) => `tests/t${i}.test.js`);
      const p = makeProject({
        '.gitignore': 'node_modules/\n',
        'node_modules/dep/index.js': '1',
        'src/node_modules/dep/lib/i.js': '1',
        'src/a.js': "module.exports = require('dep');\n",
        'src/b.js': `if (0) import('${'b'.repeat(300)}');\n`,
        ...Object.fromEntries(tests.map((t) => [t, "import '../src/a.js';\n"])),
        'tests/long.test.js': "import '../src/b.js';\n",
        'tests/far.test.js': "import 'node:path';\n",
      });
      made.push(p.root);
      p.write('src/other.js', 'export const other = 1;\n');
      execFileSync('git', ['-C', p.root, 'init', '-q']);
      const index = buildIndex(p.root);
      const universe = [...tests, 'tests/long.test.js', 'tests/far.test.js'];
      const spy = vi.spyOn(fs, 'readdirSync');
      recordEnvironment(p.root, universe, { index });
      const files = buildPlan({ root: p.root, universe, changed: ['src/other.js'], index, lastEnv: null, impact: nativeProvesAll(universe) }).files;
      const seen = spy.mock.calls.filter(([dir]) => String(dir).endsWith(path.join('src', 'node_modules', 'dep'))).length;
      spy.mockRestore();
      expect(files['tests/far.test.js'].status).toBe('unaffected');
      return seen;
    };
    expect(reads(4)).toBe(reads(1));
  });

  it('never skips a test of a package linked from outside the project', () => {
    const outside = fs.mkdtempSync(path.join(process.env.UKIT_TEST_TMPDIR || os.tmpdir(), 'uve-dep-'));
    made.push(outside);
    fs.writeFileSync(path.join(outside, 'index.js'), 'module.exports = 5;\n');
    const p = makeProject({ '.gitignore': 'node_modules/\n', 'tests/e.test.js': "import 'dep';\n" });
    made.push(p.root);
    linkDep(p, outside);
    expect(statuses(p, 'tests/e.test.js', () => {})).toEqual(['required', 'required']);
  });
});

describe('UVE environment record of an earlier pass', () => {
  it('is dropped by a later pass that has no fingerprint', () => {
    const p = makeProject({ 'src/mode.js': 'export const mode = 1;\n', 'tests/m.test.js': "import '../src/mode.js';\n" });
    made.push(p.root);
    execFileSync('git', ['-C', p.root, 'init', '-q']);
    const test = 'tests/m.test.js';
    recordEnvironment(p.root, [test], { index: buildIndex(p.root) });
    p.write('src/mode.js', "try { require('./absent'); } catch {}\n"); // an optional import that resolves to nothing: no fingerprint
    const index = buildIndex(p.root);
    recordEvidence(p.root, null, { runId: 'r2', fileResults: { [test]: { count: 1, failed: 0, passed: 1, skipped: 0, batchComplete: true, batchExit: 0, collectionError: false, durationMs: 1 } } }, [test], { index });
    const row = buildPlan({ root: p.root, universe: [test], changed: [], index, lastEnv: null, impact: nativeProvesAll([test]) }).files[test];
    expect(row.status).toBe('required');
  });
});
