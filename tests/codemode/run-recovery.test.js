// executeProgram recovery semantics: reconcile-before-run with a real filesystem probe, non-program model output, repair-once
// lineage, product/test failures, guidance texts, cpu category, hybrid results and telemetry fields. ~22 cases.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { executeProgram, precheckProgram } from '../../template_project/.claude/ukit/codemode/run.mjs';
import * as journalApi from '../../template_project/.claude/ukit/codemode/journal.mjs';
import { DEFAULT_BUDGETS } from '../../template_project/.claude/ukit/codemode/contracts.mjs';
import { isTechnicalFailure } from '../../template_project/.claude/ukit/codemode/breaker.mjs';
import { cleanTemp, mkProject } from './_helpers.js';

afterEach(cleanTemp);

const sha16 = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
const okResult = (value = 1) => ({ status: 'ok', value, valueText: JSON.stringify(value), logs: [], stats: { initUs: 11, runUs: 22 }, engine: 'double' });
const fail = (category, message = 'boom') => ({ status: 'error', error: { category, message }, logs: [], stats: {}, engine: 'double' });
const brokerDouble = (over = {}) => (o) => ({
  tools: ['read'], executionId: o.executionId, dispatch: async () => [], close() {}, stopped: () => false, denials: () => [],
  summary: () => ({ completedOps: [], unresolvedOps: [], truncatedOps: [] }), stats: () => ({ toolCalls: 0, intermediateBytes: 0 }), ...over,
});
function harness(p, exec, over = {}) {
  const engine = { id: 'double', available: async () => ({ ok: true }), execute: vi.fn(exec) };
  const policy = { decide: vi.fn(async () => ({ allow: true, strategy: 'programmatic', reasons: [] })), recordOutcome: vi.fn(async () => ({})), readCodeModeConfig: async () => ({ enabled: true, mode: 'auto', writes: true }) };
  const telemetry = { emitCodeMode: vi.fn(async () => {}) };
  const deps = { engine, policy, telemetry, scheduler: null, journalApi: null, env: p.env, repairs: new Map(), ...over };
  return { deps, engine, policy, telemetry };
}
const req = (p, extra = {}) => ({ program: 'return await tools.read({path:"a.txt"})', projectRoot: p.root, sessionId: 's1', ...extra });

describe('reconcile before a new run (real journal + filesystem probe)', () => {
  function crashedSession(p) {
    fs.writeFileSync(path.join(p.root, 'done.txt'), 'new content');
    fs.writeFileSync(path.join(p.root, 'untouched.txt'), 'original');
    fs.writeFileSync(path.join(p.root, 'foreign.txt'), 'somebody else');
    const j = journalApi.openJournal({ projectRoot: p.root, sessionId: 's1', executionId: 'cx-old' });
    const write = (op, target, content, expect) => j.record(op, { state: 'DISPATCHED', class: 'idempotent-write', tool: 'writeFile', targetDigest: target, evidence: `write;content=${sha16(content)};expect=${expect ? sha16(expect) : 'none'}` });
    write('op.done', 'done.txt', 'new content', 'old');
    write('op.untouched', 'untouched.txt', 'NEW', 'original');
    write('op.foreign', 'foreign.txt', 'mine', 'theirs');
    j.record('op.read', { state: 'DISPATCHED', class: 'read-only', tool: 'read', targetDigest: 'done.txt' });
    j.close();
  }
  const states = (p) => { const j = journalApi.openJournal({ projectRoot: p.root, sessionId: 's1' }); return Object.fromEntries(['op.done', 'op.untouched', 'op.foreign', 'op.read'].map((o) => [o, j.get(o).state])); };

  it('settles earlier DISPATCHED ops from the target on disk, never by replaying', async () => {
    const p = mkProject(); crashedSession(p);
    const h = harness(p, async () => okResult(), { journalApi });
    await executeProgram(req(p), h.deps);
    expect(states(p)).toEqual({ 'op.done': 'SUCCEEDED', 'op.untouched': 'FAILED_BEFORE_EFFECT', 'op.foreign': 'UNKNOWN', 'op.read': 'FAILED_BEFORE_EFFECT' });
    expect(fs.readFileSync(path.join(p.root, 'untouched.txt'), 'utf8')).toBe('original');
  });
  it('a read that was in flight is treated as not effectful (no probe needed)', async () => {
    const p = mkProject(); crashedSession(p);
    await executeProgram(req(p), harness(p, async () => okResult(), { journalApi }).deps);
    expect(journalApi.openJournal({ projectRoot: p.root, sessionId: 's1' }).get('op.read')).toMatchObject({ state: 'FAILED_BEFORE_EFFECT', evidence: 'no-effect-class' });
  });
  it('surfaces the ops it could not settle in the result and the guidance', async () => {
    const p = mkProject(); crashedSession(p);
    const r = await executeProgram(req(p), harness(p, async () => okResult(), { journalApi }).deps);
    expect(r.status).toBe('ok');
    expect(r.priorUnresolvedOps).toEqual(['op.foreign']);
    expect(r.guidance).toMatch(/still unresolved/);
    expect(r.guidance).toContain('op.foreign');
  });
  it('the probe ignores symlinks and targets outside the project', async () => {
    const p = mkProject(); const outside = mkProject({ 'secret.txt': 'x' });
    fs.symlinkSync(path.join(outside.root, 'secret.txt'), path.join(p.root, 'link.txt'));
    const probe = journalApi.createFsProbe(p.root);
    const ev = `write;content=${sha16('x')};expect=none`;
    expect(probe({ op: 'a', target: 'link.txt', evidence: ev })).toBe('UNKNOWN');
    expect(probe({ op: 'b', target: '../x.txt', evidence: ev })).toBe('UNKNOWN');
    expect(probe({ op: 'c', target: 'missing.txt', evidence: ev })).toBe('FAILED_BEFORE_EFFECT');
    expect(probe({ op: 'd', target: 'missing.txt', evidence: `write;content=${sha16('x')};expect=${sha16('y')}` })).toBe('UNKNOWN');
    expect(probe({ op: 'e', target: 'missing.txt', evidence: 'not-a-write-record' })).toBe('UNKNOWN');
  });
  it('a clean session has nothing prior to report', async () => {
    const p = mkProject();
    const r = await executeProgram(req(p), harness(p, async () => okResult(), { journalApi }).deps);
    expect(r.priorUnresolvedOps).toEqual([]);
    expect(r.guidance).toBe('');
  });
  it('its own execution is never reconciled (an injected probe sees only earlier ops)', async () => {
    const p = mkProject(); crashedSession(p);
    const probe = vi.fn(() => 'UNKNOWN');
    await executeProgram(req(p), harness(p, async () => okResult(), { journalApi, probe }).deps);
    expect(probe.mock.calls.map((c) => c[0].op).sort()).toEqual(['op.done', 'op.foreign', 'op.untouched']);
  });
});

describe('non-program model output and repair lineage', () => {
  it.each([['fenced', '```js\nreturn 1;\n```'], ['prose', 'Sure, here is the program you asked for']])('%s input is model-output with a specific message', (_n, program) => {
    const r = precheckProgram(program, DEFAULT_BUDGETS);
    expect(r.category).toBe('model-output');
    expect(r.message).toMatch(/fence|prose/);
  });
  it('real programs are not mistaken for prose', () => {
    for (const ok of ['return 1;', 'const here = 1; return here;', 'Sure = 1; return Sure;', 'const text = `hello`; return text;']) expect(precheckProgram(ok, DEFAULT_BUDGETS)).toBeNull();
  });
  it('a fenced program falls back with one repair offered and never starts the engine', async () => {
    const p = mkProject(); const h = harness(p, async () => okResult());
    const r = await executeProgram(req(p, { program: '```js\nreturn 1;\n```' }), h.deps);
    expect(r).toMatchObject({ status: 'fallback', category: 'model-output', repairAllowed: true });
    expect(r.guidance).toMatch(/markdown code fence/);
    expect(h.engine.execute).not.toHaveBeenCalled();
  });
  it('model-output falls back with repair once; the same lineage again gets none', async () => {
    const p = mkProject(); const h = harness(p, async () => fail('model-output', 'x is not defined'));
    expect((await executeProgram(req(p), h.deps)).repairAllowed).toBe(true);
    expect((await executeProgram(req(p), h.deps)).repairAllowed).toBe(false);
  });
  it('repeated invalid-args falls back without a second repair', async () => {
    const p = mkProject(); const h = harness(p, async () => fail('invalid-args', 'bad path'));
    const a = await executeProgram(req(p), h.deps); const b = await executeProgram(req(p), h.deps);
    expect([a.status, a.repairAllowed, b.status, b.repairAllowed]).toEqual(['fallback', true, 'fallback', false]);
  });
  it('a repaired resubmission in the same lineage is a retry; a new parentTaskId is a new request', async () => {
    const p = mkProject(); const h = harness(p, async () => fail('syntax'));
    await executeProgram(req(p, { parentTaskId: 't1' }), h.deps);
    expect((await executeProgram(req(p, { parentTaskId: 't1' }), h.deps)).repairAllowed).toBe(false);
    expect((await executeProgram(req(p, { parentTaskId: 't2' }), h.deps)).repairAllowed).toBe(true);
  });
});

describe('failure classes and guidance', () => {
  it.each([['product-failure'], ['test-failure']])('%s is an error result (investigate), not a fallback, and is no breaker-technical failure', async (category) => {
    const p = mkProject(); const h = harness(p, async () => fail(category, 'assertion failed'));
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'error', category, repairAllowed: false });
    expect(isTechnicalFailure(category)).toBe(false);
  });
  it('cancelled never allows repair', async () => {
    const p = mkProject(); const r = await executeProgram(req(p), harness(p, async () => fail('cancelled', 'cancelled')).deps);
    expect(r).toMatchObject({ status: 'stopped', repairAllowed: false });
  });
  it('owner-stop (broker stopped) never allows repair and keeps the STOP guidance', async () => {
    const p = mkProject(); const h = harness(p, async () => fail('syntax'), { createBroker: brokerDouble({ stopped: () => true }) });
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'stopped', category: 'owner-stop', repairAllowed: false });
    expect(r.guidance).toMatch(/Owner STOP is active/);
  });
  it('tool-call-limit guidance tells the model to split into bounded runs', async () => {
    const p = mkProject(); const r = await executeProgram(req(p), harness(p, async () => fail('tool-call-limit', 'more than 200 calls')).deps);
    expect(r.category).toBe('tool-call-limit');
    expect(r.guidance).toMatch(/Split the work into several bounded runs/);
  });
  it('uncertain-effect tells the model to verify the target and lists the unresolved ops', async () => {
    const p = mkProject();
    const createBroker = brokerDouble({ summary: () => ({ completedOps: [], unresolvedOps: [{ id: 'o1', tool: 'writeFile', target: 'src/a.js', state: 'UNKNOWN' }], truncatedOps: [] }) });
    const r = await executeProgram(req(p), harness(p, async () => fail('uncertain-effect', 'write may have happened'), { createBroker }).deps);
    expect(r.guidance).toMatch(/Unresolved operations \(verify by reading the target/);
    expect(r.guidance).toContain('writeFile:src/a.js');
    expect(r.guidance).toMatch(/compare it with what you intended/);
  });
  it('truncated reads are reported so the model re-acquires the evidence', async () => {
    const p = mkProject();
    const createBroker = brokerDouble({ summary: () => ({ completedOps: [], unresolvedOps: [], truncatedOps: [{ id: 'o1', tool: 'read', target: 'big.log' }] }) });
    const r = await executeProgram(req(p), harness(p, async () => okResult(), { createBroker }).deps);
    expect(r.truncatedOps).toEqual([{ id: 'o1', tool: 'read', target: 'big.log' }]);
    expect(r.guidance).toMatch(/incomplete evidence.*big\.log/);
  });
  it('the cpu category is distinct from timeout and recovers by reducing then falling back', async () => {
    const p = mkProject(); const h = harness(p, async () => fail('cpu', 'cpu budget exhausted'));
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'fallback', category: 'cpu' });
    expect(r.recovery).toMatchObject({ category: 'cpu', action: 'reduce-then-fallback' });
    expect(h.policy.recordOutcome).toHaveBeenCalledWith(expect.objectContaining({ category: 'cpu' }));
  });
});

describe('hybrid and telemetry', () => {
  it('a hybrid decision runs a read-only program and tells the model to do the writes itself', async () => {
    const p = mkProject(); const seen = [];
    const h = harness(p, async () => okResult(), { createBroker: (o) => { seen.push(o.config); return brokerDouble()(o); } });
    h.policy.decide.mockResolvedValue({ allow: true, strategy: 'hybrid', reasons: ['hybrid-writes-outside-program'] });
    const r = await executeProgram(req(p, { taskShape: { reads: true, writes: true, expectedToolCalls: 5 } }), h.deps);
    expect(r).toMatchObject({ status: 'ok', strategy: 'hybrid' });
    expect(r.guidance).toMatch(/Perform the writes with the ordinary Edit\/Write tools/);
    expect(seen[0].writes).toBe(false);
    expect(h.telemetry.emitCodeMode.mock.calls[0][1].strategy).toBe('hybrid');
  });
  it('telemetry records validationMs, initUs, runUs and the estimated round trips saved', async () => {
    const p = mkProject();
    const h = harness(p, async () => okResult(), { createBroker: brokerDouble({ stats: () => ({ toolCalls: 4, intermediateBytes: 10 }) }) });
    await executeProgram(req(p), h.deps);
    expect(h.telemetry.emitCodeMode.mock.calls[0][1]).toMatchObject({ initUs: 11, runUs: 22, roundTripsSaved: 3, toolCalls: 4 });
    expect(typeof h.telemetry.emitCodeMode.mock.calls[0][1].validationMs).toBe('number');
  });
  it('the write-target lock is offered to the broker when the scheduler provides one', async () => {
    const p = mkProject(); let lockFn;
    const scheduler = { acquireSlot: async () => ({ release() {} }), acquireWriteLock: vi.fn(() => ({ release() {} })) };
    const h = harness(p, async () => okResult(), { scheduler, createBroker: (o) => { lockFn = o.writeLock; return brokerDouble()(o); } });
    await executeProgram(req(p), h.deps);
    lockFn('/abs/target');
    expect(scheduler.acquireWriteLock).toHaveBeenCalledWith(expect.objectContaining({ projectRoot: p.root, target: '/abs/target' }));
  });
});
