import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// A4 (C100 O4) — repeated-read advisory. Advisory only: it reminds on an unchanged identical read,
// never on a changed file or a different region, and every failure degrades to ''.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const { readAdvisoryMessage } = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit/runtime/read-advisory.mjs')).href);

let dir;
const read = (extra = {}, input = {}) => readAdvisoryMessage({
  projectRoot: dir,
  env: {},
  payload: { tool_name: 'Read', session_id: 's1', tool_input: { file_path: 'a.txt', ...input }, ...extra },
});
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'a4-')); fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n'); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

describe('read-advisory', () => {
  it('is silent on the first read and notifies on the 2nd, then 4th, 8th (no flooding)', () => {
    const out = Array.from({ length: 8 }, () => read());
    expect(out.map((m) => m !== '')).toEqual([false, true, false, true, false, false, false, true]);
    expect(out[1]).toContain('a.txt was read 2x unchanged');
  });

  it('does not flag a re-read after the file changed (edit/write by the agent)', () => {
    read();
    fs.writeFileSync(path.join(dir, 'a.txt'), 'two lines\nmore\n');
    expect(read()).toBe('');
  });

  it('does not flag a different region of the same file', () => {
    read({}, { offset: 1, limit: 10 });
    expect(read({}, { offset: 50, limit: 10 })).toBe('');
  });

  it('keeps sessions and agents separate', () => {
    read();
    expect(read({ session_id: 's2' })).toBe('');
    expect(read({ agent_id: 'agent-9' })).toBe('');
  });

  it('ignores non-Read tools, error responses, missing files and the kill switch', () => {
    read();
    expect(readAdvisoryMessage({ projectRoot: dir, env: {}, payload: { tool_name: 'Grep', session_id: 's1', tool_input: { file_path: 'a.txt' } } })).toBe('');
    expect(read({ tool_response: { isError: true } })).toBe('');
    expect(read({}, { file_path: 'missing.txt' })).toBe('');
    expect(readAdvisoryMessage({ projectRoot: dir, env: { UKIT_READ_ADVISORY: '0' }, payload: { tool_name: 'Read', session_id: 's1', tool_input: { file_path: 'a.txt' } } })).toBe('');
  });

  it('degrades to empty on garbage input and never throws', () => {
    expect(readAdvisoryMessage()).toBe('');
    expect(readAdvisoryMessage({ payload: null, projectRoot: dir })).toBe('');
    expect(readAdvisoryMessage({ payload: { tool_name: 'Read', tool_input: { file_path: 5 } }, projectRoot: dir })).toBe('');
  });

  it('stores only hashed paths and counters, no file content or raw path', () => {
    read(); read();
    const stateDir = path.join(dir, '.ukit', 'storage', 'cache', 'read-advisory');
    const text = fs.readdirSync(stateDir).map((f) => fs.readFileSync(path.join(stateDir, f), 'utf8')).join('');
    expect(text).not.toContain('a.txt');
    expect(text).not.toContain('one');
  });

  it('bounds persisted state', () => {
    for (let i = 0; i < 260; i += 1) {
      fs.writeFileSync(path.join(dir, `f${i}.txt`), `x${i}`);
      read({}, { file_path: `f${i}.txt` });
    }
    const stateDir = path.join(dir, '.ukit', 'storage', 'cache', 'read-advisory');
    const state = JSON.parse(fs.readFileSync(path.join(stateDir, fs.readdirSync(stateDir)[0]), 'utf8'));
    expect(Object.keys(state).length).toBeLessThanOrEqual(200);
  });
});

describe('record-execution wiring', () => {
  it('emits the systemMessage JSON line on the repeated Read; exit 0 and no output when ledger is unavailable', async () => {
    const hook = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/hooks/record-execution.mjs')).href);
    const payload = { tool_name: 'Read', session_id: 'w1', tool_input: { file_path: 'a.txt' } };
    const runs = [];
    for (let i = 0; i < 2; i += 1) runs.push(await hook.runHook({ payload, projectRoot: dir, env: {} }));
    expect(runs.every((r) => (r.code ?? 0) === 0)).toBe(true);
    const lines = runs[1].stdout.split('\n').filter((l) => l.includes('read-advisory'));
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]).systemMessage).toContain('a.txt was read 2x');
    expect(runs[0].stdout).not.toContain('read-advisory');
    const broken = await hook.runHook({ payload, projectRoot: dir, env: { UKIT_EXECUTION_LEDGER_PATH: path.join(dir, 'nope.mjs') } });
    expect(broken.code ?? 0).toBe(0);
    expect(broken.stdout).not.toContain('read-advisory');
  });
});
