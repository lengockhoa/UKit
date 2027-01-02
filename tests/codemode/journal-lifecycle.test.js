// Journal verification state + dependencies (466, 468), owner-STOP cleanup without guards (658) and two parallel lanes where one
// engine crashes (579). Real journal, scheduler slots and broker; engines and guards are doubles. ~12 cases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as J from '../../template_project/.claude/ukit/codemode/journal.mjs';
import * as S from '../../template_project/.claude/ukit/codemode/scheduler.mjs';
import { executeProgram } from '../../template_project/.claude/ukit/codemode/run.mjs';
import { cleanTemp, mkProject } from './_helpers.js';

let root;
const open = (o = {}) => J.openJournal({ projectRoot: root, sessionId: 'sess-1', executionId: 'cx-1', ...o });
const rec = (j, op, state, extra = {}) => j.record(op, { state, class: 'idempotent-write', tool: 'writeFile', targetDigest: 'src/a.js', ...extra });
beforeEach(() => { root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'cm-jl-'))); });
afterEach(() => { cleanTemp(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

describe('operation verification state (466)', () => {
  it('records SUCCEEDED -> VERIFIED with evidence, and the state survives a reopen', () => {
    const j = open();
    rec(j, 'w1', 'DISPATCHED'); rec(j, 'w1', 'SUCCEEDED');
    expect(j.get('w1').state).toBe('SUCCEEDED');
    expect(rec(j, 'w1', 'VERIFIED', { evidence: 'readback:sha256-match' }).ok).toBe(true);
    const again = open();
    expect(again.get('w1')).toMatchObject({ state: 'VERIFIED', evidence: 'readback:sha256-match' });
    const lines = fs.readFileSync(j.file, 'utf8').trim().split('\n').map((l) => JSON.parse(l).state);
    expect(lines).toEqual(['DISPATCHED', 'SUCCEEDED', 'VERIFIED']);
  });
  it('VERIFIED is terminal: it neither regresses nor counts as unresolved, and reconcile leaves it alone', async () => {
    const j = open();
    rec(j, 'w1', 'DISPATCHED'); rec(j, 'w1', 'SUCCEEDED'); rec(j, 'w1', 'VERIFIED');
    expect(rec(j, 'w1', 'SUCCEEDED')).toMatchObject({ ok: false, reason: 'regress', from: 'VERIFIED' });
    expect(rec(j, 'w1', 'DISPATCHED')).toMatchObject({ ok: false, reason: 'regress' });
    expect(j.unresolved()).toHaveLength(0);
    const r = await J.reconcileSession({ projectRoot: root, sessionId: 'sess-1' });
    expect(r).toMatchObject({ resolved: [], unknown: [], blocked: [] });
    expect(open().get('w1').state).toBe('VERIFIED');
  });
  it('only SUCCEEDED can become VERIFIED: a failed or unknown op cannot be marked verified', () => {
    const j = open();
    rec(j, 'f', 'DISPATCHED'); rec(j, 'f', 'FAILED_AFTER_EFFECT');
    expect(rec(j, 'f', 'VERIFIED')).toMatchObject({ ok: false, reason: 'regress' });
    rec(j, 'c', 'AUTHORIZED'); rec(j, 'c', 'CANCELLED');
    expect(rec(j, 'c', 'VERIFIED')).toMatchObject({ ok: false, reason: 'regress' });
  });
  it('an UNKNOWN op settled by probe evidence as SUCCEEDED may then be VERIFIED; without evidence it is never success', async () => {
    const j = open();
    rec(j, 'u', 'DISPATCHED'); rec(j, 'nop', 'DISPATCHED');
    const none = await J.reconcileSession({ projectRoot: root, sessionId: 'sess-1' });
    expect(none.unknown.sort()).toEqual(['nop', 'u']);
    expect(open().get('u').state).toBe('UNKNOWN');
    const probed = await J.reconcileSession({ projectRoot: root, sessionId: 'sess-1', probe: (op) => (op.op === 'u' ? 'SUCCEEDED' : 'UNKNOWN') });
    expect(probed.resolved).toEqual([{ op: 'u', state: 'SUCCEEDED' }]);
    expect(open().get('nop').state).toBe('UNKNOWN');
    expect(rec(open(), 'u', 'VERIFIED').ok).toBe(true);
  });
});

describe('operation dependencies (468)', () => {
  it('stores dependsOn (bounded, as strings) on the record', () => {
    const j = open();
    rec(j, 'a', 'DISPATCHED');
    rec(j, 'b', 'DISPATCHED', { dependsOn: ['a'] });
    rec(j, 'c', 'DISPATCHED', { dependsOn: Array.from({ length: 40 }, (_, i) => `d${i}`) });
    expect(open().get('b').deps).toEqual(['a']);
    expect(open().get('c').deps).toHaveLength(16);
    expect(open().get('a').deps).toBeUndefined();
  });
  it('a dependent of an op that stays UNKNOWN stays unresolved and is not auto-settled', async () => {
    const j = open();
    rec(j, 'a', 'DISPATCHED');
    rec(j, 'b', 'AUTHORIZED', { dependsOn: ['a'] }); // would be CANCELLED on its own
    rec(j, 'c', 'DISPATCHED', { dependsOn: ['b'] }); // transitive
    const r = await J.reconcileSession({ projectRoot: root, sessionId: 'sess-1' });
    expect(r.unknown).toEqual(['a']);
    expect(r.blocked.sort()).toEqual(['b', 'c']);
    const after = open();
    expect(after.get('a').state).toBe('UNKNOWN');
    expect(after.get('b').state).toBe('AUTHORIZED');
    expect(after.get('c').state).toBe('DISPATCHED');
    expect(after.unresolved().map((o) => o.op).sort()).toEqual(['a', 'b', 'c']);
  });
  it('once the dependency is resolved by evidence, the dependents settle on the next reconcile (never as success without evidence)', async () => {
    const j = open();
    rec(j, 'a', 'DISPATCHED');
    rec(j, 'b', 'AUTHORIZED', { dependsOn: ['a'] });
    rec(j, 'c', 'DISPATCHED', { dependsOn: ['a'] });
    const r = await J.reconcileSession({ projectRoot: root, sessionId: 'sess-1', probe: (op) => (op.op === 'a' ? 'FAILED_BEFORE_EFFECT' : 'UNKNOWN') });
    expect(r.blocked).toEqual([]);
    const after = open();
    expect(after.get('a').state).toBe('FAILED_BEFORE_EFFECT');
    expect(after.get('b').state).toBe('CANCELLED');
    expect(after.get('c').state).toBe('UNKNOWN'); // probe gave no evidence for c
  });
  it('a dependency cycle cannot be settled and is reported blocked, never looped on', async () => {
    const j = open();
    rec(j, 'x', 'AUTHORIZED', { dependsOn: ['y'] }); rec(j, 'y', 'AUTHORIZED', { dependsOn: ['x'] });
    const r = await J.reconcileSession({ projectRoot: root, sessionId: 'sess-1' });
    expect(r.blocked.sort()).toEqual(['x', 'y']);
  });
  it('an op with no dependencies is unaffected by blocked ones', async () => {
    const j = open();
    rec(j, 'a', 'DISPATCHED'); rec(j, 'b', 'AUTHORIZED', { dependsOn: ['a'] }); rec(j, 'free', 'AUTHORIZED');
    await J.reconcileSession({ projectRoot: root, sessionId: 'sess-1' });
    expect(open().get('free').state).toBe('CANCELLED');
  });
});

// ---- run-level cases ----
const slotDir = () => path.join(root, 'slots');
const scheduler = (limit = 2) => ({ ...S, acquireSlot: (o) => S.acquireSlot({ ...o, slotDir: slotDir(), limit, owner: { pid: process.pid, start: null } }) });
const slotFiles = () => { try { return fs.readdirSync(slotDir()).filter((n) => /^slot-\d+\.json$/.test(n)); } catch { return []; } };
const okResult = (value = 1) => ({ status: 'ok', value, valueText: JSON.stringify(value), logs: [], stats: {}, engine: 'double' });
function deps(p, engine, over = {}) {
  return {
    engine: { id: 'double', available: async () => ({ ok: true }), execute: engine }, scheduler: scheduler(), journalApi: J, env: p.env, repairs: new Map(),
    policy: { decide: async () => ({ allow: true, strategy: 'programmatic', reasons: [] }), recordOutcome: async () => ({}), readCodeModeConfig: async () => ({ enabled: true, mode: 'auto', writes: false }) },
    telemetry: { emitCodeMode: async () => {} }, ...over,
  };
}
const req = (p, extra = {}) => ({ program: 'return await tools.read({path:"a.txt"})', projectRoot: p.root, sessionId: 's1', ...extra });

describe('owner STOP during a run (658)', () => {
  it('releases the slot and consults no guard while cleaning up', async () => {
    const p = mkProject({ 'a.txt': 'hello' });
    const seen = { ownerStop: 0, fileGuard: 0, sensitive: 0 };
    let stopped = false; let atEngineExit = null;
    const authorization = {
      ownerStop: async () => { seen.ownerStop += 1; return stopped; },
      fileGuard: () => { seen.fileGuard += 1; return null; },
      sensitive: async () => { seen.sensitive += 1; return null; },
    };
    const engine = async ({ onToolCall, signal, onSpawn }) => {
      onSpawn?.(null);
      const first = await onToolCall([{ id: 'c1', tool: 'read', args: { path: 'a.txt' } }], { seq: 1 });
      expect(first[0].ok).toBe(true);
      stopped = true; // the owner presses STOP now
      const second = await onToolCall([{ id: 'c2', tool: 'read', args: { path: 'a.txt' } }], { seq: 2 });
      expect(second[0]).toMatchObject({ ok: false, error: { category: 'owner-stop' } });
      expect(signal.aborted).toBe(true);
      atEngineExit = { ...seen, slots: slotFiles().length };
      return { status: 'error', error: { category: 'cancelled', message: 'cancelled' }, logs: [], stats: {}, engine: 'double' };
    };
    const r = await executeProgram(req(p), deps(p, engine, { authorization }));
    expect(r).toMatchObject({ status: 'stopped', category: 'owner-stop' });
    expect(atEngineExit.slots).toBe(1); // the slot was held while the engine ran
    expect(slotFiles()).toHaveLength(0); // and is released after STOP
    expect(seen).toEqual({ ownerStop: atEngineExit.ownerStop, fileGuard: atEngineExit.fileGuard, sensitive: atEngineExit.sensitive }); // no guard call during cleanup
  });
  it('no operation is dispatched after STOP and the op left behind is CANCELLED, not unresolved', async () => {
    const p = mkProject({ 'a.txt': 'hello' });
    const authorization = { ownerStop: async () => true, fileGuard: () => null, sensitive: async () => null };
    let results;
    const engine = async ({ onToolCall }) => { results = await onToolCall([{ id: 'c1', tool: 'read', args: { path: 'a.txt' } }], { seq: 1 }); return { status: 'error', error: { category: 'cancelled', message: 'x' }, logs: [], stats: {}, engine: 'double' }; };
    const r = await executeProgram(req(p), deps(p, engine, { authorization }));
    expect(results[0]).toMatchObject({ ok: false, error: { category: 'owner-stop' } });
    expect(r.status).toBe('stopped');
    expect(J.openJournal({ projectRoot: p.root, sessionId: 's1' }).unresolved()).toHaveLength(0);
    expect(slotFiles()).toHaveLength(0);
  });
});

describe('two parallel lanes, one engine crashes (579)', () => {
  it('the other lane completes ok and every slot is released', async () => {
    const p = mkProject();
    const gate = new Promise((r) => setTimeout(r, 40));
    const good = async () => { await gate; return okResult('lane-b'); };
    const crash = async () => { await gate; throw new Error('engine crashed: segfault'); };
    const [a, b] = await Promise.all([
      executeProgram(req(p, { sessionId: 'lane-a', agentId: 'a' }), deps(p, crash)),
      executeProgram(req(p, { sessionId: 'lane-b', agentId: 'b' }), deps(p, good)),
    ]);
    expect(b).toMatchObject({ status: 'ok', value: 'lane-b' });
    expect(['error', 'fallback']).toContain(a.status);
    expect(a.status).not.toBe('ok');
    expect(a.strategy).toBe('traditional');
    expect(slotFiles()).toHaveLength(0);
  });
  it('a crash while both lanes hold the only two slots frees them for the next waiter, and registered children are dropped', async () => {
    const p = mkProject();
    const started = []; const release = []; let crashNow;
    const crashed = new Promise((r) => { crashNow = r; });
    const lane = (crashes) => async ({ onSpawn }) => {
      onSpawn?.(process.pid); // a registered child pid (this process: never killed, only recorded and unregistered)
      started.push(crashes);
      if (crashes) { await crashed; throw new Error('native engine died'); }
      await new Promise((r) => release.push(r));
      return okResult('survivor');
    };
    const a = executeProgram(req(p, { sessionId: 'l1' }), deps(p, lane(true)));
    const b = executeProgram(req(p, { sessionId: 'l2' }), deps(p, lane(false)));
    for (let i = 0; i < 100 && started.length < 2; i += 1) await new Promise((r) => setTimeout(r, 10));
    expect(slotFiles()).toHaveLength(2);
    const third = executeProgram(req(p, { sessionId: 'l3' }), deps(p, async () => okResult('third')));
    await new Promise((r) => setTimeout(r, 60));
    expect(slotFiles()).toHaveLength(2); // the third lane is waiting, not running
    crashNow();
    const [ra, rt] = [await a, await third];
    expect(ra.status).not.toBe('ok');
    expect(rt).toMatchObject({ status: 'ok', value: 'third' }); // the crashed lane's slot was handed over
    release.forEach((r) => r());
    expect(await b).toMatchObject({ status: 'ok', value: 'survivor' });
    expect(slotFiles()).toHaveLength(0);
    const children = path.join(p.root, '.ukit/storage/codemode/children');
    expect(fs.existsSync(children) ? fs.readdirSync(children) : []).toHaveLength(0);
  });
});
