// A test with a same-named source in its own language is not linked to another language.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildCodeIndex } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';

const files = [
  'api/user.py', 'web/user.ts', 'web/user.test.ts',
  'tools/build.js', 'tests/test_build.py',
  'db/orders.sql', 'web/orders.ts', 'web/orders.test.ts',
];
let root;
let links;

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-families-'));
  for (const file of files) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), '\n');
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  await buildCodeIndex({ rootDir: root });
  const map = JSON.parse(fs.readFileSync(path.join(root, '.cache/index/tests-map.json'), 'utf8'));
  links = new Map(map.items.map((row) => [row.sourceFile, row.tests]));
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

describe('test links across languages', () => {
  it.each([
    ['web/user.ts', ['web/user.test.ts']],
    ['api/user.py', []],
    ['tools/build.js', ['tests/test_build.py']],
    ['db/orders.sql', ['web/orders.test.ts']],
  ])('links %s', (source, tests) => {
    expect(links.get(source)).toEqual(tests);
  });
});
