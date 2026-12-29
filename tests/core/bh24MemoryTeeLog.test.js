import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { compressHookPayload } from '../../template_project/.claude/ukit/runtime/output-compression.mjs';

const HOOK = path.resolve('template_project/.claude/ukit/runtime/output-compression.mjs');
const output = (state) => Array.from({ length: 3000 }, (_, i) => `service-${String(i).padStart(4, '0')}   image:latest   ${i === 150 ? state : 'running'}`).join('\n');
const payload = (state) => ({ session_id: state, tool_input: { command: 'docker compose ps' }, tool_response: { stdout: output(state), stderr: '' } });
const citedLog = (hookOutput) => /\.ukit\/storage\/cache\/tee\/[^\s"\\)]+/.exec(hookOutput)[0];

describe('tee logs of runs with the same summary', () => {
  let root;
  afterEach(async () => fs.rm(root, { recursive: true, force: true }));

  const runHook = (state) => new Promise((resolve) => {
    const child = spawn(process.execPath, [HOOK], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root, HOME: root, USERPROFILE: root } });
    let stdout = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.on('close', () => resolve([state, stdout]));
    child.stdin.end(JSON.stringify(payload(state)));
  });

  const start = async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-tee-')); };
  const cache = (name) => path.join(root, '.ukit', 'storage', 'cache', name);
  const read = (log) => fs.readFile(path.join(root, log), 'utf8');
  const states = (text) => text.split('\n').filter((line) => line.startsWith('service-0150'));

  it('gives every session a log with its own output only, also when hooks run at once', async () => {
    await start();
    const seed = citedLog(await compressHookPayload(payload('seed'), { projectRoot: root }));
    const seedText = await read(seed);
    const results = await Promise.all(['one', 'two', 'three'].map(runHook));
    for (const [state, hookOutput] of results) {
      const text = await read(citedLog(hookOutput));
      expect(states(text)).toEqual([`service-0150   image:latest   ${state}`]);
      expect(text).toContain('service-2999');
    }
    expect(await read(seed)).toBe(seedText);
    expect((await fs.readdir(cache('tee'))).filter((name) => !name.endsWith('.log'))).toEqual([]);
  });

  it('returns to the first log when the first output comes back, and reports its size', async () => {
    await start();
    const first = citedLog(await compressHookPayload(payload('first'), { projectRoot: root }));
    expect(citedLog(await compressHookPayload(payload('second'), { projectRoot: root }))).not.toBe(first);
    expect(citedLog(await compressHookPayload(payload('first'), { projectRoot: root }))).toBe(first);
    expect(states(await read(first))).toEqual(['service-0150   image:latest   first']);
    const [entry] = JSON.parse(await fs.readFile(cache('output-history.json'), 'utf8')).entries;
    expect(entry.rawBytes).toBe(Buffer.byteLength(await read(first)));
  });

  it('never writes to the file a damaged history entry names', async () => {
    await start();
    await compressHookPayload(payload('seed'), { projectRoot: root });
    await fs.writeFile(path.join(root, 'app.js'), 'export default 1;\n');
    const history = JSON.parse(await fs.readFile(cache('output-history.json'), 'utf8'));
    for (const entry of history.entries) {
      entry.summary = entry.summary.replaceAll(entry.rawPath, 'app.js');
      entry.rawPath = 'app.js';
    }
    await fs.writeFile(cache('output-history.json'), JSON.stringify(history));
    await fs.rm(cache('prompt-cache.json'), { force: true });
    const cited = citedLog(await compressHookPayload(payload('two'), { projectRoot: root }));
    expect(await fs.readFile(path.join(root, 'app.js'), 'utf8')).toBe('export default 1;\n');
    expect(states(await read(cited))).toEqual(['service-0150   image:latest   two']);
  });

  it('keeps inside the hook deadline with the history locked', async () => {
    await start();
    await compressHookPayload(payload('seed'), { projectRoot: root });
    const lock = `${cache('output-history.json')}.lock`;
    await fs.mkdir(lock);
    await fs.writeFile(path.join(lock, 'owner'), JSON.stringify({ pid: process.pid, token: 'other', ts: Date.now() }));
    const started = Date.now();
    const [, hookOutput] = await runHook('two');
    expect(Date.now() - started).toBeLessThan(7900);
    expect(states(await read(citedLog(hookOutput)))).toEqual(['service-0150   image:latest   two']);
  });
});
