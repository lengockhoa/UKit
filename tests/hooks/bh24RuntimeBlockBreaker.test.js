import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const moduleUrl = pathToFileURL(path.resolve('template_project/.claude/ukit/runtime/block-breaker.mjs')).href;
let tmp; let kids = [];
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-breaker-'));
  fs.mkdirSync(path.join(tmp, '.ukit/storage'), { recursive: true });
});
afterEach(() => { for (const k of kids) k.kill(); kids = []; fs.rmSync(tmp, { recursive: true, force: true }); });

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
