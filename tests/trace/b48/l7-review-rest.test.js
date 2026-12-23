// @test-size medium
// V5-07 the review next to the rest of the task: the accepted master it was made for, the dependents of a fix, the hosts it runs on, and
// what is shown when a review cannot reach a result. Plan: 10 cases; a scripted `codex` answers call N with r<N>.json; temp dirs go in afterEach.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedGitRepo } from '../../helpers/gitSeed.js';
import { runMission } from '../../../src/cli/commands/mission.js';
import * as sol from '../../../template_project/.claude/ukit/runtime/sol-review.mjs';
import { runHook } from '../../../template_project/.claude/hooks/owner-stop-gate.mjs';
import * as hooks from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { classifyFailure } from '../../../template_project/.claude/ukit/runtime/sol-advisor.mjs';

const FAKE = `#!/usr/bin/env node
const fs = require('fs'); const path = require('path'); const a = process.argv.slice(2); const val = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
if (a[0] !== 'exec') process.exit(0);
const dir = process.env.FAKE_DIR; const input = fs.readFileSync(0, 'utf8'); const n = fs.readdirSync(dir).filter((f) => f.startsWith('call-')).length + 1; const b = val('-C'); let files = '';
if (b) for (const f of fs.readdirSync(b)) if (fs.statSync(path.join(b, f)).isFile()) files += fs.readFileSync(path.join(b, f), 'utf8');
fs.writeFileSync(path.join(dir, 'call-' + n + '.txt'), input + files);
let r; try { r = JSON.parse(fs.readFileSync(path.join(dir, 'r' + n + '.json'), 'utf8')); } catch { r = { verdict: 'PENDING' }; }
if (r.__exit) { console.error(r.__exit); process.exit(1); }
fs.writeFileSync(val('-o'), r.__raw !== undefined ? r.__raw : JSON.stringify(r));
`;
const RUNNER = fileURLToPath(new URL('../../../template_project/.claude/ukit/runtime/sol-review.mjs', import.meta.url)); const ROOT = fileURLToPath(new URL('../../../', import.meta.url)); const slice = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/evidence/v5-b48-l7-review-slice.json'), 'utf8')); const SID = 's1'; let tmp; let fdir; let saved; let step = 0;
const put = (rel, text) => { const f = path.join(tmp, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const next = (r) => fs.writeFileSync(path.join(fdir, `r${step += 1}.json`), JSON.stringify(r)); const calls = () => fs.readdirSync(fdir).filter((f) => f.startsWith('call-')).length; const sent = (n) => fs.readFileSync(path.join(fdir, `call-${n}.txt`), 'utf8');
const F = (o = {}) => ({ ref: 'new', status: 'open', severity: 'major', blocking: true, root_cause: 'add() drops the sign', issue: 'add(1, 2) returns -1', evidence: 'src/add.js line 1', new_evidence: '', verify: 'call add(1, 2)', ...o }); const V = (verdict, findings = []) => ({ verdict, grounds: ['read the diff'], findings });
const final = (extra = {}) => sol.runReview({ projectRoot: tmp, sessionId: SID, phase: 'final', ...extra });
const cli = async (...argv) => { const lines = []; process.exitCode = 0; await runMission({ projectRoot: tmp, argv, log: (l) => lines.push(l), sessionKey: SID }); const code = process.exitCode || 0; process.exitCode = 0; return { out: lines.join('\n'), code }; };
const say = (prompt) => hooks.captureStep({ projectRoot: tmp, payload: { session_id: SID, prompt }, engine: 'claude' });
const task = () => sol.readSolState(tmp, SID).tasks.T1; const route = (o = {}) => put(`.ukit/storage/cache/route-state/${SID}.json`, JSON.stringify({ sessionId: SID, engine: 'claude', taskInstanceId: 'T1', ...o }));
const accept = (id) => [{ id, decision: 'ALREADY_RESOLVED', evidence: 'src/add.js now returns a + b; add(1, 2) is 3', action: 'fixed' }];

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-solrest-'))); step = 0; fdir = path.join(tmp, 'fake'); fs.mkdirSync(fdir); fs.mkdirSync(path.join(tmp, 'bin'));
  fs.writeFileSync(path.join(tmp, 'bin/codex'), FAKE, { mode: 0o755 }); if (process.platform === 'win32') fs.writeFileSync(path.join(tmp, 'bin/codex.cmd'), '@node "%~dp0codex" %*\r\n');
  put('.gitignore', 'fake/\nbin/\n.ukit/\n'); put('src/add.js', 'export const add = (a, b) => a - b;\n'); put('src/total.js', "import { add } from './add.js';\nexport const total = (v) => v.reduce(add, 0);\n"); seedGitRepo(tmp);
  saved = { ...process.env }; process.env.PATH = `${path.join(tmp, 'bin')}${path.delimiter}${saved.PATH}`; process.env.FAKE_DIR = fdir; process.env.UKIT_HOST = 'claude-code';
  sol.writeActivation(tmp, { sessionId: SID, goal: 'fix add', details: {} }); sol.bindActivation(tmp, { sessionId: SID, taskInstanceId: 'T1' }); route();
});
afterEach(() => { process.env = saved; process.exitCode = 0; fs.rmSync(tmp, { recursive: true, force: true }); });

describe('V5-07 the review and the rest of the task', () => {
  it('V5-07:300 a decision holds for the master and the diff it was made on; new steering or a new diff is reviewed again', async () => {
    await say('1. Fix add() in src/add.js.\n2. Keep total() in src/total.js correct.\n'); put('src/add.js', 'export const add = (a, b) => a + b;\n');
    next(V('ĐẠT')); expect(await final()).toMatchObject({ status: 'done', verdict: 'ĐẠT' }); expect(await final()).toMatchObject({ status: 'no-material-change' }); expect(calls()).toBe(1);
    await say('Also add subtract() to src/add.js.'); next(V('CẦN SỬA', [F({ issue: 'subtract() is missing', root_cause: 'the later request is not in the diff' })])); expect(await final()).toMatchObject({ status: 'done', verdict: 'CẦN SỬA' });
    expect(sent(1)).not.toContain('Also add subtract()'); expect(sent(2)).toContain('Also add subtract() to src/add.js.'); expect(sent(2)).toContain('1. Fix add() in src/add.js.');
    const [a, b] = task().jobs.map((j) => j.scopeRef); expect(a.requirements).toEqual(['R-1', 'R-2']); expect(b.promptId).not.toBe(a.promptId);
    put('src/add.js', 'export const add = (a, b) => a + b;\nexport const subtract = (a, b) => a - b;\n'); next(V('ĐẠT', [F({ ref: task().review.final.findings[0].id, status: 'closed' })])); expect(await final({ counter: accept(task().review.final.findings[0].id) })).toMatchObject({ verdict: 'ĐẠT' }); expect(sent(3)).toContain('+export const subtract');
  }, 60_000);

  it('V5-07:430 a finding that is fixed and accepted leaves the dependent requirement open until its own check ran again', async () => {
    await say('1. Fix add() in src/add.js.\n2. Keep total() in src/total.js correct.\n'); const check = 'node -e 0';
    expect((await cli('verify', 'AC-2', 'test', check, '--run', '--files', 'src/total.js,src/add.js')).code).toBe(0);
    put('note.txt', 'work\n'); next(V('CẦN SỬA', [F()])); await final(); const [id] = task().review.final.findings.map((f) => f.id);
    put('src/add.js', 'export const add = (a, b) => a + b;\n'); expect((await cli('verify', 'AC-1', 'test', check, '--run', '--files', 'src/add.js')).code).toBe(0);
    next(V('ĐẠT', [F({ ref: id, status: 'closed' })])); expect(await final({ counter: accept(id) })).toMatchObject({ verdict: 'ĐẠT' }); expect(task().review.final.findings[0].status).toBe('VERIFIED');
    let r = await cli('close-check'); expect(r.code).toBe(1); expect(r.out).toContain('R-2: stale evidence (src/add.js)'); expect(r.out).not.toMatch(/R-1: /);
    expect((await cli('verify', 'AC-2', 'test', check, '--run', '--files', 'src/total.js,src/add.js')).code).toBe(0); r = await cli('close-check'); expect(r.code).toBe(0); expect(calls()).toBe(2);
  }, 60_000);

  it('V5-07:295 a broken setting falls back to the default, a missing route stops the review before the reviewer, and both recover', async () => {
    const standard = sol.readSolReviewConfig(tmp); put('.ukit/storage/config.json', '{ broken'); expect(sol.readSolReviewConfig(tmp)).toEqual(standard);
    put('.ukit/storage/config.json', JSON.stringify({ solReview: { maxRounds: 'many', timeoutMs: -5 } })); expect(sol.readSolReviewConfig(tmp)).toMatchObject({ maxRounds: 3, timeoutMs: standard.timeoutMs }); expect(standard.timeoutMs).toBeGreaterThan(0);
    const file = path.join(tmp, `.ukit/storage/cache/route-state/${SID}.json`); put('src/add.js', 'export const add = (a, b) => a + b;\n');
    fs.writeFileSync(file, '{ half'); expect((await final()).reason).toMatch(/^route-unverified/); route({ sessionId: 'someone-else' }); expect((await final()).reason).toMatch(/^route-unverified/); expect(calls()).toBe(0);
    route(); next(V('ĐẠT')); expect(await final()).toMatchObject({ status: 'done', verdict: 'ĐẠT' }); expect(calls()).toBe(1);
  }, 60_000);

  it('V5-07:311 a refused or unusable answer is kept as what it was, says what to do next, and the next good answer is taken', async () => {
    put('src/add.js', 'export const add = (a, b) => a + b;\n'); const seen = []; const shown = [];
    for (const r of [{ __raw: 'not json' }, V('CẦN SỬA', [F({ severity: 'huge' })]), { __exit: 'stream error: usage limit reached' }]) { next(r); const x = await final(); const j = task().jobs.at(-1); shown.push(sol.reviewerStatus(sol.readSolState(tmp, SID))); seen.push([x.status, j.status, Boolean(j.reason), Boolean(j.endedAt)]); expect(task().final?.verdict ?? null).toBeNull(); }
    expect(seen.map((x) => x.slice(1))).toEqual([['rejected', true, true], ['rejected', true, true], ['failed', true, true]]); expect(shown.map((x) => x.state)).toEqual(['failed', 'failed', 'unavailable']); expect(shown[0].nextAction).toMatch(/^The last final review gave no usable answer \(.+\): run it again/); expect(shown[2].nextAction).toBe('Reviewer unavailable (quota): continue with your own verification.'); expect(classifyFailure("You've hit your usage limit.")).toBe('quota');
    put('src/add.js', 'export const add = (a, b) => b + a;\n'); next(V('ĐẠT')); expect(await final()).toMatchObject({ status: 'done', verdict: 'ĐẠT' }); expect(sol.reviewerStatus(sol.readSolState(tmp, SID)).state).toBe('done');
  }, 60_000);

  it('V5-07:339 the open decision is shown with its finding, and doing what it says ends it', async () => {
    put('src/add.js', 'export const add = (a, b) => a * b;\n'); next(V('CẦN SỬA', [F()])); await final(); const [id] = task().review.final.findings.map((f) => f.id);
    expect(sol.reviewerStatus(sol.readSolState(tmp, SID))).toMatchObject({ state: 'findings-open', nextAction: expect.stringContaining(id) }); const asked = await final(); expect(asked).toMatchObject({ status: 'counter-review-required', ids: [id] }); expect(asked.findings[0]).toMatchObject({ id }); expect(calls()).toBe(1);
    put('src/add.js', 'export const add = (a, b) => a + b;\n'); next(V('ĐẠT', [F({ ref: id, status: 'closed' })])); expect(await final({ counter: accept(asked.ids[0]) })).toMatchObject({ verdict: 'ĐẠT' }); expect(sol.reviewerStatus(sol.readSolState(tmp, SID))).toMatchObject({ state: 'done' });
  }, 60_000);
});

describe('V5-07 where the reviewer can run', () => {
  it('V5-07:218 the reviewer program is checked before anything is asked of it, and the first missing part is named', async () => {
    const good = { '--version': { status: 0, stdout: 'codex-cli 9' }, exec: { status: 0, stdout: '--output-schema --sandbox' }, login: { status: 0, stdout: 'Logged in' } }; const home = path.join(tmp, 'home/.codex'); fs.mkdirSync(home, { recursive: true });
    const env = { ...process.env, CODEX_HOME: home, HOME: path.join(tmp, 'home'), UKIT_HARNESS: '' }; const run = async (over, alias = true) => { fs.writeFileSync(path.join(home, 'config.toml'), alias ? '[models.unic-sol]\nx = 1\n' : ''); const asked = []; const r = await sol.preflight({ projectRoot: tmp, env, spawn: async (_c, a) => { const probe = a.includes('--model'); asked.push(probe ? 'probe' : a[0]); return probe ? { status: 0, stdout: 'OK' } : { ...good, ...over }[a[0]]; } }); return [r.code, asked.join(' ')]; };
    expect(await run({ '--version': { error: new Error('ENOENT') } })).toEqual(['codex-cli-missing', '--version']); expect(await run({ exec: { status: 0, stdout: '--sandbox' } })).toEqual(['codex-cli-unsupported', '--version exec']);
    expect(await run({ login: { status: 1, stdout: 'Not logged in' } })).toEqual(['unauthenticated', '--version exec login']); expect(await run({}, false)).toEqual(['alias-missing', '--version exec login']); expect(await run({})).toEqual(['ok', '--version exec login probe']);
  });

  it('V5-07:072 the hand-off keeps the known differences: hosts without the Claude Code gate get the advisor only, and Windows starts the .cmd program', async () => {
    const can = (env) => { const c = sol.adapterCapabilities(env); return [c.engine, c.advisor.supported, c.planFinalReview.supported]; };
    expect([{ UKIT_HARNESS: 'claude-code' }, { UKIT_HARNESS: 'omp' }, { UKIT_HARNESS: 'codex' }, {}].map(can)).toEqual([['claude', true, true], ['omp', true, false], ['codex', true, false], [null, true, false]]);
    for (const h of ['omp', 'codex']) expect((await sol.preflight({ projectRoot: tmp, env: { ...process.env, UKIT_HARNESS: h }, spawn: async () => { throw new Error('never asked'); } })).code).toBe('not-claude-code');
    put('src/add.js', 'export const add = (a, b) => a + b;\n'); const real = Object.getOwnPropertyDescriptor(process, 'platform'); const started = []; const spawn = (cmd, args, opts) => { started.push([cmd, args.slice(0, 5), opts.shell]); throw new Error('recorded'); };
    for (const platform of ['win32', 'linux']) { Object.defineProperty(process, 'platform', { ...real, value: platform }); try { await final({ spawn, question: `on ${platform}` }); } catch { /* the recorder never starts a program */ } finally { Object.defineProperty(process, 'platform', real); } }
    expect(started).toEqual([['cmd.exe', ['/d', '/s', '/c', 'codex', 'exec'], false], ['codex', expect.arrayContaining(['exec']), false]]);
  }, 60_000);

  it('V5-07:133 on omp and Codex an advisor finding is decided, the code is changed and the check closes the task as on Claude Code', async () => {
    await say('1. Fix add() in src/add.js.\n'); const seen = {}; const own = { 'claude-code': 'CLAUDE_CODE_SESSION_ID', omp: 'OMP_SESSION_ID', codex: 'CODEX_SESSION_ID' };
    for (const [host, key] of Object.entries(own)) {
      const env = { ...process.env, UKIT_HARNESS: host, UKIT_HOST: host, CLAUDE_PROJECT_DIR: tmp }; for (const k of [...Object.values(own), 'CLAUDE_SESSION_ID', 'CLAUDECODE']) delete env[k]; env[key] = SID;
      const advise = (...a) => { const r = spawnSync(process.execPath, [RUNNER, 'advise', ...a, '--json'], { cwd: tmp, env, encoding: 'utf8', timeout: 60_000 }); return { code: r.status, ...JSON.parse(r.stdout) }; };
      put('src/add.js', `export const add = (a, b) => a - b; // ${host}\n`); next({ assessment: 'adjust', summary: 'the sign is wrong', items: [{ kind: 'critical', title: `sign on ${host}`, why: 'add(1, 2) is -1', evidence: 'src/add.js line 1', fix: 'a + b', confidence: 'confirmed' }] });
      const a = advise('--stage', 'debugging', '--question', `Is add right on ${host}?`); const id = a.items?.[0]?.id;
      put('src/add.js', `export const add = (a, b) => a + b; // ${host}\n`); const before = await cli('close-check'); const ran = await cli('verify', 'AC-1', 'test', 'node -e 0', '--run', '--files', 'src/add.js'); const after = await cli('close-check');
      next({ assessment: 'on-track', summary: 'fixed', items: [] }); const b = advise('--stage', 'completion', '--question', `Fixed on ${host}?`, '--resolve', id); const other = advise('--question', 'x', '--session', 'someone-else');
      seen[host] = [a.status, /^F-/.test(id ?? ''), before.code, ran.code, after.code, b.status, sent(calls()).includes(`${id} [critical, RESOLVED]`), other.status];
    }
    expect(seen['claude-code']).toEqual(['done', true, 1, 0, 0, 'done', true, 'usage']); expect(seen.omp).toEqual(seen['claude-code']); expect(seen.codex).toEqual(seen['claude-code']);
  }, 120_000);

  it('V5-07:131 each thing the slice record says must come first really stops the next step while it is missing', async () => {
    const need = slice.dependencies.map((d) => [d.before, d.otherwise]); const seen = []; const edit = () => runHook({ projectRoot: tmp, env: { CLAUDE_PROJECT_DIR: tmp }, payload: { hook_event_name: 'PreToolUse', session_id: SID, tool_name: 'Edit', tool_input: { file_path: path.join(tmp, 'src/add.js') } } });
    for (const d of slice.dependencies) expect(fs.existsSync(path.join(ROOT, d.owner)), d.owner).toBe(true);
    await say('1. Fix add() in src/add.js.\n'); put('note.txt', 'work\n'); next(V('CẦN SỬA', [F()])); const [f] = (await final()).findings;
    seen.push(['primary decision', (await final({ counter: accept('R-00000000') })).reason]); seen.push(['primary decision', (await final({ counter: [{ ...accept(f.id)[0], evidence: '' }] })).reason]);
    await say('STOP'); seen.push(['code changes', (await edit()).stderr]); await say('Tiếp tục sửa src/add.js'); expect((await edit()).stderr).toBe('');
    expect((await cli('verify', 'AC-1', 'test', 'node -e 0', '--run', '--files', 'src/add.js')).code).toBe(0); put('src/add.js', 'export const add = (a, b) => a + b;\n'); seen.push(['affected verification', (await cli('close-check')).out]);
    seen.push(['closing the finding', (await final()).status]); expect(calls()).toBe(1);
    expect(seen.map((x) => x[0])).toEqual(need.map((x) => x[0])); seen.forEach(([, got], i) => expect(got).toContain(need[i][1]));
    next(V('ĐẠT', [F({ ref: f.id, status: 'closed' })])); expect(await final({ counter: accept(f.id) })).toMatchObject({ verdict: 'ĐẠT' }); expect((await cli('verify', 'all', 'test', 'node -e 0', '--run', '--files', 'src/add.js')).code).toBe(0); expect((await cli('close-check')).code).toBe(0);
  }, 60_000);

  it('V5-07:135 closing a finding changes only what its callers read as open advice; task, identity and binding stay as they were', async () => {
    expect(slice.relatedBehaviour.map((r) => r.caller).sort()).toEqual(Object.keys(slice.callers).sort()); process.env.CLAUDE_CODE_SESSION_ID = SID; process.env.UKIT_HARNESS = 'claude-code';
    const view = () => { const o = sol.solObligations(tmp, SID, 'T1'); return { open: o.advisory.map((x) => [x.id, x.phase]), active: o.active, identity: sol.hostIdentity(process.env), task: sol.readSolState(tmp, SID).activeTaskId }; };
    put('note.txt', 'work\n'); const start = view(); next(V('CẦN SỬA', [F(), F({ severity: 'minor', blocking: false, root_cause: 'name', issue: 'a name is short' })])); const r = await final(); const major = r.findings.find((x) => x.severity === 'major');
    const raised = view(); expect(raised).toEqual({ ...start, open: [[major.id, 'final']] }); put('src/add.js', 'export const add = (a, b) => a + b;\n'); expect(view()).toEqual(raised);
    next(V('ĐẠT', r.findings.map((f) => F({ ref: f.id, status: 'closed', severity: f.severity })))); expect((await final({ counter: r.findings.flatMap((f) => accept(f.id)) })).verdict).toBe('ĐẠT'); expect(view()).toEqual(start); expect(start).toMatchObject({ open: [], active: true, identity: { id: SID, engine: 'claude' }, task: 'T1' });
    const closed = JSON.stringify(task().review); sol.bindActivation(tmp, { sessionId: SID, taskInstanceId: 'T1' }); expect(JSON.stringify(task().review)).toBe(closed); expect(view()).toEqual(start);
  }, 60_000);
});
