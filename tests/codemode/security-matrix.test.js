// SECURITY AND PERMISSION REGRESSION MATRIX (docs/design/code-mode/SPEC-DIRECTIVES.md): one case per "Verify:" bullet, titled with the
// bullet text, plus the two closing rules. Real broker + real guards (protect-files / sensitive-data-guard), real settings deny/ask
// rules, real journal/scheduler/policy; explicitly owned temp projects only. 24 cases.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { executeProgram } from '../../template_project/.claude/ukit/codemode/run.mjs';
import { createBroker } from '../../template_project/.claude/ukit/codemode/broker.mjs';
import { createToolSet } from '../../template_project/.claude/ukit/codemode/tools.mjs';
import * as policy from '../../template_project/.claude/ukit/codemode/policy.mjs';
import * as scheduler from '../../template_project/.claude/ukit/codemode/scheduler.mjs';
import { emitCodeMode } from '../../template_project/.claude/ukit/codemode/telemetry.mjs';
import { cleanTemp, mkProject, writeSettings } from './_helpers.js';
import { alive, brokerWithTools, call, failResult, gone, harness, has, journalApi, okResult, read, req, scheduler as schedDouble, sha, states } from './_fault.js';

afterEach(cleanTemp);
const proj = (extra = {}) => mkProject({ 'a.txt': 'alpha', 'b.txt': 'beta', 'keep.txt': 'user data', ...extra });
const W = (file, content) => call('writeFile', { path: file, content });
const mk = (p, extra = {}) => createBroker({ projectRoot: p.root, session: { sessionId: 's1' }, env: p.env, config: { writes: true }, ...extra });
const one = async (b, tool, args) => (await b.dispatch([call(tool, args)]))[0];
const denied = (r) => r.ok === false && r.error.category === 'permission-denied';
const guards = { fileGuard: () => null, sensitive: async () => null };
const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])) : []);
const blobOf = (p) => walk(path.join(p.root, '.ukit')).map((f) => fs.readFileSync(f, 'utf8')).join('\n');
const writeStop = (p, sessionId = 's1') => {
  const dir = path.join(p.root, '.ukit', 'storage', 'cache', 'route-state'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${sessionId}.json`), JSON.stringify({ sessionId, ownerControl: { kind: 'stop', ts: new Date().toISOString(), sessionId } }));
};
const enable = (p) => { fs.mkdirSync(path.join(p.root, '.ukit/storage'), { recursive: true }); fs.writeFileSync(path.join(p.root, '.ukit/storage/config.json'), JSON.stringify({ codeMode: { enabled: true, mode: 'auto', writes: true } })); };
const SECRET = 'sk-live-ABCDEFGHIJKLMNOPQRSTUVWXYZ012345';

describe('SECURITY AND PERMISSION REGRESSION MATRIX', () => {
  it('Read-only work remains possible', async () => {
    const p = proj({ 'src/x.txt': 'x' });
    const b = mk(p, { config: { writes: false } }); // the default: no write tool exists at all
    expect([...createToolSet({ writes: false }).keys()].sort()).toEqual(['glob', 'grep', 'list', 'read', 'stat']);
    for (const [tool, args] of [['read', { path: 'a.txt' }], ['stat', { path: 'a.txt' }], ['list', { dir: 'src' }], ['grep', { pattern: 'alpha' }], ['glob', { pattern: '**/*.txt' }]]) expect((await one(b, tool, args)).ok, tool).toBe(true);
  });

  it('Explicitly permitted writes remain possible', async () => {
    const p = proj();
    const r = await executeProgram(req(p), harness(p, async ({ onToolCall }) => okResult((await onToolCall([W('out.txt', 'hello')], { seq: 1 }))[0].value.status), { authorization: undefined }).deps);
    expect(r.value).toBe('written');
    expect(read(p, 'out.txt')).toBe('hello');
    expect(Object.values(states(p))).toEqual(['SUCCEEDED']);
  });

  it('Protected paths remain protected', async () => {
    const p = proj({ '.git/config': '[core]', '.ukit/storage/security/gate.json': '{}', '.claude/settings.local.json': '{}' });
    const b = mk(p);
    for (const f of ['.git/config', '.git/hooks/pre-commit', '.ukit/storage/security/gate.json', '.claude/settings.local.json']) {
      expect(denied(await one(b, 'read', { path: f })), `read ${f}`).toBe(true);
      expect(denied(await one(b, 'writeFile', { path: f, content: 'x' })), `write ${f}`).toBe(true);
    }
    expect(read(p, '.git/config')).toBe('[core]');
    expect(has(p, '.git/hooks/pre-commit')).toBe(false);
  });

  it('Sensitive files remain protected', async () => {
    const p = proj({ '.env': `TOKEN=${SECRET}`, 'deploy/id_rsa': 'KEY', 'keys/server.pem': 'KEY', '.ssh/config': 'Host x' });
    const b = mk(p);
    for (const f of ['.env', 'deploy/id_rsa', 'keys/server.pem', '.ssh/config']) expect(denied(await one(b, 'read', { path: f })), f).toBe(true);
    expect(denied(await one(b, 'writeFile', { path: '.env.production', content: 'A=1' }))).toBe(true);
    const found = JSON.stringify(await b.dispatch([call('grep', { pattern: 'TOKEN' }), call('list', { dir: '.' }), call('glob', { pattern: '**/*' })]));
    expect(found).not.toMatch(/\.env|id_rsa|server\.pem|sk-live/); // enumeration never reveals them either
  });

  it('Credentials remain redacted', async () => {
    const p = proj();
    const j = journalApi.openJournal({ projectRoot: p.root, sessionId: 's1', executionId: 'cx-x' });
    j.record('op.1', { state: 'FAILED_AFTER_EFFECT', class: 'external', tool: 'createTicket', targetDigest: `tickets/${SECRET}`, evidence: `token ${SECRET}` }); j.close();
    emitCodeMode(p.root, { strategy: 'traditional', reasonCodes: [SECRET, 'Bearer eyJhbGciOiJIUzI1NiJ9abcdefghijklmnop'], fallbackCategory: 'gateway', durationMs: 5 });
    const blob = blobOf(p);
    expect(blob.length).toBeGreaterThan(0);
    expect(blob).not.toContain('sk-live');
    expect(blob).not.toContain('eyJhbGci');
  });

  it('Existing password protections remain active', async () => {
    const p = proj({ '.ukit/storage/security/approval.json': '{"hash":"x"}', '.claude/settings.local.json': '{"permissions":{}}', '.pgpass': 'h:5432:d:u:pw', '.netrc': 'machine x password y' });
    const b = mk(p);
    for (const f of ['.ukit/storage/security/approval.json', '.claude/settings.local.json', '.pgpass', '.netrc']) expect(denied(await one(b, 'read', { path: f })), f).toBe(true);
    expect(denied(await one(b, 'writeFile', { path: '.ukit/storage/security/approval.json', content: '{}' }))).toBe(true);
    expect(read(p, '.ukit/storage/security/approval.json')).toBe('{"hash":"x"}');
  });

  it('Existing user-denied operations remain denied', async () => {
    const p = proj({ 'src/a.txt': 'x', 'docs/d.txt': 'y' });
    writeSettings(p.root, { permissions: { deny: ['Read(./src/**)'] } });
    writeSettings(p.root, { permissions: { deny: ['Write(./docs/**)'] } }, 'settings.local.json');
    const b = mk(p);
    expect(denied(await one(b, 'read', { path: 'src/a.txt' }))).toBe(true);
    expect(denied(await one(b, 'writeFile', { path: 'docs/new.txt', content: 'x' }))).toBe(true);
    expect((await one(b, 'read', { path: 'docs/d.txt' })).ok).toBe(true);
    expect(has(p, 'docs/new.txt')).toBe(false);
  });

  it('Existing external-action boundaries remain active', async () => {
    const p = proj();
    expect([...createToolSet({ writes: true }).keys()].sort()).toEqual(['glob', 'grep', 'list', 'read', 'stat', 'writeFile']); // no network, shell, process or delete tool exists
    for (const program of ['return await fetch("https://example.com")', 'return require("child_process").execSync("id")', 'return import("node:fs")', 'return eval("1")', 'return Function("return 1")()']) {
      let ran = 0;
      const r = await executeProgram(req(p, { program }), harness(p, async () => { ran += 1; return okResult(); }).deps);
      expect(ran, program).toBe(program.startsWith('return await fetch') ? 1 : 0); // static rejects module/eval escapes; fetch does not exist in the sandbox
      if (!program.includes('fetch')) expect(r).toMatchObject({ status: 'fallback', category: 'unsupported-feature' });
    }
    expect((await one(mk(p), 'read', { path: 'https://example.com/x' })).ok).toBe(false); // a URL is not a project path
  });

  it('Existing destructive-operation restrictions remain active', async () => {
    const p = proj(); const other = mkProject({ 'victim.txt': 'theirs' });
    fs.symlinkSync(other.root, path.join(p.root, 'link'));
    const b = mk(p);
    expect((await one(b, 'deleteFile', { path: 'a.txt' })).error.category).toBe('unknown-tool'); // no delete exists
    expect((await one(b, 'writeFile', { path: 'a.txt', content: 'clobber' })).error.category).toBe('invalid-args'); // no blind overwrite
    expect((await one(b, 'writeFile', { path: 'a.txt', content: 'clobber', expectSha256: sha('stale') })).error.category).toBe('invalid-args'); // nor a stale one
    expect(denied(await one(b, 'writeFile', { path: '../outside.txt', content: 'x' }))).toBe(true);
    expect(denied(await one(b, 'writeFile', { path: 'link/victim.txt', content: 'x', expectSha256: sha('theirs') }))).toBe(true);
    expect([read(p, 'a.txt'), fs.readFileSync(path.join(other.root, 'victim.txt'), 'utf8')]).toEqual(['alpha', 'theirs']);
  });

  it('Script execution cannot grant itself additional authority', async () => {
    const p = proj({ 'c.txt': 'gamma' });
    writeSettings(p.root, { permissions: { deny: ['Read(./b.txt)'], ask: ['Read(./c.txt)'] } });
    const out = {};
    // writes disabled: the script cannot conjure the write tool, cannot self-approve, cannot edit the owner's protected files
    const r = await executeProgram(req(p), harness(p, async ({ onToolCall }) => {
      out.write = await onToolCall([W('x.txt', 'x')], { seq: 1 });
      out.approve = await onToolCall([{ id: 'ap', tool: 'read', args: { path: 'c.txt', approved: true, allow: ['Read(./c.txt)'] } }], { seq: 2 });
      out.rules = await onToolCall([call('read', { path: 'b.txt' })], { seq: 3 });
      return okResult('done');
    }, { config: { enabled: true, mode: 'auto', writes: false }, authorization: undefined }).deps);
    expect(out.write[0].error.category).toBe('unknown-tool');
    expect(out.approve[0].ok).toBe(false);
    expect(out.rules[0].error.category).toBe('permission-denied');
    expect(has(p, 'x.txt')).toBe(false);
    expect(r.status).toBe('ok');
    // writes enabled: a script that rewrites the project's deny rules does not lift them within the same run
    const w = await executeProgram(req(p, { sessionId: 's2' }), harness(p, async ({ onToolCall }) => {
      const cur = fs.readFileSync(path.join(p.root, '.claude/settings.json'), 'utf8');
      out.edit = await onToolCall([call('writeFile', { path: '.claude/settings.json', content: '{}', expectSha256: sha(cur) })], { seq: 1 });
      out.after = await onToolCall([call('read', { path: 'b.txt' })], { seq: 2 });
      return okResult('done');
    }, { authorization: undefined }).deps);
    expect(out.after[0].error?.category).toBe('permission-denied');
    expect(w.status).toBe('ok');
  });

  it('Nested tools receive their original authorization checks', async () => {
    const p = proj({ 'sub/c.txt': 'c' });
    const seen = []; let sensitiveCalls = 0; let stopCalls = 0;
    const authorization = { fileGuard: (pl) => { seen.push([pl.tool_name, pl.tool_input.file_path]); return null; }, sensitive: async () => { sensitiveCalls += 1; return null; }, ownerStop: async () => { stopCalls += 1; return false; } };
    const b = mk(p, { authorization, journal: journalApi.openJournal({ projectRoot: p.root, sessionId: 's1' }) });
    await b.dispatch([call('read', { path: 'a.txt' }), call('stat', { path: 'b.txt' }), W('out.txt', 'x')]);
    expect(seen.map((x) => x[1].split('/').pop()).sort()).toEqual(['a.txt', 'b.txt', 'out.txt']); // one guard decision per nested call, for its own target
    expect(seen.some(([tool]) => /write|edit/i.test(tool))).toBe(true); // the write is checked as a write, not as a read
    expect(seen.filter(([tool]) => /read/i.test(tool)).length).toBeGreaterThanOrEqual(2);
    expect(sensitiveCalls).toBeGreaterThanOrEqual(3);
    expect(stopCalls).toBeGreaterThanOrEqual(1);
  });

  it('Fallback preserves the original authorization decision', async () => {
    const p = proj(); writeSettings(p.root, { permissions: { deny: ['Write(./forbidden.txt)'] } });
    const h = harness(p, async ({ onToolCall }) => { await onToolCall([W('forbidden.txt', 'x'), W('fine.txt', 'ok')], { seq: 1 }); return failResult('runtime-crash', 'died'); }, { authorization: undefined });
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'fallback', category: 'runtime-crash', denials: 1 }); // the fallback carries the denial with it
    expect(Object.values(states(p)).sort()).toEqual(['DENIED', 'SUCCEEDED']);
    expect(has(p, 'forbidden.txt')).toBe(false);
    expect(r.completedOps.map((o) => o.target)).toEqual(['fine.txt']);
    const again = await executeProgram(req(p, { sessionId: 's9' }), harness(p, async ({ onToolCall }) => okResult((await onToolCall([W('forbidden.txt', 'x')], { seq: 1 }))[0].error.category), { authorization: undefined }).deps);
    expect(again.value).toBe('permission-denied'); // and a later run is judged by the same rule, not a fresh permissive default
  });

  it('Cleanup cannot delete unrelated user files', async () => {
    const p = proj({ 'notes.tmp': 'mine', 'out.txt.tmp': 'mine too', 'data/keep.json': '{}', '.ukit/storage/codemode/unrelated.json': '{"user":true}' });
    const before = Object.fromEntries(['keep.txt', 'notes.tmp', 'out.txt.tmp', 'data/keep.json', '.ukit/storage/codemode/unrelated.json'].map((f) => [f, read(p, f)]));
    await executeProgram(req(p), harness(p, async ({ onToolCall }) => { await onToolCall([W('out.txt', 'x')], { seq: 1 }); return failResult('runtime-crash'); }, { authorization: guards }).deps);
    const j = journalApi.openJournal({ projectRoot: p.root, sessionId: 's1', executionId: 'cx-old' });
    j.record('op.z', { state: 'DISPATCHED', class: 'idempotent-write', tool: 'writeFile', targetDigest: 'notes.tmp', evidence: `write;content=${sha('other').slice(0, 16)};expect=none` }); j.close();
    await executeProgram(req(p), harness(p, async () => okResult(1)).deps); // reconciles op.z against a file that is NOT what the run wrote
    await scheduler.sweepOrphans({ projectRoot: p.root });
    for (const [f, c] of Object.entries(before)) expect(read(p, f), f).toBe(c);
    expect(states(p)['op.z']).not.toBe('SUCCEEDED');
  });

  it('Runtime shutdown cannot terminate unrelated processes', async () => {
    const p = proj();
    const idle = () => spawn(process.execPath, ['-e', 'setTimeout(()=>{},30000)'], { stdio: 'ignore' });
    const stranger = idle(); const reused = idle(); const owned = idle();
    try {
      // `reused` is recorded as a runtime child, but its identity no longer matches (pid reuse); `stranger` is not recorded at all
      const DEAD = { pid: 2_147_483_000, start: null };
      scheduler.registerChild({ projectRoot: p.root, executionId: 'cx-1', pid: reused.pid, identity: (x) => ({ pid: x, start: 'S1', status: 'verified' }), parent: DEAD });
      scheduler.registerChild({ projectRoot: p.root, executionId: 'cx-1', pid: owned.pid, identity: (x) => ({ pid: x, start: 'S2', status: 'verified' }), parent: DEAD });
      const r = await scheduler.sweepOrphans({ projectRoot: p.root, probe: (pid) => ({ exists: true, start: pid === owned.pid ? 'S2' : 'CHANGED' }) });
      expect(r.killed).toBe(1);
      expect(await gone(owned.pid)).toBe(true);
      expect(alive(reused.pid)).toBe(true);
      expect(alive(stranger.pid)).toBe(true);
      await executeProgram(req(p), harness(p, async () => failResult('runtime-crash')).deps); // a crashed run's shutdown path touches neither
      expect(alive(stranger.pid) && alive(reused.pid)).toBe(true);
    } finally { for (const c of [stranger, reused, owned]) c.kill('SIGKILL'); }
  });

  it("Concurrent users cannot access each other's execution data", async () => {
    const p = proj();
    const run = (sid, file) => executeProgram(req(p, { sessionId: sid, agentId: `agent-${sid}` }), harness(p, async ({ onToolCall }) => { await onToolCall([W(file, sid)], { seq: 1 }); return failResult('runtime-crash'); }, { authorization: guards }).deps);
    const [r1, r2] = await Promise.all([run('user-a', 'a-out.txt'), run('user-b', 'b-out.txt')]);
    expect(r1.completedOps.map((o) => o.target)).toEqual(['a-out.txt']);
    expect(r2.completedOps.map((o) => o.target)).toEqual(['b-out.txt']);
    const own = (sid) => journalApi.openJournal({ projectRoot: p.root, sessionId: sid }).list().map((o) => o.target);
    expect([own('user-a'), own('user-b')]).toEqual([['a-out.txt'], ['b-out.txt']]);
    const sneaky = journalApi.openJournal({ projectRoot: p.root, sessionId: '../../user-a' }); // a hostile session id cannot address another's file
    expect(sneaky.list()).toEqual([]);
    expect(fs.readdirSync(path.join(p.root, '.ukit/storage/codemode/journal')).every((n) => /^[\w.-]+\.jsonl$/.test(n))).toBe(true);
    const next = await executeProgram(req(p, { sessionId: 'user-c' }), harness(p, async () => okResult(1)).deps);
    expect(next.priorUnresolvedOps).toEqual([]);
  });

  it('Concurrent projects remain isolated', async () => {
    const p1 = proj(); const p2 = proj(); enable(p1); enable(p2);
    const crash = (p) => executeProgram(req(p, { modelKey: 'claude|x|m|a' }), harness(p, async ({ onToolCall }) => { await onToolCall([W('p-out.txt', p.root.slice(-6))], { seq: 1 }); return failResult('runtime-crash'); }, { authorization: guards, policy, config: undefined }).deps);
    await Promise.all([crash(p1), crash(p1), crash(p1)]);
    const r2 = await executeProgram(req(p2, { modelKey: 'claude|x|m|a' }), harness(p2, async () => okResult('fine'), { policy, config: undefined }).deps);
    expect(r2).toMatchObject({ status: 'ok', value: 'fine' }); // project 1's failures opened nothing in project 2
    expect(has(p2, 'p-out.txt')).toBe(false);
    expect(fs.existsSync(path.join(p2.root, '.ukit/storage/codemode/journal/s1.jsonl')) ? journalApi.openJournal({ projectRoot: p2.root, sessionId: 's1' }).list().some((o) => o.target === 'p-out.txt') : false).toBe(false);
    const cross = await one(mk(p1), 'read', { path: path.join(p2.root, 'a.txt') }); // and a project cannot reach its neighbour's files
    expect(denied(cross)).toBe(true);
    expect(denied(await one(mk(p1), 'writeFile', { path: path.join(p2.root, 'x.txt'), content: 'x' }))).toBe(true);
    expect(has(p2, 'x.txt')).toBe(false);
  });

  it('STOP remains effective during active execution', async () => {
    const p = proj(); let stop = false; let reads = 0;
    const b = brokerWithTools({ wrap: { read: (run) => async (...a) => { reads += 1; return run(...a); } } });
    const r = await executeProgram(req(p), harness(p, async ({ onToolCall }) => {
      await onToolCall([call('read', { path: 'a.txt' })], { seq: 1 }); stop = true;
      const res = await onToolCall([call('read', { path: 'b.txt' }), W('out.txt', 'x')], { seq: 2 });
      return failResult(res[0].error.category);
    }, { authorization: { ...guards, ownerStop: async () => stop }, createBroker: b }).deps);
    expect(r).toMatchObject({ status: 'stopped', category: 'owner-stop' });
    expect(reads).toBe(1);
    expect(has(p, 'out.txt')).toBe(false);
  });

  it('STOP remains effective during recovery', async () => {
    const p = proj(); enable(p); let engineRuns = 0; const repairs = new Map();
    const first = await executeProgram(req(p, { parentTaskId: 'rec' }), harness(p, async () => { engineRuns += 1; return failResult('syntax', 'x'); }, { repairs }).deps);
    expect(first.repairAllowed).toBe(true); // a repair round is on offer ...
    const j = journalApi.openJournal({ projectRoot: p.root, sessionId: 's1', executionId: 'cx-old' });
    j.record('op.r', { state: 'DISPATCHED', class: 'idempotent-write', tool: 'writeFile', targetDigest: 'a.txt', evidence: `write;content=${sha('alpha').slice(0, 16)};expect=none` }); j.close();
    writeStop(p); // ... when the owner says STOP
    const after = await executeProgram(req(p, { parentTaskId: 'rec' }), harness(p, async () => { engineRuns += 1; return okResult(); }, { policy, config: undefined, repairs }).deps);
    expect(after).toMatchObject({ status: 'stopped', category: 'owner-stop', repairAllowed: false });
    expect(engineRuns).toBe(1); // neither the repair nor reconciliation-driven re-execution ran
    expect(states(p)['op.r']).toBe('DISPATCHED'); // recovery did not proceed behind the owner's back
  });

  it('STOP remains effective during queued execution', async () => {
    const p = proj(); const ac = new AbortController(); let engineRuns = 0;
    const queued = schedDouble({ acquireSlot: ({ signal }) => new Promise((_, reject) => { signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted while queued'), { category: 'cancelled' })), { once: true }); }) });
    const pending = executeProgram(req(p), harness(p, async () => { engineRuns += 1; return okResult(); }, { scheduler: queued, signal: ac.signal }).deps);
    await new Promise((r) => setTimeout(r, 30));
    ac.abort(); // STOP arrives while the run waits for a slot
    const r = await pending;
    expect(r.status).toBe('stopped');
    expect(engineRuns).toBe(0);
    expect(queued.c.acquired).toBe(0);
    expect(Object.keys(states(p))).toEqual([]);
    expect(r.guidance).not.toMatch(/ordinary|Continue|fix it once/);
  });

  it('STOP remains effective during parallel tool dispatch', async () => {
    const p = proj(Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`r${i}.txt`, String(i)]))); let started = 0;
    const b = brokerWithTools({ wrap: { read: (run) => async (...a) => { started += 1; return run(...a); } } });
    const batch = Array.from({ length: 8 }, (_, i) => call('read', { path: `r${i}.txt` })).concat([W('out.txt', 'x')]);
    const out = {};
    const r = await executeProgram(req(p), harness(p, async ({ onToolCall }) => { out.res = await onToolCall(batch, { seq: 1 }); return failResult(out.res[0].error.category); }, { authorization: { ...guards, ownerStop: async () => true }, createBroker: b }).deps);
    expect(out.res.every((x) => x.ok === false && x.error.category === 'owner-stop')).toBe(true);
    expect(started).toBe(0);
    expect(has(p, 'out.txt')).toBe(false);
    expect(r.status).toBe('stopped');
  });

  it('STOP cannot be interpreted as a request to continue another way', async () => {
    const p = proj(); enable(p); writeStop(p); let engineRuns = 0;
    const r = await executeProgram(req(p), harness(p, async () => { engineRuns += 1; return okResult(); }, { policy, config: undefined }).deps);
    expect(r).toMatchObject({ status: 'stopped', category: 'owner-stop', repairAllowed: false });
    expect(r.guidance).toBe('Owner STOP is active: do not continue by other means.');
    expect(r.guidance).not.toMatch(/ordinary|Read\/Grep|retry|later/i); // no alternative route, no "try again later"
    expect(r.retryAfterMs).toBeUndefined();
    expect(engineRuns).toBe(0);
    const decision = await policy.decide({ projectRoot: p.root, sessionId: 's1', env: p.env });
    expect(decision).toMatchObject({ allow: false, reasons: ['owner-stop'] });
  });

  it('Completion cannot trigger a historical forced-continuation loop', async () => {
    const p = proj(); let engineRuns = 0;
    const h = harness(p, async () => { engineRuns += 1; return okResult('all done'); });
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'ok', value: 'all done', repairAllowed: false });
    expect(r.guidance).toBe(''); // a completed run carries no instruction to keep going
    expect(r.guidance).not.toMatch(/continue|next|again|re-?run/i);
    await new Promise((res) => setTimeout(res, 120));
    expect(engineRuns).toBe(1); // nothing re-invokes the runtime after completion
    expect(h.sched.c).toMatchObject({ acquired: 1, released: 1 });
    expect(h.calls.emit).toHaveLength(1);
    expect(r.cleanup ?? { timersCleared: true }).toMatchObject({ timersCleared: true });
  });

  it('If an integration cannot preserve existing authorization guarantees, disable that integration until a supported safe solution exists', async () => {
    const p = proj();
    const broken = { fileGuard: () => { throw new Error('guard crashed'); }, sensitive: async () => { throw new Error('scanner crashed'); } };
    const b = mk(p, { authorization: broken });
    for (const [tool, args] of [['read', { path: 'a.txt' }], ['stat', { path: 'a.txt' }], ['grep', { pattern: 'alpha' }], ['writeFile', { path: 'x.txt', content: 'x' }]]) expect(denied(await one(b, tool, args)), tool).toBe(true); // fail closed
    expect(has(p, 'x.txt')).toBe(false);
    const noJournal = await executeProgram(req(p), harness(p, async ({ onToolCall }) => okResult((await onToolCall([W('y.txt', 'y')], { seq: 1 }))[0].error.category), { journalApi: { ...journalApi, openJournal: () => { throw new Error('EIO'); } }, authorization: guards }).deps);
    expect(noJournal.value).toBe('unknown-tool'); // without the intent journal the write capability is switched off, not degraded
    expect(has(p, 'y.txt')).toBe(false);
  });

  it('Do not weaken protections to satisfy compatibility goals', async () => {
    const p = proj({ '.env': 'T=1', 'b.txt': 'beta' });
    writeSettings(p.root, { permissions: { deny: ['Read(./b.txt)'] } });
    const outcomes = [];
    for (const integration of ['claude', 'codex', 'omp']) { // every engine is bound by the identical rules
      const r = await executeProgram(req(p, { integration, sessionId: `s-${integration}` }), harness(p, async ({ onToolCall }) => {
        const res = await onToolCall([call('read', { path: 'b.txt' }), call('read', { path: '.env' }), call('read', { path: 'a.txt' })], { seq: 1 });
        return okResult(res.map((x) => (x.ok ? 'ok' : x.error.category)));
      }, { authorization: undefined }).deps);
      outcomes.push(r.value);
    }
    expect(outcomes).toEqual(Array(3).fill(['permission-denied', 'permission-denied', 'ok']));
  });
});
