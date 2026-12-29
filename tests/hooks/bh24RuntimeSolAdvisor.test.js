// @test-size small
// Sol advisor: a repository with no commit (or a broken HEAD) is never reported or cached as a clean tree, and the
// shared no-identity ledger gets its call budget back. The Codex child is an in-process fake; nothing real is spawned.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const RT = path.resolve('template_project/.claude/ukit/runtime');
const adv = await import(pathToFileURL(path.join(RT, 'sol-advisor.mjs')).href);

let tmp; let packets;
const spawn = (cmd, args) => {
  const ch = new EventEmitter(); ch.pid = null; ch.stderr = new EventEmitter(); ch.kill = () => {};
  ch.stdin = new EventEmitter();
  ch.stdin.end = (text) => {
    packets.push(String(text));
    fs.writeFileSync(args[args.indexOf('-o') + 1], JSON.stringify({ assessment: 'on-track', summary: 'fine', items: [] }));
    setImmediate(() => ch.emit('close', 0));
  };
  return ch;
};
const ask = (question, over = {}) => adv.runAdvise({ projectRoot: tmp, sessionId: 'sess-bh24', stage: 'review', question, ownerStop: () => false, spawn, ...over });
const git = (...a) => execFileSync('git', a, { cwd: tmp, stdio: 'pipe' });
const stage = (text) => { fs.writeFileSync(path.join(tmp, 'app.js'), text); git('add', 'app.js'); };

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-soladv-')));
  packets = [];
  git('init', '-q');
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('change state without a usable HEAD', () => {
  it('shows the staged files of a repository with no commit and asks again after they change', async () => {
    stage('export const limit = 1;\n');
    await ask('is app.js right?');
    expect(packets[0]).toContain('+export const limit = 1;');
    stage('export const limit = 2;\n');
    const second = await ask('is app.js right?');
    expect(second.cached).toBeUndefined();
    expect(packets[1]).toContain('+export const limit = 2;');
  });

  it('says the diff is unavailable for a broken HEAD and never replays from the cache', async () => {
    fs.writeFileSync(path.join(tmp, '.git/HEAD'), `${'1'.repeat(40)}\n`);
    stage('export const limit = 1;\n');
    await ask('is app.js right?');
    expect(packets[0]).toContain('[diff unavailable: git could not resolve HEAD');
    stage('export const limit = 2;\n');
    expect((await ask('is app.js right?')).cached).toBeUndefined();
    expect(packets).toHaveLength(2);
  });
});

describe('call budget of the shared no-identity ledger', () => {
  it('refuses past the cap on the same day and admits again once the calls are older than a day', async () => {
    fs.mkdirSync(path.join(tmp, '.ukit/storage'), { recursive: true });
    fs.writeFileSync(path.join(tmp, '.ukit/storage/config.json'), JSON.stringify({ solReview: { advisor: { maxCallsPerTask: 2 } } }));
    const shared = { sessionId: 'default', engine: 'codex', verified: false };
    expect((await ask('q1', shared)).status).toBe('done');
    expect((await ask('q2', shared)).status).toBe('done');
    expect((await ask('q3', shared)).reason).toContain('call budget reached (2');

    const file = adv.advisorStateFile(tmp, 'default');
    const state = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const ledger of Object.values(state.advisor)) {
      for (const call of ledger.calls) call.at = new Date(Date.parse(call.at) - 2 * 86400000).toISOString();
    }
    fs.writeFileSync(file, JSON.stringify(state));
    expect((await ask('q4', shared)).status).toBe('done');
    expect(packets).toHaveLength(3);
  });
});
