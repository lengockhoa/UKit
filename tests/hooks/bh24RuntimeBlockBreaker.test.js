import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const moduleUrl = pathToFileURL(path.resolve('template_project/.claude/ukit/runtime/block-breaker.mjs')).href;
const { adviseOnBlock, recordAllowedSuccess } = await import(moduleUrl);
let tmp; let kids = [];
beforeEach(() => {
  vi.stubEnv('UKIT_BLOCK_BREAKER', ''); // the suite turns the breaker off for every other test
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-breaker-'));
  fs.mkdirSync(path.join(tmp, '.ukit/storage'), { recursive: true });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); for (const k of kids) k.kill(); kids = []; fs.rmSync(tmp, { recursive: true, force: true }); });

describe('block-breaker under parallel refusals', () => {
  it('counts every one of six refusals made at once', async () => {
    const code = `const m=await import(${JSON.stringify(moduleUrl)});process.stdout.write('r');process.stdin.once('data',()=>{m.adviseOnBlock({projectRoot:${JSON.stringify(tmp)},payload:{session_id:'s',tool_name:'Bash'},reason:'denied x'});process.exit(0)})`;
    kids = Array.from({ length: 6 }, () => spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['pipe', 'pipe', 'inherit'] }));
    await Promise.all(kids.map((k) => new Promise((ok) => k.stdout.once('data', ok))));
    const done = kids.map((k) => new Promise((ok) => k.on('close', ok)));
    for (const k of kids) k.stdin.write('g');
    await Promise.all(done);
    const state = JSON.parse(fs.readFileSync(path.join(tmp, '.ukit/storage/cache/block-breaker.json'), 'utf8'));
    expect(Object.values(state.sessions.s)[0].count).toBe(6);
  });
});

describe('block-breaker state lock', () => {
  const lock = () => path.join(tmp, '.ukit/storage/cache/block-breaker.json.lock');
  const edit = { session_id: 's', tool_name: 'Edit', tool_input: { file_path: '/a/x.js' } };
  const refuse = () => adviseOnBlock({ projectRoot: tmp, payload: edit, reason: 'denied x' });
  const lockOpens = (spy) => spy.mock.calls.filter(([file]) => file === lock()).length;

  it('does not retry when the lock cannot be created at all', () => {
    const open = fs.openSync;
    const spy = vi.spyOn(fs, 'openSync').mockImplementation((file, ...rest) => {
      if (file === lock()) throw Object.assign(new Error('read-only'), { code: 'EACCES' });
      return open(file, ...rest);
    });
    refuse();
    expect(lockOpens(spy)).toBe(1);
  });

  it('gives up on a fresh lock nobody releases long before the 100 tries', () => {
    fs.mkdirSync(path.dirname(lock()), { recursive: true });
    fs.writeFileSync(lock(), '');
    const spy = vi.spyOn(fs, 'openSync');
    refuse();
    expect(lockOpens(spy)).toBeLessThanOrEqual(40); // 150 ms of 5 ms waits
  });

  it('takes the lock to clear an entry after a success', () => {
    for (let i = 0; i < 6; i += 1) refuse();
    const spy = vi.spyOn(fs, 'openSync');
    const payload = { ...edit, tool_response: { filePath: '/a/x.js', is_error: false } };
    expect(recordAllowedSuccess({ projectRoot: tmp, payload })).toBe(1);
    expect(lockOpens(spy)).toBe(1);
  });
});
