import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Longer than any case: the child process holds what it holds until the test kills it, nobody waits for it.
const HOLD_MS = 60_000;

// A restore must never answer without the task, its restrictions and a standing owner STOP.

const RUNTIME = path.resolve('template_project/.claude/ukit/runtime');
const url = (file) => pathToFileURL(path.join(RUNTIME, file)).href;
const { captureStep } = await import(url('mission/hooks.mjs'));
const { renderRestore } = await import(url('mission/restore.mjs'));

let root;
let project;
let holder;

const say = (sessionId, prompt) => captureStep({ projectRoot: project, payload: { hook_event_name: 'UserPromptSubmit', session_id: sessionId, prompt } });
const active = () => JSON.parse(fs.readFileSync(path.join(project, '.ukit/storage/mission/active.json'), 'utf8'));
const restore = (sessionKey, extra = {}) => renderRestore({ projectRoot: project, missionId: active().activeMissionId, sessionKey, git: {}, ...extra });

beforeEach(() => {
  root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'bh24-x3-restore-'));
  project = path.join(root, 'project');
  holder = null;
  fs.mkdirSync(path.join(project, '.ukit', 'storage'), { recursive: true });
});

afterEach(async () => {
  if (holder) {
    const closed = new Promise((resolve) => { holder.once('close', resolve); });
    holder.kill('SIGKILL');
    await closed;
  }
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

describe('ukit mission restore (Codex)', () => {
  const cli = (thread) => {
    const env = { ...process.env, HOME: root, USERPROFILE: root, CODEX_HOME: path.join(root, '.codex'), XDG_CONFIG_HOME: path.join(root, '.config') };
    delete env.CODEX_THREAD_ID;
    const run = spawnSync(process.execPath, [path.resolve('bin/ukit'), 'mission', 'restore'], {
      cwd: project, encoding: 'utf8', timeout: 30_000, env: { ...env, ...(thread ? { CODEX_THREAD_ID: thread } : {}) },
    });
    expect(run.status).toBe(0);
    return run.stdout;
  };
  const expectTask = (text) => {
    expect(text).toContain('LOGIN-TOKEN');
    expect(text).toContain('src/billing.js');
    expect(text).toContain('owner STOP in P-3');
  };
  beforeEach(async () => {
    for (const prompt of ['Implement the LOGIN-TOKEN cache in src/login.js', 'Do not change src/billing.js at all', 'STOP. Do not edit anything until I say so.']) await say('codex', prompt);
  });

  it('a repeat is one short line that still names the task, the restriction and the STOP', () => {
    expect(cli()).toMatch(/objective P-1/);
    const repeat = cli();
    expect(repeat.trim().split('\n')).toHaveLength(1);
    expect(repeat).toMatch(/context unchanged since last restore \([0-9a-f]+\); owner STOP in P-3/);
    expectTask(repeat);
  }, 60_000);

  it('a new Codex conversation gets the full text, the same one the short line', () => {
    expect(cli('thread-1')).toMatch(/objective P-1/);
    expect(cli('thread-1')).toContain('context unchanged');
    expect(cli('thread-2')).toMatch(/objective P-1/);
  }, 60_000);

  it('another process holds the mission', async () => {
    const target = path.join(project, '.ukit/storage/mission', active().activeMissionId, 'mission');
    holder = spawn(process.execPath, ['--input-type=module', '-e', `import { withAsyncLock } from ${JSON.stringify(url('async-lock.mjs'))};
      await withAsyncLock(${JSON.stringify(target)}, { deadlineMs: 2000 }, async () => { console.log('held'); await new Promise((r) => setTimeout(r, ${HOLD_MS})); });`], { stdio: ['ignore', 'pipe', 'inherit'] });
    await new Promise((resolve, reject) => { holder.stdout.once('data', resolve); holder.once('error', reject); });
    expectTask(cli());
  }, 60_000);
});

it('a busy active.lock drops the repeat marker instead of holding the restore for 2 seconds', async () => {
  await say('s1', 'Implement the LOGIN-TOKEN cache in src/login.js');
  const lock = path.join(project, '.ukit/storage/mission/active.lock');
  fs.mkdirSync(lock);
  const started = Date.now();
  expect((await restore('s1')).text).toContain('LOGIN-TOKEN');
  expect(Date.now() - started).toBeLessThan(1500);
  expect(active().sessions.s1.lastInjectHash).toBeUndefined();
  fs.rmdirSync(lock);
  await restore('s1');
  expect(active().sessions.s1.lastInjectHash).toBeTruthy();
});

it('new work in another session does not hide the STOP from the session that received it', async () => {
  await say('s1', 'Implement the LOGIN-TOKEN cache in src/login.js');
  await say('s1', 'STOP. Do not edit anything until I say so.');
  await say('s2', 'Rewrite the parser in src/parse.js');
  expect((await restore('s1')).text).toContain('owner STOP in P-2');
  expect((await restore('s1')).text).toContain('owner STOP in P-2');
  expect((await restore('s2')).text).not.toContain('owner STOP in');
  await say('s1', 'continue with the login cache');
  expect((await restore('s1')).text).not.toContain('owner STOP in');
});

describe('sessions that share one mission', () => {
  const both = async (key) => {
    const full = (await restore(key, { full: true })).text;
    await restore(key);
    const repeat = await restore(key);
    expect(repeat.deduped).toBe(true);
    return { full, short: repeat.text };
  };
  beforeEach(async () => {
    await say('s1', 'Implement the LOGIN-TOKEN cache in src/login.js');
    await say('s1', 'STOP. Do not edit anything until I say so.');
  });

  it('each session is told its own task, not the one of the other session', async () => {
    await say('s2', 'Rewrite the PARSER in src/parse.js');
    for (const [key, id, word] of [['s1', 'T-1', 'LOGIN-TOKEN'], ['s2', 'T-2', 'PARSER']]) {
      const { full, short } = await both(key);
      expect(full).toMatch(new RegExp(`^ACTIVE TASK ${id} .*${word}`, 'm'));
      expect(full).toMatch(new RegExp(`^NEXT: Start ${id}: .*${word}`, 'm'));
      expect(short).toMatch(new RegExp(`; task ${id}: [^;]*${word}`));
    }
  });

  it('a session without work of its own is not handed the task of another session', async () => {
    await say('s2', 'What is the status?');
    const { full, short } = await both('s2');
    expect(full).not.toMatch(/^ACTIVE TASK|^NEXT: Start/m);
    expect(short).not.toMatch(/; task/);
    for (const text of [full, short]) expect(text).toMatch(/No open task of this session\. Open from an earlier or other session: T-1 Implement the LOGIN-TOKEN[^\n]*, stopped by the owner in P-2[;,] take it only if the owner means it/);
  });

  it.each(['ok', 'go ahead', 'Why does the test fail?'])('a session under a new id that only says "%s" is told which task is open', async (prompt) => {
    await say('s1', 'Continue.');
    await say('s2', prompt);
    for (const text of Object.values(await both('s2'))) {
      expect(text).toMatch(/Open from an earlier or other session: T-1 Implement the LOGIN-TOKEN/);
      expect(text).not.toContain('stopped by the owner');
    }
  });

  it.each([[['Do T-1 now']], [['Làm T-1 đi em']], [['Do T-1 but do not push']], [['Do T-1 before T-2']], [['Rewrite the PARSER in src/parse.js', 'Do T-1 now']]])('a task the owner orders by its id is this session\'s own: %j', async (prompts) => {
    for (const p of prompts) await say('s2', p);
    const { full, short } = await both('s2');
    expect(full).toMatch(/^ACTIVE TASK T-1 /m);
    expect(short).toContain('; task T-1: ');
    expect(full + short).not.toContain('earlier or other session');
  });

  it.each([['Why did T-1 stop?', 'none'], ['Do not touch T-1.', 'none'], ['Do T-1 now. No, do not do T-1.', 'none'], ['Rewrite the PARSER in src/parse.js. Do not touch T-1.', 'T-2'], ['Rewrite the whole PARSER in src/parse.js the way T-1 did.', 'T-2']])('"%s" does not hand over the named task', async (prompt, own) => {
    await say('s2', prompt);
    for (const text of Object.values(await both('s2'))) {
      if (own === 'none') expect(text).toContain('No open task of this session.');
      else expect(text).toMatch(/(?:ACTIVE TASK|; task) T-2\b/);
      expect(text).not.toMatch(/(?:ACTIVE TASK|; task) T-1\b/);
    }
  });

  it.each([['a new session', null], ['a session told to continue', 'Continue the earlier work.']])('%s still gets the unfinished task', async (_name, prompt) => {
    if (prompt) await say('s3', prompt);
    const { full, short } = await both('s3');
    expect(full).toMatch(/^ACTIVE TASK T-1 /m);
    expect(short).toContain('; task T-1: ');
  });

  it('a session with no prompt of its own shows only a STOP that stands for the whole mission', async () => {
    expect((await both('new')).short).toContain('owner STOP in P-2');
    await say('s2', 'Rewrite the PARSER in src/parse.js');
    for (const text of Object.values(await both('new'))) {
      expect(text).not.toContain('owner STOP in');
      expect(text).toMatch(/(?:ACTIVE TASK|; task) T-1 [^\n]*stopped by the owner in P-2/);
    }
    for (const text of Object.values(await both('s1'))) expect(text).toContain('owner STOP in P-2');
  });
});
