// MANDATORY FAILURE RECOVERY EXAMPLES A-H (docs/design/code-mode/SPEC-DIRECTIVES.md). One case per example, titled with the spec
// title; each numbered spec item is an assertion labelled "n." in a comment. Real broker/journal/filesystem/policy where the
// example depends on them; engine, guards and the host loop are deterministic doubles.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { executeProgram } from '../../template_project/.claude/ukit/codemode/run.mjs';
import { isTechnicalFailure } from '../../template_project/.claude/ukit/codemode/breaker.mjs';
import * as policy from '../../template_project/.claude/ukit/codemode/policy.mjs';
import * as reg from '../../template_project/.claude/ukit/codemode/registry.mjs';
import { cleanTemp, mkProject } from './_helpers.js';
import { alive, brokerWithTools, call, externalTool, failResult, gone, harness, has, journalApi, okResult, read, req, scheduler, sha, states } from './_fault.js';

afterEach(cleanTemp);
const files10 = Array.from({ length: 10 }, (_, i) => `f${i}.txt`);
const proj = (extra = {}) => mkProject({ 'a.txt': 'alpha', 'keep.txt': 'user data', ...Object.fromEntries(files10.map((f, i) => [f, `v${i}`])), ...extra });
const W = (file, content) => call('writeFile', { path: file, content });
const WX = (i, content) => call('writeFile', { path: `f${i}.txt`, content, expectSha256: sha(`v${i}`) });
const guards = { fileGuard: () => null, sensitive: async () => null };
const settle = () => new Promise((r) => setTimeout(r, 30));

describe('MANDATORY FAILURE RECOVERY EXAMPLES', () => {
  it('Example A - Invalid generated program: rejected before dispatch, one bounded repair, then ordinary tools, owner never asked', async () => {
    const p = proj(); let engineRuns = 0;
    // 1. a fenced (non-JavaScript) program is rejected before the engine and before any tool dispatch
    const pre = harness(p, async () => { engineRuns += 1; return okResult(); });
    const fenced = await executeProgram(req(p, { program: '```js\nreturn 1\n```', parentTaskId: 't0' }), pre.deps);
    expect(engineRuns).toBe(0);
    expect(fenced).toMatchObject({ status: 'fallback', category: 'model-output' });
    expect(Object.keys(states(p))).toEqual([]);
    // 2/3. an engine-detected syntax error is worth exactly one bounded repair per lineage
    const h = harness(p, async () => { engineRuns += 1; return failResult('syntax', 'unexpected token'); });
    const first = await executeProgram(req(p, { parentTaskId: 't' }), h.deps);
    const second = await executeProgram(req(p, { parentTaskId: 't' }), h.deps);
    const third = await executeProgram(req(p, { parentTaskId: 't' }), h.deps);
    expect([first.repairAllowed, second.repairAllowed, third.repairAllowed]).toEqual([true, false, false]);
    expect(first.guidance).toMatch(/fix it once/);
    expect(first.toolCalls ?? 0).toBe(0);
    expect(Object.keys(states(p))).toEqual([]);
    // 4/5. unsuccessful repair -> ordinary tool calling, the original task continues (fallback, not failure of the task)
    for (const r of [first, second, third]) { expect(r.status).toBe('fallback'); expect(r.guidance).toMatch(/ordinary Read\/Grep\/Glob tools/); }
    // 6. the owner is never asked to repair the program
    for (const r of [fenced, first, second, third]) expect(r.guidance).not.toMatch(/\b(ask|tell) the owner|owner must|please fix/i);
    // syntax errors are the model's fault: they never count toward the breaker
    expect(isTechnicalFailure('syntax')).toBe(false);
  });

  it('Example B - Partial file modification: reads ten files, modifies three, crashes before verification; completes without duplicating writes', async () => {
    const p = proj(); let applied = 0;
    const b = brokerWithTools({ wrap: { writeFile: (run) => async (...a) => { const v = await run(...a); if (v.status === 'written') applied += 1; return v; } } });
    let late = null;
    const crashing = harness(p, async ({ onToolCall }) => {
      await onToolCall(files10.map((f) => call('read', { path: f })), { seq: 1 });
      await onToolCall([WX(0, 'new0'), WX(1, 'new1'), WX(2, 'new2')], { seq: 2 });
      late = onToolCall; // the crashed program's callback, kept to prove nothing more is accepted
      return failResult('runtime-crash', 'segfault before verification');
    }, { authorization: guards, createBroker: b });
    const r = await executeProgram(req(p), crashing.deps);
    // 1. no new nested operation is accepted once the run has ended
    const lateRes = await late([W('f9.txt', 'late')], { seq: 3 });
    expect(lateRes[0]).toMatchObject({ ok: false });
    expect(has(p, 'f9.txt') && read(p, 'f9.txt') === 'late').toBe(false);
    // 2. the state of every outstanding operation is established: 10 reads + 3 writes all settled, none unresolved
    expect(r.unresolvedOps).toEqual([]);
    expect(Object.values(states(p)).filter((s) => s === 'SUCCEEDED')).toHaveLength(13);
    // 3/4. the actual modifications are inspected on disk and the completed work is preserved, not undone
    expect(['f0.txt', 'f1.txt', 'f2.txt'].map((f) => read(p, f))).toEqual(['new0', 'new1', 'new2']);
    expect(r.completedOps.filter((o) => o.tool === 'writeFile').map((o) => o.target)).toEqual(['f0.txt', 'f1.txt', 'f2.txt']);
    // 5. the incomplete part (the fourth file, never written) is identifiable: it is simply absent from completedOps and unchanged
    expect(r.completedOps.filter((o) => o.tool === 'writeFile').map((o) => o.target)).not.toContain('f3.txt');
    expect(read(p, 'f3.txt')).toBe('v3');
    // 6. resumption goes through ordinary execution: the guidance says so
    expect(r.status).toBe('fallback');
    expect(r.guidance).toMatch(/Completed operations \(do not redo\).*writeFile:f0\.txt/);
    expect(r.guidance).toMatch(/Continue with ordinary/);
    // 7/8. the resumed program repeats the three writes (already applied, no second effect), does the fourth, then verifies
    const resumed = harness(p, async ({ onToolCall }) => {
      const out = await onToolCall([WX(0, 'new0'), WX(1, 'new1'), WX(2, 'new2'), WX(3, 'new3')], { seq: 1 });
      const check = await onToolCall(['f0.txt', 'f1.txt', 'f2.txt', 'f3.txt'].map((f) => call('read', { path: f })), { seq: 2 });
      return okResult({ statuses: out.map((o) => o.value.status), verified: check.map((c) => c.value.text) });
    }, { authorization: guards, createBroker: b });
    const done = await executeProgram(req(p), resumed.deps);
    expect(done.value.statuses).toEqual(['already-applied', 'already-applied', 'already-applied', 'written']);
    expect(done.value.verified).toEqual(['new0', 'new1', 'new2', 'new3']);
    expect(applied).toBe(4); // three + one, never seven
  });

  it('Example C - Lost response after an external write: UNKNOWN, identity kept, evidence/query reconcile, no duplicate, independent work continues', async () => {
    const p = proj(); const n = { n: 0 };
    const lost = externalTool(n, { after: async () => { throw new Error('connection reset after create'); } });
    const b = brokerWithTools({ extra: [lost] });
    const first = await executeProgram(req(p), harness(p, async ({ onToolCall }) => {
      const res = await onToolCall([call('createTicket', { path: 'tickets/new', content: 'ticket' }), call('read', { path: 'a.txt' })], { seq: 1 });
      return failResult(res[0].error.category, 'lost response');
    }, { createBroker: b, authorization: guards }).deps);
    // 1. UNKNOWN
    const ops = journalApi.openJournal({ projectRoot: p.root, sessionId: 's1' }).list();
    const ticket = ops.find((o) => o.tool === 'createTicket');
    expect(ticket.state).toBe('UNKNOWN');
    expect(first.category).toBe('uncertain-effect');
    // 2. minimum identity retained: op id, class, tool and a target digest - never the payload
    expect(ticket).toMatchObject({ class: 'external', tool: 'createTicket' });
    expect(ticket.op).toMatch(/^cx-/);
    expect(JSON.stringify(ticket)).not.toContain('"ticket"');
    // 7. independent work (the read in the same batch) completed and is reported
    expect(first.completedOps.map((o) => o.tool)).toEqual(['read']);
    // 3. without external evidence the next run leaves it UNKNOWN and surfaces it (no guessing), 6. and creates nothing
    const blind = await executeProgram(req(p), harness(p, async () => okResult('go'), { createBroker: b, authorization: guards }).deps);
    expect(states(p)[ticket.op]).toBe('UNKNOWN');
    expect(blind.priorUnresolvedOps).toEqual([ticket.op]);
    expect(blind.guidance).toMatch(/still unresolved/);
    expect(n.n).toBe(1);
    // 4/5. an authorized, supported external query that confirms the creation settles it as SUCCEEDED: the confirmed result is reused
    const queried = []; const probe = (op) => { queried.push(op.tool); return 'SUCCEEDED'; };
    const confirmed = await executeProgram(req(p), harness(p, async () => okResult('go'), { createBroker: b, authorization: guards, probe }).deps);
    expect(queried).toEqual(['createTicket']);
    expect(states(p)[ticket.op]).toBe('SUCCEEDED');
    expect(confirmed.priorUnresolvedOps).toEqual([]);
    // 6. still no duplicate creation anywhere in the sequence
    await settle();
    expect(n.n).toBe(1);
    // 8. a probe that cannot tell keeps the ambiguity visible instead of deciding for the owner
    const p2 = proj(); const m = { n: 0 };
    const b2 = brokerWithTools({ extra: [externalTool(m, { after: async () => { throw new Error('reset'); } })] });
    await executeProgram(req(p2), harness(p2, async ({ onToolCall }) => { await onToolCall([call('createTicket', { path: 'tickets/new', content: 'ticket' })], { seq: 1 }); return failResult('uncertain-effect'); }, { createBroker: b2, authorization: guards }).deps);
    const unsure = await executeProgram(req(p2), harness(p2, async () => okResult('go'), { createBroker: b2, authorization: guards, probe: () => 'UNKNOWN' }).deps);
    expect(unsure.priorUnresolvedOps).toHaveLength(1);
    expect(m.n).toBe(1);
  });

  it('Example D - Memory limit exceeded: bounded run ends, host survives, resources reclaimed, sizes reduced, diagnostic bounded, no loop', async () => {
    const p = proj(); const sched = scheduler(); let runs = 0;
    const h = harness(p, async () => { runs += 1; return failResult('memory', 'heap limit exceeded', { killed: true }); }, { scheduler: sched });
    const r = await executeProgram(req(p), h.deps);
    // 1/2. the bounded execution ended and the host (this process) got a classified result instead of dying
    expect(r).toMatchObject({ status: 'fallback', category: 'memory' });
    // 3. runtime-owned resources reclaimed: slot released, child reaped, listeners/timers cleared
    expect(sched.c).toMatchObject({ acquired: 1, released: 1 });
    expect(r.cleanup).toMatchObject({ slotReleased: true, childKilled: true, listenersRemoved: true, timersCleared: true });
    // 4/5. guidance tells the model to reduce sizes or use ordinary execution; the recovery action is reduce-then-fallback
    expect(r.recovery).toMatchObject({ category: 'memory', action: 'reduce-then-fallback', repairable: false });
    expect(r.guidance).toMatch(/Continue with ordinary Read\/Grep\/Glob tools/);
    // 6. bounded diagnostics: category + counters only, never the program or values
    expect(h.calls.emit).toHaveLength(1);
    expect(h.calls.emit[0]).toMatchObject({ fallbackCategory: 'memory', cleanupOutcome: 'killed' });
    expect(JSON.stringify(h.calls.emit[0]).length).toBeLessThan(2000);
    expect(JSON.stringify(h.calls.emit[0])).not.toContain('tools.read');
    // 7. no repeated memory-exhaustion loop: the same failure does not earn a repair round, and every run is reported, not retried
    const again = await executeProgram(req(p), h.deps);
    expect(again.repairAllowed).toBe(false);
    expect(runs).toBe(2);
    expect(r.repairAllowed).toBe(false);
  });

  it('Example E - Owner STOP: dispatch stops, cancellation propagates, user files kept, uncertain effects recorded, no other strategy, no auto-resume', async () => {
    const p = proj(); let stop = false; let reads = 0; let runs = 0; let sig = null;
    const b = brokerWithTools({ wrap: {
      writeFile: (run) => async (args, ctx) => { await run(args, ctx); stop = true; throw new Error('abandoned while STOP arrived'); },
      read: (run) => async (...a) => { reads += 1; return run(...a); },
    } });
    const sched = scheduler();
    const h = harness(p, async ({ onToolCall, signal }) => {
      runs += 1; sig = signal;
      await onToolCall([W('out.txt', 'x')], { seq: 1 });
      const after = await onToolCall([call('read', { path: 'a.txt' }), W('out2.txt', 'y')], { seq: 2 });
      return failResult(after[0].error.category);
    }, { authorization: { ...guards, ownerStop: async () => stop }, createBroker: b, scheduler: sched });
    const before = sha(read(p, 'keep.txt'));
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'stopped', category: 'owner-stop' });
    // 1. nothing dispatched after STOP: no read ran, the second write never happened
    expect(reads).toBe(0);
    expect(has(p, 'out2.txt')).toBe(false);
    // 2. cancellation propagated to the owned engine work
    expect(sig.aborted).toBe(true);
    // 3. user-owned resources untouched
    expect(sha(read(p, 'keep.txt'))).toBe(before);
    expect(read(p, 'a.txt')).toBe('alpha');
    // 4. only safe shutdown: slot released, cleanup flags set, the journal was closed (no half-open file handles left in the result)
    expect(sched.c).toMatchObject({ acquired: 1, released: 1 });
    expect(r.cleanup).toMatchObject({ slotReleased: true, listenersRemoved: true, timersCleared: true });
    // 5. the uncertain outstanding write is recorded as UNKNOWN and reported as unresolved
    expect(Object.values(states(p))).toContain('UNKNOWN');
    expect(r.unresolvedOps.map((o) => o.target)).toEqual(['out.txt']);
    // 6. no other execution strategy is suggested
    expect(r.guidance).toBe('Owner STOP is active: do not continue by other means.');
    expect(r.repairAllowed).toBe(false);
    // 7. never auto-resumed: with STOP still active a later call runs no engine and dispatches nothing
    const next = await executeProgram(req(p), harness(p, async () => { runs += 1; return okResult(); }, { authorization: { ...guards, ownerStop: async () => true }, policy: { decide: async () => ({ allow: false, strategy: 'traditional', reasons: ['owner-stop'] }), recordOutcome: async () => ({}) } }).deps);
    expect(next.status).toBe('stopped');
    expect(runs).toBe(1);
    // 8. control returns to the owner: every call above returned a result, none threw, and the outcome was recorded as owner-stop
    expect(h.calls.recordOutcome).toEqual(['owner-stop']);
  });

  it('Example F - Security hook rejection: rejection kept, no retry through another interface, permitted work goes on, dependency surfaced', async () => {
    const p = proj();
    const guard = { fileGuard: (pl) => (String(pl.tool_input.file_path).includes('protected') ? { action: 'deny', ruleId: 'FG-1' } : null), sensitive: async () => null };
    const results = {};
    const h = harness(p, async ({ onToolCall }) => {
      results.first = await onToolCall([W('protected/x.txt', 'x'), W('ok1.txt', '1')], { seq: 1 });
      results.other = await onToolCall([call('read', { path: 'protected/x.txt' }), call('stat', { path: 'protected/x.txt' })], { seq: 2 });
      results.rewrite = await onToolCall([W('protected/x.txt', 'again')], { seq: 3 });
      results.more = await onToolCall([W('ok2.txt', '2')], { seq: 4 });
      return failResult('permission-denied', 'denied by hook');
    }, { authorization: guard });
    const r = await executeProgram(req(p), h.deps);
    // 1. the rejection is preserved: DENIED in the journal, result status denied, denial count reported
    expect(results.first[0]).toMatchObject({ ok: false, error: { category: 'permission-denied' } });
    expect(Object.values(states(p))).toContain('DENIED');
    expect(r.status).toBe('denied');
    expect(r.denials).toBeGreaterThanOrEqual(1);
    // 2. not retried through another interface (read/stat/writeFile on the same target all stay denied, nothing was written)
    for (const x of [...results.other, ...results.rewrite]) expect(x).toMatchObject({ ok: false, error: { category: 'permission-denied' } });
    expect(has(p, 'protected/x.txt')).toBe(false);
    expect(r.guidance).toMatch(/do not retry via another tool/);
    // 3/4. independent permitted work was identified and done, before and after the denial
    expect(read(p, 'ok1.txt')).toBe('1');
    expect(read(p, 'ok2.txt')).toBe('2');
    expect(r.completedOps.map((o) => o.target).sort()).toEqual(['ok1.txt', 'ok2.txt']);
    // 5. the genuine dependency is surfaced, with the ordinary tool named as the only prompting path
    expect(r.guidance).toMatch(/ordinary tool, which will prompt/);
    expect(r.repairAllowed).toBe(false);
  });

  it('Example G - Product test failure: evidence kept, not a runtime malfunction, investigated, verification rerun, nothing hidden', async () => {
    const p = proj(); const T = Date.now();
    fs.mkdirSync(path.join(p.root, '.ukit/storage'), { recursive: true });
    fs.writeFileSync(path.join(p.root, '.ukit/storage/config.json'), JSON.stringify({ codeMode: { enabled: true, mode: 'auto', breaker: { threshold: 2, cooldownMs: 60000 } } }));
    reg.observeModel({ projectRoot: p.root, sessionId: 's1', integration: 'claude', provider: 'p', reportedModel: 'm', alias: 'a', now: T });
    const modelKey = reg.modelKeyOf({ integration: 'claude', provider: 'p', reportedModel: 'm', alias: 'a' });
    const go = (exec, now) => executeProgram(req(p, { modelKey, integration: 'claude' }), harness(p, exec, { policy, config: undefined, now: () => now }).deps);
    let engineRuns = 0;
    const failing = async () => { engineRuns += 1; return failResult('test-failure', '3 tests failed: parser.spec.js > handles empty input'); };
    const r = await go(failing, T);
    // 1. the failing test evidence is carried in the result, verbatim
    expect(r.guidance).toMatch(/3 tests failed: parser\.spec\.js > handles empty input/);
    // 2. classified as a product failure, never as a runtime malfunction
    expect(r.status).toBe('error');
    expect(r.recovery).toMatchObject({ category: 'test-failure', action: 'investigate', origin: 'product', technical: false });
    expect(isTechnicalFailure('test-failure')).toBe(false);
    expect(isTechnicalFailure('product-failure')).toBe(false);
    for (let i = 1; i <= 4; i += 1) await go(failing, T + i); // many product failures: the runtime circuit must stay closed
    const stillOpen = await go(async () => { engineRuns += 1; return okResult('verified green'); }, T + 10);
    expect(stillOpen.status).toBe('ok');
    // 3/4. after the fix the same verification is rerun and reports green (investigation and fix happen in ordinary tools)
    expect(stillOpen.value).toBe('verified green');
    expect(engineRuns).toBe(6);
    // 5. not concealed through strategy switching: the failure is an error status, not a silent fallback, and repair is not offered
    expect(r.repairAllowed).toBe(false);
    const pf = await go(async () => failResult('product-failure', 'assertion failed'), T + 11);
    expect(pf.status).toBe('error');
    expect(pf.guidance).toMatch(/assertion failed/);
  });

  it('Example H - Host process termination: owned leftovers reconciled, unrelated files/processes untouched, STOP and permissions respected', async () => {
    const p = proj({ 'unrelated/tmp-user.tmp': 'not ours', '.claude/settings.json': JSON.stringify({ permissions: { deny: ['Read(./f9.txt)'] } }) });
    fs.writeFileSync(path.join(p.root, 'applied.txt'), 'new');
    const stranger = spawn(process.execPath, ['-e', 'setTimeout(()=>{},30000)'], { stdio: 'ignore' });
    try {
      // the dead host left: a never-dispatched op, a dispatched write that did land, a dispatched one that did not
      const j = journalApi.openJournal({ projectRoot: p.root, sessionId: 's1', executionId: 'cx-dead' });
      j.record('op.auth', { state: 'AUTHORIZED', class: 'idempotent-write', tool: 'writeFile', targetDigest: 'auth.txt' });
      j.record('op.landed', { state: 'DISPATCHED', class: 'idempotent-write', tool: 'writeFile', targetDigest: 'applied.txt', evidence: `write;content=${sha('new').slice(0, 16)};expect=none` });
      j.record('op.lost', { state: 'DISPATCHED', class: 'idempotent-write', tool: 'writeFile', targetDigest: 'lost.txt', evidence: `write;content=${sha('z').slice(0, 16)};expect=none` });
      j.close();
      const installBefore = sha(fs.readFileSync(path.join(p.root, '.claude/settings.json'), 'utf8'));
      // 5. the latest user cancellation state wins: with STOP set nothing is reconciled into a resumed run and nothing runs
      let runs = 0;
      const stopped = await executeProgram(req(p), harness(p, async () => { runs += 1; return okResult(); }, { policy: { decide: async () => ({ allow: false, strategy: 'traditional', reasons: ['owner-stop'] }), recordOutcome: async () => ({}) } }).deps);
      expect(stopped.status).toBe('stopped');
      expect(runs).toBe(0);
      // 1/2. once allowed, only the journal's own outstanding operations are reconciled, from evidence on disk, never replayed
      let ran = 0;
      const resumed = await executeProgram(req(p), harness(p, async ({ onToolCall }) => {
        ran += 1;
        const res = await onToolCall([call('read', { path: 'f9.txt' }), W('new.txt', 'fresh')], { seq: 1 });
        return okResult(res.map((x) => (x.ok ? 'ok' : x.error.category)));
      }).deps);
      expect(states(p)).toMatchObject({ 'op.auth': 'CANCELLED', 'op.landed': 'SUCCEEDED', 'op.lost': 'FAILED_BEFORE_EFFECT' });
      expect(has(p, 'lost.txt')).toBe(false);
      expect(has(p, 'auth.txt')).toBe(false);
      // 3. unrelated temporary files are not deleted
      expect(read(p, 'unrelated/tmp-user.tmp')).toBe('not ours');
      // 4. unrelated processes are not terminated
      await settle();
      expect(alive(stranger.pid)).toBe(true);
      // 6. only authorized, recoverable work resumes: the new program still obeys the deny rule, the allowed write is applied once
      expect(resumed.value).toEqual(['permission-denied', 'ok']);
      expect(ran).toBe(1);
      expect(read(p, 'new.txt')).toBe('fresh');
      // 7. the existing installation is intact
      expect(sha(fs.readFileSync(path.join(p.root, '.claude/settings.json'), 'utf8'))).toBe(installBefore);
    } finally {
      stranger.kill('SIGKILL');
      await gone(stranger.pid);
    }
  });
});
