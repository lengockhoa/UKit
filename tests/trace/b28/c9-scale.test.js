// @test-size app-heavy
// b28 lane C: scale — a generated project with 500 source modules and 500 test files holding 10,000 test
// cases (counted on disk) builds its intelligence index correctly through the real index CLI: complete
// artifacts, the source→tests map, symbol extraction, query and an incremental re-refresh.
// Cases: 2
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanTmp, mkTmp, REPO } from './_c-helpers.js';

const MODULES = 500;
const CASES_PER_FILE = 20; // 500 × 20 = 10,000 test cases in the project
const INDEX_LIB = path.join(REPO, 'template_project', '.claude', 'ukit', 'index');
const CLI_ENV = { PATH: process.env.PATH, HOME: os.tmpdir(), UKIT_INDEX_EMBED_URL: 'http://127.0.0.1:9', UKIT_INDEX_EMBED_AUTO: '0' };
const idxRead = (root, name) => JSON.parse(fs.readFileSync(path.join(root, '.cache', 'index', `${name}.json`), 'utf8'));

let root; let refreshMs;
const runCli = (script, args, timeoutMs = 240000) => spawnSync(process.execPath, [path.join(INDEX_LIB, script), ...args, '--root', root], { cwd: os.tmpdir(), encoding: 'utf8', env: CLI_ENV, timeout: timeoutMs });

beforeAll(() => {
  root = mkTmp('ukit-b28-c9-scale-');
  fs.writeFileSync(path.join(root, '.gitignore'), '.cache/\n.claude/\n');
  for (let i = 0; i < MODULES; i += 1) {
    const id = String(i).padStart(3, '0');
    const fn = `mod${id}Compute`;
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', `mod-${id}.js`), `export function ${fn}(x) {\n  return (x ?? 0) + ${i};\n}\n`);
    const cases = [];
    for (let c = 0; c < CASES_PER_FILE; c += 1) cases.push(`  it('mod-${id} case ${c}', () => { expect(${fn}(${c})).toBe(${c + i}); });`);
    fs.writeFileSync(path.join(root, 'src', `mod-${id}.test.js`), [
      "import { describe, expect, it } from 'vitest';",
      `import { ${fn} } from './mod-${id}.js';`,
      `describe('mod-${id}', () => {`,
      ...cases,
      '});',
      '',
    ].join('\n'));
  }
  execGit();
}, 120000);
const execGit = () => {
  const run = (args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  run(['init', '-q', '-b', 'main']);
  run(['add', '-A']);
  run(['-c', 'user.email=b28@test', '-c', 'user.name=b28', 'commit', '-qm', 'scale fixture']);
};
afterAll(() => { cleanTmp(); });
const itCount = () => {
  let n = 0;
  for (let i = 0; i < MODULES; i += 1) {
    const text = fs.readFileSync(path.join(root, 'src', `mod-${String(i).padStart(3, '0')}.test.js`), 'utf8');
    n += (text.match(/^\s*it\(/gm) ?? []).length;
  }
  return n;
};

describe('b28 lane C: 10,000-test project intelligence index', () => {
  it('[UVE:463] a project containing 10,000 tests builds its intelligence index correctly', () => {
    expect(itCount()).toBe(MODULES * CASES_PER_FILE); // the project really holds 10,000 test cases
    const t0 = Date.now();
    const r = runCli('refresh-index.mjs', []);
    refreshMs = Date.now() - t0;
    expect(r.status, `stderr: ${r.stderr?.slice(-600)}`).toBe(0);
    expect(r.stdout).toContain('files: 1000');
    // every artifact exists with the current schema and the expected item counts
    const meta = idxRead(root, 'meta');
    expect(meta.schemaVersion).toBeGreaterThan(0);
    expect(meta.artifactItemCounts['files.json']).toBe(2 * MODULES);
    expect(idxRead(root, 'tests-map').items.length).toBe(MODULES);
    const files = idxRead(root, 'files').items.map((f) => f.filePath);
    for (let i = 0; i < MODULES; i += 7) { // spot-check across the whole range, both classes
      const id = String(i).padStart(3, '0');
      expect(files).toContain(`src/mod-${id}.js`);
      expect(files).toContain(`src/mod-${id}.test.js`);
    }
    // the source→tests map connects each module to its 10,000-test suite
    const testsMap = idxRead(root, 'tests-map').items;
    const mapBySource = Object.fromEntries(testsMap.map((m) => [m.sourceFile, m.tests]));
    for (const i of [0, 1, 249, 498, 499]) {
      const id = String(i).padStart(3, '0');
      expect(mapBySource[`src/mod-${id}.js`], `mod-${id} map`).toContain(`src/mod-${id}.test.js`);
    }
    // symbols were extracted from all 500 modules; a unique symbol resolves by query
    const symbols = idxRead(root, 'symbols').items.map((s) => s.name);
    for (const i of [0, 137, 499]) expect(symbols).toContain(`mod${String(i).padStart(3, '0')}Compute`);
    const q = runCli('query-index.mjs', ['mod250Compute'], 60000);
    expect(q.status).toBe(0);
    expect(q.stdout).toContain('src/mod-250.js');
  }, 300000);

  it('[UVE:463] an incremental re-refresh of the same 10,000-test project stays correct', () => {
    const before = idxRead(root, 'meta').sourceFingerprint?.digest;
    const r = runCli('refresh-index.mjs', []);
    expect(r.status).toBe(0);
    const meta = idxRead(root, 'meta');
    expect(meta.artifactItemCounts['files.json']).toBe(2 * MODULES);
    expect(idxRead(root, 'tests-map').items.length).toBe(MODULES);
    expect(meta.sourceFingerprint?.digest).toBe(before); // unchanged sources → same fingerprint, no drift
    const symbols = idxRead(root, 'symbols').items.map((s) => s.name);
    expect(symbols).toContain('mod499Compute');
  }, 300000);
});
