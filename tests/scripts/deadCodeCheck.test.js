import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { analyze } from '../../scripts/dev/dead-code-check.mjs';

const tmps = [];
afterEach(() => { while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });

function fixture(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-dead-'));
  tmps.push(root);
  fs.writeFileSync(path.join(root, 'package.json'), '{}');
  for (const [f, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), body);
  }
  return root;
}

describe('dead-code-check', () => {
  it('classifies reachable, test-only and orphan modules', () => {
    const root = fixture({
      'bin/ukit': "import '../src/a.js';",
      'src/a.js': "import './b.js'; export const a = 1;",
      'src/b.js': 'export const b = 1;',
      'src/t.js': 'export const t = 1;',
      'src/o.js': 'export const o = 1;',
      'tests/t.test.js': "import '../src/t.js';",
    });
    expect(analyze(root)).toEqual({ orphans: ['src/o.js'], testOnly: ['src/t.js'] });
  });

  it('counts a quoted relative path string as a reference', () => {
    const root = fixture({ 'scripts/x.mjs': "const p = '../src/s.js';", 'src/s.js': 'export {};' });
    expect(analyze(root).orphans).toEqual([]);
  });

  it('repo has no orphan src modules', () => {
    expect(analyze().orphans).toEqual([]);
  });
});
