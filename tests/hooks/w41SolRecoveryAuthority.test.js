// @test-size medium
// V5-07 wave-4 proofs: Sol advisor failure classes, bounded recovery, preserved results and no granted authority.
// Fake `codex` on PATH with modes (no network).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { seedGitRepo } from '../helpers/gitSeed.js';

const ROOT = path.resolve('.');
const RT = path.join(ROOT, 'template_project/.claude/ukit/runtime');
const adv = await import(pathToFileURL(path.join(RT, 'sol-advisor.mjs')).href);
const journal = await import(pathToFileURL(path.join(RT, 'mission/journal.mjs')).href);

const FAKE = `#!/usr/bin/env node
const fs = require('fs');
const a = process.argv.slice(2);
const val = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
if (a[0] !== 'exec') process.exit(1);
const mode = process.env.FAKE_CODEX_MODE || 'ok';
let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  if (process.env.FAKE_CODEX_LOG) fs.appendFileSync(process.env.FAKE_CODEX_LOG, JSON.stringify({ argv: a, mode }) + '\\n');
  if (mode === 'quota') { process.stderr.write('Error: 429 rate limit: quota exceeded\\n'); process.exit(1); }
  if (mode === 'auth') { process.stderr.write('Error: 401 Unauthorized - not logged in\\n'); process.exit(1); }
  if (mode === 'sleep') { setTimeout(() => process.exit(0), 20000); return; }
  if (mode === 'malformed') { fs.writeFileSync(val('-o'), '{"assessment":"maybe"'); process.exit(0); }
  fs.writeFileSync(val('-o'), process.env.FAKE_ADVICE || JSON.stringify({ assessment: 'on-track', summary: 'Looks aligned.', items: [] }));
  process.exit(0);
});
`;

let tmp; let saved; let log;
const SID = 'sess-w41r';
beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w41rec-')));
  fs.mkdirSync(path.join(tmp, 'bin'));
  fs.writeFileSync(path.join(tmp, 'bin/codex'), FAKE, { mode: 0o755 });
  fs.mkdirSync(path.join(tmp, 'src'));
  fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 1;\n');
  seedGitRepo(tmp);
  saved = { ...process.env };
  process.env.PATH = `${path.join(tmp, 'bin')}${path.delimiter}${saved.PATH}`;
  log = path.join(os.tmpdir(), `ukit-w41rec-log-${process.pid}-${Date.now()}.jsonl`);
  process.env.FAKE_CODEX_LOG = log;
  for (const k of ['FAKE_ADVICE', 'FAKE_CODEX_MODE', 'UKIT_SOL_ADVISOR']) delete process.env[k];
});
afterEach(() => { process.env = saved; fs.rmSync(tmp, { recursive: true, force: true }); fs.rmSync(log, { force: true }); });

const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const say = (text) => journal.recordPrompt({ projectRoot: tmp, sessionKey: SID, sessionId: SID, text, origin: 'user' });
const ask = (over = {}) => adv.runAdvise({ projectRoot: tmp, sessionId: SID, stage: 'implementation', question: 'Is this right?', ownerStop: () => false, ...over });
const ledger = (task = 'session') => adv.readAdvisorLedger(tmp, SID, task);
const cfgWrite = (o) => { fs.mkdirSync(path.join(tmp, '.ukit/storage'), { recursive: true }); fs.writeFileSync(path.join(tmp, '.ukit/storage/config.json'), JSON.stringify({ solReview: o })); };
const mode = (m) => { if (m) process.env.FAKE_CODEX_MODE = m; else delete process.env.FAKE_CODEX_MODE; };
const item = (title, kind = 'concern') => ({ kind, title, why: 'w', evidence: 'e', fix: 'f', confidence: 'confirmed' });
const git = (...a) => execFileSync('git', a, { cwd: tmp, encoding: 'utf8' });
const routeState = (task) => {
  const d = path.join(tmp, '.ukit/storage/cache/route-state'); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, `${SID}.json`), JSON.stringify({ sessionId: SID, engine: 'claude', taskInstanceId: task }));
};
const ageCalls = (ms) => {
  const f = adv.advisorStateFile(tmp, SID); const st = JSON.parse(fs.readFileSync(f, 'utf8'));
  for (const c of st.advisor.session.calls) c.at = new Date(Date.parse(c.at) - ms).toISOString();
  fs.writeFileSync(f, JSON.stringify(st));
};

describe('failure classes are distinct from a real negative review', () => {
  // V5-07 #162 #288
  it('distinguishes unavailable provider, invalid configuration, malformed output, timeout and an actual negative review', async () => {
    await say('Goal.');
    mode('quota');
    const quota = await ask({ question: 'q1' });
    expect(quota).toMatchObject({ status: 'unavailable', unavailableReason: 'quota' });
    expect(quota.reason).toMatch(/^quota: .*429/);
    mode('malformed');
    const bad = await ask({ question: 'q2' });
    expect(bad).toMatchObject({ status: 'failed', reason: expect.stringMatching(/malformed/) });
    expect(bad.unavailableReason).toBeUndefined();
    mode(null);
    process.env.FAKE_ADVICE = JSON.stringify({ assessment: 'rethink', summary: 'wrong approach', items: [item('Writes outside the repo', 'critical')] });
    const neg = await ask({ question: 'q3' });
    expect(neg).toMatchObject({ status: 'done', assessment: 'rethink' });
    expect(neg.items[0].kind).toBe('critical');
    cfgWrite({ advisor: { timeoutMs: 1200 } });
    mode('sleep');
    const slow = await ask({ question: 'q4' });
    expect(slow).toMatchObject({ status: 'unavailable', unavailableReason: 'timeout' });
    cfgWrite({ advisor: { enabled: false } });
    const off = await ask({ question: 'q5' });
    expect(off).toMatchObject({ status: 'failed', reason: expect.stringMatching(/disabled/) });
    expect(calls().map((c) => c.mode)).toEqual(['quota', 'malformed', 'ok', 'sleep']);
    expect(ledger().calls.map((c) => [c.status, c.reason || c.assessment])).toEqual([['failed', 'quota'], ['failed', 'malformed'], ['done', 'rethink'], ['failed', 'timeout']]);
  }, 20000);

  // V5-07 #288
  it('captures an auth error status with its redacted cause, not a verdict', async () => {
    await say('Goal.');
    mode('auth');
    const r = await ask();
    expect(r).toMatchObject({ status: 'unavailable', unavailableReason: 'auth' });
    expect(r.reason).toMatch(/^auth: .*401 Unauthorized/);
    expect(r.assessment).toBeUndefined();
    expect(adv.renderAdvice(r)).toMatch(/unavailable \[auth\].*NOT approval/);
  });
});

describe('bounded recovery from a missing reviewer', () => {
  // V5-07 #179 #176
  it('three consecutive failures pause the advisor with an exact fallback condition, readable from disk by another session', async () => {
    await say('Goal.');
    mode('quota');
    for (const q of ['a', 'b', 'c']) expect((await ask({ question: q })).status).toBe('unavailable');
    const paused = await ask({ question: 'd' });
    expect(paused).toMatchObject({ status: 'unavailable', unavailableReason: 'quota' });
    expect(paused.reason).toBe(`advisor failed 3 times in a row (last: quota) — paused for 10 min, new calls are admitted again at ${paused.retryAt}; continue with your own verification`);
    expect(calls()).toHaveLength(3);
    const disk = JSON.parse(fs.readFileSync(adv.advisorStateFile(tmp, SID), 'utf8'));
    expect(disk.advisor.session.calls.map((c) => `${c.status}:${c.reason}`)).toEqual(['failed:quota', 'failed:quota', 'failed:quota']);
    expect(disk.advisor.session.attempts).toBe(3);
  });

  // V5-07 #177 #163
  it('the ready condition is the cooldown elapsing: after it the next call reaches the reviewer and success ends the pause', async () => {
    await say('Goal.');
    mode('quota');
    for (const q of ['a', 'b', 'c']) await ask({ question: q });
    mode(null);
    expect((await ask({ question: 'early' })).reason).toMatch(/paused for 10 min/);
    expect(calls()).toHaveLength(3);
    ageCalls(11 * 60 * 1000);
    const back = await ask({ question: 'late' });
    expect(back).toMatchObject({ status: 'done', assessment: 'on-track' });
    expect(calls()).toHaveLength(4);
    mode('quota');
    expect((await ask({ question: 'again' })).reason).toMatch(/^quota:/);
    expect(calls()).toHaveLength(5);
  });

  // V5-07 #165
  it('accepted earlier results survive an outage: resolved findings stay resolved and a verified answer is still served from cache', async () => {
    await say('Goal.');
    process.env.FAKE_ADVICE = JSON.stringify({ assessment: 'adjust', summary: 's', items: [item('Missing retry on write')] });
    const first = await ask();
    const id = first.items[0].id;
    await ask({ question: '', resolve: [id], note: 'retry added' });
    delete process.env.FAKE_ADVICE;
    const settled = await ask({ question: 'after fix' });
    mode('quota');
    const down = await ask({ question: 'new question' });
    expect(down.status).toBe('unavailable');
    const again = await ask({ question: 'after fix' });
    expect(again).toMatchObject({ status: 'done', cached: true, callId: settled.callId });
    expect(ledger().findings.find((f) => f.id === id)).toMatchObject({ status: 'resolved', note: 'retry added' });
  });

  // V5-07 #166
  it('while the reviewer is unavailable other eligible work continues: findings can still be recorded', async () => {
    await say('Goal.');
    process.env.FAKE_ADVICE = JSON.stringify({ assessment: 'adjust', summary: 's', items: [item('Unchecked error path')] });
    const id = (await ask()).items[0].id;
    mode('quota');
    const down = await ask({ question: 'q2' });
    expect(adv.renderAdvice(down)).toMatch(/continue the independent work/);
    const rec = await ask({ question: '', resolve: [id], note: 'handled; test err.test.js passes' });
    expect(rec).toMatchObject({ status: 'recorded' });
    expect(ledger().findings[0].status).toBe('resolved');
  });
});

describe('advice grants no authority', () => {
  // V5-07 #382 #383
  it('a favourable review creates no commit, tag, push target or file change and renders as advisory only', async () => {
    await say('Ship it.');
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 2;\n');
    const before = { head: git('rev-parse', 'HEAD'), tags: git('tag'), refs: git('for-each-ref'), status: git('status', '--porcelain', '--', ':!.ukit'), remotes: git('remote') };
    const r = await ask({ stage: 'completion', question: 'Ready to publish?' });
    expect(r).toMatchObject({ status: 'done', assessment: 'on-track' });
    expect(Object.keys(r).some((k) => /approv|publish|authori/i.test(k))).toBe(false);
    expect({ head: git('rev-parse', 'HEAD'), tags: git('tag'), refs: git('for-each-ref'), status: git('status', '--porcelain', '--', ':!.ukit'), remotes: git('remote') }).toEqual(before);
    const txt = adv.renderAdvice(r);
    expect(txt).toMatch(/not the independently required review\/completion gate/);
    const argv = calls()[0].argv;
    expect(argv[argv.indexOf('--sandbox') + 1]).toBe('read-only');
  });

  // V5-07 #386
  it('a finding id from a different task review is rejected: resolving it in this task changes nothing there', async () => {
    await say('Goal.');
    routeState('T-1');
    process.env.FAKE_ADVICE = JSON.stringify({ assessment: 'adjust', summary: 's', items: [item('Leaks file handles')] });
    const id = (await ask()).items[0].id;
    routeState('T-2');
    await ask({ question: '', resolve: [id], note: 'claimed elsewhere' });
    expect(ledger('T-1').findings.find((f) => f.id === id).status).toBe('open');
    expect(ledger('T-2')).toBeNull();
  });
});

describe('supported input and failure semantics on the CLI', () => {
  const cli = (args, env = {}) => spawnSync(process.execPath, [path.join(RT, 'sol-review.mjs'), 'advise', '--root', tmp, ...args], {
    cwd: tmp, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME, FAKE_CODEX_LOG: log, UKIT_HARNESS: 'claude', CLAUDE_CODE_SESSION_ID: SID, ...env },
  });
  // V5-07 #180 #210 #149 #119
  it('keeps exit codes and JSON statuses: done 0, recorded 0, usage 2, unavailable 3, session mismatch 2', async () => {
    await say('Goal.');
    const ok = cli(['--question', 'Is it right?', '--json']);
    expect(ok.status).toBe(0);
    expect(JSON.parse(ok.stdout)).toMatchObject({ status: 'done', assessment: 'on-track' });
    const usage = cli(['--json']);
    expect(usage.status).toBe(2);
    expect(JSON.parse(usage.stdout)).toMatchObject({ status: 'usage', reason: '--question required' });
    const badStage = cli(['--question', 'x', '--stage', 'deploy', '--json']);
    expect(badStage.status).toBe(2);
    const down = cli(['--question', 'other', '--json'], { FAKE_CODEX_MODE: 'quota' });
    expect(down.status).toBe(3);
    expect(JSON.parse(down.stdout)).toMatchObject({ status: 'unavailable', unavailableReason: 'quota' });
    const mm = cli(['--question', 'x', '--session', 'someone-else', '--json']);
    expect(mm.status).toBe(2);
    expect(JSON.parse(mm.stdout).reason).toMatch(/^session-mismatch/);
    // An id that matches no finding of this session is reported as unmatched, never as recorded.
    const rec = cli(['--resolve', 'F-00000000', '--json']);
    expect(rec.status).toBe(3);
    expect(JSON.parse(rec.stdout)).toMatchObject({ status: 'unmatched', disposition: { unmatched: ['F-00000000'], updated: [] } });
  }, 30000);
});
