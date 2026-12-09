import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { analyze } from '../../scripts/audit/dead-modules.mjs';

// A23: a removal candidate that has BOTH a rare live caller and a unique older regression test.
// Rare live callers (dynamic import, CLI subcommand dir, hook entry, template runtime by string)
// must never be reported removable; a module covered only by a regression test must be flagged
// "needs reason" (testOnly), never silently removable.
const tmps = [];
afterEach(() => { while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });

function fixture(files, pkg = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-a23-'));
  tmps.push(root);
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify(pkg));
  for (const [f, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), body);
  }
  return root;
}

describe('A23 removal candidate: rare live caller + unique regression', () => {
  it('does not report modules with string-referenced live callers as removable', () => {
    const root = fixture({
      'bin/ukit': "import('../src/cli/' + 'x.js');\nconst n = 'a'; import(`../src/commands/${n}.js`);\nimport path from 'node:path'; const p = path.join(import.meta.dirname, '..', 'src', 'viaJoin.js');",
      'src/commands/sub.js': 'export const sub = 1;',
      'src/viaJoin.js': 'export const j = 1;',
      'template_project/.claude/ukit/rt.mjs': "const f = 'src/runtimeByString.js'; export default f;",
      'src/runtimeByString.js': 'export const r = 1;',
      'src/hooked.js': 'export const h = 1;',
      'template_project/.claude/settings.json': '{"hooks":{"x":"node src/hooked.js"}}',
      'src/truly-dead.js': 'export const d = 1;',
      'tests/regress.test.js': "import '../src/commands/sub.js'; import '../src/truly-dead.js';",
    });
    const r = analyze(root);
    expect(r.unreachable).toEqual([]);
    expect(r.stringReferenced).toEqual(['src/commands/sub.js', 'src/runtimeByString.js', 'src/viaJoin.js']);
  });

  it('flags a module whose only caller is a unique regression test as needs-reason (testOnly)', () => {
    const root = fixture({
      'bin/ukit': '',
      'src/legacyFix.js': 'export const fix = 1;',
      'tests/legacyFix.regression.test.js': "import '../src/legacyFix.js';",
    });
    const r = analyze(root);
    expect(r.testOnly).toEqual(['src/legacyFix.js']);
    expect(r.stringReferenced).toEqual([]);
  });

  it('reports a module with no live caller and no regression test as removable', () => {
    const root = fixture({
      'bin/ukit': "import './live.js'; const s = 'src/other.js';",
      'live.js': '',
      'src/other.js': 'export const o = 1;',
      'src/orphan.js': 'export const o = 1;',
    });
    expect(analyze(root).unreachable).toEqual(['src/orphan.js']);
  });

  it('keeps a string-referenced module with a unique regression listed in both signals', () => {
    const root = fixture({
      'bin/ukit': "const m = 'src/both.js';",
      'src/both.js': 'export const b = 1;',
      'tests/both.test.js': "import '../src/both.js';",
    });
    const r = analyze(root);
    expect(r.unreachable).toEqual([]);
    expect(r.stringReferenced).toEqual(['src/both.js']);
    expect(r.testOnly).toEqual(['src/both.js']);
  });
});
