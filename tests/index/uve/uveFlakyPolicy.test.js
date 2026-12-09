// UVE selection safety 351-354: retries are visible, recorded apart from the initial result, never clean evidence; no quarantine.
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { makeProject } from '../../helpers/uveFixture.mjs';
import { parseJestLikeReport } from '../../../template_project/.claude/ukit/index/test-batches-adapters.mjs';
import { aggregate, evidenceOk } from '../../../template_project/.claude/ukit/index/test-batches.mjs';

const CLI = path.resolve('template_project/.claude/ukit/index/test-batches.mjs');
const NM = path.resolve('node_modules');
const projects = [];
afterAll(() => { while (projects.length) projects.pop().cleanup(); });

const report = (assertionResults) => ({ testResults: [{ name: '/r/t/a.test.js', status: 'passed', assertionResults }] });
const asrt = (title, status, failureMessages = []) => ({ title, status, ancestorTitles: [], failureMessages });

describe('flaky policy: parse and aggregate', () => {
  it('351/352 a test that failed then passed on retry is flagged flaky, not silently clean', () => {
    const r = parseJestLikeReport('/r', ['t/a.test.js'], report([asrt('x', 'passed', ['boom']), asrt('y', 'passed')]));
    expect(r.results[0]).toMatchObject({ outcome: 'passed', flaky: { attempts: 2, initial: 'failed' } });
    expect(r.results[1].flaky).toBeUndefined();
  });
  it('353 retry attempts are summarised in summary.flaky apart from counts', () => {
    const r = parseJestLikeReport('/r', ['t/a.test.js'], report([asrt('x', 'passed', ['e1', 'e2'])]));
    const batch = { index: 1, files: ['t/a.test.js'], complete: true, exitCode: 0, results: r.results, fileErrors: [], silentFiles: [] };
    const s = aggregate({ inventory: { files: ['t/a.test.js'] }, batches: [{ index: 1, files: ['t/a.test.js'], cases: 1 }], batchResults: [batch], framework: 'vitest', runId: 'r' });
    expect(s.flaky).toEqual([{ file: 't/a.test.js', test: 't/a.test.js > x', attempts: 3, initial: 'failed', batch: 1 }]);
    expect(s.counts.passed).toBe(1);
  });
  it('a genuinely failed test keeps failing the run and is not marked flaky', () => {
    const r = parseJestLikeReport('/r', ['t/a.test.js'], report([asrt('x', 'failed', ['boom'])]));
    expect(r.results[0].flaky).toBeUndefined();
    expect(r.results[0].outcome).toBe('failed');
    const batch = { index: 1, files: ['t/a.test.js'], complete: true, exitCode: 1, results: r.results, fileErrors: [], silentFiles: [] };
    const s = aggregate({ inventory: { files: ['t/a.test.js'] }, batches: [{ index: 1, files: ['t/a.test.js'], cases: 1 }], batchResults: [batch], framework: 'vitest', runId: 'r' });
    expect(s.verdict).toBe('FAIL');
    expect(s.exitCode).not.toBe(0);
    expect(s.flaky).toEqual([]);
  });
  it('jest retry (failureMessages cleared, invocations > 1 or retryReasons) is flagged flaky; a single invocation is clean', () => {
    const r = parseJestLikeReport('/r', ['t/a.test.js'], report([
      { ...asrt('j', 'passed'), invocations: 2 },
      { ...asrt('k', 'passed'), invocations: 1, retryReasons: ['boom'] },
      { ...asrt('c', 'passed'), invocations: 1 },
    ]));
    expect(r.results[0]).toMatchObject({ outcome: 'passed', flaky: { attempts: 2, initial: 'failed' } });
    expect(r.results[1]).toMatchObject({ flaky: { attempts: 2 } });
    expect(r.results[2].flaky).toBeUndefined();
  });
  it('evidenceOk rejects a flaky file that fileOk alone would accept', () => {
    const ok = { count: 1, passed: 1, failed: 0, collectionError: false, batchComplete: true, batchExit: 0 };
    expect(evidenceOk(ok)).toBe(true);
    expect(evidenceOk({ ...ok, flaky: 1 })).toBe(false);
  });
});

const sh = (args, cwd) => new Promise((resolve) => {
  const c = execFile(process.execPath, args, { cwd, encoding: 'utf8', timeout: 240000, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => resolve({ status: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout, stderr }));
  c.stdin?.end();
});

describe('flaky policy end to end (real vitest retry)', () => {
  it('351-353 passes only on retry: run is reported flaky, never cached as UVE evidence; 354 test stays in the universe', async () => {
    const p = makeProject({
      'package.json': '{"name":"f","type":"module"}',
      'vitest.config.js': 'export default { test: { retry: 2 } };\n',
      'tests/f.test.js': "import { it, expect } from 'vitest';\nimport fs from 'node:fs';\nit('flaky', () => { const f = process.env.UKIT_TEST_TMPDIR + '/cnt'; const n = fs.existsSync(f) ? Number(fs.readFileSync(f, 'utf8')) : 0; fs.writeFileSync(f, String(n + 1)); expect(n).toBeGreaterThan(0); });\n",
    });
    projects.push(p);
    fs.symlinkSync(NM, path.join(p.root, 'node_modules'), 'dir');
    const run = await sh([CLI, 'run', '--framework', 'vitest', '--root', p.root, '--json'], p.root);
    const sum = JSON.parse(run.stdout);
    expect(sum.flaky).toHaveLength(1);
    expect(sum.flaky[0]).toMatchObject({ file: 'tests/f.test.js', attempts: 2, initial: 'failed' });
    expect(sum.inventory.files).toBe(1);
    expect(sum.fileResults['tests/f.test.js'].flaky).toBe(1);
    expect(evidenceOk(sum.fileResults['tests/f.test.js'])).toBe(false);
  });
  it('354 there is no quarantine mechanism: the runner source never skips or excludes a test for flakiness', () => {
    const src = fs.readFileSync(CLI, 'utf8');
    expect(src).not.toMatch(/quarantine\s*[:=(]/i);
    expect(fs.readFileSync(path.resolve('docs/release/uve.md'), 'utf8')).toMatch(/never auto-quarantined/);
  });
});
