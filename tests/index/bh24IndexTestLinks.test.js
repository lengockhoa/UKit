// Test links for PHPUnit names and for sources whose name is shorter than four letters.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildCodeIndex } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';

const pairs = [
  ['src/Mailer.php', 'src/MailerTest.php'],
  ['app/api.py', 'tests/test_api.py'],
  ['java/Sql.java', 'java/SqlTest.java'],
  ['cs/Job.cs', 'cs/JobTests.cs'],
];
let root;
let links;

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-links-'));
  for (const file of pairs.flat()) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), '\n');
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  await buildCodeIndex({ rootDir: root });
  const map = JSON.parse(fs.readFileSync(path.join(root, '.cache/index/tests-map.json'), 'utf8'));
  links = new Map(map.items.map((row) => [row.sourceFile, row.tests]));
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

describe('test links', () => {
  it.each(pairs)('links %s to %s', (source, test) => {
    expect(links.get(source)).toContain(test);
    expect(links.has(test)).toBe(false);
  });
});
