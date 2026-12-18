// @test-size small
// b27 lane D — the Sol advisor (runAdvise: real ledger, real packet builder, real git checkout in a temp project; only
// the external Codex CLI is replaced by an in-process fake that records the packet it was sent and writes its answer):
// what a caller sees when the advisor cannot answer: pause with retryAt after repeated failures, the spent call budget,
// and the refused dismissal without its note. 2 cases.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const RT = path.resolve('template_project/.claude/ukit/runtime');
const adv = await import(pathToFileURL(path.join(RT, 'sol-advisor.mjs')).href);

const SID = 'sess-b27d-sol';
const item = (title, over = {}) => ({ kind: 'concern', title, why: 'w', evidence: 'src/a.js line 1', fix: 'f', confidence: 'confirmed', ...over });
let tmp; let packets;
// mode: array of items (valid answer) | 'malformed' | { exit, stderr }
const reviewer = (mode) => (cmd, args) => {
  const ch = new EventEmitter(); ch.pid = 0; ch.stderr = new EventEmitter(); ch.kill = () => {};
  ch.stdin = {
    on() {},
    end(text) {
      packets.push(String(text));
      if (Array.isArray(mode)) fs.writeFileSync(args[args.indexOf('-o') + 1], JSON.stringify({ assessment: 'adjust', summary: 's', items: mode }));
      else if (mode === 'malformed') fs.writeFileSync(args[args.indexOf('-o') + 1], '{not json');
      setImmediate(() => {
        if (mode && mode.exit) ch.stderr.emit('data', mode.stderr);
        ch.emit('close', mode && mode.exit ? mode.exit : 0);
      });
    },
  };
  return ch;
};
const ask = (mode, question, over = {}) => adv.runAdvise({ projectRoot: tmp, sessionId: SID, stage: 'implementation', question, ownerStop: () => false, spawn: reviewer(mode), ...over });
const ledger = (sid = SID) => adv.readAdvisorLedger(tmp, sid, 'session');
const git = (...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: tmp, stdio: 'pipe' });

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b27d-sol-')));
  packets = [];
  fs.mkdirSync(path.join(tmp, 'src'));
  fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(tmp, 'src/b.js'), 'export const b = 1;\n');
  git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'base');
  fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 2;\n'); // a dirty candidate
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('what the caller sees when the advisor cannot answer', () => {
  it('[V5-07:293] three failures pause the advisor with the exact retry time, a spent budget says so, and a dismissal without its reason is refused', async () => {
    for (let i = 0; i < 3; i++) expect((await ask({ exit: 1, stderr: 'rate limit 429' }, `f${i}`)).status).toBe('unavailable');
    const lastAt = ledger().calls.at(-1).at;
    const paused = await ask([item('Never asked')], 'f3');
    expect(paused).toMatchObject({ status: 'unavailable', unavailableReason: 'quota' });
    expect(paused.reason).toContain('advisor failed 3 times in a row');
    expect(paused.retryAt).toBe(new Date(Date.parse(lastAt) + 10 * 60 * 1000).toISOString());
    expect(packets).toHaveLength(3); // the paused call never reached the reviewer
    const refused = await ask([], '', { dismiss: ['F-00000000'] });
    expect(refused.status).toBe('usage');
    expect(refused.reason).toMatch(/^dismiss-note-required/);
  });
  it('[V5-07:293] the per-task call budget is reported and no further model call is made', async () => {
    fs.mkdirSync(path.join(tmp, '.ukit/storage'), { recursive: true });
    const cfgFile = path.join(tmp, '.ukit/storage/config.json');
    fs.writeFileSync(cfgFile, JSON.stringify({ solReview: { advisor: { maxCallsPerTask: 1 } } }));
    expect((await ask([item('First concern here')], 'b1')).status).toBe('done');
    const over = await ask([item('Second concern there')], 'b2');
    expect(over.status).toBe('failed');
    expect(over.reason).toContain('call budget reached (1 attempts per task');
    expect(packets).toHaveLength(1);
  });
});
