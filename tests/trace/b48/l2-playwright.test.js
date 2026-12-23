// The Playwright adapter: what a JSON report says about each test, and what a run does with it. The framework is a stand-in in the
// project's own node_modules, so this needs no browser; the contract with the real one is in l1-adapter-contract.test.js and its record.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ADAPTERS, categoryFor, detectFrameworks } from '../../../template_project/.claude/ukit/index/test-batches.mjs';
import { playwright } from '../../../template_project/.claude/ukit/index/test-batches-playwright.mjs';
import { project } from './l1-kit.js';

const open = []; afterEach(async () => { for (const p of open.splice(0)) await p.cleanup(); });
const dir = (files) => { const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l2-pw-'))); open.push({ cleanup: () => fs.rmSync(root, { recursive: true, force: true }) }); for (const [f, s] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), s); } return root; };
const one = (title, status, { expected = 'passed', runs = [status === 'unexpected' ? 'failed' : 'passed'], project: name = '', file = 'a.spec.js' } = {}) => ({ title, file, line: 3, tests: [{ projectName: name, expectedStatus: expected, status, results: status === 'skipped' ? [] : runs.map((s) => ({ status: s, duration: 10, ...(s === 'passed' ? {} : { error: { message: `\u001b[31m${s} in ${title}` } }) })) }] });
const report = (root, suites, more = {}) => ({ config: { rootDir: path.join(root, 'e2e'), version: '1.50.0' }, suites, errors: [], ...more });
const parsed = (suites, files = ['e2e/a.spec.js'], more) => { const root = dir({ 'e2e/a.spec.js': '', 'e2e/b.spec.js': '' }); const f = path.join(root, 'r.json'); fs.writeFileSync(f, JSON.stringify(report(root, suites, more))); return playwright.parseReport({ root }, files, f); };

describe('a report', () => {
  it('UVE:411 passed, failed, skipped, expected to fail and passed after a retry are told apart; nested groups and projects are part of the name', () => {
    const { results, fileErrors, ok } = parsed([{ title: 'a.spec.js', file: 'a.spec.js', specs: [one('ok', 'expected'), one('bad', 'unexpected', { runs: ['failed', 'timedOut'] }), one('off', 'skipped'), one('known', 'expected', { expected: 'failed', runs: ['failed'] })],
      suites: [{ title: 'group', file: 'a.spec.js', specs: [], suites: [{ title: 'deep', file: 'a.spec.js', specs: [one('late', 'flaky', { runs: ['timedOut', 'passed'], project: 'chrome' }), one('late', 'expected', { project: 'webkit' })] }] }] }]);
    expect([ok, fileErrors]).toEqual([true, []]); const at = 'e2e/a.spec.js';
    expect(results).toEqual([{ id: `${at} > ok`, file: at, outcome: 'passed', ms: 10 }, { id: `${at} > bad`, file: at, outcome: 'failed', ms: 20 }, { id: `${at} > off`, file: at, outcome: 'skipped', ms: 0 }, { id: `${at} > known`, file: at, outcome: 'xfailed', ms: 10 },
      { id: `${at} > [chrome] group > deep > late`, file: at, outcome: 'passed', ms: 20, flaky: { attempts: 2, initial: 'timedOut' } }, { id: `${at} > [webkit] group > deep > late`, file: at, outcome: 'passed', ms: 10 }]);
  });

  it('UVE:411 two tests with one name keep two ids, and a failed setup in another file is an error of every file that waited for it', () => {
    expect(parsed([{ title: 'a.spec.js', file: 'a.spec.js', specs: [one('same', 'expected'), one('same', 'unexpected')] }]).results.map((r) => [r.id, r.outcome])).toEqual([['e2e/a.spec.js > same', 'passed'], ['e2e/a.spec.js > same#2', 'failed']]);
    const r = parsed([{ title: 'b.spec.js', file: 'b.spec.js', specs: [one('log in', 'unexpected', { file: 'b.spec.js' })] }, { title: 'a.spec.js', file: 'a.spec.js', specs: [one('ok', 'skipped')] }]);
    expect(r.fileErrors).toEqual([{ file: 'e2e/a.spec.js', message: expect.stringMatching(/^e2e\/b\.spec\.js > log in failed, which this file depends on: .*failed in log in$/) }]); expect(r.results.map((x) => x.outcome)).toEqual(['skipped']);
  });

  it('UVE:411 an error outside a test belongs to its file, or to every file when it names none; a torn report or none is no result', () => {
    const files = ['e2e/a.spec.js', 'e2e/b.spec.js']; const root = dir({ 'e2e/a.spec.js': '', 'e2e/b.spec.js': '' }); const f = path.join(root, 'r.json');
    const errors = (e) => { fs.writeFileSync(f, JSON.stringify(report(root, [], { errors: e }))); return playwright.parseReport({ root }, files, f).fileErrors; };
    expect(errors([{ message: '\u001b[31mcannot load', location: { file: path.join(root, 'e2e/b.spec.js'), line: 1 } }])).toEqual([{ file: files[1], message: 'cannot load' }]); expect(errors([{ message: 'no server' }]).map((e) => e.file)).toEqual(files);
    fs.writeFileSync(f, '{"suites":[{"title":'); expect(playwright.parseReport({ root }, files, f)).toMatchObject({ ok: false, results: [], error: expect.stringContaining('unreadable JSON report') });
    fs.unlinkSync(f); expect(playwright.parseReport({ root }, files, f)).toMatchObject({ ok: false, results: [], error: 'no JSON report written' });
  });

  it('UVE:411 a file is asked for by its whole path, so that a name which is part of another, or holds signs of a pattern, selects one file', () => {
    const root = dir({ 'node_modules/@playwright/test/cli.js': '' }); const names = ['e2e/a.spec.js', 'e2e/aa.spec.js', 'e2e/[id]+(x).spec.js'];
    for (const n of names) { const [, , pattern] = playwright.batchCommand({ root, extra: ['e2e', '--project=chrome'], workers: 3 }, [n], 'r.json').args; expect(names.filter((x) => new RegExp(pattern).test(path.join(root, x)))).toEqual([n]); }
    const c = playwright.batchCommand({ root, extra: ['e2e', '--project=chrome'], workers: 3 }, names, 'r.json'); expect(c.args.slice(-3)).toEqual(['--reporter=json', '--workers=3', '--project=chrome']); expect(c.env).toEqual({ PLAYWRIGHT_JSON_OUTPUT_NAME: 'r.json' });
  });

  it('UVE:411 it is found by its package or its configuration, never takes over a project with another runner, and counts as end-to-end', () => {
    expect(detectFrameworks(dir({ 'package.json': '{"devDependencies":{"@playwright/test":"1"}}' }))).toEqual(['playwright']); expect(detectFrameworks(dir({ 'playwright.config.ts': '' }))).toEqual(['playwright']);
    expect(detectFrameworks(dir({ 'package.json': '{"devDependencies":{"@playwright/test":"1","vitest":"2"}}' }))).toEqual(['vitest']);
    expect(ADAPTERS.playwright).toBe(playwright); expect(categoryFor('checks/a.spec.js', { framework: 'playwright' })).toBe('e2e'); expect(categoryFor('checks/a.spec.js', {})).not.toBe('e2e');
  });
});

describe('a run', () => {
  // The stand-in: `plan.json` names the tests of each file and how they end; the patterns choose the files as Playwright does.
  const CLI = `const fs = require('fs'), path = require('path'); const a = process.argv.slice(2); const root = fs.realpathSync(process.cwd());
const plan = JSON.parse(fs.readFileSync('plan.json', 'utf8')); const list = a.includes('--list'); const patterns = a.slice(1).filter((x) => !x.startsWith('-')).map((x) => new RegExp(x));
const files = Object.keys(plan).filter((f) => fs.existsSync(f) && (!patterns.length || patterns.some((p) => p.test(path.join(root, f))))); fs.appendFileSync('.ukit/calls.log', JSON.stringify({ list, files }) + '\\n');
const test = (title, how) => ({ title, line: 1, tests: [{ projectName: '', expectedStatus: 'passed', status: list ? 'skipped' : how, results: list ? [] : [{ status: how === 'unexpected' ? 'failed' : 'passed', duration: 5 }] }] });
const errors = files.length ? [] : [{ message: 'Error: No tests found' }];
fs.writeFileSync(process.env.PLAYWRIGHT_JSON_OUTPUT_NAME, JSON.stringify({ config: { rootDir: root, version: '1.50.0' }, suites: files.map((f) => ({ title: f, file: f, specs: Object.entries(plan[f]).map(([k, v]) => ({ ...test(k, v), file: f })) })), errors }));
process.exit(!list && files.some((f) => Object.values(plan[f]).includes('unexpected')) || errors.length ? 1 : 0);\n`;
  async function browser(plan, files = {}) {
    const p = await project({ 'package.json': '{"name":"fx","private":true}\n', 'playwright.config.js': 'module.exports = {};\n', 'plan.json': JSON.stringify(plan), ...Object.fromEntries(Object.keys(plan).map((f) => [f, '// a browser test\n'])), 'src/page.js': 'export const page = 1;\n', ...files }, { index: false }); open.push(p);
    fs.unlinkSync(path.join(p.root, 'node_modules')); p.write('node_modules/@playwright/test/cli.js', CLI); p.write('node_modules/@playwright/test/package.json', '{"name":"@playwright/test","version":"1.50.0"}'); p.config({ framework: 'playwright' });
    p.calls = () => fs.readFileSync(path.join(p.root, '.ukit/calls.log'), 'utf8').trim().split('\n').map(JSON.parse).filter((c) => !c.list).map((c) => c.files); return p;
  }

  it('UVE:411 each batch runs its own files once, and a failed test fails the run under its name', async () => {
    const p = await browser({ 'e2e/a.spec.js': { ok: 'expected', wrong: 'unexpected' }, 'e2e/aa.spec.js': { ok: 'expected', off: 'skipped' } }); const { status, body } = await p.json(['run', '--batch-files', '1', '--batch-size', '1']);
    expect([status, body.verdict, body.failedIds, body.counts.passed, body.counts.skipped, body.frameworkVersion]).toEqual([1, 'FAIL', ['e2e/a.spec.js > wrong'], 2, 1, '1.50.0']); expect(p.calls().map((f) => f.join()).sort()).toEqual(['e2e/a.spec.js', 'e2e/aa.spec.js']);
  }, 120_000);

  it('UVE:411 a changed page requires every browser test, and a pass of one is never reused: it names no source', async () => {
    const p = await browser({ 'e2e/a.spec.js': { ok: 'expected' }, 'e2e/b.spec.js': { ok: 'expected' } });
    for (let n = 1; n <= 2; n += 1) { p.write('src/page.js', `export const page = ${n + 1};\n`); const { body } = await p.json(['run', '--changed']); expect([body.verdict, body.counts.passed]).toEqual(['PASS', 2]); expect(JSON.stringify(body.plan)).toContain('browser-tests-name-no-source: src/page.js'); }
    const { body } = await p.json(['run', '--changed']); expect([body.verdict, body.counts.passed]).toEqual(['PASS', 2]); // nothing moved since: still run
  }, 180_000);

  it('UVE:411 without the package the run says so before it starts, and passes nothing', async () => {
    const p = await browser({ 'e2e/a.spec.js': { ok: 'expected' } }); fs.rmSync(path.join(p.root, 'node_modules'), { recursive: true }); const r = await p.cli(['run']);
    expect(r.status).not.toBe(0); expect(`${r.stdout}${r.stderr}`).toMatch(/@playwright\/test/); expect(fs.existsSync(path.join(p.root, '.ukit/calls.log'))).toBe(false);
  }, 120_000);
});
