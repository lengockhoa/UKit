// @test-size small
// A suite whose queued part was rescued by a second GitHub run counts under the same rule suite.mjs uses; nothing else is weakened.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { workflowText } from '../../.github/ci/full-suite/suite.mjs';
import { checkSuiteEvidence, workflowBlob } from '../../scripts/release/suite-evidence.mjs';

const roots = []; afterEach(() => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); });
const HEAD = 'a'.repeat(40); const files = ['tests/a.test.js', 'tests/b.test.js'];
const PARTS = ['linux1', 'mac1', 'mac2', 'tools', 'handoff'];
const WF = '.github/workflows/cross-platform-ci.yml';
const TEMPLATE = fs.readFileSync(new URL('../../.github/ci/full-suite/workflow.yml', import.meta.url), 'utf8');
const MAIN = 7; const RESCUE = 8;
const job = (name, conclusion = 'success', steps = 15) => ({ name, status: 'completed', conclusion, steps: Array.from({ length: steps }) });
const cancelled = (name) => job(name, 'cancelled', 0);

/** `never`: parts stored under rescue/ only. */
function stored({ never = ['mac2'], rescueHead = HEAD, rescueDirs = never, runsJson, summary = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-suite-rescue-')); roots.push(dir);
  const put = (f, v) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), JSON.stringify(v)); };
  const own = { linux1: [files[0]], mac1: [], mac2: [files[1]], tools: [], handoff: [] };
  for (const part of PARTS) {
    if (never.includes(part) && !rescueDirs.includes(part)) continue;
    const base = never.includes(part) ? 'rescue/' : '';
    put(`${base}${part}/plan.json`, { part, head: base ? rescueHead : HEAD, inventory: files, files: own[part], quiet: [] }); put(`${base}${part}/exit.json`, 0);
    put(`${base}${part}/report.json`, { testResults: own[part].map((f) => ({ name: `/work/repo/${f}`, status: 'passed', assertionResults: [{ status: 'passed', fullName: 'works' }] })), ...(part === 'handoff' ? { nodeTest: { pass: 3, fail: 0 } } : {}) });
  }
  put('runs.json', runsJson ?? [{ dir: '', id: MAIN, done: PARTS.filter((p) => !never.includes(p)), never }, { dir: 'rescue', id: RESCUE, done: never, never: [] }]);
  put('summary.json', { head: HEAD, run: MAIN, rescueRun: RESCUE, verdict: 'PASS', parts: PARTS, ...summary });
  return dir;
}
const blob64 = (order) => Buffer.from(workflowText(TEMPLATE, 1, 2, order)).toString('base64');
const RESCUE_ORDER = ['mac2', 'mac1']; // not the canonical order: GitHub's job order decides
const world = ({ main, second, mainSha = 'b'.repeat(40), secondSha = 'c'.repeat(40), secondBlob = workflowBlob(RESCUE_ORDER, undefined, PARTS), secondOrder = RESCUE_ORDER } = {}) => (cmd, args) => {
  if (cmd === 'git') return args[0] === 'rev-parse' ? HEAD : '';
  if (args[0] === 'run') {
    const id = Number(args[2]);
    const run = id === MAIN ? main : second;
    return JSON.stringify({ status: 'completed', conclusion: run.conclusion, headSha: id === MAIN ? mainSha : secondSha, jobs: run.jobs });
  }
  if (args[1].includes('/git/blobs/')) return JSON.stringify({ content: blob64(secondOrder) });
  const sha = args[1].endsWith(mainSha) ? workflowBlob(PARTS) : secondBlob;
  return JSON.stringify({ parents: [{ sha: HEAD }], files: [{ filename: WF, sha }] });
};
const okMain = { conclusion: 'failure', jobs: [job('linux1'), job('mac1'), cancelled('mac2'), job('tools'), job('handoff')] };
const okSecond = { conclusion: 'failure', jobs: [cancelled('mac1'), job('mac2')] }; // job order differs from the matrix order in the workflow
const check = (dir, w = {}) => checkSuiteEvidence({ root: '/', dir, files: null, ask: world({ main: okMain, second: okSecond, ...w }) });
const refused = (r, why) => { expect(r.ok).toBe(false); expect(r.problems.join('\n')).toMatch(why); };

describe('checkSuiteEvidence with a rescue run', () => {
  it('accepts a part that only the rescue run served', () => {
    expect(check(stored())).toMatchObject({ ok: true, run: MAIN, problems: [] });
  });
  it('accepts a rescue run that also finished a part the first run served', () => {
    const second = { conclusion: 'success', jobs: [job('mac2'), job('mac1')] };
    const w = { second, secondBlob: workflowBlob(RESCUE_ORDER, undefined, PARTS) };
    expect(check(stored(), w).ok).toBe(true);
  });
  it('refuses a rescue part that is not listed in never', () => {
    // mac1 is in rescue/ only; runs.json lists mac2 alone as never
    const dir = stored({ never: ['mac2', 'mac1'] }); const runs = JSON.parse(fs.readFileSync(path.join(dir, 'runs.json'), 'utf8'));
    runs[0].never = ['mac2']; fs.writeFileSync(path.join(dir, 'runs.json'), JSON.stringify(runs));
    refused(check(dir), /stored are/);
  });
  it('refuses a never part whose first-run job did get a machine', () => {
    refused(check(stored(), { main: { conclusion: 'success', jobs: [job('linux1'), job('mac1'), job('mac2'), job('tools'), job('handoff')] } }), /gave a machine to a part that the rescue run replaced/);
  });
  it('refuses a rescue run that did not finish', () => {
    refused(check(stored(), { second: { conclusion: 'cancelled', jobs: [cancelled('mac2'), cancelled('mac1')] } }), /did not finish mac2/);
  });
  it('refuses a rescue run with a failed job', () => {
    refused(check(stored(), { second: { conclusion: 'failure', jobs: [job('mac2'), job('mac1', 'failure')] } }), /rescue run 8 had a failed job: mac1/);
  });
  it('refuses a first run in which a part outside never failed', () => {
    refused(check(stored(), { main: { conclusion: 'failure', jobs: [job('linux1', 'failure'), job('mac1'), cancelled('mac2'), job('tools'), job('handoff')] } }), /GitHub run 7 ended as failure/);
    refused(check(stored(), { main: { conclusion: 'failure', jobs: [job('linux1'), job('mac1', 'cancelled', 3), cancelled('mac2'), job('tools'), job('handoff')] } }), /GitHub run 7 ended as failure/);
  });
  it('refuses a rescue run of another commit or another workflow', () => {
    refused(check(stored(), { secondBlob: 'e'.repeat(40) }), /GitHub run 8 did not test the files/);
    refused(check(stored(), { secondBlob: workflowBlob(['mac1', 'mac2'], undefined, PARTS) }), /GitHub run 8 did not test the files/);
  });
  it('refuses a rescue part that tested another commit, and runs.json that disagrees with summary.json', () => {
    refused(check(stored({ rescueHead: 'd'.repeat(40) })), /mac2 tested another commit/);
    refused(check(stored({ summary: { rescueRun: 99 } })), /runs\.json does not match/);
  });
  it('refuses a never part whose rescue result is missing, also when a top-level copy of it is stored', () => {
    refused(check(stored({ rescueDirs: [] })), /no readable passing result for mac2/);
    const dir = stored({ rescueDirs: [] });
    fs.mkdirSync(path.join(dir, 'mac2'));
    for (const f of ['plan.json', 'exit.json', 'report.json']) fs.copyFileSync(path.join(dir, 'mac1', f), path.join(dir, 'mac2', f));
    const r = check(dir);
    refused(r, /no readable passing result for mac2/);
    expect(r.problems.join('\n')).toMatch(/mac2 never had a machine in GitHub run 7, yet a result of its own is stored/);
  });
  it('refuses a rescue result without a report or with a non-zero exit', () => {
    const dir = stored(); fs.writeFileSync(path.join(dir, 'rescue/mac2/exit.json'), '1');
    refused(check(dir), /no readable passing result for mac2/);
  });
});

describe('checkSuiteEvidence without a rescue', () => {
  const plain = () => stored({ never: [] });
  const w = { main: { conclusion: 'success', jobs: PARTS.map((n) => job(n)) }, mainSha: 'b'.repeat(40) };
  it('still accepts a complete first run, with or without a rescue run that was not needed', () => {
    expect(check(plain(), w).ok).toBe(true);
  });
  it('still refuses a first run that is not a success, and a missing part, as before', () => {
    refused(check(plain(), { ...w, main: { conclusion: 'cancelled', jobs: PARTS.map((n) => job(n)) } }), /ended as cancelled/);
    refused(check(stored({ never: [], summary: {} }), { ...w, main: { conclusion: 'success', jobs: PARTS.slice(1).map((n) => job(n)) } }), /had the parts mac1 mac2 tools handoff/);
  });
  it('refuses a part with no stored result when runs.json lists no never part', () => {
    const dir = stored({ never: ['mac2'] }); const runs = JSON.parse(fs.readFileSync(path.join(dir, 'runs.json'), 'utf8'));
    runs[0].never = []; fs.writeFileSync(path.join(dir, 'runs.json'), JSON.stringify(runs));
    refused(check(dir, w), /stored are/);
  });
});
