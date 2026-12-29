import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { extractRefs, validate } from '../../template_project/.claude/ukit/index/project-intel.mjs';

const dirs = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

function project(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-refs-'));
  dirs.push(root);
  for (const [f, c] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), c);
  }
  return root;
}

describe('references to paths with a space', () => {
  test('are read when the workspace knows the file or its folder', () => {
    const root = project({ 'My App/server.js': 'a\n' });
    const body = '`My App/server.js:1` `My App/gone.js:2` `node scripts/x.js:1` `see x.js:3` `Old Dir/a.js:1`';
    expect(extractRefs(body, { root }).map((r) => r.file)).toEqual(['My App/server.js', 'My App/gone.js']);
    expect(extractRefs(body, { root, known: new Set(['Old Dir/a.js']) }).map((r) => r.file)).toContain('Old Dir/a.js');
    expect(extractRefs(body)).toEqual([]);
  });

  test('count as evidence in validate', () => {
    const root = project({ 'My App/server.js': 'export const a = 1;\n' });
    const doc = path.join(project({}), 'doc.md');
    fs.writeFileSync(doc, '---\ndoc_type: project-intelligence\n---\n## PI-03 Modules\nServer: `My App/server.js:1`.\n');
    const kinds = validate(doc, { root }).findings.map((f) => f.kind);
    expect(kinds).not.toContain('evidence');
    expect(kinds).not.toContain('reference-broken');
  });

  test.each([
    'src/a.js or b.js:1', './run a.js:1', 'src/app.js và util.js:1', 'src/ chứa tệp app.js:1', 'scripts/x.js --file app.js:3',
  ])('are not read from the folder alone for `%s`', (text) => {
    const root = project({ 'src/a.js': 'a\n', 'src/app.js': 'a\n', 'scripts/x.js': 'a\n' });
    expect(extractRefs(`\`${text}\``, { root })).toEqual([]);
  });
});
