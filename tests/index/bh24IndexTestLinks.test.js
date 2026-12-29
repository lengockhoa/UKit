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
  ['py/_zoneinfo.py', 'tests/test_zoneinfo_property.py'],
  ['app/users.py', 'tests/test_users_api.py'],
  ['js/user.js', 'js/users.test.js'],
];
// Short test names that only appear in the middle of an unrelated source name, an empty one and a package marker.
const unrelated = ['app/feedback.py', 'app/session.py', 'app/builder.py', 'java/Rapid.java', 'pkg/__init__.py', 'lib/__init__.py'];
const others = ['tests/test_db.py', 'tests/test_io.py', 'tests/test_ui.py', 'java/ApiTest.java', 'tests/test_.py', 'test/__init__.py', 'tests/test_init.py'];
let root;
let links;

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-links-'));
  for (const file of [...pairs.flat(), ...unrelated, ...others]) {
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

  it.each(unrelated)('links no test to %s', (source) => {
    expect(links.get(source)).toEqual([]);
  });
});

describe('a test that imports the source', () => {
  it('keeps its link by name, and an import added later is picked up by the refresh', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-links-import-'));
    const write = (file, text) => {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), text);
    };
    const testsOf = () => JSON.parse(fs.readFileSync(path.join(dir, '.cache/index/tests-map.json'), 'utf8'))
      .items.find((row) => row.sourceFile === 'src/user.js').tests;
    try {
      execFileSync('git', ['init', '-q'], { cwd: dir });
      write('src/user.js', 'export const u = 1;\n');
      write('test/userflow.test.js', '\n');
      await buildCodeIndex({ rootDir: dir });
      expect(testsOf()).toEqual([]);
      write('test/userflow.test.js', "import { u } from '../src/user.js';\n");
      await buildCodeIndex({ rootDir: dir, changedFiles: ['test/userflow.test.js'] });
      expect(testsOf()).toEqual(['test/userflow.test.js']);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
