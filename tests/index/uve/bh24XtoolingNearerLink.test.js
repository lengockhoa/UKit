// @test-size small
// A pass is not reused after the file behind a link in a nearer node_modules package changes.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { buildPlan, recordEvidence } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { buildIndex, makeProject, nativeProvesAll } from '../../helpers/uveFixture.mjs';

const made = [];
afterEach(() => { for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });
const test = 'tests/e.test.js';
const passed = { runId: 'r1', fileResults: { [test]: { count: 1, failed: 0, passed: 1, skipped: 0, batchComplete: true, batchExit: 0, collectionError: false, durationMs: 1 } } };

function statuses(link, edited) {
  const p = makeProject({
    '.gitignore': 'node_modules/\n', 'node_modules/dep/index.js': '1', 'node_modules/dep/package.json': '{"version":"1.0.0"}',
    'shared/impl.js': 'module.exports = 5;\n', 'pkg/dep/index.js': 'module.exports = 5;\n', 'pkg/dep/package.json': '{"version":"2.0.0"}',
    'src/a.js': "module.exports = require('dep');\n", [test]: "import '../src/a.js';\n",
  });
  made.push(p.root);
  const nm = path.join(p.root, 'src', 'node_modules');
  fs.mkdirSync(nm, { recursive: true });
  link(nm);
  execFileSync('git', ['-C', p.root, 'init', '-q']);
  recordEvidence(p.root, null, passed, [test], { index: buildIndex(p.root) });
  const status = () => buildPlan({ root: p.root, universe: [test], changed: ['src/a.js'], index: buildIndex(p.root), lastEnv: null, impact: nativeProvesAll([test]) }).files[test].status;
  const before = status();
  p.write(edited, 'module.exports = 7;\n');
  return [before, status()];
}

describe.skipIf(process.platform === 'win32')('UVE links under a nearer node_modules', () => {
  it('runs a test again after the target of a linked file changes', () => {
    expect(statuses((nm) => {
      fs.mkdirSync(path.join(nm, 'dep'));
      fs.symlinkSync('../../../shared/impl.js', path.join(nm, 'dep', 'index.js'));
    }, 'shared/impl.js')).toEqual(['cached', 'required']);
  });

  it('never reuses a pass for a package linked to a source folder', () => {
    expect(statuses((nm) => fs.symlinkSync('../../pkg/dep', path.join(nm, 'dep')), 'pkg/dep/index.js')).toEqual(['required', 'required']);
  });
});
