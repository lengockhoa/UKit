// The Go adapter: what counts as a test, how the events of `go test -json` become results, and what a real run and a change do.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { goCases, parseGoEvents } from '../../../template_project/.claude/ukit/index/test-batches-adapters.mjs';
import { detectFrameworks } from '../../../template_project/.claude/ukit/index/test-batches.mjs';
import { externalInputs } from '../../../template_project/.claude/ukit/index/uve-evidence-inputs.mjs';
import { project } from './l1-kit.js';

const GO = spawnSync('go', ['version'], { stdio: 'ignore' }).status === 0;
const body = (pkg, tests) => `package ${pkg}\n\nimport "testing"\n\n${tests}\n`;
const files = {
  'go.mod': 'module fx\n\ngo 1.21\n', 'fx.go': 'package fx\n\nfunc one() int { return 1 }\n', 'other.go': 'package fx\n\nfunc two() int { return one() + 1 }\n',
  'a_test.go': body('fx', 'func TestTable(t *testing.T) {\n\tfor _, n := range []string{"x", "y"} {\n\t\tt.Run(n, func(t *testing.T) {})\n\t}\n}'),
  'b_test.go': body('fx', 'func TestTwo(t *testing.T) {\n\tnote()\n\tif two() != 2 {\n\t\tt.Fatal("two")\n\t}\n}'),
  'ext_test.go': body('fx_test', 'func TestOutside(t *testing.T) {}'),
  'never_test.go': `//go:build never\n\n${body('fx', 'func TestNever(t *testing.T) { t.Fatal("never") }')}`,
  'helper_test.go': 'package fx\n\nimport "os"\n\nfunc note() {\n\tif f, err := os.OpenFile(os.Getenv("L1_TWO"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644); err == nil {\n\t\tf.WriteString("ran\\n")\n\t\tf.Close()\n\t}\n}\n',
  'testdata/data_test.go': body('data', 'func TestData(t *testing.T) { t.Fatal("data") }'),
  'tool/go.mod': 'module fx.test/tool\n\ngo 1.21\n', 'tool/tool_test.go': 'package tool\n\nimport (\n\t"os"\n\t"testing"\n)\n\nfunc TestTool(t *testing.T) {\n\tif f, err := os.OpenFile(os.Getenv("L1_LOG"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644); err == nil {\n\t\tf.WriteString("ran\\n")\n\t\tf.Close()\n\t}\n}\n',
};
const LISTED = ['a_test.go', 'b_test.go', 'ext_test.go', 'tool/tool_test.go'];
let p;
beforeAll(async () => { if (GO) { p = await project(files); p.env.GOTOOLCHAIN = 'local'; p.config({ framework: 'go' }); } }, 120_000);
afterAll(() => p?.cleanup());

describe('what is a Go test', () => {
  it('UVE:409 tests, fuzz targets and checked examples count, look-alikes do not', () => {
    const src = 'func TestA(t *testing.T) {}\nfunc Test(t *testing.T) {}\nfunc Test_b(t *T) {}\nfunc TestÄ(t *testing.T) {}\nfunc Testing(t *testing.T) {}\nfunc TestMain(m *testing.M) {}\nfunc TestHelp(n int) {}\nfunc (s *S) TestMethod(t *testing.T) {}\nfunc FuzzF(f *testing.F) {}\nfunc BenchmarkB(b *testing.B) {}\nfunc ExampleE() {\n';
    expect(goCases(src)).toEqual(['TestA', 'Test', 'Test_b', 'TestÄ', 'FuzzF']);
    expect(goCases(`${src}\t// Output: 1\n}\n`)).toEqual(['TestA', 'Test', 'Test_b', 'TestÄ', 'FuzzF', 'ExampleE']);
  });

  it('UVE:409 a Go module is found by itself, and never takes over a project whose other runner was used so far', async () => {
    const q = await project({ 'go.mod': 'module fx\n' }, { index: false });
    try { expect(detectFrameworks(q.root)).toEqual(['vitest']); fs.unlinkSync(path.join(q.root, 'vitest.config.js')); expect(detectFrameworks(q.root)).toEqual(['go']); } finally { q.cleanup(); }
  });

  it('UVE:409 without the go command the run says so and passes nothing', async () => {
    const q = await project({ 'go.mod': 'module fx\n', 'a_test.go': files['a_test.go'] }, { index: false });
    try {
      q.config({ framework: 'go' }); const empty = path.join(q.home, 'empty'); fs.mkdirSync(empty);
      const r = await q.cli(['run'], { PATH: empty }); expect(r.status).not.toBe(0); expect(`${r.stdout}${r.stderr}`).toContain('go is not on PATH');
    } finally { q.cleanup(); }
  });
});

describe('evidence', () => {
  it('UVE:409 a passed Go test is never kept as evidence, because what it reads is not indexed', () => {
    const hasher = { list: () => [], file: () => '0' };
    expect(externalInputs('/nowhere', 'a_test.go', new Set(), { hasher })).toMatchObject({ ok: false, reason: 'the inputs of a Go package are not indexed' });
  });
});

describe('events of go test -json', () => {
  const read = (events, wanted = ['a_test.go', 'b_test.go']) => parseGoEvents([{ packages: { fx: { 'a_test.go': ['TestA'], 'b_test.go': ['TestB'] } } }, ...events].map((e) => JSON.stringify(e)).join('\n'), wanted);
  const ev = (Action, Test, more = {}) => ({ Action, Package: 'fx', ...(Test ? { Test } : {}), ...more });

  it('UVE:409 a test and its subtests belong to the file that declares the test', () => {
    const r = read([ev('run', 'TestA'), ev('run', 'TestA/x'), ev('pass', 'TestA/x'), ev('pass', 'TestA'), ev('run', 'TestB'), ev('skip', 'TestB'), ev('pass')]);
    expect(r.results).toEqual([{ id: 'a_test.go::TestA', file: 'a_test.go', outcome: 'passed' }, { id: 'a_test.go::TestA/x', file: 'a_test.go', outcome: 'passed' }, { id: 'b_test.go::TestB', file: 'b_test.go', outcome: 'skipped' }]); expect(r.fileErrors).toEqual([]);
  });

  it('UVE:409 a test that began and never ended is a failure', () => {
    expect(read([ev('run', 'TestA'), ev('output', 'TestA', { Output: 'panic: x' }), ev('fail')]).results).toEqual([{ id: 'a_test.go::TestA', file: 'a_test.go', outcome: 'failed' }]);
  });

  it('UVE:409 a package that did not build, ended badly after passing tests or has no result is an error of each of its files', () => {
    const built = read([{ Action: 'build-output', ImportPath: 'fx.test', Output: 'b_test.go:3: ' }, { Action: 'build-output', ImportPath: 'fx [fx.test]', Output: 'undefined: x\n' }, ev('fail', null, { FailedBuild: 'fx [fx.test]' })]);
    expect(built.fileErrors).toEqual(['a_test.go', 'b_test.go'].map((file) => ({ file, message: 'fx: b_test.go:3: undefined: x' })));
    expect(read([ev('run', 'TestA'), ev('pass', 'TestA'), ev('output', null, { Output: 'exit status 3\n' }), ev('fail')]).fileErrors.map((e) => e.message)).toEqual(['fx: exit status 3', 'fx: exit status 3']);
    expect(read([], ['a_test.go']).fileErrors).toEqual([{ file: 'a_test.go', message: 'fx: no result for this package' }]);
  });

  it('UVE:409 a wanted file that no listed package holds is an error, and so is a list that failed', () => {
    const r = read([ev('run', 'TestA'), ev('pass', 'TestA'), ev('pass')], ['a_test.go', 'gone_test.go']);
    expect(r.fileErrors).toEqual([{ file: 'gone_test.go', message: 'in no package `go list` names now: not run' }]);
    expect(parseGoEvents(JSON.stringify({ listError: 'go list failed in .: boom' }), ['a_test.go']).listError).toBe('go list failed in .: boom');
  });
});

describe('a real Go project', () => {
  it.skipIf(!GO)('UVE:409 every module and package is found, files the build leaves out are not, subtests are counted, and a repeated run runs again', async () => {
    expect((await p.json(['plan'])).body.files).toBe(LISTED.length);
    const log = path.join(p.home, 'log');
    for (let i = 0; i < 2; i += 1) { const { body: r } = await p.json(['run'], { L1_LOG: log }); expect([r.verdict, r.counts.passed, r.counts.failed]).toEqual(['PASS', 6, 0]); }
    expect(fs.readFileSync(log, 'utf8')).toBe('ran\nran\n'); // the second run is no result that go had stored
  }, 120_000);

  it.skipIf(!GO)('UVE:409 files of one package in different batches run only their own tests', async () => {
    const { body: r } = await p.json(['run', '--batch-size', '1', '--batch-files', '1'], { L1_TWO: path.join(p.home, 'two') }); expect(fs.readFileSync(path.join(p.home, 'two'), 'utf8')).toBe('ran\n');
    expect([r.verdict, r.counts.passed]).toEqual(['PASS', 6]); expect(r.batchDetail.map((b) => b.reported).sort()).toEqual([1, 1, 1, 3]);
  }, 120_000);

  it.skipIf(!GO)('UVE:409 a module whose tests the go command does not list is an error, not an empty module', async () => {
    p.write('tool/go.mod', 'module tool\n\ngo 1.21\n');
    try { const r = await p.cli(['run']); expect(r.status).not.toBe(0); expect(`${r.stdout}${r.stderr}`).toContain('go list failed in tool: tool is a name the go command keeps for itself'); } finally { p.write('tool/go.mod', files['tool/go.mod']); }
  }, 120_000);

  it.skipIf(!GO || process.platform === 'win32')('UVE:409 a go list that works for the plan and fails for the batch never ends in a pass', async () => {
    const q = await project({ 'go.mod': 'module fx\n\ngo 1.21\n', 'a_test.go': body('fx', 'func TestRed(t *testing.T) { t.Fatal("red") }') });
    try {
      const real = spawnSync('which', ['go'], { encoding: 'utf8' }).stdout.trim(); const bin = path.join(q.home, 'bin'); const count = path.join(q.home, 'lists'); fs.mkdirSync(bin);
      const fake = (from) => { fs.rmSync(count, { force: true }); fs.writeFileSync(path.join(bin, 'go'), `#!/bin/sh\nif [ "$1" = list ]; then echo x >> "${count}"; [ "$(wc -l < "${count}")" -ge ${from} ] && { echo "no space left" >&2; exit 1; }; fi\nexec "${real}" "$@"\n`, { mode: 0o755 }); };
      q.config({ framework: 'go' }); const run = () => q.cli(['run'], { GOTOOLCHAIN: 'local', PATH: `${bin}${path.delimiter}${process.env.PATH}` });
      fake(99); expect((await run()).status).not.toBe(0); const calls = fs.readFileSync(count, 'utf8').trim().split('\n').length; expect(calls).toBeGreaterThan(1);
      for (let n = 1; n <= calls; n += 1) { fake(n); const r = await run(); const text = `${r.stdout}${r.stderr}`; expect(r.status, `list ${n} of ${calls}: ${text}`).not.toBe(0); expect(text).toContain('go list failed in .'); expect(text).not.toMatch(/VERDICT[^\n]*PASS/); }
    } finally { q.cleanup(); }
  }, 120_000);

  it.skipIf(!GO)('UVE:409 a changed Go file requires every test: files of a package use each other without an import', async () => {
    p.write('other.go', 'package fx\n\nfunc two() int { return one() + 2 }\n');
    const { body: r } = await p.json(['run', '--changed']);
    expect(r.verdict).toBe('FAIL'); expect(r.failedIds).toEqual(['b_test.go::TestTwo']); expect(r.counts.passed).toBe(5);
    expect(JSON.stringify(r)).toContain('go-package-relations-not-indexed: other.go');
  }, 120_000);
});
