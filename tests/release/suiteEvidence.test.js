// @test-size small
// release:verify --suite may only take a GitHub run that really tested every core file of this very commit.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkSuiteEvidence } from '../../scripts/release/suite-evidence.mjs';

const roots = []; afterEach(() => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); });
const HEAD = 'a'.repeat(40); const files = ['tests/a.test.js', 'tests/b.test.js'];
const WF = '.github/workflows/cross-platform-ci.yml';

function stored({ failing = false, parts = { linux1: [files[0]], local: [files[1]] }, ...over } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-suite-evidence-')); roots.push(dir);
  const put = (f, v) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), JSON.stringify(v)); };
  for (const [part, own] of Object.entries(parts)) {
    put(`${part}/plan.json`, { part, inventory: files, files: own, quiet: [] }); put(`${part}/exit.json`, 0);
    put(`${part}/report.json`, { testResults: own.map((f) => ({ name: `/work/repo/${f}`, status: failing ? 'failed' : 'passed', assertionResults: [{ status: failing ? 'failed' : 'passed', fullName: 'works' }] })) });
  }
  put('summary.json', { head: HEAD, run: 7, verdict: 'PASS', ...over });
  return dir;
}
const world = ({ head = HEAD, dirty = '', conclusion = 'success', parent = HEAD, changed = [WF], jobs = 1 } = {}) => (cmd, args) => {
  if (cmd === 'git') return args[0] === 'rev-parse' ? head : dirty;
  if (args[0] === 'run') return JSON.stringify({ status: 'completed', conclusion, headSha: 'b'.repeat(40), jobs: Array.from({ length: jobs }, () => ({})) });
  return JSON.stringify({ parents: [{ sha: parent }], files: changed.map((filename) => ({ filename })) });
};
const check = (dir, w, list = files) => checkSuiteEvidence({ root: '/', dir, files: list, ask: world(w) });

describe('checkSuiteEvidence', () => {
  it('accepts a complete run of this commit', () => {
    expect(check(stored())).toEqual({ ok: true, run: 7, passed: 2, problems: [] });
  });
  it.each([
    ['a failed test, whatever summary.json says', { failing: true }, {}, /stored parts say FAIL/],
    ['a lost part', { parts: { linux1: [files[0]] } }, {}, /tests\/b\.test\.js/],
    ['another commit', {}, { head: 'c'.repeat(40) }, /this checkout is at/],
    ['uncommitted changes', {}, { dirty: 'M src/x.js' }, /changes that the run did not see: M src\/x\.js/],
    ['a GitHub run that did not succeed', {}, { conclusion: 'cancelled' }, /ended as cancelled/],
    ['a GitHub run of other files', {}, { changed: [WF, 'src/x.js'] }, /did not test the files/],
    ['a GitHub run of another parent', {}, { parent: 'd'.repeat(40) }, /did not test the files/],
    ['a part that was never stored', {}, { jobs: 2 }, /had 2 parts, 1 are stored/],
    ['no run id', { run: null }, {}, /names no GitHub run/],
  ])('refuses %s', (_, over, w, why) => {
    const r = check(stored(over), w); expect(r.ok).toBe(false); expect(r.problems.join('\n')).toMatch(why);
  });
  it('refuses a core file without a result, an empty list, a missing folder and an unreachable GitHub', () => {
    expect(check(stored(), {}, [...files, 'tests/new.test.js']).problems[0]).toMatch(/1 core files have no result there: tests\/new\.test\.js/);
    expect(check(stored(), {}, []).ok).toBe(false);
    expect(check(path.join(os.tmpdir(), 'ukit-suite-evidence-none')).problems[0]).toMatch(/no readable summary/);
    expect(checkSuiteEvidence({ root: '/', dir: stored(), files, ask: () => { throw new Error('offline'); } }).problems).toEqual(['cannot be checked: offline']);
  });
});
