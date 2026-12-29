import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Longer than any case: the child process holds what it holds until the test kills it, nobody waits for it.
const HOLD_MS = 60_000;

// After a compaction the restored task must reach the session even when a state file is busy, the cache folder is broken or
// a read hangs; and a second compaction without a new checkpoint must not get "unchanged" for text that is gone.

const RUNTIME = path.resolve('template_project/.claude/ukit/runtime');
const url = (file) => pathToFileURL(path.join(RUNTIME, file)).href;
const { captureStep, sessionRestoreStep } = await import(url('mission/hooks.mjs'));
const { buildRuntimePaths } = await import(url('token-utils.mjs'));

let root;
let project;
let missionId;
let holders;

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'bh24-x3-reinject-'));
  project = path.join(root, 'project');
  holders = [];
  fs.mkdirSync(path.join(project, '.ukit', 'storage', 'rescue'), { recursive: true });
  for (const prompt of ['Implement the LOGIN-TOKEN cache in src/login.js', 'Do not change src/billing.js at all']) {
    await captureStep({ projectRoot: project, payload: { hook_event_name: 'UserPromptSubmit', session_id: 'sess-1', prompt } });
  }
  missionId = JSON.parse(fs.readFileSync(path.join(project, '.ukit/storage/mission/active.json'), 'utf8')).activeMissionId;
});

afterEach(async () => {
  for (const child of holders) {
    const closed = new Promise((resolve) => { child.once('close', resolve); });
    child.kill('SIGKILL');
    await closed;
  }
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

const env = (extra = {}) => ({ ...process.env, HOME: root, USERPROFILE: root, CLAUDE_PROJECT_DIR: project, UKIT_HOOK_DEADLINE_MS: '4000', ...extra });

function reinject({ event = 'SessionStart', extraEnv = {}, nodeArgs = [], payload = {} } = {}) {
  return spawnSync(process.execPath, [...nodeArgs, path.join(RUNTIME, 'reinject-context.mjs')], {
    cwd: project, env: env(extraEnv), encoding: 'utf8', timeout: 30_000,
    input: JSON.stringify({ hook_event_name: event, source: 'compact', session_id: 'sess-1', ...payload }),
  });
}

function hold(target) {
  const code = `import { withAsyncLock } from ${JSON.stringify(url('async-lock.mjs'))};
    await withAsyncLock(${JSON.stringify(target)}, { deadlineMs: 2000 }, async () => { console.log('held'); await new Promise((r) => setTimeout(r, ${HOLD_MS})); });`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'inherit'] });
  holders.push(child);
  return new Promise((resolve, reject) => { child.stdout.once('data', resolve); child.once('error', reject); });
}

function expectTask(result) {
  expect(result.status).toBe(0);
  expect(result.stdout).toContain('LOGIN-TOKEN');
  expect(result.stdout).toContain('src/billing.js');
  expect(result.stdout).toMatch(/^NEXT: /m);
}

describe('reinject-context hands over the task before anything that can stall', () => {
  for (const name of ['promptCachePath', 'compactHistoryPath', 'compactPressurePath']) {
    it(`another process holds ${name}`, async () => {
      const target = buildRuntimePaths(project)[name];
      fs.mkdirSync(path.dirname(target), { recursive: true });
      await hold(target);
      const result = reinject();
      expectTask(result);
      expect(result.stdout).toContain('PROJECT CONTEXT (post-compaction)');
    }, 40_000);
  }

  it('another process holds the mission', async () => {
    await hold(path.join(project, '.ukit/storage/mission', missionId, 'mission'));
    expectTask(reinject());
  }, 40_000);

  it('the cache folder cannot be written', () => {
    const cache = path.join(project, '.ukit/storage/cache');
    fs.rmSync(cache, { recursive: true, force: true });
    fs.writeFileSync(cache, 'not a folder');
    const result = reinject();
    expectTask(result);
    expect(result.stderr).toContain('state could not be saved');
  }, 40_000);

  describe('one file hangs', () => {
    const slow = (pattern = 'skill-router-state|output-history') => {
      const file = path.join(root, 'slow.mjs');
      fs.writeFileSync(file, `import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
for (const name of ['readFile', 'writeFile', 'appendFile', 'open', 'stat', 'mkdir']) {
  const original = fs.promises[name];
  fs.promises[name] = async (p, ...rest) => {
    if (/${pattern}/.test(String(p))) await new Promise((r) => setTimeout(r, ${HOLD_MS}));
    return original.call(fs.promises, p, ...rest);
  };
}
syncBuiltinESMExports();
`);
      return ['--import', pathToFileURL(file).href];
    };

    it('SessionStart still emits the task and says what is missing', () => {
      const result = reinject({ nodeArgs: slow() });
      expectTask(result);
      expect(result.stdout).toContain('This restore was cut short');
      expect(result.stdout).not.toContain('systemMessage');
    }, 40_000);

    it.each([
      ['the rescue folder', 'storage.rescue'],
      ['the event journal', 'events\\.jsonl'],
      ['the settings', 'storage.config\\.json'],
    ])('%s: compact, resume and PreCompact still hand over what they have', async (_name, pattern) => {
      await captureStep({ projectRoot: project, payload: { hook_event_name: 'UserPromptSubmit', session_id: 'sess-1', prompt: 'STOP. Do not edit anything until I say so.' } });
      for (const source of ['compact', 'resume']) {
        const result = reinject({ nodeArgs: slow(pattern), payload: { source, session_id: `sess-${source}` } });
        expectTask(result);
        expect(result.stdout).toMatch(/owner STOP in P-3/);
      }
      expect(reinject({ event: 'PreCompact', nodeArgs: slow(pattern) }).stdout).toMatch(/checkpoint #\d+ saved/);
    }, 60_000);

    it('PreCompact still emits the checkpoint note', () => {
      const result = reinject({ event: 'PreCompact', nodeArgs: slow() });
      expect(result.status).toBe(0);
      expect(result.stdout).toMatch(/checkpoint #\d+ saved/);
      expect(result.stdout).not.toContain('systemMessage');
    }, 40_000);
  });

  it('every compaction gets the whole task again; a plain repeat keeps the short pointer', async () => {
    const restore = (source) => sessionRestoreStep({ projectRoot: project, payload: { hook_event_name: 'SessionStart', session_id: 'sess-1', ...(source ? { source } : {}) } });
    expect(await restore('compact')).toContain('LOGIN-TOKEN');
    expect(await restore('compact')).toContain('LOGIN-TOKEN');
    expect(await restore()).toContain('context unchanged since last restore');
  });
});
