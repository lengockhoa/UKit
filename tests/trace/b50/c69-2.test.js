// @test-size large
// V5-10 and V5-20 rows: the candidate-drift rule cut clause by clause, the final claim audit (`mission close-check`) with
// its inputs, failures and attribution, results in five states, a release that closes on its own proof, a provider call
// whose answer is lost, and the outcome of the language group in the owner's report. Real CLI and runtime. Plan: 7 cases.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanRoots, mkRoot, setup } from '../../mission/_wp3-helpers.js';
import { runMission } from '../../../src/cli/commands/mission.js';
import { missionDir, readActive, readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { nextStep, readPlan, renderPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { checkOwnerReport } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { load, openRows, render, REPORT } from '../../../scripts/release/final-report.mjs';

const REPO = path.resolve(import.meta.dirname, '../../..');
const HERE = import.meta.dirname;
const HOST_ENV = ['CLAUDE_CODE_SESSION_ID', 'CLAUDE_SESSION_ID', 'CODEX_THREAD_ID', 'CODEX_SESSION_ID', 'CODEX_SANDBOX', 'OMP_SESSION_ID', 'PI_SESSION_ID', 'UKIT_HARNESS'];
beforeEach(() => { for (const k of HOST_ENV) vi.stubEnv(k, ''); });
afterEach(() => { vi.unstubAllEnvs(); cleanRoots(); process.exitCode = 0; });

const cliAt = (projectRoot) => async (sessionKey, ...argv) => {
  const lines = []; process.exitCode = 0;
  await runMission({ projectRoot, argv, log: (l) => lines.push(String(l)), sessionKey });
  const code = process.exitCode || 0; process.exitCode = 0;
  return { code, out: lines.join('\n') };
};
const audit = async (cli, session, ...flags) => { const r = await cli(session, 'close-check', '--json', ...flags); return { code: r.code, ...JSON.parse(r.out) }; };
const started = async (text) => {
  const root = mkRoot(); const cli = cliAt(root);
  expect((await cli('s1', 'capture', text)).code).toBe(0);
  return { root, cli, missionId: readActive(root).sessions.s1.missionId };
};
const plan = async (c) => {
  const file = path.join(c.root, 'plan.json'); fs.writeFileSync(file, JSON.stringify({ objective: 'ship', milestones: [{ id: 'M1', title: 'fix' }] }));
  expect((await c.cli('s1', 'plan', 'set', file)).code).toBe(0);
};
const ok = async (c, ...argv) => { const r = await c.cli('s1', ...argv); expect([argv.join(' '), r.code]).toEqual([argv.join(' '), 0]); return r; };

describe('the candidate-drift rule is as large as its contract', () => {
  const CONTRACT = {
    untouched: 'closable',
    'edited after the run': 'stale: candidate-changed',
    'verified diff committed': 'closable',
    'other content committed': 'stale: candidate-changed',
    'another file than the bound one edited': 'closable',
    'the bound file edited': 'stale: src/a.js',
    'recorded before candidates existed': 'closable',
  };
  // [part, file, text taken out, what stands there instead, clauses that must then fail]
  const CUTS = [
    ['bound files decide', 'evidence.mjs', 'if (hashed.length) {', 'if (false) {', ['another file than the bound one edited', 'the bound file edited']],
    ['no recorded candidate', 'evidence.mjs', "if (!rec || typeof rec !== 'object') return null;", '', ['recorded before candidates existed']],
    ['same candidate', 'evidence.mjs', 'if (rec.head === current.head && rec.dirtySha === current.dirtySha) return null;', '', ['untouched']],
    ['same content, new commit', 'evidence.mjs', '=== rec.dirtySha) return null;', '=== rec.dirtySha) { /* cut */ }', ['verified diff committed']],
    ['the drift itself', 'evidence.mjs', "return { reason: 'candidate-changed', files: [] };", 'return null;', ['edited after the run', 'other content committed']],
    ['candidate recorded without files', 'graph.mjs', 'evidence.candidate || (root ? candidateOf(root) : null)', 'evidence.candidate || null', ['edited after the run', 'other content committed']],
    ['the audit asks', 'closure.mjs', 'if (counted.every((e) => verdicts[evs.indexOf(e)]))', 'if (false)', ['edited after the run', 'other content committed', 'the bound file edited']],
    ['the audit says why', 'closure.mjs', ', ...(o.reason ? { reason: o.reason } : {}) }); continue; }', ' }); continue; }', ['edited after the run', 'other content committed']],
  ];

  it('V5-10:113 the whole rule meets every clause, and each part taken out alone costs exactly the clauses it is there for', () => {
    const base = mkRoot(); let n = 0;
    const copy = path.join(base, 'ukit'); fs.cpSync(path.join(REPO, 'template_project/.claude/ukit'), copy, { recursive: true });
    const failing = () => {
      const work = path.join(base, `w${n += 1}`);
      const r = spawnSync(process.execPath, [path.join(HERE, '_c69-drift-contract.mjs'), path.join(copy, 'runtime'), work], { encoding: 'utf8', timeout: 120_000 });
      expect(r.status, r.stderr).toBe(0);
      const seen = JSON.parse(r.stdout); expect(Object.keys(seen)).toEqual(Object.keys(CONTRACT));
      return Object.keys(CONTRACT).filter((k) => seen[k] !== CONTRACT[k]);
    };
    expect(failing()).toEqual([]);
    for (const [part, file, from, to, clauses] of CUTS) {
      const f = path.join(copy, 'runtime/mission', file); const whole = fs.readFileSync(f, 'utf8');
      expect(whole.split(from).length, part).toBe(2);
      fs.writeFileSync(f, whole.replace(from, () => to));
      expect(failing(), part).toEqual(clauses);
      fs.writeFileSync(f, whole);
    }
  }, 300_000);
});

describe('the final claim audit', () => {
  it('V5-10:210 every supported form of close-check keeps its answer and exit code, and a refused audit closes nothing', async () => {
    // no mission: refused, and nothing is created by asking
    const empty = mkRoot(); const bare = cliAt(empty);
    expect(await bare('s1', 'close-check')).toEqual({ code: 1, out: '[UKit] mission close-check: not-closable (0/0 requirement(s) satisfied)' });
    expect(await audit(bare, 's1', '--close')).toMatchObject({ code: 1, status: 'no-mission', missionId: null, goalClosed: false });
    expect(fs.readdirSync(empty)).toEqual([]);

    const c = await started('Fix the rounding bug in src/totals.js.');
    fs.mkdirSync(path.join(c.root, 'src')); const file = path.join(c.root, 'src/totals.js'); fs.writeFileSync(file, 'wrong');
    await ok(c, 'dispatch', 'start', 'd1', 'Fix src/totals.js'); await ok(c, 'dispatch', 'end', 'd1');
    const closes = () => readEvents(c.root, c.missionId).filter((e) => e.kind === 'goal.close').length;
    const refused = async (status, item) => {
      const text = await c.cli('s1', 'close-check', '--close'); const json = await audit(c.cli, 's1', '--close');
      expect([text.code, json.code, json.verdict, json.goalClosed, closes()]).toEqual([1, 1, 'not-closable', false, 0]);
      expect(json.status).toBe(status); expect(json.items).toContain(item);
      expect(text.out.split('\n').slice(0, 2)).toEqual(['[UKit] mission close-check: not-closable (0/1 requirement(s) satisfied)', `[UKit]   - ${json.items[0]}`]);
    };
    const run = [process.execPath, '-e', `"process.exit(require('fs').readFileSync('src/totals.js','utf8') === 'right' ? 0 : 1)"`].join(' ');
    const verify = () => c.cli('s1', 'verify', 'all', 'test', run, '--run', '--files', 'src/totals.js');
    await refused('unverified', 'R-1: no verified AC evidence'); // nothing was run
    expect((await verify()).code).toBe(1); await refused('unverified', 'R-1: no verified AC evidence'); // it ran and failed
    fs.writeFileSync(file, 'right'); expect((await verify()).code).toBe(0);
    fs.writeFileSync(file, 'right, then edited'); await refused('open', 'R-1: stale evidence (src/totals.js)'); // proof of other bytes
    fs.writeFileSync(file, 'right');
    // without --close the same audit passes and still closes nothing
    expect(await c.cli('s1', 'close-check')).toEqual({ code: 0, out: '[UKit] mission close-check: closable (1/1 requirement(s) satisfied)' });
    expect(closes()).toBe(0);
    expect(await audit(c.cli, 's1', '--close')).toMatchObject({ code: 0, verdict: 'closable', status: 'ok', items: [], goalClosed: true });
    expect(closes()).toBe(1);
  }, 60_000);

  it('V5-10:212 V5-10:213 open and accepted work in the audit leads back to its controller and command, and each audit records what asked for it and what it answered', async () => {
    const c = await started('Fix the rounding bug in src/totals.js.'); await plan(c);
    await ok(c, 'controller', 'acquire'); await ok(c, 'plan', 'candidate', 'c1', '1.0.1');
    const goal = /on goal (G-\w+)/.exec((await ok(c, 'dispatch', 'start', 'd1', 'Fix src/totals.js')).out)[1];
    await ok(c, 'job', 'start', 'T-1', 'npm test'); await ok(c, 'plan', 'job', 'start', 'suite', 'full-suite', '--command', 'yarn test');
    // in flight: the audit names the open job; its record holds the goal, the command and the controller that started it
    const open = await audit(c.cli, 's1');
    expect([open.verdict, open.openJobs.map((j) => j.id)]).toEqual(['not-closable', ['T-1']]); expect(open.items).toContain('open job T-1');
    const jobs = () => Object.fromEntries(readPlan(c.root, c.missionId).jobs.map((j) => [j.hostId || j.jobId, j]));
    expect(jobs()).toMatchObject({ 'T-1': { owner: goal, command: 'npm test', candidate: 'c1', status: 'running' }, suite: { by: { session: 's1', generation: 1 }, command: 'yarn test', candidate: 'c1', status: 'running' } });
    // another session can neither finish that work nor become its author
    const other = await c.cli('s2', 'plan', 'job', 'end', 'suite', 'success', 'mine');
    expect(other.code).toBe(1); expect(other.out).toContain('held by session s1, generation 1'); expect(jobs().suite.status).toBe('running');
    await ok(c, 'verify', 'all', 'test', 'true # vitest 4 passed', '--run');
    await ok(c, 'plan', 'job', 'end', 'suite', 'success', 'ok'); await ok(c, 'job', 'end', 'T-1'); await ok(c, 'dispatch', 'end', 'd1');
    // accepted: the audited result names the session, and the run behind it the same session, generation and command
    const done = await audit(c.cli, 's1'); expect([done.verdict, done.openJobs]).toEqual(['closable', []]);
    const run = readEvents(c.root, c.missionId).filter((e) => e.kind === 'verify.run').at(-1);
    expect(done.audit[0].results).toEqual([expect.objectContaining({ acId: 'AC-1', kind: 'test', ref: 'true # vitest 4 passed' })]);
    expect(done.producers).toEqual([{ acId: 'AC-1', kind: 'test', ref: 'true # vitest 4 passed', session: run.data.producer.session }]);
    expect([run.sessionKey, run.data.producer.generation, run.data.invocation]).toEqual(['s1', 1, 'true # vitest 4 passed']);
    expect(jobs().suite).toMatchObject({ by: { session: 's1', generation: 1 }, status: 'success' });
    // the trigger, its input as given, the exit code and the answer of both audits, and nothing else written by them
    await c.cli('s2', 'close-check');
    const asked = readEvents(c.root, c.missionId).filter((e) => e.kind === 'cli.command' && e.data.command.startsWith('close-check'));
    expect(asked.map((e) => [e.sessionKey, e.data.command, e.data.status, e.data.exitCode])).toEqual([['s1', 'close-check --json', 'refused', 1], ['s1', 'close-check --json', 'ok', 0], ['s2', 'close-check', 'ok', 0]]);
    expect(asked[0].data.detail).toContain('"verdict": "not-closable"'); expect(asked[2].data.detail).toContain('closable (1/1 requirement(s) satisfied)');
    const kinds = () => readEvents(c.root, c.missionId).map((e) => e.kind); const before = kinds();
    await c.cli('s1', 'close-check'); expect(kinds()).toEqual([...before, 'cli.command']);
  }, 60_000);
});

describe('results the owner can tell apart', () => {
  it('V5-10:489 active, failed, uncertain and verified work each has its own state in the plan, and only the uncertain one forbids a repeat', async () => {
    const c = await started('Fix the rounding bug in src/totals.js.'); await plan(c); await ok(c, 'plan', 'candidate', 'c1', '1.0.1');
    for (const id of ['active', 'failed', 'verified']) await ok(c, 'plan', 'job', 'start', id, `${id}-check`);
    await ok(c, 'plan', 'job', 'end', 'failed', 'failure', 'exit 1'); await ok(c, 'plan', 'job', 'end', 'verified', 'success', '12 passed');
    await ok(c, 'plan', 'intent', 'uncertain', 'npm publish 1.0.1', 'npm:x@1.0.1');
    const state = () => { const p = readPlan(c.root, c.missionId); return Object.fromEntries([...p.jobs.map((j) => [j.jobId, j.status]), ...p.mutations.map((m) => [m.id, m.status])]); };
    expect(state()).toEqual({ active: 'running', failed: 'failure', verified: 'success', uncertain: 'unknown' });
    const p = readPlan(c.root, c.missionId); const shown = renderPlan(p);
    expect(shown).toMatch(/^- job failed failed-check failure/m); expect(shown).toMatch(/^- job active active-check running/m);
    expect(shown).toContain('next (reconcile-mutation): reconcile uncertain (npm publish 1.0.1) against the real target; never replay'); expect(shown).not.toContain('verified-check');
    // once the target was read the uncertainty is gone, and the failed check is what comes next
    await ok(c, 'plan', 'receipt', 'uncertain', 'success', 'npm:x@1.0.1'); expect(state().uncertain).toBe('success');
    expect(nextStep(readPlan(c.root, c.missionId)).kind).not.toBe('reconcile-mutation');
  }, 60_000);

  it('V5-10:492 a release task stays open on a passed test, an unanswered publish and a bare receipt, and closes on the registry proof; a development task never asks for one', async () => {
    const dev = await started('Fix the rounding bug in src/totals.js.'); await ok(dev, 'verify', 'all', 'test', 'true # vitest 4 passed', '--run');
    const plain = await audit(dev.cli, 's1'); expect([plain.verdict, plain.release]).toEqual(['closable', undefined]);
    const c = await started('Fix the rounding bug in src/totals.js and publish the fix to npm.'); await plan(c);
    const seen = async () => { const r = await audit(c.cli, 's1'); return [r.verdict, r.release?.code, r.release?.unreceipted, r.requirements.satisfied]; };
    await ok(c, 'verify', 'all', 'test', 'true # vitest 4 passed', '--run');
    expect(await seen()).toEqual(['not-closable', 'release-receipt-missing', null, 1]);
    await ok(c, 'plan', 'intent', 'pub', 'npm publish 1.0.1', 'npm:x@1.0.1');
    expect(await seen()).toEqual(['not-closable', 'release-receipt-missing', 'pub', 1]);
    await ok(c, 'plan', 'receipt', 'pub', 'success', 'npm:x@1.0.1');
    expect(await seen()).toEqual(['not-closable', 'release-registry-proof-missing', undefined, 1]);
    await ok(c, 'plan', 'release', '1.0.1', 'latest', '--verified-ref', 'npm view x version = 1.0.1');
    expect(await seen()).toEqual(['closable', undefined, undefined, 1]);
  }, 60_000);
});

describe('language group', () => {
  it('V5-20:364 the provider accepted the call and the caller died before the answer: no second call while that is unknown, then exactly one', async () => {
    const c = await setup(); const sha = 'c'.repeat(64);
    let calls = 0; let accepted; const first = new Promise((resolve) => { accepted = resolve; });
    const server = http.createServer((req, res) => { calls += 1; if (calls === 1) accepted(); else res.end('English representation.'); });
    await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    const url = `http://127.0.0.1:${server.address().port}/`; const children = [];
    const ask = (staleMs, waitMs) => {
      const child = spawn(process.execPath, [path.join(HERE, '_c69-normalize-child.mjs'), c.projectRoot, c.missionId, sha, url, staleMs, waitMs].map(String), { cwd: os.tmpdir(), stdio: ['ignore', 'pipe', 'pipe'] });
      children.push(child); let out = ''; let err = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { err += d; });
      return { child, end: new Promise((resolve) => { child.on('close', (code, signal) => resolve({ code, signal, out, err })); }) };
    };
    const answer = async (a) => { const r = await a.end; expect(r.code, r.err).toBe(0); return JSON.parse(r.out); };
    try {
      const lost = ask(120_000, 0); await first; lost.child.kill('SIGKILL');
      expect(await lost.end).toMatchObject({ signal: 'SIGKILL', out: '' }); expect(calls).toBe(1);
      expect(await answer(ask(120_000, 50))).toEqual({ status: 'pending', produced: false }); expect(calls).toBe(1);
      // three minutes later the reservation of the dead caller has run out: of three callers one asks again
      const dir = path.join(missionDir(c.projectRoot, c.missionId), 'normalized'); const left = path.join(dir, fs.readdirSync(dir).find((f) => f.includes('intent')));
      const old = Date.now() - 180_000; fs.writeFileSync(left, JSON.stringify({ ...JSON.parse(fs.readFileSync(left, 'utf8')), ts: old })); fs.utimesSync(left, old / 1000, old / 1000);
      const rest = await Promise.all([1, 2, 3].map(() => answer(ask(120_000, 20_000))));
      expect(rest.map((r) => [r.status, r.english])).toEqual(Array(3).fill(['accepted', 'English representation.']));
      expect(rest.filter((r) => r.produced)).toHaveLength(1); expect(calls).toBe(2);
      expect(await answer(ask(120_000, 0))).toEqual({ status: 'accepted', english: 'English representation.', produced: false }); expect(calls).toBe(2);
    } finally { for (const child of children) child.kill('SIGKILL'); server.closeAllConnections(); await new Promise((resolve) => { server.close(resolve); }); }
  }, 60_000);

  it('V5-20:486 the owner report states the outcome of the language group in Vietnamese, one line per proven claim, and drops a claim whose proof is open', () => {
    const state = load(REPO); const text = fs.readFileSync(path.join(REPO, REPORT), 'utf8');
    const section = (t) => { const at = t.indexOf('### V5-20 '); return at < 0 ? [] : t.slice(at, t.indexOf('\n## ', at)).split('\n').filter((l) => l.startsWith('- ')).map((l) => l.slice(2)); };
    const claims = state.record.claims.filter((x) => x.ws === '20'); const proven = claims.filter((x) => !openRows(state.ledger, x).length);
    expect(proven.length).toBeGreaterThan(3); expect(section(text)).toEqual(proven.map((x) => x.vi));
    for (const x of proven) { expect(x.vi).toMatch(/[ăâđêôơưạảấầẩậắằặẹẻếềểệịọỏốồổộớờởợụủứừửựỳỵỷỹ]/i); expect(x.refs.length, x.vi).toBeGreaterThan(0); }
    expect(checkOwnerReport({ reply: text, delivery: 'vi' })).toEqual({ ok: true, findings: [] });
    const reopened = structuredClone(state); reopened.ledger['20'].rows[proven[0].row].status = 'gap'; reopened.ledger['20'].rows[proven[0].proves].status = 'gap';
    expect(section(render(REPO, reopened))).not.toContain(proven[0].vi);
  });
});
