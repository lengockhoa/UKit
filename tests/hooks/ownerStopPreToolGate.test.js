// P0: after the owner STOP is persisted, NO new tool / shell / edit / subagent may start for that session or for
// subagents delegated by it (parent id from the host-written header); an independent session in the same repo is untouched.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runHook } from '../../template_project/.claude/hooks/owner-stop-gate.mjs';
import { parentSessionIdOf, ownerStopBlocksStart } from '../../template_project/.omp/hooks/pre/ukit-bridge.js';

let root;
const writeState = (id, extra = {}) => {
  const dir = path.join(root, '.ukit/storage/cache/route-state');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ sessionId: id, taskInstanceId: `task-${id}`, ...extra }));
};
const call = (tool_name, session_id, extra = {}, harness = 'omp') =>
  runHook({ projectRoot: root, env: { UKIT_HARNESS: harness, UKIT_HOOK_CHAIN_RUNNER: '1' }, payload: { tool_name, tool_input: { command: 'ls', file_path: 'a.txt', prompt: 'x' }, session_id, ...extra } });

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-stop-pre-'));
  writeState('P', { ownerControl: { kind: 'stop', sessionId: 'P', ts: 1 } });
  writeState('OTHER');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('owner STOP blocks new tool starts', () => {
  for (const tool of ['Bash', 'Read', 'Grep', 'Edit', 'Write', 'Task', 'Agent', 'MultiEdit', 'Skill', 'WebFetch', 'WebSearch', 'TaskStop', 'SendMessage', 'CronCreate', 'mcp__srv__anything', 'SomeFutureTool']) {
    it(`${tool} is denied for the stopped session on every harness`, async () => {
      for (const harness of ['omp', 'claude-code']) {
        const r = await call(tool, 'P', {}, harness);
        expect(r.code, `${harness}/${tool}`).toBe(2);
        expect(r.stderr).toMatch(/Owner STOP/);
      }
    });
  }
  it('a delegated subagent (own session id, parent = stopped session) is denied too', async () => {
    const r = await call('Bash', 'CHILD', { ukit_parent_session_id: 'P', ukit_subagent_session: true });
    expect(r.code).toBe(2);
  });
  it('an independent session sharing the repo, and its subagents, are not affected', async () => {
    expect((await call('Bash', 'OTHER')).code).toBe(0);
    expect((await call('Task', 'OTHER2', { ukit_parent_session_id: 'OTHER' })).code).toBe(0);
    expect((await call('Bash', 'NOSTATE')).code).toBe(0);
  });
  it('a payload without any session identity cannot be attributed to the stopped session', async () => {
    expect((await call('Bash', undefined)).code).toBe(0);
  });
  it('lifting the marker (new genuine owner prompt) allows tools again; no expiry before that', async () => {
    writeState('P', { ownerControl: { kind: 'stop', sessionId: 'P', ts: 1 } });
    expect((await call('Bash', 'P')).code).toBe(2);
    writeState('P');
    expect((await call('Bash', 'P')).code).toBe(0);
  });
});

describe('omp bridge parent identity', () => {
  const ctx = (parentSession) => ({ sessionManager: { getHeader: () => ({ parentSession }) } });
  it('reads the parent session id from the host-written header file name', () => {
    expect(parentSessionIdOf(ctx('/Users/x/.omp/agent/sessions/--p--/2026-10-31T17-44-21-929Z_01a19310-00a9-72be-8548-f7c3a331f64b.jsonl'))).toBe('01a19310-00a9-72be-8548-f7c3a331f64b');
  });
  it('is undefined for a main session or an unreadable header', () => {
    expect(parentSessionIdOf(ctx(undefined))).toBeUndefined();
    expect(parentSessionIdOf({})).toBeUndefined();
    expect(parentSessionIdOf(ctx('garbage'))).toBeUndefined();
  });
});

describe('in-flight route publication', () => {
  it('a STOP in the raw per-session record still holds while the publication is incomplete', async () => {
    writeState('P', { routePublicationIncomplete: true, ownerControl: { kind: 'stop', sessionId: 'P', ts: 1 } });
    expect((await call('Bash', 'P')).code).toBe(2);
  });
});

describe('omp bridge: common pre-execution points', () => {
  const ctxFor = (id, parentFile) => ({ sessionManager: { getSessionId: () => id, getHeader: () => (parentFile ? { parentSession: parentFile } : {}) } });
  it('tool_call of ANY tool name by the stopped session is blocked; an independent session is not', async () => {
    expect(await ownerStopBlocksStart(root, { toolName: 'brand_new_tool' }, ctxFor('P'))).toBe(true);
    expect(await ownerStopBlocksStart(root, { toolName: 'brand_new_tool' }, ctxFor('OTHER'))).toBe(false);
  });
  it('a spawn/tool by a subagent whose host-written parent is the stopped session is blocked', async () => {
    expect(await ownerStopBlocksStart(root, {}, ctxFor('CHILD', '/s/2026-10-31T17-44-21-929Z_P.jsonl'))).toBe(true);
    expect(await ownerStopBlocksStart(root, {}, ctxFor('CHILD2', '/s/2026-10-31T17-44-21-929Z_OTHER.jsonl'))).toBe(false);
  });
  it('after the marker is lifted by an explicit new owner prompt the same start is allowed', async () => {
    writeState('P');
    expect(await ownerStopBlocksStart(root, {}, ctxFor('P'))).toBe(false);
  });
});

describe('parentSessionIdOf', () => {
  const hdr = (parentSession) => ({ sessionManager: { getHeader: () => ({ parentSession }) } });
  it('extracts the id after the timestamp prefix, including ids that contain underscores', () => {
    expect(parentSessionIdOf(hdr('/s/2026-10-31T17-44-21-929Z_P.jsonl'))).toBe('P');
    expect(parentSessionIdOf(hdr('/s/2026-10-31T17-44-21-929Z_abc_def.jsonl'))).toBe('abc_def');
    expect(parentSessionIdOf(hdr('C:\\s\\2026-10-31T17-44-21-929Z_W1.jsonl'))).toBe('W1');
    expect(parentSessionIdOf(hdr(''))).toBeUndefined();
    expect(parentSessionIdOf({})).toBeUndefined();
  });
});

describe('indeterminate read (fail closed only when a STOP could exist)', () => {
  const hang = () => new Promise(() => {});
  const boom = async () => { throw new Error('read failed'); };
  const callWith = (stopProbe, session_id) =>
    runHook({ projectRoot: root, deadlineMs: 600, stopProbe, env: { UKIT_HOOK_CHAIN_RUNNER: '1' }, payload: { tool_name: 'Bash', session_id } });
  it('slow read + STOP file present => deny', async () => {
    expect((await callWith(hang, 'P')).code).toBe(2);
  });
  it('erroring read + STOP file present => deny', async () => {
    expect((await callWith(boom, 'P')).code).toBe(2);
  });
  it('slow or erroring read + no state file (ENOENT) => allow', async () => {
    expect((await callWith(hang, 'NOSTATE')).code).toBe(0);
    expect((await callWith(boom, 'NOSTATE')).code).toBe(0);
  });
  it('slow read + non-STOP state file => allow (normal session not wedged)', async () => {
    expect((await callWith(hang, 'OTHER')).code).toBe(0);
  });
  it('erroring read + state file exists but unparsable => deny', async () => {
    fs.writeFileSync(path.join(root, '.ukit/storage/cache/route-state/BAD.json'), '{not json');
    expect((await callWith(boom, 'BAD')).code).toBe(2);
  });
});
