// Concurrent runs of one session: reconcile settles only ops whose owner process is provably dead; journal compaction and
// appends are serialised by a per-file lock. Real journal files; a dead pid comes from a process that has exited.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as J from '../../template_project/.claude/ukit/codemode/journal.mjs';
import { withFileLock } from '../../template_project/.claude/ukit/codemode/filelock.mjs';
import { executeProgram } from '../../template_project/.claude/ukit/codemode/run.mjs';
import { cleanTemp, mkProject } from './_helpers.js';

let root; let tmp;
beforeEach(() => { root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'cm-jo-'))); tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'cm-jo-x-'))); });
afterEach(() => { cleanTemp(); fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(tmp, { recursive: true, force: true }); });

const deadPid = () => { const r = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))']); return Number(r.stdout.toString()); };
const open = (o = {}) => J.openJournal({ projectRoot: root, sessionId: 'sess-1', ...o });
const put = (j, op, state = 'DISPATCHED') => j.record(op, { state, class: 'idempotent-write', tool: 'writeFile', targetDigest: 'src/a.js' });
/** Rewrite every record of `op` so it names `own` as its owner (a crash of another process, or a live one). */
const setOwner = (file, own) => {
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).map((r) => ({ ...r, own }));
  fs.writeFileSync(file, `${lines.map((r) => JSON.stringify(r)).join('\n')}\n`);
};

describe('reconcile and live owners', () => {
  it('records the owner pid and start identity only when asked', () => {
    const a = open({ executionId: 'cx-a', trackOwner: true }); put(a, 'o1');
    expect(a.get('o1').own).toMatchObject({ pid: process.pid });
    const b = open({ executionId: 'cx-b' }); put(b, 'o2');
    expect(b.get('o2').own).toBeUndefined();
  });
  it('a live concurrent execution is not reconciled', async () => {
    const j = open({ executionId: 'cx-live', trackOwner: true }); put(j, 'live-1'); put(j, 'live-2', 'AUTHORIZED');
    const r = await J.reconcileSession({ projectRoot: root, sessionId: 'sess-1', exceptExecutionId: 'cx-mine', requireDeadOwner: true });
    expect(r.resolved).toEqual([]);
    expect(r.untouched).toBe(2);
    expect(open().get('live-1').state).toBe('DISPATCHED');
    expect(open().get('live-2').state).toBe('AUTHORIZED');
  });
  it('an execution whose owner is dead is reconciled', async () => {
    const j = open({ executionId: 'cx-dead', trackOwner: true }); put(j, 'd-1'); put(j, 'd-2', 'AUTHORIZED');
    setOwner(j.file, { pid: deadPid(), start: null });
    const r = await J.reconcileSession({ projectRoot: root, sessionId: 'sess-1', exceptExecutionId: 'cx-mine', requireDeadOwner: true });
    expect(r.resolved).toContainEqual({ op: 'd-2', state: 'CANCELLED' });
    expect(open().get('d-2').state).toBe('CANCELLED');
    expect(open().get('d-1').state).toBe('UNKNOWN'); // no probe evidence: never success
  });
  it('an unverifiable owner (alive pid, different start) is left alone unless proven reused', async () => {
    const j = open({ executionId: 'cx-x', trackOwner: true }); put(j, 'u-1');
    setOwner(j.file, { pid: process.pid, start: null });
    const r = await J.reconcileSession({ projectRoot: root, sessionId: 'sess-1', requireDeadOwner: true });
    expect(r.resolved).toEqual([]);
    expect(open().get('u-1').state).toBe('DISPATCHED');
  });
  it('ops written outside a run (no owner) are settled as before', async () => {
    put(open({ executionId: 'cx-old' }), 'old-1', 'AUTHORIZED');
    const r = await J.reconcileSession({ projectRoot: root, sessionId: 'sess-1', requireDeadOwner: true });
    expect(r.resolved).toContainEqual({ op: 'old-1', state: 'CANCELLED' });
  });
  it('without requireDeadOwner the previous behaviour is unchanged', async () => {
    const j = open({ executionId: 'cx-live', trackOwner: true }); put(j, 'l-1', 'AUTHORIZED');
    const r = await J.reconcileSession({ projectRoot: root, sessionId: 'sess-1' });
    expect(r.resolved).toContainEqual({ op: 'l-1', state: 'CANCELLED' });
  });
  it('executeProgram leaves a concurrent live run of the same session untouched and records its own owner', async () => {
    const p = mkProject({ 'a.txt': 'hello' });
    const live = J.openJournal({ projectRoot: p.root, sessionId: 's1', executionId: 'cx-live', trackOwner: true });
    put(live, 'lv-1');
    let mine = null;
    const engine = { id: 'double', available: async () => ({ ok: true }), execute: async ({ onToolCall }) => { await onToolCall([{ id: 'c1', tool: 'read', args: { path: 'a.txt' } }], { seq: 1 }); return { status: 'ok', value: 1, valueText: '1', logs: [], stats: {}, engine: 'double' }; } };
    const res = await executeProgram({ program: 'return 1', projectRoot: p.root, sessionId: 's1' }, {
      engine, scheduler: null, journalApi: J, env: p.env, repairs: new Map(),
      policy: { decide: async () => ({ allow: true, strategy: 'programmatic', reasons: [] }), recordOutcome: async () => ({}) }, telemetry: { emitCodeMode: async () => {} }, config: { enabled: true, mode: 'auto', writes: false },
    });
    expect(res.status).toBe('ok');
    const after = J.openJournal({ projectRoot: p.root, sessionId: 's1' });
    expect(after.get('lv-1').state).toBe('DISPATCHED');
    mine = after.list().find((o) => o.exec !== 'cx-live');
    expect(mine?.own).toMatchObject({ pid: process.pid });
    expect(res.priorUnresolvedOps).toEqual([]);
  });
});

describe('journal lock', () => {
  it('appends release the lock file and a dead owner\'s stale lock is reclaimed', () => {
    const j = open({ executionId: 'cx-1' });
    expect(put(j, 'k1').ok).toBe(true);
    expect(fs.existsSync(`${j.file}.lock`)).toBe(false);
    fs.writeFileSync(`${j.file}.lock`, JSON.stringify({ owner: { pid: deadPid(), start: null }, token: 'stale' }));
    expect(put(j, 'k2').ok).toBe(true);
    expect(fs.existsSync(`${j.file}.lock`)).toBe(false);
  });
  it('withFileLock times out against a live owner and leaves its lock intact', () => {
    const f = path.join(tmp, 'x.json');
    fs.writeFileSync(`${f}.lock`, JSON.stringify({ owner: { pid: process.pid, start: null }, token: 't' }));
    expect(() => withFileLock(f, () => 1, { timeoutMs: 60 })).toThrow(/lock busy/);
    expect(fs.existsSync(`${f}.lock`)).toBe(true);
  });
  it('appends from another process during repeated compaction are never lost', async () => {
    const j = open({ executionId: 'cx-main' }); put(j, 'seed');
    const script = path.join(tmp, 'append.mjs');
    fs.writeFileSync(script, `import * as J from ${JSON.stringify(pathToFileURL(path.resolve('template_project/.claude/ukit/codemode/journal.mjs')).href)};
const j = J.openJournal({ projectRoot: ${JSON.stringify(root)}, sessionId: 'sess-1', executionId: 'cx-child' });
for (let i = 0; i < 150; i += 1) j.record('c-' + i, { state: 'DISPATCHED', class: 'idempotent-write', tool: 'writeFile', targetDigest: 'src/a.js' });
`);
    const child = spawn(process.execPath, [script], { stdio: 'ignore' });
    const exited = new Promise((resolve) => child.on('close', resolve));
    let done = false; exited.then(() => { done = true; });
    while (!done) { try { J.compactJournal(j.file); } catch { /* lock busy is acceptable; loss is not */ } await new Promise((r) => setTimeout(r, 2)); }
    expect(await exited).toBe(0);
    const ops = new Set(fs.readFileSync(j.file, 'utf8').trim().split('\n').map((l) => JSON.parse(l).op));
    for (let i = 0; i < 150; i += 1) expect(ops.has(`c-${i}`), `c-${i}`).toBe(true);
  }, 60_000);
});
