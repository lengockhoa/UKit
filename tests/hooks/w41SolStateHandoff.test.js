// V5-07 wave-4 proofs: Sol advisor task/goal identity, distinct outcome states, recorded reasons for run/reuse/open,
// and exact next-safe conditions handed to the next caller. Fake `codex` on PATH (no network).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
  if (process.env.FAKE_CODEX_LOG) fs.appendFileSync(process.env.FAKE_CODEX_LOG, JSON.stringify({ mode }) + '\\n');
  if (mode === 'quota') { process.stderr.write('Error: 429 rate limit\\n'); process.exit(1); }
  fs.writeFileSync(val('-o'), process.env.FAKE_ADVICE || JSON.stringify({ assessment: 'on-track', summary: 'Looks aligned.', items: [] }));
  process.exit(0);
});
`;

let tmp; let saved; let log;
const SID = 'sess-w41s';
beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w41st-')));
  fs.mkdirSync(path.join(tmp, 'bin'));
  fs.writeFileSync(path.join(tmp, 'bin/codex'), FAKE, { mode: 0o755 });
  fs.mkdirSync(path.join(tmp, 'src'));
  fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 1;\n');
  seedGitRepo(tmp);
  saved = { ...process.env };
  process.env.PATH = `${path.join(tmp, 'bin')}${path.delimiter}${saved.PATH}`;
  log = path.join(os.tmpdir(), `ukit-w41st-log-${process.pid}-${Date.now()}.jsonl`);
  process.env.FAKE_CODEX_LOG = log;
  for (const k of ['FAKE_ADVICE', 'FAKE_CODEX_MODE', 'UKIT_SOL_ADVISOR']) delete process.env[k];
});
afterEach(() => { process.env = saved; fs.rmSync(tmp, { recursive: true, force: true }); fs.rmSync(log, { force: true }); });

const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean) : []);
const say = (text) => journal.recordPrompt({ projectRoot: tmp, sessionKey: SID, sessionId: SID, text, origin: 'user' });
const ask = (over = {}) => adv.runAdvise({ projectRoot: tmp, sessionId: SID, stage: 'implementation', question: 'Is this right?', ownerStop: () => false, ...over });
const ledger = (task = 'session') => adv.readAdvisorLedger(tmp, SID, task);
const item = (title, kind = 'concern') => ({ kind, title, why: 'w', evidence: 'e', fix: 'f', confidence: 'confirmed' });
const cfgWrite = (o) => { fs.mkdirSync(path.join(tmp, '.ukit/storage'), { recursive: true }); fs.writeFileSync(path.join(tmp, '.ukit/storage/config.json'), JSON.stringify({ solReview: o })); };
const routeState = (task) => {
  const d = path.join(tmp, '.ukit/storage/cache/route-state'); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, `${SID}.json`), JSON.stringify({ sessionId: SID, engine: 'claude', taskInstanceId: task }));
};
const injectRunning = (task = 'session') => {
  const f = adv.advisorStateFile(tmp, SID); const st = JSON.parse(fs.readFileSync(f, 'utf8'));
  st.advisor[task].calls.push({ id: 'adv-live-1', stage: 'implementation', status: 'running', at: new Date().toISOString(), pid: null });
  fs.writeFileSync(f, JSON.stringify(st));
};

describe('task and goal identity', () => {
  // V5-07 #8
  it('the ledger keeps the canonical mission and task identity across review, failure and recovery', async () => {
    const p = await say('Goal: export CSV.');
    routeState('T-7');
    const ok = await ask({ question: 'first' });
    process.env.FAKE_CODEX_MODE = 'quota';
    const down = await ask({ question: 'second' });
    delete process.env.FAKE_CODEX_MODE;
    const back = await ask({ question: 'third' });
    expect([ok.taskKey, down.taskKey, back.taskKey]).toEqual(['T-7', 'T-7', 'T-7']);
    const l = ledger('T-7');
    expect(l.missionId).toBe(p.missionId);
    expect(l.calls.map((c) => c.status)).toEqual(['done', 'failed', 'done']);
    expect(new Set(l.calls.map((c) => c.promptRevs.join(',')))).toEqual(new Set([p.prompt.promptId]));
    expect(ledger('session')).toBeNull();
  });
});

describe('distinct outcome states', () => {
  // V5-07 #453
  it('running, failed, cancelled and done stay distinct in the task ledger', async () => {
    await say('Goal.');
    await ask({ question: 'a' });
    process.env.FAKE_CODEX_MODE = 'quota';
    await ask({ question: 'b' });
    delete process.env.FAKE_CODEX_MODE;
    let n = 0;
    const cancelled = await ask({ question: 'c', ownerStop: () => (n++ > 0) });
    expect(cancelled).toMatchObject({ status: 'cancelled', reason: 'owner STOP arrived; late advice discarded' });
    injectRunning();
    const busy = await ask({ question: 'd' });
    expect(busy.status).toBe('busy');
    expect(ledger().calls.map((c) => c.status)).toEqual(['done', 'failed', 'cancelled', 'running']);
    expect(ledger().calls[1].reason).toBe('quota');
    expect(ledger().calls[2].reason).toBe('owner-stop');
    expect(calls()).toHaveLength(3);
  });

  // V5-07 #13
  it('while a review is pending other approved work continues: findings are still recorded and no duplicate call starts', async () => {
    await say('Goal.');
    process.env.FAKE_ADVICE = JSON.stringify({ assessment: 'adjust', summary: 's', items: [item('Unvalidated input')] });
    const id = (await ask()).items[0].id;
    injectRunning();
    const busy = await ask({ question: 'another', resolve: [id], note: 'validated in src/a.js' });
    expect(busy.status).toBe('busy');
    expect(busy.reason).toBe('advisor call adv-live-1 still running for this session — wait for it, do not start a duplicate');
    expect(ledger().findings[0]).toMatchObject({ status: 'resolved', note: 'validated in src/a.js' });
    expect(calls()).toHaveLength(1);
  });
});

describe('why review ran, was reused or stayed open', () => {
  // V5-07 #287
  it('records the request that ran, marks reuse with the original call id and gives a reason for each item left out', async () => {
    await say('Goal.');
    process.env.FAKE_ADVICE = JSON.stringify({ assessment: 'adjust', summary: 's', items: [item('Missing header row')] });
    const first = await ask({ stage: 'testing', question: 'Are the tests enough?' });
    const c = ledger().calls[0];
    expect(c).toMatchObject({ id: first.callId, stage: 'testing', question: 'Are the tests enough?', status: 'done', assessment: 'adjust' });
    expect(c.requestHash).toMatch(/^[0-9a-f]{16}$/);
    const reused = await ask({ stage: 'testing', question: 'Are the tests enough?' });
    expect(reused).toMatchObject({ cached: true, callId: first.callId });
    expect(adv.renderAdvice(reused)).toContain('(cached: same question, unchanged state — no new model call)');
    const fresh = await ask({ stage: 'testing', question: 'And now?' });
    expect(fresh.items).toEqual([]);
    expect(fresh.dropped).toContainEqual({ id: first.items[0].id, reason: 'already-raised' });
    expect(ledger().findings[0].status).toBe('open');
  });
});

describe('next safe condition for the next caller', () => {
  // V5-07 #459 #169
  it('each outstanding prerequisite names its exact condition and the policy key that governs it', async () => {
    await say('Goal.');
    cfgWrite({ advisor: { maxCallsPerTask: 1 } });
    await ask({ question: 'one' });
    const budget = await ask({ question: 'two' });
    expect(budget).toMatchObject({ status: 'failed', reason: 'call budget reached (1 attempts per task, solReview.advisor.maxCallsPerTask) — proceed on your own judgment' });
    cfgWrite({ advisor: { enabled: false } });
    const off = await ask({ question: 'three' });
    expect(off.reason).toBe('disabled (solReview.enabled/advisor.enabled=false)');
    expect(adv.renderAdvice(off)).toMatch(/NOT approval — continue the independent work/);
    expect(calls()).toHaveLength(1);
  });

  // V5-07 #78
  it('a fresh caller reads the verified result or the precise failure cause from the on-disk ledger', async () => {
    await say('Goal.');
    const ok = await ask({ question: 'verified?' });
    process.env.FAKE_CODEX_MODE = 'quota';
    await ask({ question: 'later' });
    const disk = JSON.parse(fs.readFileSync(adv.advisorStateFile(tmp, SID), 'utf8'));
    const [c1, c2] = disk.advisor.session.calls;
    expect(c1).toMatchObject({ id: ok.callId, status: 'done', assessment: 'on-track', result: expect.objectContaining({ summary: 'Looks aligned.' }) });
    expect(c2).toMatchObject({ status: 'failed', reason: 'quota' });
    expect(c2.result).toBeUndefined();
    delete process.env.FAKE_CODEX_MODE;
    expect(await ask({ question: 'verified?' })).toMatchObject({ cached: true, callId: ok.callId });
  });
});
