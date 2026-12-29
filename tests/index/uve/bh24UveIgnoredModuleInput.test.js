// @test-size small
// A file git ignores is in no change list: a test that loads one must not be skipped after it changes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { buildPlan, recordEnvironment } from '../../../template_project/.claude/ukit/index/uve.mjs';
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
