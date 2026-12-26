// The on-demand whole-suite run on GitHub must never call a run complete that left a test file out.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { assign, measures, nodeTestCounts, partNames, readLists, summarize, unserved, workflowText } from '../../.github/ci/full-suite/suite.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DIR = path.join(ROOT, '.github/ci/full-suite');
const lists = { mac: { 'b.test.js': { reason: 'r' }, 'c.test.js': { reason: 'r', also: true } }, tools: { 'd.test.js': { reason: 'r' } }, seconds: { 'e.test.js': 100 } };
const files = ['a.test.js', 'b.test.js', 'c.test.js', 'd.test.js', 'e.test.js', 'f.test.js'];
const ok = (name) => ({ name, status: 'passed', assertionResults: [{ status: 'passed', fullName: 'works' }] });
const part = (name, own, results = own.map(ok)) => ({ part: name, inventory: files, files: own, report: { testResults: results }, exit: 0 });

describe('assign', () => {
  it('gives every file a lane, spreads by time and keeps `also` files on Linux', () => {
    const parts = assign(files, lists, { linux: 2, mac: 1 });
    const by = Object.fromEntries(parts.map((p) => [p.part, p.files]));
    expect(by.linux1).toEqual(['e.test.js']);
    expect(by.linux2.sort()).toEqual(['a.test.js', 'c.test.js', 'f.test.js']);
    expect(by.mac1.sort()).toEqual(['b.test.js', 'c.test.js']);
    expect(by.tools).toEqual(['d.test.js']);
    expect(new Set(parts.flatMap((p) => p.files))).toEqual(new Set(files));
  });
  it('no part runs on the machine that starts the suite, and no kind of machine can be left out', () => {
    expect(assign(files, lists, { linux: 2, mac: 1 }).map((p) => p.part)).toEqual(partNames(2, 1));
    expect(partNames(2, 1)).toEqual(['linux1', 'linux2', 'mac1', 'tools', 'handoff']);
    expect(fs.readFileSync(path.join(DIR, 'suite.mjs'), 'utf8')).not.toMatch(/execPart\('/); // the only caller is `exec`, on a runner
    for (const n of [{ linux: 1, mac: 0 }, { linux: 0, mac: 1 }]) expect(() => assign(files, lists, n)).toThrow(/at least one Linux and one macOS/);
  });
  it('a file that compares running times is set aside to run alone, and its machine gets less of the rest', () => {
    const parts = assign(files, { mac: {}, tools: {}, seconds: { 'e.test.js': 10, 'a.test.js': 12 } }, { linux: 2, mac: 1, measures: (f) => f === 'e.test.js' });
    expect(parts.map((p) => p.quiet)).toEqual([['e.test.js'], [], [], [], []]); expect(parts[0].files).toEqual(['e.test.js']);
    expect(new Set(parts.flatMap((p) => p.files))).toEqual(new Set(files));
    expect(measures('tests/trace/b37/lane6-measured-v513.test.js')).toBe(true); // through its helper
    expect(measures('tests/trace/b42/lane2-native-evidence-a.test.js')).toBe(true); // by its @test-serial line
    expect(measures('tests/ci/fullSuiteCi.test.js')).toBe(false);
  });
  it('refuses a list that names a file the suite no longer has', () => {
    expect(() => assign(['a.test.js'], lists, { linux: 1, mac: 1 })).toThrow(/b\.test\.js/);
  });
  it('the stored lists name real test files and give a reason for each', () => {
    const real = readLists();
    for (const lane of ['mac', 'tools']) for (const [f, v] of Object.entries(real[lane])) { expect(fs.existsSync(path.join(ROOT, f)), f).toBe(true); expect(v.reason.length, f).toBeGreaterThan(10); }
  });
});

describe('summarize', () => {
  const good = () => [part('linux1', ['a.test.js', 'c.test.js', 'e.test.js', 'f.test.js']), part('mac1', ['b.test.js', 'c.test.js']), part('tools', ['d.test.js'])];
  const names = ['linux1', 'mac1', 'tools'];
  it('passes only when every file of the inventory reported', () => {
    expect(summarize(names, good())).toMatchObject({ verdict: 'PASS', files: 6, inventory: 6, failed: [], problems: [] });
  });
  it('a missing part, a silent file or another inventory is INCOMPLETE and named', () => {
    const lost = good(); lost[2].report = null;
    expect(summarize(names, lost)).toMatchObject({ verdict: 'INCOMPLETE', problems: ['tools: no result', '1 test files never ran: d.test.js'] });
    const silent = good(); silent[1].report.testResults.pop();
    expect(summarize(names, silent).problems).toEqual(['mac1: 1 files without a result: c.test.js']);
    const other = good(); other[1].inventory = ['b.test.js'];
    expect(summarize(names, other).verdict).toBe('INCOMPLETE');
    expect(summarize(['linux1', 'mac1'], good().slice(0, 2)).problems).toEqual(['1 test files never ran: d.test.js']);
    expect(summarize([], []).verdict).toBe('INCOMPLETE');
  });
  it('a runner that ended in error is never a pass, even when no test failed; an unknown end is INCOMPLETE', () => {
    const red = good(); red[1].exit = 1;
    const s = summarize(names, red);
    expect(s.verdict).toBe('FAIL'); expect(s.failed).toMatchObject([{ part: 'mac1', file: '(test runner)' }]);
    const unknown = good(); unknown[0].exit = null;
    expect(summarize(names, unknown)).toMatchObject({ verdict: 'INCOMPLETE', problems: ['linux1: it is not known how the test runner ended'] });
  });
  it('names a failed case and a file that could not load', () => {
    const p = good();
    p[0].report.testResults[0] = { name: 'a.test.js', status: 'failed', message: 'cannot load\nstack', assertionResults: [] };
    p[1].report.testResults[0].assertionResults.push({ status: 'failed', fullName: 'breaks', failureMessages: ['boom\nstack'] });
    const s = summarize(names, p);
    expect(s.verdict).toBe('FAIL');
    expect(s.failed.map((f) => [f.part, f.file, f.message])).toEqual([['linux1', 'a.test.js', 'cannot load'], ['mac1', 'b.test.js', 'boom']]);
  });
  it('lists a case only when it was skipped on every machine', () => {
    const p = good(); const skip = { status: 'skipped', fullName: 'mac only' };
    p[0].report.testResults[1].assertionResults.push(skip); p[0].report.testResults[0].assertionResults.push({ ...skip, fullName: 'nowhere' });
    p[1].report.testResults[1].assertionResults.push({ status: 'passed', fullName: 'mac only' });
    expect(summarize(names, p).skippedEverywhere).toEqual(['a.test.js # nowhere']);
  });
});

describe('the workflow and the package', () => {
  it('stays manual, read-only and names one job per part', () => {
    const text = workflowText(fs.readFileSync(path.join(DIR, 'workflow.yml'), 'utf8'), 2, 1);
    expect(text).toContain('part: [linux1, linux2, mac1, tools, handoff]');
    expect(text).toContain('exec ${{ matrix.part }} 2 1 ');
    expect(text).not.toMatch(/__[A-Z]+__|\bpush:|pull_request|schedule:/);
    expect(text).toMatch(/permissions:\n {2}contents: read\n/);
  });
  it('asks again only when all that is missing is a machine', () => {
    const mac1 = { name: 'mac1', conclusion: 'cancelled', steps: [] }; const fine = { name: 'mac4', conclusion: 'success', steps: [{}] };
    expect(unserved([mac1, fine])).toEqual(['mac1']);
    // a rerun would repeat these too and could hide what they found
    expect([{ name: 'linux3', conclusion: 'failure', steps: [{}] }, { name: 'mac2', conclusion: 'cancelled', steps: [{ name: 'Tests' }] }].map((j) => unserved([mac1, j, fine]))).toEqual([[], []]);
  });
  it('reads how many node:test cases of the handoff part passed, and nothing when the end is missing', () => {
    expect([nodeTestCounts('ok 1\n# tests 3\n# pass 2\n# fail 1\n'), nodeTestCounts('ℹ pass 5\nℹ fail 0\n'), nodeTestCounts('# pass 2\n')]).toEqual([{ pass: 2, fail: 1 }, { pass: 5, fail: 0 }, null]);
  });
  it('is not one of the live workflows and is not published', () => {
    expect(fs.readdirSync(path.join(ROOT, '.github/workflows')).join()).not.toMatch(/full-suite/);
    expect(JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).files.join()).not.toMatch(/\.github/);
  });
  it('does not mix with the results of an earlier run in the same folder', () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-full-suite-used-')); fs.mkdirSync(path.join(out, 'tools'));
    try {
      const r = spawnSync(process.execPath, [path.join(DIR, 'suite.mjs'), 'run', '--out', out], { cwd: ROOT, encoding: 'utf8', timeout: 30_000 });
      expect(r.status).toBe(1); expect(r.stderr).toContain('is not empty'); expect(fs.readdirSync(out)).toEqual(['tools']);
    } finally { fs.rmSync(out, { recursive: true, force: true }); }
  });
  it('without a command it explains itself and starts nothing', () => {
    const r = spawnSync(process.execPath, [path.join(DIR, 'suite.mjs')], { encoding: 'utf8', timeout: 20_000 });
    expect(r.status).toBe(2); expect(r.stdout).toMatch(/^usage: /);
  });
});
