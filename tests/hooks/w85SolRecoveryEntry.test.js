// @test-size medium
// V5-07 wave-8 proofs: missing reviewer and bounded recovery, advice authority, and the distinct advise / status entry contracts.
// Fake codex on PATH (w62SolHarness); a missing CLI is injected through the spawn seam; every case runs in its own temp repo.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawn as nodeSpawn, spawnSync, execFileSync } from 'node:child_process';
import { makeWorld, load, advice, item, RT } from './w62SolHarness.js';

const adv = await load('sol-advisor.mjs');
const rev = await load('sol-review.mjs');
const journal = await load('mission/journal.mjs');
const SID = 'sess-w85r';
const CLI = path.join(RT, 'sol-review.mjs');
let w; let tmp;
beforeEach(() => { w = makeWorld('w85r'); tmp = w.tmp; });
afterEach(() => { w.cleanup(); });
const say = (text) => journal.recordPrompt({ projectRoot: tmp, sessionKey: SID, sessionId: SID, text, origin: 'user' });
const ask = (over = {}) => adv.runAdvise({ projectRoot: tmp, sessionId: SID, stage: 'implementation', question: 'Is this right?', ownerStop: () => false, ...over });
const ledger = () => adv.readAdvisorLedger(tmp, SID, 'session');
const noCli = (cmd, args, opts) => nodeSpawn('ukit-w85-no-such-codex', args, opts);
const writeConfig = (solReview) => { fs.mkdirSync(path.join(tmp, '.ukit/storage'), { recursive: true }); fs.writeFileSync(path.join(tmp, '.ukit/storage/config.json'), JSON.stringify({ solReview })); };
const cli = (args, env = {}) => {
  const r = spawnSync(process.execPath, [CLI, ...args, '--root', tmp], { env: { ...process.env, CLAUDE_CODE_SESSION_ID: SID, UKIT_HARNESS: 'claude', ...env }, encoding: 'utf8', timeout: 30000 });
  let json = null; try { json = JSON.parse(r.stdout.trim().split('\n').pop()); } catch { /* not json */ }
  return { ...r, json };
};

describe('missing reviewer and bounded recovery', () => {
  // V5-07 #174 #368 #374
  it('a missing Codex CLI is reported as unavailable no-cli, recorded as a failed call and produces no finding', async () => {
    await say('Goal.');
    const r = await ask({ spawn: noCli });
    expect(r).toMatchObject({ status: 'unavailable', unavailableReason: 'no-cli', reason: 'codex-unavailable (Codex CLI not found/spawn failed)' });
    expect(ledger().calls.at(-1)).toMatchObject({ status: 'failed', reason: 'codex-unavailable' });
    expect(ledger().findings).toEqual([]);
  });

  // V5-07 #174 #376
  it('a reviewer slower than the configured timeout is stopped and reported as unavailable timeout with the limit', async () => {
    writeConfig({ advisor: { timeoutMs: 300 } });
    await say('Goal.');
    process.env.FAKE_MODE = 'slow';
    const r = await ask();
    expect(r).toMatchObject({ status: 'unavailable', unavailableReason: 'timeout', reason: 'timeout after 300ms' });
    expect(ledger().calls.at(-1)).toMatchObject({ status: 'failed', reason: 'timeout' });
    expect(ledger().calls.at(-1).ms).toBeLessThan(1500);
  });

  // V5-07 #175 #378
  it('each failure kind maps to its own reviewer-unavailable code, and an unknown failure stays a plain failure', () => {
    expect(adv.classifyFailure('error: 429 Too Many Requests')).toBe('quota');
    expect(adv.classifyFailure('401 Unauthorized')).toBe('auth');
    expect(adv.classifyFailure('getaddrinfo ENOTFOUND api')).toBe('connection');
    expect(adv.classifyFailure('something odd')).toBe('codex-error');
    expect(adv.unavailableCode('auth')).toBe('auth');
    expect(adv.unavailableCode('connection')).toBe('error');
    expect(adv.unavailableCode('codex-error')).toBeNull();
  });

  // V5-07 #369
  it('recovery is bounded but preserved: after a reviewer outage a healthy reviewer answers the next new question', async () => {
    await say('Goal.');
    process.env.FAKE_MODE = 'quota';
    expect((await ask({ question: 'one' })).status).toBe('unavailable');
    delete process.env.FAKE_MODE;
    const r = await ask({ question: 'two' });
    expect(r.status).toBe('done');
    expect(ledger().calls.map((c) => c.status)).toEqual(['failed', 'done']);
  });

  // V5-07 #376 #372
  it('an unavailable reviewer outcome from the CLI is not recorded as goal-complete evidence and exits 3', () => {
    process.env.FAKE_MODE = 'quota';
    const r = cli(['advise', '--question', 'Ready?', '--json']);
    expect(r.status).toBe(3);
    expect(r.json.status).toBe('unavailable');
    expect(r.json.items).toBeUndefined();
  });
});

describe('reviewer advice cannot grant effects', () => {
  // V5-07 #392 #394
  it('an on-track answer changes no review approval and no tracked file', async () => {
    await say('Goal.');
    advice([], 'on-track');
    const r = await ask();
    expect(r).toMatchObject({ status: 'done', assessment: 'on-track' });
    expect(fs.existsSync(rev.solStateFile(tmp, SID))).toBe(false);
    expect(execFileSync('git', ['status', '--porcelain', '--', 'src', 'CLAUDE.md'], { cwd: tmp, encoding: 'utf8' })).toBe('');
  });

  // V5-07 #392 #399
  it('rendered advice always states it is advisory and asks for an explicit resolve or dismiss decision', async () => {
    await say('Goal.');
    advice([item('Exporter drops the last row')]);
    const text = adv.renderAdvice(await ask());
    expect(text).toContain('Advisory critique only (optional) — not the independently required review/completion gate; it cannot grant an effect or replace accepted evidence.');
    expect(text).toContain('--resolve <ids>');
  });

  // V5-07 #397
  it('a nested advisor call from inside the reviewer is refused, so the reviewer cannot recruit itself', async () => {
    const r = await ask({ env: { ...process.env, UKIT_SOL_ADVISOR: '1' } });
    expect(r).toMatchObject({ status: 'failed', reason: 'recursive-call-refused' });
    expect(w.calls()).toEqual([]);
  });
});

describe('distinct advise and status entry contracts', () => {
  // V5-07 #407 #417
  it('advise without a question exits 2 with the advise usage line', () => {
    const r = cli(['advise', '--json']);
    expect(r.status).toBe(2);
    expect(r.json).toMatchObject({ status: 'usage', reason: '--question required' });
    expect(r.json.usage).toMatch(/^sol-review\.mjs advise --question/);
  });

  // V5-07 #413 #418
  it('a --session that differs from the host session id is refused before any call', () => {
    const r = cli(['advise', '--question', 'q', '--session', 'someone-else', '--json']);
    expect(r.status).toBe(2);
    expect(r.json.reason).toBe(`session-mismatch: --session someone-else is not this session (${SID})`);
    expect(w.calls()).toEqual([]);
  });

  // V5-07 #413 #420
  it('without a host session id plan and final review are refused while advise still runs unverified on the shared bucket', () => {
    const env = { CLAUDE_CODE_SESSION_ID: '', UKIT_HARNESS: '' };
    const p = cli(['plan', '--session', 'x', '--plan-file', 'none'], env);
    expect(p.status).toBe(2);
    expect(p.json.reason).toMatch(/^session-unverified/);
    const a = cli(['advise', '--question', 'q', '--json'], env);
    expect(a.status).toBe(0);
    expect(adv.readAdvisorLedger(tmp, 'default', 'session').calls.at(-1)).toMatchObject({ status: 'done' });
  });

  // V5-07 #414 #415
  it('the text form and the json form of the same advice carry the same finding ids', () => {
    advice([item('Exporter drops the last row')]);
    const j = cli(['advise', '--question', 'Rows?', '--json']).json;
    const t = cli(['advise', '--question', 'Rows?']);
    expect(t.status).toBe(0);
    expect(t.stdout).toContain(j.items[0].id);
    expect(t.stdout).toContain('Exporter drops the last row');
  });

  // V5-07 #408
  it('an unknown subcommand is a usage error listing every supported subcommand', () => {
    const r = cli(['approve']);
    expect(r.status).toBe(2);
    expect(r.json.usage).toMatch(/<plan\|final\|status\|cancel\|preflight>/);
    expect(r.json.usage).toContain('sol-review.mjs advise --question');
  });
});
