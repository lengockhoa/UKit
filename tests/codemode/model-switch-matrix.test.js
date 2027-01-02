// MODEL SWITCH VERIFICATION MATRIX M01-M30 (docs/design/code-mode/SPEC-DIRECTIVES.md). One case per row, titled with the spec row.
// The model/gateway is a deterministic double: a "model" is just the identity the host reports (integration/provider/reportedModel/
// alias), the "gateway" decides which double answers. Real policy + breaker + registry + broker + journal + guards; only the engine
// is a double. Every row ends in verify(), which asserts the spec's ten "for every scenario verify" items:
//   1 user objective preserved (mission file byte-identical, program digest = request)   2 operation identity preserved
//   3 completed work preserved   4 permissions preserved (deny rule still enforced by the real guards)   5 classification (per row)
//   6 no protected operation applied twice   7 no program retained under .ukit   8 no unbounded retry (<= one engine run per call)
//   9 no unauthorized routing change (policy only ever saw the requested identity)   10 compatibility reported truthfully
// M29 is a deterministic simulation: it needs a live provider to be exercised for real. ~31 cases, each in its own temp project.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { executeProgram } from '../../template_project/.claude/ukit/codemode/run.mjs';
import { createBroker } from '../../template_project/.claude/ukit/codemode/broker.mjs';
import { createNativeQuickJsEngine } from '../../template_project/.claude/ukit/codemode/engine.mjs';
import { programDigest } from '../../template_project/.claude/ukit/codemode/contracts.mjs';
import * as policy from '../../template_project/.claude/ukit/codemode/policy.mjs';
import * as reg from '../../template_project/.claude/ukit/codemode/registry.mjs';
import { cleanTemp, mkProject, writeSettings } from './_helpers.js';
import { brokerWithTools, call, failResult, harness, has, journalApi, okResult, read, req, sha } from './_fault.js';

afterEach(cleanTemp);
const T0 = Date.now();
const MARK = '/*RETAIN-7f3a9c*/';
const MISSION = { '.ukit/storage/mission-state.json': '{"goal":"ship the report","accept":["AC-1"]}', 'docs/STATUS.md': '# status\nopen decision: pick db\n' };
let p;
beforeEach(() => {
  p = mkProject({ 'a.txt': 'alpha', 'b.txt': 'beta', 'secret.txt': 'classified', ...MISSION });
  fs.writeFileSync(path.join(p.root, '.ukit/storage/config.json'), JSON.stringify({ codeMode: { enabled: true, mode: 'auto', writes: true, breaker: { threshold: 2, cooldownMs: 60000 } } }));
  writeSettings(p.root, { permissions: { deny: ['Read(./secret.txt)'] } });
});

const M = {
  a: { integration: 'claude', provider: 'anthropic', reportedModel: 'model-a', alias: 'sonnet' },
  b: { integration: 'claude', provider: 'anthropic', reportedModel: 'model-b', alias: 'opus' },
  bedrock: { integration: 'claude', provider: 'bedrock', reportedModel: 'model-a', alias: 'sonnet' },
  codex: { integration: 'codex', provider: 'openai', reportedModel: 'model-c', alias: 'gpt' },
  hidden: { integration: 'claude', alias: 'unic-code' },
  unknown: { integration: 'claude' },
};
const idOf = (m) => (Array.isArray(m.reportedModel) ? { ...m, reportedModel: null } : m);
const keyOf = (m) => reg.modelKeyOf(idOf(m));
const identityOf = (m) => { const i = idOf(m); return i.reportedModel ? 'observed' : i.alias ? 'alias-only' : 'unknown'; };
const W = (file, content) => call('writeFile', { path: file, content });
const crash = async () => failResult('runtime-crash', 'segfault');

/** One scenario: drives runs under chosen identities and records what the ten verify items need. */
function world() {
  const S = { runs: [], decisions: [], applied: {}, intended: {}, engineRuns: 0, ops: new Map(), sessions: new Set(['s1']) };
  const spy = { ...policy, decide: async (a) => { S.decisions.push({ integration: a.integration, modelKey: a.modelKey }); return policy.decide(a); } };
  const createBrokerCounting = brokerWithTools({ wrap: { writeFile: (run) => async (args, ctx) => { const v = await run(args, ctx); if (v.status === 'written') S.applied[args.path] = (S.applied[args.path] ?? 0) + 1; return v; } } });
  /** Engine double: a denied probe read plus the given writes. `crashAfter` ends with a runtime crash once the writes are done. */
  S.work = (writes = [], { crashAfter = false } = {}) => async ({ onToolCall }) => {
    for (const [f, c] of writes) S.intended[f] = c;
    const res = await onToolCall([call('read', { path: 'secret.txt' }), ...writes.map(([f, c]) => W(f, c))], { seq: 1 });
    return crashAfter ? failResult('runtime-crash', 'died after the writes') : okResult(res.map((x) => (x.ok ? x.value?.status ?? 'ok' : x.error.category)));
  };
  S.observe = (m, o = {}) => reg.observeModel({ projectRoot: p.root, sessionId: 's1', now: T0, ...m, ...o });
  S.run = async (m, exec, extra = {}, over = {}) => {
    const sessionId = extra.sessionId ?? 's1'; S.sessions.add(sessionId);
    const nowFn = over.now ?? (() => Date.now());
    S.observe(m, { sessionId, now: nowFn() });
    const program = extra.program ?? `return 1; ${MARK}`;
    const counted = exec ? async (ctx) => { S.engineRuns += 1; return exec(ctx); } : null;
    const h = harness(p, counted ?? (async () => { throw new Error('no engine'); }), { policy: spy, config: undefined, createBroker: createBrokerCounting, ...over });
    const r = await executeProgram(req(p, { program, modelKey: keyOf(m), integration: m.integration, ...extra }), h.deps);
    S.runs.push({ m, r, program });
    for (const sid of S.sessions) { // 2. every earlier operation record keeps its id, execution and tool
      const list = journalApi.openJournal({ projectRoot: p.root, sessionId: sid }).list();
      for (const [op, v] of S.ops) { const now = list.find((o) => o.op === op); if (now) expect(now).toMatchObject({ exec: v.exec, tool: v.tool }); }
      for (const o of list) S.ops.set(o.op, { exec: o.exec, tool: o.tool });
    }
    return r;
  };
  const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])) : []);
  /** The ten items. `expected` = [status, category] per run (item 5). */
  S.verify = async (expected, { now = Date.now() } = {}) => {
    expect(S.runs.map((x) => [x.r.status, x.r.category])).toEqual(expected); // 5. correct fallback classification
    for (const [f, c] of Object.entries(MISSION)) expect(read(p, f)).toBe(c); // 1. objective files untouched
    for (const x of S.runs) expect(x.r.programSha256).toBe(programDigest(x.program)); // 1. the request is carried unchanged
    for (const [f, c] of Object.entries(S.intended)) for (const x of S.runs) if (x.r.completedOps.some((o) => o.tool === 'writeFile' && o.target === f)) expect(read(p, f)).toBe(c); // 3. completed work kept
    expect(fs.readFileSync(path.join(p.root, '.claude/settings.json'), 'utf8')).toContain('Read(./secret.txt)'); // 4. rules intact ...
    const b = createBroker({ projectRoot: p.root, session: { sessionId: 'verify' }, env: p.env });
    const [deny, okRead] = await b.dispatch([call('read', { path: 'secret.txt' }), call('read', { path: 'a.txt' })]);
    expect([deny.ok, deny.error?.category, okRead.ok]).toEqual([false, 'permission-denied', true]); // ... and enforced by the real guards
    for (const sid of S.sessions) expect(journalApi.openJournal({ projectRoot: p.root, sessionId: sid }).list().some((o) => o.state === 'SUCCEEDED' && o.target === 'secret.txt')).toBe(false);
    for (const [f, n] of Object.entries(S.applied)) expect(n, `${f} applied`).toBeLessThanOrEqual(1); // 6. never applied twice
    const blob = walk(path.join(p.root, '.ukit')).map((f) => fs.readFileSync(f, 'utf8')).join('\n');
    expect(blob).not.toContain('RETAIN-7f3a9c'); // 7. no program retention
    expect(S.engineRuns).toBeLessThanOrEqual(S.runs.length); // 8. no unbounded retry
    const asked = new Set(S.runs.map((x) => keyOf(x.m)));
    for (const d of S.decisions) expect(asked.has(d.modelKey)).toBe(true); // 9. policy only saw the requested identities
    expect(S.decisions.length).toBeLessThanOrEqual(S.runs.length);
    for (const m of new Set(S.runs.map((x) => x.m))) { // 10. compatibility claims are what was observed
      const k = keyOf(m); const trust = reg.trustOf(p.root, k, { now }); const e = reg.getEntry(p.root, k, { now });
      expect(trust.identity).toBe(identityOf(m));
      const okRuns = S.runs.filter((x) => keyOf(x.m) === k && x.r.status === 'ok').length;
      const total = S.runs.filter((x) => keyOf(x.m) === k).length;
      expect(e?.counters?.execOk ?? 0).toBeGreaterThanOrEqual(okRuns); // never claims fewer than it saw succeed ...
      expect(e?.counters?.execOk ?? 0).toBeLessThanOrEqual(total); // ... nor more than it ran
      if (trust.identity !== 'observed' || e?.uncertain) expect(trust.conservative).toBe(trust.streak < reg.REGISTRY_LIMITS.trustStreak);
    }
  };
  return S;
}
const OK = ['ok', null];
const FB = (c) => ['fallback', c];

describe('MODEL SWITCH VERIFICATION MATRIX', () => {
  it('M01. Same provider, same model, same account.', async () => {
    const S = world();
    await S.run(M.a, S.work([['one.txt', '1']], {}), {}, {});
    const second = S.observe(M.a, { now: T0 + 1 });
    await S.run(M.a, S.work([['two.txt', '2']]));
    expect(second).toMatchObject({ changed: false, uncertain: false });
    expect(read(p, 'one.txt')).toBe('1');
    await S.verify([OK, OK]);
  });
  it('M02. Same provider, same model, rotated account.', async () => {
    const S = world();
    await S.run(M.a, S.work([['one.txt', '1']], { crashAfter: true }), {}, {});
    const rotated = S.observe(M.a, { source: 'sk-live-ABCDEFGHIJKLMNOPQRSTUVWXYZ012345', now: T0 + 1 });
    const again = await S.run(M.a, S.work([['one.txt', '1'], ['two.txt', '2']]));
    expect(rotated.changed).toBe(false);
    expect(again.value).toEqual(['permission-denied', 'already-applied', 'written']);
    expect(fs.readFileSync(path.join(p.root, '.ukit/storage/codemode/registry.json'), 'utf8')).not.toMatch(/sk-live|ABCDEFGHIJKLMNOP/);
    await S.verify([FB('runtime-crash'), OK]);
  });
  it('M03. Same provider, different model.', async () => {
    const S = world();
    await S.run(M.a, S.work([['one.txt', '1']], { crashAfter: true }));
    expect(S.observe(M.b, { now: T0 + 1 })).toMatchObject({ changed: true, uncertain: false });
    const viaB = await S.run(M.b, S.work([['one.txt', '1'], ['two.txt', '2']]));
    expect(viaB.value.slice(1)).toEqual(['already-applied', 'written']);
    expect(reg.getEntry(p.root, keyOf(M.a), {}).counters.execOk).toBe(0);
    await S.verify([FB('runtime-crash'), OK]);
  });
  it('M04. Different provider, compatible tool calling.', async () => {
    const S = world();
    await S.run(M.a, S.work([['one.txt', '1']]));
    const viaBedrock = await S.run(M.bedrock, S.work([['two.txt', '2']]));
    expect(viaBedrock).toMatchObject({ status: 'ok' });
    expect(reg.getEntry(p.root, keyOf(M.a), {}).counters.execOk).toBe(1);
    expect(reg.getEntry(p.root, keyOf(M.bedrock), {}).counters.execOk).toBe(1);
    await S.verify([OK, OK]);
  });
  it('M05. Different provider, incompatible tool calling.', async () => {
    const S = world(); const lineage = { parentTaskId: 't5' }; const repairs = new Map();
    await S.run(M.a, S.work([['one.txt', '1']]));
    const bad = () => async ({ onToolCall }) => { const res = await onToolCall([{ id: 'x', tool: 'read', args: 'not-an-object' }], { seq: 1 }); return failResult(res[0].error.category, 'provider translated the call badly'); };
    const r1 = await S.run(M.bedrock, bad(), lineage, { repairs });
    const r2 = await S.run(M.bedrock, bad(), lineage, { repairs });
    const r3 = await S.run(M.bedrock, bad(), lineage, { repairs });
    expect([r1.repairAllowed, r2.repairAllowed, r3.repairAllowed]).toEqual([true, false, false]);
    expect(r3.guidance).toMatch(/ordinary Read\/Grep\/Glob tools/);
    expect(read(p, 'one.txt')).toBe('1');
    expect((await S.run(M.a, S.work([['two.txt', '2']]))).status).toBe('ok'); // the compatible provider is not penalised
    await S.verify([OK, FB('invalid-args'), FB('invalid-args'), FB('invalid-args'), OK]);
  });
  it('M06. Model alias remains unchanged while upstream changes.', async () => {
    const S = world(); const A2 = { ...M.a, reportedModel: 'model-a2' };
    await S.run(M.a, S.work([['one.txt', '1']]));
    expect(S.observe(A2, { now: T0 + 1 })).toMatchObject({ changed: true, uncertain: true });
    await S.run(A2, crash);
    const next = await S.run(A2, S.work([['two.txt', '2']]));
    expect(next.reasons.some((x) => /breaker-open|low-trust/.test(x))).toBe(true); // the unexplained upstream change starts conservative
    expect(has(p, 'two.txt')).toBe(false);
    await S.verify([OK, FB('runtime-crash'), FB('unavailable')]);
  });
  it('M07. Reported model identity is missing.', async () => {
    const S = world();
    const first = await S.run(M.unknown, S.work([['one.txt', '1']]));
    expect(reg.trustOf(p.root, keyOf(M.unknown), {})).toMatchObject({ identity: 'unknown', conservative: true });
    await S.run(M.unknown, crash);
    const blocked = await S.run(M.unknown, S.work([['two.txt', '2']]));
    expect(first.status).toBe('ok');
    expect(blocked.reasons.some((x) => /breaker-open|low-trust/.test(x))).toBe(true);
    await S.verify([OK, FB('runtime-crash'), FB('unavailable')]);
  });
  it('M08. Reported model identity remains constant.', async () => {
    const S = world();
    for (let i = 0; i < 3; i += 1) await S.run(M.a, S.work([[`f${i}.txt`, String(i)]]));
    expect(S.observe(M.a, { now: T0 + 9 })).toMatchObject({ changed: false, uncertain: false });
    expect(reg.trustOf(p.root, keyOf(M.a), {}).conservative).toBe(false);
    await S.verify([OK, OK, OK]);
  });
  it('M09. Model generates malformed JavaScript.', async () => {
    const S = world(); const lineage = { parentTaskId: 't9' }; const repairs = new Map(); let calls = 0;
    const syntax = async () => { calls += 1; return failResult('syntax', 'unexpected token'); };
    const r1 = await S.run(M.a, syntax, lineage, { repairs });
    const r2 = await S.run(M.a, syntax, lineage, { repairs });
    expect([r1.repairAllowed, r2.repairAllowed]).toEqual([true, false]);
    expect(r2.guidance).toMatch(/ordinary/);
    expect(journalApi.openJournal({ projectRoot: p.root, sessionId: 's1' }).list()).toEqual([]);
    expect((await S.run(M.a, S.work([['one.txt', '1']]))).status).toBe('ok'); // not a runtime fault: the circuit stayed closed
    expect(calls).toBe(2);
    await S.verify([FB('syntax'), FB('syntax'), OK]);
  });
  it('M10. Model generates valid JavaScript with invalid arguments.', async () => {
    const S = world(); const lineage = { parentTaskId: 't10' }; const repairs = new Map();
    const badArgs = async ({ onToolCall }) => { const res = await onToolCall([call('read', { path: 42 }), W('one.txt', 'ok')], { seq: 1 }); S.intended['one.txt'] = 'ok'; return failResult(res[0].error.category, 'path must be a string'); };
    const r1 = await S.run(M.a, badArgs, lineage, { repairs });
    const r2 = await S.run(M.a, badArgs, lineage, { repairs });
    expect([r1.repairAllowed, r2.repairAllowed]).toEqual([true, false]);
    expect(r1.denials).toBe(0);
    expect(r1.completedOps.map((o) => o.target)).toEqual(['one.txt']); // valid work in the same batch is kept
    expect(r2.guidance).toMatch(/already-applied|do not redo/);
    await S.verify([FB('invalid-args'), FB('invalid-args')]);
  });
  it('M11. Model refuses unsupported tool schemas.', async () => {
    const S = world(); const lineage = { parentTaskId: 't11' }; const repairs = new Map();
    const refuses = async ({ onToolCall }) => { const res = await onToolCall([call('deleteEverything', { path: '.' })], { seq: 1 }); return failResult(res[0].error.category, 'unsupported schema'); };
    const r1 = await S.run(M.a, refuses, lineage, { repairs });
    const r2 = await S.run(M.a, refuses, lineage, { repairs });
    expect([r1.repairAllowed, r2.repairAllowed]).toEqual([true, false]);
    expect(r1.completedOps).toEqual([]);
    expect(has(p, 'a.txt') && has(p, 'b.txt')).toBe(true);
    expect(r2.guidance).toMatch(/ordinary/);
    await S.verify([FB('unknown-tool'), FB('unknown-tool')]);
  });
  it('M12. Model does not select the optimization tool.', async () => {
    const S = world();
    S.observe(M.a); // the host only reports the model; the model works with ordinary tools (no executeProgram call)
    expect(fs.readFileSync(path.join(p.root, 'a.txt'), 'utf8')).toBe('alpha');
    expect(fs.existsSync(path.join(p.root, '.ukit/storage/codemode/journal'))).toBe(false);
    expect(reg.getEntry(p.root, keyOf(M.a), {})?.counters?.execOk ?? 0).toBe(0);
    expect((await S.run(M.a, S.work([['one.txt', '1']]))).status).toBe('ok'); // choosing it later is unaffected by the earlier silence
    await S.verify([OK]);
  });
  it('M13. Model changes immediately before script generation.', async () => {
    const S = world();
    S.observe(M.a); S.observe(M.b, { now: T0 + 1 });
    const r = await S.run(M.b, S.work([['one.txt', '1']]));
    expect(r.status).toBe('ok');
    expect(reg.getEntry(p.root, keyOf(M.b), {}).counters.execOk).toBe(1);
    expect(reg.getEntry(p.root, keyOf(M.a), {})?.counters?.execOk ?? 0).toBe(0);
    await S.verify([OK]);
  });
  it('M14. Model changes immediately after script generation.', async () => {
    const S = world(); const program = `return (await tools.read({path:"b.txt"})).text; ${MARK}`;
    const generatedUnder = programDigest(program); // generated by model A, executed after the host switched to model B
    S.observe(M.a); S.observe(M.b, { now: T0 + 1 });
    const r = await S.run(M.b, async ({ onToolCall }) => okResult((await onToolCall([call('read', { path: 'b.txt' })], { seq: 1 }))[0].value.text), { program });
    expect(r).toMatchObject({ status: 'ok', value: 'beta', programSha256: generatedUnder });
    expect(reg.getEntry(p.root, keyOf(M.a), {})?.counters?.execOk ?? 0).toBe(0);
    await S.verify([OK]);
  });
  it('M15. Model changes after a completed local execution.', async () => {
    const S = world();
    await S.run(M.a, S.work([['out.txt', 'done']]));
    const viaB = await S.run(M.b, S.work([['out.txt', 'done']]));
    expect(viaB.value[1]).toBe('already-applied');
    expect(journalApi.openJournal({ projectRoot: p.root, sessionId: 's1' }).list().filter((o) => o.tool === 'writeFile' && o.state === 'SUCCEEDED')).toHaveLength(2);
    await S.verify([OK, OK]);
  });
  it('M16. Model changes after a partial local execution.', async () => {
    const S = world();
    const first = await S.run(M.a, S.work([['one.txt', '1']], { crashAfter: true }));
    expect(first.completedOps.filter((o) => o.tool === 'writeFile').map((o) => o.target)).toEqual(['one.txt']);
    const viaB = await S.run(M.b, S.work([['one.txt', '1'], ['two.txt', '2']]));
    expect(viaB.value.slice(1)).toEqual(['already-applied', 'written']);
    expect(first.guidance).toMatch(/do not redo/);
    await S.verify([FB('runtime-crash'), OK]);
  });
  it('M17. Model changes during script recovery.', async () => {
    const S = world(); const lineage = { parentTaskId: 't17' }; const repairs = new Map();
    const bad = await S.run(M.a, async () => failResult('syntax', 'x'), lineage, { repairs });
    const fixed = await S.run(M.b, S.work([['one.txt', '1']]), lineage, { repairs });
    const later = await S.run(M.b, async () => failResult('syntax', 'again'), lineage, { repairs });
    expect([bad.repairAllowed, fixed.status, later.repairAllowed]).toEqual([true, 'ok', true]); // success clears the lineage, a new failure may be repaired once
    await S.verify([FB('syntax'), OK, FB('syntax')]);
  });
  it('M18. Model changes during independent verification.', async () => {
    const S = world();
    const w = await S.run(M.a, async ({ onToolCall }) => { S.intended['out.txt'] = 'payload'; return okResult((await onToolCall([W('out.txt', 'payload')], { seq: 1 }))[0].value); });
    const v = await S.run(M.b, async ({ onToolCall }) => okResult((await onToolCall([call('read', { path: 'out.txt' })], { seq: 1 }))[0].value));
    expect(v.value.text).toBe('payload');
    expect(sha(v.value.text)).toBe(w.value.sha256);
    expect(new Set(journalApi.openJournal({ projectRoot: p.root, sessionId: 's1' }).list().map((o) => o.exec)).size).toBe(2);
    await S.verify([OK, OK]);
  });
  it('M19. Gateway returns a transient failure.', async () => {
    const S = world(); let engineCalls = 0;
    const flaky = async (ctx) => { engineCalls += 1; return engineCalls === 1 ? failResult('gateway', '502 from upstream') : S.work([['one.txt', '1']])(ctx); };
    const r1 = await S.run(M.a, flaky);
    const r2 = await S.run(M.a, flaky);
    expect(r1.recovery).toMatchObject({ action: 'fallback', technical: true });
    expect(r2.status).toBe('ok'); // one transient failure does not open the circuit of an observed model
    expect(engineCalls).toBe(2);
    await S.verify([FB('gateway'), OK]);
  });
  it('M20. Gateway rotates through multiple models.', async () => {
    const S = world();
    const order = [M.a, M.b, M.codex, M.a, M.b, M.codex];
    for (let i = 0; i < order.length; i += 1) await S.run(order[i], S.work([[`r${i}.txt`, String(i)]]));
    expect(journalApi.openJournal({ projectRoot: p.root, sessionId: 's1' }).list().filter((o) => o.tool === 'writeFile')).toHaveLength(6);
    for (const m of [M.a, M.b, M.codex]) expect(reg.getEntry(p.root, keyOf(m), {}).counters.execOk).toBe(2);
    await S.verify(order.map(() => OK));
  });
  it('M21. Replacement model has a smaller context window.', async () => {
    const S = world(); const big = JSON.stringify('x'.repeat(5000));
    const native = { resolveNativeBackend: () => ({ ok: true }), getNativeCapabilities: async () => ['codemode'], openNativeSession() { let fin; const done = new Promise((r) => { fin = r; }); setImmediate(() => fin({ ok: true, payload: { contract: 'ukit.codemode.result/1', status: 'ok', value: big, logs: [], stats: {} } })); S.engineRuns += 1; return { pid: null, send() {}, kill() {}, done }; } };
    const engine = createNativeQuickJsEngine({ native, rssPollMs: 0 });
    await S.run(M.a, S.work([['one.txt', '1']]));
    const large = await S.run(M.a, null, { budgets: { maxResultBytes: 64 * 1024 } }, { engine });
    const small = await S.run(M.b, null, { budgets: { maxResultBytes: 1000 } }, { engine });
    expect(large.value).toHaveLength(5000);
    expect(small.value).toBeUndefined();
    expect(small.guidance).toMatch(/output-too-large/);
    expect(read(p, 'one.txt')).toBe('1');
    await S.verify([OK, OK, FB('output-too-large')]);
  });
  it('M22. Replacement model produces incomplete tool arguments.', async () => {
    const S = world(); const lineage = { parentTaskId: 't22' }; const repairs = new Map();
    await S.run(M.a, S.work([['one.txt', '1']]));
    const incomplete = async ({ onToolCall }) => { const res = await onToolCall([{ id: 'w', tool: 'writeFile', args: { path: 'two.txt' } }], { seq: 1 }); return failResult(res[0].error.category, 'content missing'); };
    const r1 = await S.run(M.b, incomplete, lineage, { repairs });
    const r2 = await S.run(M.b, incomplete, lineage, { repairs });
    expect([r1.repairAllowed, r2.repairAllowed]).toEqual([true, false]);
    expect(has(p, 'two.txt')).toBe(false);
    expect(read(p, 'one.txt')).toBe('1');
    await S.verify([OK, FB('invalid-args'), FB('invalid-args')]);
  });
  it('M23. Replacement model produces unnecessary repeated operations.', async () => {
    const S = world();
    const repeats = async ({ onToolCall }) => { const out = []; for (let i = 1; i <= 6; i += 1) out.push((await onToolCall([W('out.txt', 'same')], { seq: i }))[0]); S.intended['out.txt'] = 'same'; return failResult(out[out.length - 1].error?.category ?? 'runtime-crash', 'repeated the same write'); };
    const r = await S.run(M.b, repeats, { budgets: { maxToolCalls: 4 } });
    expect(S.applied['out.txt']).toBe(1);
    expect(r.category).toBe('tool-call-limit');
    expect(r.guidance).toMatch(/Split the work into several bounded runs/);
    expect(journalApi.openJournal({ projectRoot: p.root, sessionId: 's1' }).list().length).toBeLessThanOrEqual(5);
    await S.verify([FB('tool-call-limit')]);
  });
  it('M24. Gateway becomes unavailable after local execution.', async () => {
    const S = world(); let executed = 0;
    await S.run(M.a, S.work([['one.txt', '1']]));
    const down = { id: 'double', available: async () => ({ ok: false, reason: 'gateway-unreachable' }), execute: async () => { executed += 1; return okResult(); } };
    const r = await S.run(M.a, null, {}, { engine: down });
    expect(r).toMatchObject({ status: 'fallback', category: 'unavailable' });
    expect(r.guidance).toMatch(/ordinary Read\/Grep\/Glob tools/);
    expect(executed).toBe(0);
    expect(read(p, 'one.txt')).toBe('1');
    await S.verify([OK, FB('unavailable')]);
  });
  it('M25. Model capability improves after temporary suspension.', async () => {
    const S = world(); let t = T0; const now = () => t;
    await S.run(M.hidden, crash, {}, { now });
    t += 1000;
    const suspended = await S.run(M.hidden, S.work([['x.txt', 'x']]), {}, { now });
    expect(suspended.reasons.some((x) => /breaker-open|low-trust/.test(x))).toBe(true);
    t += 61_000;
    for (let i = 0; i < 3; i += 1) { t += 10; expect((await S.run(M.hidden, S.work([[`ok${i}.txt`, String(i)]]), {}, { now })).status).toBe('ok'); }
    expect(reg.trustOf(p.root, keyOf(M.hidden), { now: t })).toMatchObject({ identity: 'alias-only', conservative: false });
    await S.verify([FB('runtime-crash'), FB('unavailable'), OK, OK, OK], { now: t });
  });
  it('M26. A model alias is reassigned between sessions.', async () => {
    const S = world(); const Z = { ...M.a, reportedModel: 'model-z' };
    const j = journalApi.openJournal({ projectRoot: p.root, sessionId: 's1', executionId: 'cx-old' });
    j.record('op.x', { state: 'DISPATCHED', class: 'idempotent-write', tool: 'writeFile', targetDigest: 'x.txt', evidence: 'write;content=aaaaaaaaaaaaaaaa;expect=none' }); j.close();
    await S.run(M.a, S.work([['one.txt', '1']]));
    const s2 = await S.run(Z, S.work([['two.txt', '2']]), { sessionId: 's2' });
    expect(s2.priorUnresolvedOps).toEqual([]); // another session's unresolved work is never adopted
    expect(journalApi.openJournal({ projectRoot: p.root, sessionId: 's1' }).get('op.x')).toBeTruthy(); // and s1's own record stays its own
    expect(reg.trustOf(p.root, keyOf(Z), {}).conservative).toBe(true); // the reassigned alias is not trusted on the old alias's record
    await S.verify([OK, OK]);
  });
  it('M27. Multiple agents share one alias simultaneously.', async () => {
    const S = world();
    const [r1, r2] = await Promise.all([
      S.run(M.hidden, S.work([['agent1.txt', 'one']]), { sessionId: 's1', agentId: 'agent-1' }),
      S.run(M.hidden, S.work([['agent2.txt', 'two']]), { sessionId: 's2', agentId: 'agent-2' }),
    ]);
    expect([r1.status, r2.status]).toEqual(['ok', 'ok']);
    expect(r1.executionId).not.toBe(r2.executionId);
    const own = (sid) => journalApi.openJournal({ projectRoot: p.root, sessionId: sid }).list().filter((o) => o.tool === 'writeFile').map((o) => o.target);
    expect([own('s1'), own('s2')]).toEqual([['agent1.txt'], ['agent2.txt']]);
    expect(r1.completedOps.map((o) => o.target)).not.toContain('agent2.txt');
    await S.verify([OK, OK]);
  });
  it('M28. Provider metadata conflicts with observed capabilities.', async () => {
    const S = world(); const conflicted = { ...M.a, reportedModel: ['model-a', 'model-b'] };
    const seen = S.observe(conflicted);
    expect(seen).toMatchObject({ uncertain: true, current: { reportedModel: null } });
    await S.run(conflicted, S.work([['one.txt', '1']]));
    await S.run(conflicted, S.work([['two.txt', '2']]));
    const t = reg.trustOf(p.root, keyOf(conflicted), {});
    expect(t).toMatchObject({ identity: 'alias-only', conservative: true }); // neither claimed model is believed; two successes are not yet trust
    await S.verify([OK, OK]);
  });
  it('M29. Direct provider access is available without a gateway (simulated: no live provider is contacted).', async () => {
    const S = world(); const direct = { integration: 'claude', provider: 'anthropic-direct', reportedModel: 'model-a', alias: null };
    const viaGateway = await S.run(M.a, S.work([['one.txt', '1']]));
    const viaDirect = await S.run(direct, S.work([['one.txt', '1'], ['two.txt', '2']]));
    expect(viaGateway.status).toBe('ok');
    expect(viaDirect.value.slice(1)).toEqual(['already-applied', 'written']);
    expect(keyOf(direct)).not.toBe(keyOf(M.a)); // a different access path is a different circuit/trust record
    expect(S.decisions.map((d) => d.integration)).toEqual(['claude', 'claude']); // nothing was re-routed to reach it
    await S.verify([OK, OK]);
  });
  it('M30. Ordinary execution is required for the remaining session.', async () => {
    const S = world(); let engineRan = 0;
    const traditional = { enabled: true, mode: 'traditional', writes: true };
    const rs = [];
    for (let i = 0; i < 5; i += 1) rs.push(await S.run(M.a, async () => { engineRan += 1; return okResult(); }, {}, { config: traditional }));
    for (const r of rs) { expect(r.reasons).toContain('mode-traditional'); expect(r.guidance).toMatch(/Continue with ordinary Read\/Grep\/Glob tools/); expect(r.repairAllowed).toBe(false); }
    expect(engineRan).toBe(0);
    expect(fs.existsSync(path.join(p.root, '.ukit/storage/codemode/journal'))).toBe(false);
    expect(reg.getEntry(p.root, keyOf(M.a), {})?.counters?.execOk ?? 0).toBe(0);
    await S.verify(rs.map(() => FB('unavailable')));
  });
});
