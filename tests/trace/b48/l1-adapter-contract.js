// The one contract every adapter must pass (no test cases): the shipped CLI drives the real framework through a project with a
// passing, a failing, a skipped and a broken test, then through one that never ends. Used by l1-adapter-contract.test.js and by
// scripts/bench/uve-adapter-lab.mjs, which records it for a framework that is not a dependency of this repository.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { validateRequest, validateResponse } from '../../../template_project/.claude/ukit/index/uve-worker-protocol.mjs';
import { readText, realOf, toPosix } from '../../../template_project/.claude/ukit/index/lib/kit.mjs';
import { project } from './l1-kit.js';

// From the file, not from the functions: a test runner may rewrite a loaded module.
const source = (f) => fs.readFileSync(path.resolve(import.meta.dirname, '../../../template_project/.claude/ukit/index', f), 'utf8').replace(/\r\n/g, '\n');
const SOURCE = source('test-batches-adapters.mjs'); const SHARED = source('lib/batch-kit.mjs') + [readText, realOf, toPosix].map(String).join('\n');
const js = (head, tests) => `${head}${tests}`;
const VI = "import { it, expect } from 'vitest';\n"; const HANG = "it('hangs', () => { for (;;); });\n";
const jsFiles = (head, ext) => ({
  [`tests/good.test.${ext}`]: js(head, "it('one', () => { expect(1).toBe(1); });\nit('two', () => { expect(2).toBe(2); });\n"),
  [`tests/bad.test.${ext}`]: js(head, "it('wrong', () => { expect(1).toBe(2); });\nit.skip('later', () => {});\n"),
});
const crate = { 'Cargo.toml': '[package]\nname = "fx"\nversion = "0.1.0"\nedition = "2021"\n', 'src/lib.rs': 'pub fn one() -> i32 { 1 }\n' };
const GO = 'package tests\n\nimport (\n\t"testing"\n\n\t"fx"\n)\n\n';
const PW = "const { test, expect } = require('@playwright/test');\n"; const JAVA = 'src/test/java/';
const java = (pkg, name, body) => `package ${pkg};\nimport org.junit.jupiter.api.*;\nimport static org.junit.jupiter.api.Assertions.*;\nclass ${name} {\n  ${body}\n}\n`;
const POM = `<project xmlns="http://maven.apache.org/POM/4.0.0"><modelVersion>4.0.0</modelVersion><groupId>fx</groupId><artifactId>fx</artifactId><version>1</version>
<properties><maven.compiler.release>17</maven.compiler.release><project.build.sourceEncoding>UTF-8</project.build.sourceEncoding></properties>
<dependencies><dependency><groupId>org.junit.jupiter</groupId><artifactId>junit-jupiter</artifactId><version>5.11.3</version><scope>test</scope></dependency></dependencies>
<build><plugins><plugin><groupId>org.apache.maven.plugins</groupId><artifactId>maven-surefire-plugin</artifactId><version>3.5.2</version></plugin></plugins></build></project>
`;
/** Per adapter: the files that run, one that cannot be loaded, one that never ends, and the test that fails. */
export const KITS = {
  vitest: { files: jsFiles(VI, 'js'), broken: { 'tests/broken.test.js': "import './nowhere.js';\n" }, hang: { 'tests/hang.test.js': VI + HANG }, wrong: 'tests/bad.test.js > wrong' },
  jest: { files: { 'package.json': '{"name":"fx","private":true}\n', 'jest.config.js': 'module.exports = {};\n', ...jsFiles('', 'js') }, broken: { 'tests/broken.test.js': "require('./nowhere.js');\n" }, hang: { 'tests/hang.test.js': HANG }, wrong: 'tests/bad.test.js > wrong' },
  pytest: { files: { 'pytest.ini': '[pytest]\n', 'tests/test_good.py': 'def test_one():\n    assert 1\ndef test_two():\n    assert 2\n', 'tests/test_bad.py': 'import pytest\ndef test_wrong():\n    assert 1 == 2\n@pytest.mark.skip(reason="later")\ndef test_later():\n    pass\n' },
    broken: { 'tests/test_broken.py': 'import nowhere_at_all\n' }, hang: { 'tests/test_hang.py': 'def test_hangs():\n    while True:\n        pass\n' }, wrong: 'tests/test_bad.py::test_wrong' },
  cargo: { files: { ...crate, 'tests/good.rs': '#[test] fn one() { assert_eq!(fx::one(), 1); }\n#[test] fn two() {}\n', 'tests/bad.rs': '#[test] fn wrong() { assert_eq!(fx::one(), 2); }\n#[test] #[ignore] fn later() {}\n' },
    broken: { 'tests/broken.rs': 'use nowhere::x;\n' }, hang: { 'tests/hang.rs': '#[test] fn hangs() { loop { std::hint::spin_loop(); } }\n' }, wrong: /tests\/bad\.rs.*wrong/ },
  // One package: a file that does not build takes the others with it. `.gotmp` keeps the built test program in the project, where a left one is seen.
  go: { files: { 'go.mod': 'module fx\n\ngo 1.21\n', 'fx.go': 'package fx\n\nfunc One() int { return 1 }\n', '.gotmp/keep': '', 'tests/good_test.go': `${GO}func TestOne(t *testing.T) {\n\tif fx.One() != 1 {\n\t\tt.Fatal("one")\n\t}\n}\nfunc TestTwo(t *testing.T) {}\n`, 'tests/bad_test.go': `${GO}func TestWrong(t *testing.T) {\n\tif fx.One() != 2 {\n\t\tt.Fatal("two")\n\t}\n}\nfunc TestLater(t *testing.T) { t.Skip("later") }\n` },
    broken: { 'tests/broken_test.go': 'package tests\n\nimport "fx/nowhere"\n\nvar _ = nowhere.X\n\nfunc TestBroken(t *testing.T) {}\n' }, hang: { 'tests/hang_test.go': 'package tests\n\nimport "testing"\n\nfunc TestHangs(t *testing.T) {\n\tfor {\n\t}\n}\n' }, wrong: 'tests/bad_test.go::TestWrong' },
  // One module: here too a class that does not compile takes the others with it.
  junit: { files: { 'pom.xml': POM, 'src/main/java/fx/One.java': 'package fx;\npublic class One { public static int one() { return 1; } }\n', [`${JAVA}good/GoodTest.java`]: java('good', 'GoodTest', '@Test void one() { assertEquals(1, fx.One.one()); }\n  @Test void two() { }'), [`${JAVA}bad/BadTest.java`]: java('bad', 'BadTest', '@Test void wrong() { assertEquals(2, fx.One.one()); }\n  @Test @Disabled void later() { }') },
    broken: { [`${JAVA}broken/BrokenTest.java`]: java('broken', 'BrokenTest', '@Test void x() { nowhere.X.y(); }') }, hang: { [`${JAVA}hang/HangTest.java`]: java('hang', 'HangTest', '@Test void hangs() { while (fx.One.one() == 1) { } }') }, wrong: `${JAVA}bad/BadTest.java::wrong` },
  // No page is opened, so the contract needs no browser.
  playwright: { files: { 'package.json': '{"name":"fx","private":true}\n', 'playwright.config.js': "module.exports = { testDir: 'tests' };\n", 'tests/good.spec.js': `${PW}test('one', () => { expect(1).toBe(1); });\ntest('two', () => { expect(2).toBe(2); });\n`, 'tests/bad.spec.js': `${PW}test('wrong', () => { expect(1).toBe(2); });\ntest.skip('later', () => {});\n` },
    broken: { 'tests/broken.spec.js': "require('./nowhere.js');\n" }, hang: { 'tests/hang.spec.js': `${PW}test('hangs', () => { for (;;); });\n` }, wrong: 'tests/bad.spec.js > wrong' },
};
const isTest = (f) => /^(?:tests|src\/test)\//.test(f); const testsOf = (o) => Object.keys(o).filter(isTest).sort();

/** Changes when the code of one adapter changes; a record made with other code no longer counts. */
export function adapterHash(name) {
  if (['junit', 'playwright'].includes(name)) return crypto.createHash('sha256').update(source(`test-batches-${name}.mjs`) + SHARED).digest('hex');
  const cut = (from, to) => { const i = SOURCE.indexOf(from); const j = SOURCE.indexOf(to, i); if (i < 0 || j < 0) throw new Error(`not in the adapter module: ${from}`); return SOURCE.slice(i, j); };
  const parts = [cut(`\nconst ${name} = {`, '\n};'), ...(['vitest', 'jest'].includes(name) ? [cut('\nexport function parseJestLikeReport', '\n}')] : []), ...(name === 'jest' ? [cut('\nconst JEST_START', "join(' ')")] : []), ...(name === 'pytest' ? [cut('\nexport const PYTEST_PLUGIN', '\n`;'), cut('\nexport const PYTEST_COLLECT_PLUGIN', '\n`;')] : []), ...(name === 'go' ? [cut('\nconst GO_SKIP_DIRS', '\nconst go = {')] : [])];
  return crypto.createHash('sha256').update([...parts, SHARED].join('\n')).digest('hex');
}

/** The contract runs with an empty home, so Maven is told where its repository is and never asks the network. */
export const mavenEnv = (repo) => ({ MAVEN_OPTS: `-Dmaven.repo.local=${path.resolve(repo)}`, MAVEN_ARGS: '--offline' });

/** Runs the contract and returns what was seen. `modules` = a node_modules directory that holds the framework. */
export async function runContract(name, { modules = null, env = {} } = {}) {
  const kit = KITS[name]; const p = await project(kit.files, { index: false });
  try {
    Object.assign(p.env, { RUSTUP_HOME: process.env.RUSTUP_HOME ?? path.join(os.homedir(), '.rustup'), RUSTUP_AUTO_INSTALL: '0', ...(name === 'go' ? { GOTMPDIR: path.join(p.root, '.gotmp'), GOTOOLCHAIN: 'local', GOFLAGS: '-modcacherw' } : {}) }, env); p.config({ framework: name });
    if (modules) { const at = path.join(p.root, 'node_modules'); fs.unlinkSync(at); fs.symlinkSync(modules, at); }
    if (name !== 'vitest') fs.unlinkSync(path.join(p.root, 'vitest.config.js'));
    const drop = (o) => Object.keys(o).forEach((f) => fs.unlinkSync(path.join(p.root, f)));
    const add = (o) => Object.entries(o).forEach(([f, s]) => p.write(f, s));
    const seen = async (args) => {
      const { status, body } = await p.json(['run', ...args]);
      const wire = fs.readdirSync(p.runDir(body)).filter((d) => /^batch-\d+$/.test(d)).map((d) => JSON.parse(fs.readFileSync(path.join(p.runDir(body), d, 'request.json'), 'utf8')));
      const receipts = (body.batchDetail ?? []).map((b) => b.receipt);
      return { body, exit: status, verdict: body.verdict, counts: body.counts, failedIds: body.failedIds, wire, receipts };
    };
    const plan = (await p.json(['plan'])).body; const mixed = await seen([]);
    add(kit.broken); const broken = await seen([]); drop(kit.broken);
    add(kit.hang); const hang = await seen(['--timeout-ms', '6000']); drop(kit.hang);
    const left = process.platform === 'win32' ? [] : spawnSync('ps', ['-axwwo', 'command'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).stdout.split('\n').filter((l) => l.includes(p.root));
    drop(Object.fromEntries(Object.entries(kit.files).filter(([f]) => /bad/.test(f)))); const good = await seen([]);
    const answers = [mixed, good].flatMap((r) => r.wire.map((q, i) => validateRequest(q).ok && validateResponse({ protocol: 1, ...r.receipts[i], results: [] }, q).ok));
    return {
      adapter: name, adapterHash: adapterHash(name), frameworkVersion: mixed.body.frameworkVersion ?? null,
      facts: {
        discovered: plan.files === testsOf(kit.files).length || (Array.isArray(plan.files) && plan.files.length === testsOf(kit.files).length) || plan.files, ranFiles: [...new Set(mixed.wire.flatMap((q) => q.tests))].filter(isTest).sort(),
        mixed: { exit: mixed.exit, verdict: mixed.verdict, passed: mixed.counts?.passed, failed: mixed.counts?.failed, skipped: mixed.counts?.skipped, named: mixed.failedIds?.length === 1 && (kit.wrong instanceof RegExp ? kit.wrong.test(mixed.failedIds[0]) : mixed.failedIds[0] === kit.wrong) },
        broken: { passes: broken.verdict === 'PASS' || broken.exit === 0 }, hang: { verdict: hang.verdict, exitZero: hang.exit === 0, timeouts: hang.receipts.filter((r) => r?.status === 'timeout').length, left: left.length },
        good: { exit: good.exit, verdict: good.verdict, passed: good.counts?.passed }, protocol: answers.length > 1 && answers.every(Boolean),
      },
    };
  } finally { p.cleanup(); }
}
export const EXPECTED = (name) => ({
  discovered: true, ranFiles: testsOf(KITS[name].files),
  mixed: { exit: 1, verdict: 'FAIL', passed: 2, failed: 1, skipped: 1, named: true }, broken: { passes: false }, hang: { verdict: 'INCOMPLETE', exitZero: false, timeouts: 1, left: 0 }, good: { exit: 0, verdict: 'PASS', passed: 2 }, protocol: true,
});
