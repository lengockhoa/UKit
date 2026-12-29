import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { compressHookPayload } from '../../template_project/.claude/ukit/runtime/output-compression.mjs';

const HOOK = path.resolve('template_project/.claude/ukit/runtime/output-compression.mjs');
const MARK = '\n===== earlier run with the same summary =====\n';
const output = (state) => Array.from({ length: 3000 }, (_, i) => `service-${String(i).padStart(4, '0')}   image:latest   ${i === 150 ? state : 'running'}`).join('\n');
const payload = (state) => ({ session_id: state, tool_input: { command: 'docker compose ps' }, tool_response: { stdout: output(state), stderr: '' } });
const citedLog = (hookOutput) => /\.ukit\/storage\/cache\/tee\/[^\s"\\)]+/.exec(hookOutput)[0];

describe('a tee log shared by runs with the same summary', () => {
  let root;
  afterEach(async () => fs.rm(root, { recursive: true, force: true }));

  const runHook = (state) => new Promise((resolve) => {
    const child = spawn(process.execPath, [HOOK], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root, HOME: root, USERPROFILE: root } });
    let stdout = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.on('close', () => resolve([state, stdout]));
    child.stdin.end(JSON.stringify(payload(state)));
  });

  it('keeps every cited run whole when hooks write it at once', async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-tee-'));
    await compressHookPayload(payload('seed'), { projectRoot: root });
    const results = await Promise.all(['one', 'two', 'three'].map(runHook));
    for (const [state, hookOutput] of results) {
      const runs = (await fs.readFile(path.join(root, citedLog(hookOutput)), 'utf8')).split(MARK);
      expect(runs.some((run) => run.includes(`image:latest   ${state}`))).toBe(true);
      expect(runs.every((run) => run.startsWith('Command: ') && run.includes('service-2999'))).toBe(true);
    }
  });

  it('keeps later runs when the first output comes back without history, and counts the whole log', async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-tee-'));
    const historyPath = path.join(root, '.ukit', 'storage', 'cache', 'output-history.json');
    const log = citedLog(await compressHookPayload(payload('first'), { projectRoot: root }));
    await compressHookPayload(payload('second'), { projectRoot: root });
    await fs.rm(historyPath);
    await fs.rm(path.join(root, '.ukit', 'storage', 'cache', 'prompt-cache.json'), { force: true });
    await compressHookPayload(payload('first'), { projectRoot: root });
    const stored = await fs.readFile(path.join(root, log), 'utf8');
    expect(stored).toContain('image:latest   second');
    const [entry] = JSON.parse(await fs.readFile(historyPath, 'utf8')).entries;
    expect(entry.rawBytes).toBe(Buffer.byteLength(stored));
  });

  it('starts a new log instead of pushing a cited run out of a full one', async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-tee-'));
    const cited = [];
    for (let i = 0; i < 8; i += 1) cited.push(citedLog(await compressHookPayload(payload(`run${i}`), { projectRoot: root })));
    for (const [i, log] of cited.entries()) {
      expect(await fs.readFile(path.join(root, log), 'utf8')).toContain(`image:latest   run${i}\n`);
    }
    expect(new Set(cited).size).toBe(2);
  });

  it('keeps inside the hook deadline with both the log and the history locked', async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-tee-'));
    const log = citedLog(await compressHookPayload(payload('seed'), { projectRoot: root }));
    const history = path.join(root, '.ukit', 'storage', 'cache', 'output-history.json');
    for (const target of [path.join(root, log), history]) {
      await fs.mkdir(`${target}.lock`);
      await fs.writeFile(path.join(`${target}.lock`, 'owner'), JSON.stringify({ pid: process.pid, token: 'other', ts: Date.now() }));
    }
    const started = Date.now();
    const [, hookOutput] = await runHook('two');
    expect(Date.now() - started).toBeLessThan(7900);
    expect(hookOutput).toContain('updatedToolOutput');
  });

  it('does not wait twice for the locked log of this very output', async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-tee-'));
    const log = citedLog(await compressHookPayload(payload('seed'), { projectRoot: root }));
    await compressHookPayload(payload('two'), { projectRoot: root });
    const history = path.join(root, '.ukit', 'storage', 'cache', 'output-history.json');
    for (const target of [path.join(root, log), history]) {
      await fs.mkdir(`${target}.lock`);
      await fs.writeFile(path.join(`${target}.lock`, 'owner'), JSON.stringify({ pid: process.pid, token: 'other', ts: Date.now() }));
    }
    const [, hookOutput] = await runHook('seed');
    expect(hookOutput).toContain('updatedToolOutput');
    const fresh = citedLog(hookOutput);
    expect(fresh).not.toBe(log);
    expect(await fs.readFile(path.join(root, fresh), 'utf8')).toContain('image:latest   seed\n');
  });
});
