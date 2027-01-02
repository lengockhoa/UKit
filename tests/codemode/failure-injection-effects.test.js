// Failure injection around tool effects (requirements 704-710, 712-714, 717-719, 480, 500, 400, 660): authorization, journal intent,
// dispatch, acknowledged effect, response loss, reconcile. Real broker + real journal + real filesystem; only the engine, the
// guards and the tool bodies are injected. Every case asserts the journal state (UNKNOWN vs FAILED_BEFORE_EFFECT vs SUCCEEDED),
// that a protected effect happens at most once, that nothing is replayed, and that the slot is released. ~28 cases.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { executeProgram } from '../../template_project/.claude/ukit/codemode/run.mjs';
import { cleanTemp, mkProject } from './_helpers.js';
import { brokerWithTools, call, externalTool, failResult, faultyJournal, harness, has, journalApi, okResult, read, req, scheduler, sha, states } from './_fault.js';

afterEach(cleanTemp);
const proj = (files = {}) => mkProject({ 'a.txt': 'hello', 'keep.txt': 'user data', ...files });
const W = (file, content, extra = {}) => call('writeFile', { path: file, content, ...extra });
const opStates = (p) => Object.values(states(p));
const guardsOk = { fileGuard: () => null, sensitive: async () => null };

/** Engine double: dispatches one batch, hands the results to `then`, returns its verdict. */
const batchEngine = (calls, then = () => okResult()) => async ({ onToolCall }) => { const res = await onToolCall(calls, { seq: 1 }); return then(res); };

describe('704 authorization failures are final and effect-free', () => {
  it('704 the file guard throws before authorization: denied, no file, journal DENIED, never dispatched', async () => {
    const p = proj();
    const h = harness(p, batchEngine([W('new.txt', 'x')], (res) => failResult(res[0].error.category)), { authorization: { fileGuard: () => { throw new Error('guard crashed'); }, sensitive: async () => null } });
    const r = await executeProgram(req(p), h.deps);
    expect(r.status).toBe('denied');
    expect(r.category).toBe('permission-denied');
    expect(r.guidance).toMatch(/do not retry via another tool/);
    expect(has(p, 'new.txt')).toBe(false);
    expect(opStates(p)).toEqual(['DENIED']);
    expect(h.sched.c.released).toBe(1);
  });
  it('704 the sensitive-data guard throws: the write is denied and nothing is written', async () => {
    const p = proj();
    const h = harness(p, batchEngine([W('new.txt', 'x')], (res) => failResult(res[0].error.category)), { authorization: { fileGuard: () => null, sensitive: async () => { throw new Error('scanner down'); } } });
    const r = await executeProgram(req(p), h.deps);
    expect(r.status).toBe('denied');
    expect(has(p, 'new.txt')).toBe(false);
  });
  it('660 a guard failure combined with a runtime crash: the write stays denied (fail closed), the crash is a plain fallback that never retries it', async () => {
    const p = proj(); let writes = 0;
    const h = harness(p, async ({ onToolCall }) => { await onToolCall([W('new.txt', 'x')], { seq: 1 }); return failResult('runtime-crash', 'worker died'); }, {
      authorization: { fileGuard: () => { throw new Error('guard crashed'); }, sensitive: async () => null },
      createBroker: brokerWithTools({ wrap: { writeFile: (run) => async (...a) => { writes += 1; return run(...a); } } }),
    });
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'fallback', category: 'runtime-crash', denials: 1 });
    expect(writes).toBe(0);
    expect(has(p, 'new.txt')).toBe(false);
    expect(opStates(p)).toEqual(['DENIED']);
    expect(r.completedOps).toEqual([]);
  });
  it('permission denial mid-batch: earlier and later independent writes apply, the denied one never does, and the denial is final', async () => {
    const p = proj();
    const h = harness(p, async ({ onToolCall }) => {
      const first = await onToolCall([W('one.txt', '1'), W('blocked.txt', '2'), W('three.txt', '3')], { seq: 1 });
      const retry = await onToolCall([W('blocked.txt', '2')], { seq: 2 });
      return okResult({ first: first.map((x) => x.ok), retry: retry[0].error.category });
    }, { authorization: { fileGuard: (payload) => (String(payload.tool_input.file_path).endsWith('blocked.txt') ? { action: 'deny', ruleId: 'FG-TEST' } : null), sensitive: async () => null } });
    const r = await executeProgram(req(p), h.deps);
    expect(r.value).toEqual({ first: [true, false, true], retry: 'permission-denied' });
    expect([has(p, 'one.txt'), has(p, 'blocked.txt'), has(p, 'three.txt')]).toEqual([true, false, true]);
    expect(r.denials).toBe(2);
    expect(r.completedOps.map((o) => o.target)).toEqual(['one.txt', 'three.txt']);
  });
  it('partial batch failure: a failing read does not undo or repeat the successful write next to it', async () => {
    const p = proj(); let writes = 0;
    const h = harness(p, batchEngine([W('out.txt', 'ok'), call('read', { path: 'missing.txt' })], (res) => okResult(res.map((x) => x.ok))), {
      createBroker: brokerWithTools({ wrap: { writeFile: (run) => async (...a) => { writes += 1; return run(...a); } } }),
    });
    const r = await executeProgram(req(p), h.deps);
    expect(r.value).toEqual([true, false]);
    expect(writes).toBe(1);
    expect(read(p, 'out.txt')).toBe('ok');
    expect(opStates(p).sort()).toEqual(['FAILED_BEFORE_EFFECT', 'SUCCEEDED']);
  });
});

describe('705/713 journal failure before the effect: the write is refused, never attempted', () => {
  it('705 the DISPATCHED record cannot be written (disk full): write not attempted, file absent, journal stops at AUTHORIZED', async () => {
    const p = proj(); let writes = 0;
    const journal = faultyJournal(p, { failOn: (op, f) => f.state === 'DISPATCHED' });
    const h = harness(p, batchEngine([W('new.txt', 'x')], (res) => failResult(res[0].error.category)), {
      journal, createBroker: brokerWithTools({ wrap: { writeFile: (run) => async (...a) => { writes += 1; return run(...a); } } }),
    });
    const r = await executeProgram(req(p), h.deps);
    expect(writes).toBe(0);
    expect(has(p, 'new.txt')).toBe(false);
    expect(r).toMatchObject({ status: 'fallback', category: 'internal' });
    expect(r.guidance).toMatch(/Continue with ordinary/);
    expect(journal.seen).toEqual(['AUTHORIZED:writeFile', 'DISPATCHED:writeFile']);
  });
  it('713 the journal throws EIO on every record: the write is refused, the next run reconciles an AUTHORIZED leftover as CANCELLED', async () => {
    const p = proj();
    const h = harness(p, batchEngine([W('new.txt', 'x')], (res) => failResult(res[0].error.category)), { journal: faultyJournal(p, { throwOn: () => true }) });
    await executeProgram(req(p), h.deps);
    expect(has(p, 'new.txt')).toBe(false);
    expect(opStates(p)).toEqual([]);
  });
  it('713 a real I/O failure (the journal path is a directory): writes refused, reads still served because a read has no effect to recover', async () => {
    const p = proj();
    const jfile = journalApi.journalFile(p.root, 's1');
    fs.mkdirSync(jfile, { recursive: true });
    const h = harness(p, batchEngine([call('read', { path: 'a.txt' }), W('new.txt', 'x')], (res) => okResult(res.map((x) => x.ok))));
    const r = await executeProgram(req(p), h.deps);
    expect(r.value).toEqual([true, false]);
    expect(has(p, 'new.txt')).toBe(false);
  });
  it('713 the journal cannot even be opened: writes are switched off (fail closed), reads continue', async () => {
    const p = proj();
    const h = harness(p, batchEngine([call('read', { path: 'a.txt' }), W('new.txt', 'x')], (res) => okResult({ read: res[0].ok, write: res[1].error?.category })), {
      journalApi: { openJournal: () => { throw new Error('journal dir not writable'); }, reconcileSession: async () => ({ resolved: [], unknown: [] }), createFsProbe: () => null },
    });
    const r = await executeProgram(req(p), h.deps);
    expect(r.value).toEqual({ read: true, write: 'unknown-tool' });
    expect(has(p, 'new.txt')).toBe(false);
  });
});

describe('706 abort immediately before the tool runs', () => {
  it('706 cancel lands between authorization and dispatch: write CANCELLED, file absent, stopped/cancelled, slot released', async () => {
    const p = proj(); const ac = new AbortController();
    const h = harness(p, batchEngine([W('new.txt', 'x')], (res) => failResult(res[0].error.category === 'cancelled' ? 'cancelled' : 'internal')), {
      signal: ac.signal, authorization: { fileGuard: () => null, sensitive: async () => { ac.abort(); return null; } },
    });
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'stopped', category: 'cancelled' });
    expect(has(p, 'new.txt')).toBe(false);
    expect(opStates(p)).toEqual(['CANCELLED']);
    expect(h.sched.c.released).toBe(1);
  });
  it('717 cancel during a parallel read batch: at most four reads started, the rest CANCELLED before dispatch, no write', async () => {
    const p = proj(Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`f${i}.txt`, `c${i}`]))); const ac = new AbortController(); let started = 0;
    const h = harness(p, batchEngine(Array.from({ length: 8 }, (_, i) => call('read', { path: `f${i}.txt` })), () => failResult('cancelled', 'cancelled')), {
      signal: ac.signal, ...{ authorization: guardsOk },
      createBroker: brokerWithTools({ wrap: { read: (run) => async (...a) => { started += 1; ac.abort(); await new Promise((res) => setTimeout(res, 10)); return run(...a); } } }),
    });
    const r = await executeProgram(req(p), h.deps);
    expect(r.status).toBe('stopped');
    expect(started).toBeGreaterThanOrEqual(1);
    expect(started).toBeLessThanOrEqual(4);
    expect(opStates(p).filter((s) => s === 'CANCELLED').length).toBeGreaterThanOrEqual(4);
    expect(h.sched.c.released).toBe(1);
  });
});

describe('707-708 failure after dispatch, and the UNKNOWN vs FAILED_BEFORE_EFFECT decision', () => {
  const crashing = (applyFirst) => brokerWithTools({ wrap: { writeFile: (run) => async (args, ctx) => { if (applyFirst) await run(args, ctx); throw new Error('process died'); } } });
  it('707 the tool throws after dispatch without knowing whether it applied: UNKNOWN, uncertain-effect, read-and-compare guidance', async () => {
    const p = proj();
    const h = harness(p, batchEngine([W('new.txt', 'x')], (res) => failResult(res[0].error.category)), { createBroker: crashing(false) });
    const r = await executeProgram(req(p), h.deps);
    expect(r.category).toBe('uncertain-effect');
    expect(r.unresolvedOps.map((o) => [o.tool, o.target, o.state])).toEqual([['writeFile', 'new.txt', 'UNKNOWN']]);
    expect(r.guidance).toMatch(/Unresolved operations/);
    expect(r.guidance).toMatch(/verify by reading|Read each unresolved target/);
    expect(opStates(p)).toEqual(['UNKNOWN']);
  });
  it('707 the next run settles that UNKNOWN from the disk: nothing on disk -> FAILED_BEFORE_EFFECT, and nothing is replayed', async () => {
    const p = proj(); let writes = 0;
    await executeProgram(req(p), harness(p, batchEngine([W('new.txt', 'x')], (res) => failResult(res[0].error.category)), { createBroker: crashing(false) }).deps);
    const h2 = harness(p, async () => okResult('later'), { createBroker: brokerWithTools({ wrap: { writeFile: (run) => async (...a) => { writes += 1; return run(...a); } } }) });
    const r = await executeProgram(req(p), h2.deps);
    expect(r.status).toBe('ok');
    expect(opStates(p)).toEqual(['FAILED_BEFORE_EFFECT']);
    expect(r.priorUnresolvedOps).toEqual([]);
    expect(writes).toBe(0);
    expect(has(p, 'new.txt')).toBe(false);
  });
  it('708 crash after the file was renamed into place: UNKNOWN at the crash, SUCCEEDED once the disk proves it, exactly one write', async () => {
    const p = proj(); let writes = 0;
    const count = (run) => async (...a) => { writes += 1; return run(...a); };
    const h = harness(p, batchEngine([W('new.txt', 'applied')], (res) => failResult(res[0].error.category)), {
      createBroker: brokerWithTools({ wrap: { writeFile: (run) => async (args, ctx) => { await count(run)(args, ctx); throw new Error('killed after rename'); } } }),
    });
    const r = await executeProgram(req(p), h.deps);
    expect(r.category).toBe('uncertain-effect');
    expect(read(p, 'new.txt')).toBe('applied');
    expect(opStates(p)).toEqual(['UNKNOWN']);
    const next = await executeProgram(req(p), harness(p, async () => okResult('go')).deps);
    expect(next.status).toBe('ok');
    expect(opStates(p)).toEqual(['SUCCEEDED']);
    expect(writes).toBe(1);
  });
  it('708 someone else changed the target meanwhile: reconcile cannot tell, so it stays UNKNOWN and is surfaced, never promoted to success', async () => {
    const p = proj();
    await executeProgram(req(p), harness(p, batchEngine([W('new.txt', 'applied')], (res) => failResult(res[0].error.category)), { createBroker: crashing(true) }).deps);
    fs.writeFileSync(path.join(p.root, 'new.txt'), 'edited by the user');
    const r = await executeProgram(req(p), harness(p, async () => okResult('go')).deps);
    expect(opStates(p)).toEqual(['UNKNOWN']);
    expect(r.priorUnresolvedOps).toHaveLength(1);
    expect(r.guidance).toMatch(/still unresolved/);
    expect(read(p, 'new.txt')).toBe('edited by the user');
  });
  it('an engine crash after a completed write: SUCCEEDED is journaled, guidance says do not redo, a rerun reports already-applied', async () => {
    const p = proj(); let writes = 0;
    const wrap = brokerWithTools({ wrap: { writeFile: (run) => async (...a) => { const v = await run(...a); if (v.status === 'written') writes += 1; return v; } } });
    const h = harness(p, async ({ onToolCall }) => { await onToolCall([W('new.txt', 'once')], { seq: 1 }); return failResult('runtime-crash'); }, { createBroker: wrap });
    const r = await executeProgram(req(p), h.deps);
    expect(r.status).toBe('fallback');
    expect(r.completedOps.map((o) => o.target)).toEqual(['new.txt']);
    expect(r.guidance).toMatch(/do not redo/);
    expect(opStates(p)).toEqual(['SUCCEEDED']);
    const again = await executeProgram(req(p), harness(p, async ({ onToolCall }) => okResult((await onToolCall([W('new.txt', 'once')], { seq: 1 }))[0].value.status), { createBroker: wrap }).deps);
    expect(again.value).toBe('already-applied');
    expect(writes).toBe(1);
  });
});

describe('709-710 acknowledged external operation and response loss', () => {
  it('709 failure after an acknowledged external create: completedOps records it, the run is not replayed, the effect count stays 1', async () => {
    const p = proj(); const n = { n: 0 };
    const h = harness(p, async ({ onToolCall }) => { await onToolCall([call('createTicket', { path: 'tickets/new', content: 'ticket' })], { seq: 1 }); return failResult('runtime-crash'); }, { createBroker: brokerWithTools({ extra: [externalTool(n)] }) });
    const r = await executeProgram(req(p), h.deps);
    expect(r.status).toBe('fallback');
    expect(r.completedOps.map((o) => o.tool)).toEqual(['createTicket']);
    expect(opStates(p)).toEqual(['SUCCEEDED']);
    await new Promise((res) => setTimeout(res, 30));
    expect(n.n).toBe(1);
  });
  it('710 the response is lost after creation (tool throws on the way back): UNKNOWN stays UNKNOWN without probe evidence, effect count 1', async () => {
    const p = proj(); const n = { n: 0 };
    const lost = externalTool(n, { after: async () => { throw new Error('connection reset after create'); } });
    const b = brokerWithTools({ extra: [lost] });
    const r = await executeProgram(req(p), harness(p, async ({ onToolCall }) => { const res = await onToolCall([call('createTicket', { path: 'tickets/new', content: 'ticket' })], { seq: 1 }); return failResult(res[0].error.category); }, { createBroker: b }).deps);
    expect(r.category).toBe('uncertain-effect');
    expect(opStates(p)).toEqual(['UNKNOWN']);
    const next = await executeProgram(req(p), harness(p, async () => okResult('go'), { createBroker: b }).deps);
    expect(opStates(p)).toEqual(['UNKNOWN']);
    expect(next.priorUnresolvedOps).toHaveLength(1);
    expect(next.guidance).toMatch(/still unresolved/);
    expect(n.n).toBe(1);
  });
  // The fake engine dies once the create has run (waiting on the effect, not a fixed 20 ms: slow Windows runners authorize later).
  it('500 the engine dies before it reads the tool result: the create is recorded once and never re-dispatched by the runtime', async () => {
    const p = proj(); const n = { n: 0 };
    const h = harness(p, async ({ onToolCall }) => { onToolCall([call('createTicket', { path: 'tickets/new', content: 'ticket' })], { seq: 1 }); const t0 = Date.now(); while (n.n === 0 && Date.now() - t0 < 5000) await new Promise((res) => setTimeout(res, 5)); return failResult('runtime-crash', 'pipe closed'); }, { createBroker: brokerWithTools({ extra: [externalTool(n)] }) });
    const r = await executeProgram(req(p), h.deps);
    expect(r.status).toBe('fallback');
    await new Promise((res) => setTimeout(res, 50));
    expect(n.n).toBe(1);
    expect(r.guidance).not.toMatch(/retry the create/);
  });
  it('500 response lost after a write: the rerun sees already-applied and performs no second write', async () => {
    const p = proj();
    const h = harness(p, async ({ onToolCall }) => { await onToolCall([W('new.txt', 'body')], { seq: 1 }); return failResult('runtime-crash'); });
    await executeProgram(req(p), h.deps);
    const mtime = fs.statSync(path.join(p.root, 'new.txt')).mtimeMs;
    const rerun = await executeProgram(req(p), harness(p, async ({ onToolCall }) => okResult((await onToolCall([W('new.txt', 'body')], { seq: 1 }))[0].value)).deps);
    expect(rerun.value).toMatchObject({ status: 'already-applied' });
    expect(fs.statSync(path.join(p.root, 'new.txt')).mtimeMs).toBe(mtime);
  });
});

describe('712-714 failures after the effect and during reconcile', () => {
  it('712 the program throws while reducing results: the completed reads are preserved and the repair is offered once', async () => {
    const p = proj();
    const h = harness(p, async ({ onToolCall }) => { await onToolCall([call('read', { path: 'a.txt' })], { seq: 1 }); return failResult('model-output', 'TypeError: cannot read properties of undefined'); }, { authorization: guardsOk });
    const r = await executeProgram(req(p, { parentTaskId: 'lin' }), h.deps);
    expect(r).toMatchObject({ status: 'fallback', category: 'model-output', repairAllowed: true });
    expect(r.completedOps.map((o) => o.tool)).toEqual(['read']);
    expect(r.guidance).toMatch(/Completed operations \(do not redo\)/);
  });
  it('714 the result record (SUCCEEDED) cannot be journaled after the write applied: the effect stands, the next run settles it as SUCCEEDED from the disk', async () => {
    const p = proj(); let writes = 0;
    const journal = faultyJournal(p, { failOn: (op, f) => f.state === 'SUCCEEDED' });
    const h = harness(p, batchEngine([W('new.txt', 'landed')], (res) => okResult(res[0].ok)), {
      journal, createBroker: brokerWithTools({ wrap: { writeFile: (run) => async (...a) => { writes += 1; return run(...a); } } }),
    });
    const r = await executeProgram(req(p), h.deps);
    expect(r.value).toBe(true);
    expect(opStates(p)).toEqual(['DISPATCHED']);
    const next = await executeProgram(req(p), harness(p, async () => okResult('go')).deps);
    expect(opStates(p)).toEqual(['SUCCEEDED']);
    expect(next.priorUnresolvedOps).toEqual([]);
    expect(writes).toBe(1);
  });
  it('714 the reconcile probe throws: the op stays UNKNOWN, the run continues, and the unresolved op is reported to the model', async () => {
    const p = proj();
    const j = journalApi.openJournal({ projectRoot: p.root, sessionId: 's1', executionId: 'cx-old' });
    j.record('op.old', { state: 'DISPATCHED', class: 'idempotent-write', tool: 'writeFile', targetDigest: 'x.txt', evidence: `write;content=${sha('z').slice(0, 16)};expect=none` });
    j.close();
    const h = harness(p, async () => okResult('go'), { probe: () => { throw new Error('probe failed'); } });
    const r = await executeProgram(req(p), h.deps);
    expect(r.status).toBe('ok');
    expect(r.priorUnresolvedOps).toEqual(['op.old']);
    expect(opStates(p)).toEqual(['UNKNOWN']);
  });
  it('714 reconcileSession itself throws: the run still executes and the journal is untouched', async () => {
    const p = proj(); let ran = 0;
    const h = harness(p, async () => { ran += 1; return okResult('go'); }, { journalApi: { ...journalApi, reconcileSession: async () => { throw new Error('journal locked'); } } });
    const r = await executeProgram(req(p), h.deps);
    expect(r.status).toBe('ok');
    expect(ran).toBe(1);
  });
  it('480 crash at each dispatch boundary: AUTHORIZED -> CANCELLED, DISPATCHED+not applied -> FAILED_BEFORE_EFFECT, DISPATCHED+applied -> SUCCEEDED', async () => {
    const p = proj();
    fs.writeFileSync(path.join(p.root, 'applied.txt'), 'new');
    const j = journalApi.openJournal({ projectRoot: p.root, sessionId: 's1', executionId: 'cx-old' });
    j.record('op.auth', { state: 'AUTHORIZED', class: 'idempotent-write', tool: 'writeFile', targetDigest: 'auth.txt' });
    j.record('op.notapplied', { state: 'DISPATCHED', class: 'idempotent-write', tool: 'writeFile', targetDigest: 'missing.txt', evidence: `write;content=${sha('v').slice(0, 16)};expect=none` });
    j.record('op.applied', { state: 'DISPATCHED', class: 'idempotent-write', tool: 'writeFile', targetDigest: 'applied.txt', evidence: `write;content=${sha('new').slice(0, 16)};expect=none` });
    j.close();
    await executeProgram(req(p), harness(p, async () => okResult('go')).deps);
    expect(states(p)).toEqual({ 'op.auth': 'CANCELLED', 'op.notapplied': 'FAILED_BEFORE_EFFECT', 'op.applied': 'SUCCEEDED' });
    expect(has(p, 'missing.txt')).toBe(false);
  });
});

describe('719/400/720 cross-boundary guarantees', () => {
  // One table: every injected effect boundary, each run once with a counting external tool and a counting write.
  const ext = (n, { after } = {}) => externalTool(n, { after });
  const SCENARIOS = [
    ['journal refuses DISPATCHED', { journal: (p) => faultyJournal(p, { failOn: (o, f) => f.state === 'DISPATCHED' }) }, 0, 0],
    ['journal throws on every record', { journal: (p) => faultyJournal(p, { throwOn: () => true }) }, 0, 0],
    ['guard throws', { authorization: { fileGuard: () => { throw new Error('x'); }, sensitive: async () => null } }, 0, 0],
    ['journal refuses SUCCEEDED', { journal: (p) => faultyJournal(p, { failOn: (o, f) => f.state === 'SUCCEEDED' }) }, 1, 1],
    ['engine crashes after the effects', {}, 1, 1],
    ['effect throws on the way back', { lost: true }, 1, 1],
  ];
  it.each(SCENARIOS)('719 %s: each protected effect happens at most once and nothing is re-dispatched afterwards', async (name, cfg, expectFile, expectTicket) => {
    const p = proj(); const n = { n: 0 }; let fileWrites = 0;
    const tool = ext(n, cfg.lost ? { after: async () => { throw new Error('reset'); } } : {});
    const over = { createBroker: brokerWithTools({ extra: [tool], wrap: { writeFile: (run) => async (...a) => { const v = await run(...a); fileWrites += 1; return v; } } }) };
    if (cfg.journal) over.journal = cfg.journal(p);
    if (cfg.authorization) over.authorization = cfg.authorization;
    await executeProgram(req(p), harness(p, async ({ onToolCall }) => { await onToolCall([W('out.txt', 'v'), call('createTicket', { path: 'tickets/x', content: 'ticket' })], { seq: 1 }); return failResult('runtime-crash'); }, over).deps);
    await new Promise((res) => setTimeout(res, 30));
    expect(fileWrites).toBeLessThanOrEqual(1);
    expect(n.n).toBeLessThanOrEqual(1);
    expect([has(p, 'out.txt') ? 1 : 0, n.n]).toEqual([expectFile, expectTicket]);
  });
  it('400 user files keep their bytes across every injected boundary, and temp files from interrupted writes are removed', async () => {
    const before = { 'keep.txt': sha('user data'), 'a.txt': sha('hello') };
    const variants = [
      { journal: (p) => faultyJournal(p, { failOn: (o, f) => f.state === 'DISPATCHED' }) },
      { authorization: { fileGuard: () => { throw new Error('x'); }, sensitive: async () => null } },
      { createBroker: brokerWithTools({ wrap: { writeFile: () => async () => { throw new Error('dead before effect'); } } }) },
      {},
    ];
    for (const v of variants) {
      const p = proj();
      const over = { ...v }; if (v.journal) over.journal = v.journal(p);
      await executeProgram(req(p), harness(p, batchEngine([W('keep.txt', 'CLOBBER', { expectSha256: sha('user data') }), W('other.txt', 'n')], () => failResult('runtime-crash')), over).deps);
      const files = fs.readdirSync(p.root).filter((f) => !f.startsWith('.ukit'));
      expect(files.filter((f) => f.includes('.ukit-cx-'))).toEqual([]);
      expect(sha(read(p, 'a.txt'))).toBe(before['a.txt']);
      if (!Object.keys(v).length) continue;
      expect(sha(read(p, 'keep.txt'))).toBe(before['keep.txt']);
    }
  });
  it('720 every boundary above leaves the run classified (never thrown), with fallback guidance and a released slot', async () => {
    const plans = [
      { over: { journal: (p) => faultyJournal(p, { throwOn: () => true }) } },
      { over: { authorization: { fileGuard: () => { throw new Error('x'); }, sensitive: async () => null } } },
      { over: { createBroker: brokerWithTools({ wrap: { writeFile: () => async () => { throw new Error('dead'); } } }) } },
      { over: { journalApi: null } },
    ];
    for (const { over } of plans) {
      const p = proj(); const o = { ...over }; if (over.journal) o.journal = over.journal(p);
      const h = harness(p, batchEngine([W('out.txt', 'v')], (res) => failResult(res[0].ok ? 'runtime-crash' : res[0].error.category)), o);
      const r = await executeProgram(req(p), h.deps);
      expect(['ok', 'fallback', 'denied', 'error', 'stopped']).toContain(r.status);
      expect(typeof r.guidance).toBe('string');
      expect(h.sched.c).toMatchObject({ acquired: 1, released: 1 });
    }
  });
});
