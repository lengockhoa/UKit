import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { analyze } from '../../scripts/audit/dead-modules.mjs';

const tmps = [];
afterEach(() => { while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });

function fixture(files, pkg = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-deadmod-'));
  tmps.push(root);
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify(pkg));
  for (const [f, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), body);
  }
  return root;
}

describe('dead-modules audit', () => {
  it('detects reachable, re-exported, dynamic-literal, cjs and unreachable modules', () => {
    const root = fixture({
      'bin/ukit': "import '../src/a.js';",
      'src/a.js': "export * from './re.js'; export const l = () => import('./dyn.js'); const c = require('./c.cjs');",
      'src/re.js': 'export const r = 1;',
      'src/dyn.js': 'export const d = 1;',
      'src/c.cjs': 'module.exports = 1;',
      'src/dead.js': 'export const x = 1;',
      'src/pkgentry.js': 'export const p = 1;',
      'src/hooked.js': 'export const h = 1;',
      'template_project/.claude/settings.json': '{"hooks":{"x":"node src/hooked.js"}}',
      'tests/t.test.js': "import '../src/testonly.js'; import '../src/dead.js';",
      'src/testonly.js': 'export const t = 1;',
    }, { main: './src/pkgentry.js' });
    const r = analyze(root);
    expect(r.unreachable).toEqual([]);
    expect(r.testOnly).toEqual(['src/dead.js', 'src/testonly.js']);
  });

  it('reports a module with no importer anywhere as unreachable', () => {
    const root = fixture({ 'bin/ukit': '', 'src/orphan.js': 'export const o = 1;' });
    expect(analyze(root).unreachable).toEqual(['src/orphan.js']);
  });

  it('treats a module imported only from tests as test-only, not an entry', () => {
    const root = fixture({ 'bin/ukit': '', 'src/x.js': '', 'tests/x.test.js': "import '../src/x.js';" });
    const r = analyze(root);
    expect(r.testOnly).toEqual(['src/x.js']);
    expect(r.unreachable).toEqual([]);
  });
});
