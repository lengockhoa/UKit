// Shared fault-injection harness for tests/codemode (doubles only; no test runner import). Everything is deps-based: executeProgram
// takes engine/scheduler/policy/telemetry/journal doubles, and the broker takes an injectable tool table.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createBroker } from '../../template_project/.claude/ukit/codemode/broker.mjs';
import { createToolSet } from '../../template_project/.claude/ukit/codemode/tools.mjs';
import * as journalApi from '../../template_project/.claude/ukit/codemode/journal.mjs';
import { call } from './_helpers.js';

export { journalApi, call };
export const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const okResult = (value = 1) => ({ status: 'ok', value, valueText: JSON.stringify(value), logs: [], stats: { initUs: 5, runUs: 9 }, engine: 'double' });
export const failResult = (category, message = 'boom', cleanup = { killed: false }) => ({ status: 'error', error: { category, message }, logs: [], stats: {}, engine: 'double', cleanup });

/** Scheduler double: counts slot acquisitions/releases and child registrations. */
export function scheduler(over = {}) {
  const c = { acquired: 0, released: 0, registered: [], unregistered: [] };
  return {
    c,
    acquireSlot: async () => { c.acquired += 1; return { release: async () => { c.released += 1; } }; },
    registerChild: ({ pid }) => { c.registered.push(pid); },
    unregisterChild: ({ pid }) => { c.unregistered.push(pid); },
    ...over,
  };
}

export const cfgWrites = { enabled: true, mode: 'auto', writes: true };
export const cfgReads = { enabled: true, mode: 'auto', writes: false };

/** Full deps with doubles. `exec` is the engine's execute(). Real journal (journalApi) unless `journalApi: null`. */
// Every "next run" in these suites is the same test process, whose pid is alive; the scenario being simulated is a run that DIED
// (journal-owner.test.js covers the live-owner skip), so the default journal settles ops whatever their recorded owner.
const diedOwnerJournal = { ...journalApi, reconcileSession: (a) => journalApi.reconcileSession({ ...a, requireDeadOwner: false }) };
export function harness(p, exec, over = {}) {
  const engine = { id: 'double', available: async () => ({ ok: true }), execute: exec };
  const sched = over.scheduler ?? scheduler();
  const calls = { decide: 0, recordOutcome: [], emit: [] };
  const policy = {
    decide: async () => { calls.decide += 1; return { allow: true, strategy: 'programmatic', reasons: [] }; },
    recordOutcome: async (o) => { calls.recordOutcome.push(o.category); return {}; },
  };
  const telemetry = { emitCodeMode: async (_root, rec) => { calls.emit.push(rec); } };
  const deps = { engine, policy, telemetry, scheduler: sched, journalApi: diedOwnerJournal, env: p.env, repairs: new Map(), config: cfgWrites, ...over };
  return { deps, sched, calls, engine };
}
export const req = (p, extra = {}) => ({ program: 'return await tools.read({path:"a.txt"})', projectRoot: p.root, sessionId: 's1', ...extra });

/** Broker factory with a tool table: the real tools, selectively replaced/extended. `wrap(name, fn(realRun) -> run)`. */
export function brokerWithTools({ wrap = {}, extra = [] } = {}) {
  return (o) => {
    const base = createToolSet(o.config);
    const map = new Map();
    for (const [name, t] of base) map.set(name, wrap[name] ? { ...t, run: wrap[name](t.run) } : t);
    for (const t of extra) map.set(t.name, t);
    return createBroker({ ...o, tools: map });
  };
}

/** A simulated non-idempotent external tool (no provider idempotency exists, so the broker must never replay it). */
export function externalTool(counter, { after = null } = {}) {
  return Object.freeze({
    name: 'createTicket', class: 'external', maxResultBytes: 4096, hosts: ['Write'], write: true,
    schema: Object.freeze({ type: 'object', properties: { path: { type: 'string', minLength: 1, maxLength: 4096 }, content: { type: 'string', maxLength: 1024 } }, required: ['path', 'content'] }),
    targets: (a) => [{ path: a.path, kind: 'file' }],
    run: async () => { counter.n += 1; const out = { id: `T-${counter.n}`, status: 'created' }; if (after) await after(out); return out; },
  });
}

export const states = (p, sessionId = 's1') => Object.fromEntries(journalApi.openJournal({ projectRoot: p.root, sessionId }).list().map((o) => [o.op, o.state]));
export const stateList = (p, sessionId = 's1') => Object.values(states(p, sessionId));
export const read = (p, rel) => fs.readFileSync(path.join(p.root, rel), 'utf8');
export const has = (p, rel) => fs.existsSync(path.join(p.root, rel));

/** A journal wrapper that lets a test reject chosen records the way a full/failed disk does (record() reports {ok:false}). */
export function faultyJournal(p, { failOn = () => false, throwOn = () => false, sessionId = 's1', executionId = null } = {}) {
  const real = journalApi.openJournal({ projectRoot: p.root, sessionId, executionId });
  const seen = [];
  return {
    seen,
    get file() { return real.file; },
    record(op, f) {
      seen.push(`${f.state}:${f.tool ?? ''}`);
      if (throwOn(op, f)) throw Object.assign(new Error('EIO'), { code: 'EIO' });
      if (failOn(op, f)) return { ok: false, reason: 'io', error: 'ENOSPC' };
      return real.record(op, f);
    },
    get: (o) => real.get(o), unresolved: () => real.unresolved(), list: () => real.list(), close: () => real.close(),
  };
}

export const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
export async function gone(pid, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (!alive(pid)) return true; await new Promise((r) => setTimeout(r, 25)); }
  return !alive(pid);
}
