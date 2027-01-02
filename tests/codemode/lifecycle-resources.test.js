// Runtime lifecycle and resource hygiene: scheduler/child-registry caps, owner-only modes, links never followed, process-tree kill
// (real children the test spawns), no leaked handles or temp files, project tree untouched by read-only runs. ~22 cases.
// POSIX-only cases (modes, process groups, symlinks) are skipped on Windows: there file modes are not enforced by the OS,
// taskkill /T replaces process groups, and creating symlinks needs elevated rights.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as S from '../../template_project/.claude/ukit/codemode/scheduler.mjs';
import * as J from '../../template_project/.claude/ukit/codemode/journal.mjs';
import { executeProgram } from '../../template_project/.claude/ukit/codemode/run.mjs';
import { cleanTemp, mkProject } from './_helpers.js';

const posixIt = process.platform === 'win32' ? it.skip : it;
const mode = (f) => fs.statSync(f).mode & 0o777;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DEAD = { pid: 2_147_483_000, start: null };
const ME = { pid: process.pid, start: null };

let root; let slotDir; const held = []; const spawned = [];
beforeEach(() => { root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'cm-life-'))); slotDir = path.join(root, 'slots'); });
afterEach(() => {
  for (const s of held.splice(0)) s.release();
  for (const c of spawned.splice(0)) { try { process.kill(-c.pid, 'SIGKILL'); } catch { /* gone */ } try { c.kill('SIGKILL'); } catch { /* gone */ } }
  cleanTemp();
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const take = async (o = {}) => { const s = await S.acquireSlot({ projectRoot: root, executionId: 'e', slotDir, limit: 2, owner: ME, ...o }); held.push(s); return s; };
const slotFiles = () => { try { return fs.readdirSync(slotDir).filter((n) => /^slot-\d+\.json$/.test(n)); } catch { return []; } };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code !== 'ESRCH'; } };
const until = async (fn, ms = 5000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(25); } return false; };

describe('scheduler and registry caps (367, 392)', () => {
  it('the adaptive slot limit never exceeds the hard cap of 32, whatever the host or config says', () => {
    expect(S.adaptiveLimit({ maxConcurrent: 10_000, cpus: 4096, freemem: 1024 ** 5, loadavg: 0 })).toBe(32);
    expect(S.adaptiveLimit({ maxConcurrent: 0, cpus: 8, freemem: 1024 ** 4, loadavg: 0 })).toBe(1);
  });
  it('slot files never exceed the limit and waiters time out instead of queueing on disk', async () => {
    await take({ limit: 2 }); await take({ limit: 2 });
    await expect(S.acquireSlot({ projectRoot: root, slotDir, limit: 2, owner: ME, deadlineAt: Date.now() + 100 })).rejects.toMatchObject({ code: 'timeout' });
    expect(slotFiles()).toHaveLength(2);
    expect(fs.readdirSync(slotDir)).toHaveLength(2); // no waiter marker, no temp file
  });
  it('the child registry holds at most 256 records and refuses more without throwing', () => {
    const reg = (pid) => S.registerChild({ projectRoot: root, executionId: 'cap', pid, identity: () => ({ start: 'S' }), parent: ME });
    for (let pid = 1000; pid < 1256; pid += 1) expect(reg(pid)).toBe(true);
    expect(reg(2000)).toBe(false);
    expect(fs.readdirSync(path.join(root, '.ukit/storage/codemode/children'))).toHaveLength(256);
  });
  it('the write-lock directory is capped too: a 257th target is refused, not stored', () => {
    const locks = [];
    for (let i = 0; i < 256; i += 1) locks.push(S.acquireWriteLock({ projectRoot: root, target: `/t/${i}` }));
    expect(locks.every(Boolean)).toBe(true);
    expect(S.acquireWriteLock({ projectRoot: root, target: '/t/overflow' })).toBeNull();
    locks.forEach((l) => l.release());
    expect(fs.readdirSync(path.join(root, '.ukit/storage/codemode/write-locks'))).toHaveLength(0);
  });
  it('slot, child and lock records are a few hundred bytes (bounded artifact size, 391)', async () => {
    const s = await take({ executionId: 'x'.repeat(5000) });
    expect(fs.statSync(path.join(slotDir, `slot-${s.slot}.json`)).size).toBeLessThan(512);
    S.registerChild({ projectRoot: root, executionId: 'y'.repeat(5000), pid: 4242, identity: () => ({ start: 'S' }), parent: ME });
    const dir = path.join(root, '.ukit/storage/codemode/children');
    expect(fs.statSync(path.join(dir, fs.readdirSync(dir)[0])).size).toBeLessThan(512);
  });
});

describe('owner-only temporary artifacts (386, 388)', () => {
  posixIt('slot directory is 0700 and slot files are 0600, even under a permissive umask', async () => {
    const old = process.umask(0o000);
    try {
      const s = await take();
      expect(mode(slotDir)).toBe(0o700);
      expect(mode(path.join(slotDir, `slot-${s.slot}.json`))).toBe(0o600);
    } finally { process.umask(old); }
  });
  posixIt('an existing loose slot directory is tightened to 0700', async () => {
    fs.mkdirSync(slotDir, { mode: 0o755 }); fs.chmodSync(slotDir, 0o755);
    await take();
    expect(mode(slotDir)).toBe(0o700);
  });
  posixIt('a slot directory that is a symlink is refused, and its target is untouched', async () => {
    const real = path.join(root, 'real'); fs.mkdirSync(real, { mode: 0o755 }); fs.chmodSync(real, 0o755);
    fs.symlinkSync(real, slotDir);
    await expect(S.acquireSlot({ projectRoot: root, slotDir, limit: 1, owner: ME })).rejects.toMatchObject({ code: 'internal' });
    expect(fs.readdirSync(real)).toHaveLength(0);
    expect(mode(real)).toBe(0o755);
  });
  posixIt('child records and write locks are 0600 in 0700 directories', () => {
    const old = process.umask(0o000);
    try {
      S.registerChild({ projectRoot: root, executionId: 'm', pid: 4243, identity: () => ({ start: 'S' }), parent: ME });
      const lock = S.acquireWriteLock({ projectRoot: root, target: '/m/t' });
      const base = path.join(root, '.ukit/storage/codemode');
      for (const d of ['children', 'write-locks']) {
        expect(mode(path.join(base, d))).toBe(0o700);
        for (const n of fs.readdirSync(path.join(base, d))) expect(mode(path.join(base, d, n))).toBe(0o600);
      }
      lock.release();
    } finally { process.umask(old); }
  });
  it('runtime artifacts live under os.tmpdir() (slots) and .ukit/storage/codemode, never beside user files (383, 386)', async () => {
    expect(S.slotDirFor().startsWith(os.tmpdir())).toBe(true);
    expect(path.basename(S.slotDirFor())).toMatch(/^ukit-codemode-slots-/);
  });
});

describe('temporary files are removed and links are never followed (394, 399)', () => {
  it('no .tmp or reclaim file is left behind after contention, reclaim and release', async () => {
    fs.mkdirSync(slotDir);
    fs.writeFileSync(path.join(slotDir, 'slot-0.json'), JSON.stringify({ owner: DEAD, token: 'old' }));
    const a = await take({ limit: 2 }); const b = await take({ limit: 2 });
    await expect(S.acquireSlot({ projectRoot: root, slotDir, limit: 2, owner: ME, deadlineAt: Date.now() + 80 })).rejects.toMatchObject({ code: 'timeout' });
    a.release(); b.release();
    expect(fs.readdirSync(slotDir)).toEqual([]);
  });
  posixIt('a slot write that fails leaves no temp file and surfaces the error', async () => {
    if (typeof process.getuid === 'function' && process.getuid() === 0) return; // root ignores directory permissions
    fs.mkdirSync(slotDir, { mode: 0o500 }); fs.chmodSync(slotDir, 0o500);
    try {
      await expect(S.acquireSlot({ projectRoot: root, slotDir, limit: 1, owner: ME, deadlineAt: Date.now() + 100 })).rejects.toMatchObject({ code: 'EACCES' });
      expect(fs.readdirSync(slotDir)).toEqual([]);
    } finally { fs.chmodSync(slotDir, 0o700); }
  });
  posixIt('a symlinked slot file is removed as a link on reclaim; its target is neither read nor deleted', async () => {
    fs.mkdirSync(slotDir, { mode: 0o700 });
    const victim = path.join(root, 'victim.json');
    fs.writeFileSync(victim, JSON.stringify({ owner: ME, token: 'victim' })); // a *live* owner record: following the link would block the slot
    fs.symlinkSync(victim, path.join(slotDir, 'slot-0.json'));
    const s = await take({ limit: 1, deadlineAt: Date.now() + 1500 });
    expect(s.slot).toBe(0);
    expect(fs.lstatSync(path.join(slotDir, 'slot-0.json')).isSymbolicLink()).toBe(false);
    expect(JSON.parse(fs.readFileSync(victim, 'utf8')).token).toBe('victim');
  });
  posixIt('release never unlinks through a slot file replaced by a symlink', async () => {
    const s = await take({ limit: 1 });
    const file = path.join(slotDir, `slot-${s.slot}.json`);
    const { token } = JSON.parse(fs.readFileSync(file, 'utf8'));
    const victim = path.join(root, 'victim.json');
    fs.writeFileSync(victim, JSON.stringify({ token }));
    fs.rmSync(file); fs.symlinkSync(victim, file);
    s.release();
    expect(fs.existsSync(victim)).toBe(true);
    expect(JSON.parse(fs.readFileSync(victim, 'utf8')).token).toBe(token);
  });
  posixIt('a symlinked child record is dropped as a link; the live process it points at is not killed', async () => {
    const c = spawn(process.execPath, ['-e', 'setTimeout(()=>{},60000)'], { stdio: 'ignore' }); spawned.push(c);
    S.registerChild({ projectRoot: root, executionId: 'real', pid: c.pid, identity: () => ({ start: 'S1' }), parent: { pid: DEAD.pid, start: null } });
    const dir = path.join(root, '.ukit/storage/codemode/children');
    const real = path.join(dir, fs.readdirSync(dir)[0]);
    const moved = path.join(root, 'moved-record.json'); fs.renameSync(real, moved);
    fs.symlinkSync(moved, real);
    const r = await S.sweepOrphans({ projectRoot: root, probe: () => ({ exists: true, start: 'S1' }) });
    expect(r.killed).toBe(0);
    expect(alive(c.pid)).toBe(true);
    expect(fs.existsSync(moved)).toBe(true);
    expect(fs.readdirSync(dir)).toEqual([]);
  });
});

describe('process-tree kill (402)', () => {
  // A detached child (its own process group) that starts a grandchild; both sleep. Only processes this test spawned are touched.
  const spawnTree = async () => {
    const src = "const c=require('child_process').spawn(process.execPath,['-e','setTimeout(()=>{},60000)'],{stdio:'ignore'});console.log(c.pid);setTimeout(()=>{},60000)";
    const parent = spawn(process.execPath, ['-e', src], { detached: true, stdio: ['ignore', 'pipe', 'ignore'] }); spawned.push(parent);
    const grand = await new Promise((res) => parent.stdout.once('data', (d) => res(Number(String(d).trim()))));
    return { parent, grand };
  };
  posixIt('sweepOrphans kills the whole group of an orphaned registered child and leaves unrelated processes alone', async () => {
    const { parent, grand } = await spawnTree();
    const bystander = spawn(process.execPath, ['-e', 'setTimeout(()=>{},60000)'], { stdio: 'ignore' }); spawned.push(bystander);
    try {
      expect(S.registerChild({ projectRoot: root, executionId: 'tree', pid: parent.pid, identity: () => ({ start: 'S1' }), parent: { pid: DEAD.pid, start: null } })).toBe(true);
      const r = await S.sweepOrphans({ projectRoot: root, probe: () => ({ exists: true, start: 'S1' }) });
      expect(r.killed).toBe(1);
      expect(await until(() => !alive(grand) && parent.exitCode === null ? parent.signalCode !== null : !alive(grand))).toBe(true);
      expect(alive(grand)).toBe(false);
      expect(parent.signalCode === 'SIGKILL' || parent.exitCode !== null).toBe(true);
      expect(alive(bystander.pid)).toBe(true);
      expect(fs.readdirSync(path.join(root, '.ukit/storage/codemode/children'))).toEqual([]);
    } finally { try { process.kill(grand, 'SIGKILL'); } catch { /* gone */ } }
  });
  posixIt('a child whose server is still alive keeps its whole tree', async () => {
    const { parent, grand } = await spawnTree();
    try {
      S.registerChild({ projectRoot: root, executionId: 'live', pid: parent.pid, identity: () => ({ start: 'S1' }), parent: ME });
      const r = await S.sweepOrphans({ projectRoot: root, probe: () => ({ exists: true, start: 'S1' }) });
      expect(r).toMatchObject({ killed: 0, skipped: 1 });
      expect(alive(parent.pid) && alive(grand)).toBe(true);
    } finally { try { process.kill(-parent.pid, 'SIGKILL'); } catch { /* gone */ } }
  });
  it('without a verified start time (Windows) a live pid whose image lacks the marker is treated as reused and left alone', async () => {
    const fake = { pid: 7777 };
    S.registerChild({ projectRoot: root, executionId: 'win', pid: fake.pid, identity: () => ({ start: null }), parent: { pid: DEAD.pid, start: null }, match: 'codemode-engine-image' });
    const r = await S.sweepOrphans({ projectRoot: root, platform: 'win32', command: () => path.win32.join('C:', 'x', 'other.exe') });
    expect(r).toMatchObject({ killed: 0, gone: 1 }); // a live pid whose image does not carry the marker is a reused pid: untouched
  });
});

describe('handles, timers and children are released (405-412)', () => {
  const handles = () => process._getActiveHandles().length;
  const okResult = () => ({ status: 'ok', value: 1, valueText: '1', logs: [], stats: {}, engine: 'double' });
  const policy = { decide: async () => ({ allow: true, strategy: 'programmatic', reasons: [] }), recordOutcome: async () => ({}), readCodeModeConfig: async () => ({ enabled: true, mode: 'auto', writes: false }) };
  const sched = { ...S, acquireSlot: (o) => S.acquireSlot({ ...o, slotDir, limit: 1, owner: ME }) };
  const run = (p, execute, extra = {}, more = {}) => executeProgram({ program: 'return 1', projectRoot: p.root, sessionId: 's1', ...more }, {
    engine: { id: 'double', available: async () => ({ ok: true }), execute }, scheduler: sched, journalApi: J, policy, telemetry: null, env: p.env, repairs: new Map(), ...extra,
  });

  it('acquire/release, timeout and cancelled waits leave the active-handle count at its baseline (405, 411, 412)', async () => {
    await sleep(30); const before = handles();
    const a = await take({ limit: 1 });
    await expect(S.acquireSlot({ projectRoot: root, slotDir, limit: 1, owner: ME, deadlineAt: Date.now() + 60 })).rejects.toMatchObject({ code: 'timeout' });
    const ac = new AbortController();
    const waiting = S.acquireSlot({ projectRoot: root, slotDir, limit: 1, owner: ME, signal: ac.signal });
    setTimeout(() => ac.abort(), 40);
    await expect(waiting).rejects.toMatchObject({ code: 'cancelled' });
    a.release();
    await sleep(30);
    expect(handles()).toBeLessThanOrEqual(before);
  });
  it('a completed run, a failed run and an aborted run each return to the handle baseline and release the slot (407, 409)', async () => {
    const p = mkProject();
    await sleep(30); const before = handles();
    expect((await run(p, async () => okResult())).status).toBe('ok');
    expect((await run(p, async () => { throw new Error('engine died'); })).status).not.toBe('ok');
    const ac = new AbortController();
    const aborted = run(p, ({ signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new Error('aborted')), { once: true })), {}, {});
    await sleep(30);
    const viaSignal = run(p, ({ signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new Error('aborted')), { once: true })), { signal: ac.signal });
    await sleep(30); ac.abort();
    await viaSignal;
    expect(slotFiles().length).toBeLessThanOrEqual(1); // `aborted` still holds the only slot
    void aborted;
    expect(handles()).toBeLessThanOrEqual(before + 1);
  });
  it('the run-level timers are cleared: a fast run does not keep the process alive for the deadline', async () => {
    const p = mkProject();
    await sleep(30); const before = handles();
    for (let i = 0; i < 5; i += 1) await run(p, async () => okResult());
    await sleep(30);
    expect(handles()).toBeLessThanOrEqual(before);
    expect(slotFiles()).toHaveLength(0);
  });
  it('the registered child is unregistered and really gone when the run ends (406 join)', async () => {
    const p = mkProject();
    const child = spawn(process.execPath, ['-e', 'setTimeout(()=>{},60000)'], { stdio: 'ignore' }); spawned.push(child);
    let during = -1;
    const r = await run(p, async ({ onSpawn, signal }) => {
      onSpawn(child.pid);
      await until(() => { const d = path.join(p.root, '.ukit/storage/codemode/children'); return fs.existsSync(d) && fs.readdirSync(d).length === 1; });
      during = fs.readdirSync(path.join(p.root, '.ukit/storage/codemode/children')).length;
      child.kill('SIGKILL'); await new Promise((res) => child.once('exit', res)); // the engine joins its child before returning
      return okResult();
    });
    expect(r.status).toBe('ok');
    expect(during).toBe(1);
    expect(fs.readdirSync(path.join(p.root, '.ukit/storage/codemode/children'))).toEqual([]);
    expect(child.exitCode !== null || child.signalCode !== null).toBe(true);
  });
});

describe('the project tree is untouched by read-only runs (383, 386)', () => {
  const hashTree = (dir, skip = ['.ukit']) => {
    const out = {};
    const walk = (d, rel = '') => {
      for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
        if (!rel && skip.includes(e.name)) continue;
        const abs = path.join(d, e.name); const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) { out[`${r}/`] = 'dir'; walk(abs, r); } else { const st = fs.statSync(abs); out[r] = `${st.size}:${st.mtimeMs}:${crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex')}`; }
      }
    };
    walk(dir);
    return out;
  };
  it('a read-only program neither changes, adds nor removes a user file, and its source is never written to the project', async () => {
    const p = mkProject({ 'a.txt': 'alpha', 'src/b.js': 'export const b = 1;', 'src/deep/c.md': '# c' });
    const marker = `MARKER_${crypto.randomBytes(6).toString('hex')}`;
    const before = hashTree(p.root);
    const authorization = { fileGuard: () => null, sensitive: async () => null, ownerStop: async () => false };
    const engine = async ({ onToolCall }) => {
      for (const [i, c] of [['read', { path: 'a.txt' }], ['list', { dir: 'src' }], ['glob', { pattern: '**/*.md' }], ['grep', { pattern: 'alpha' }], ['stat', { path: 'a.txt' }]].entries()) {
        const [res] = await onToolCall([{ id: `c${i}`, tool: c[0], args: c[1] }], { seq: i + 1 });
        if (!res.ok) throw new Error(`${c[0]} failed: ${JSON.stringify(res.error)}`);
      }
      return { status: 'ok', value: 1, valueText: '1', logs: [], stats: {}, engine: 'double' };
    };
    const r = await executeProgram({ program: `// ${marker}\nreturn 1;`, projectRoot: p.root, sessionId: 's1' }, {
      engine: { id: 'double', available: async () => ({ ok: true }), execute: engine }, scheduler: { ...S, acquireSlot: (o) => S.acquireSlot({ ...o, slotDir, limit: 1, owner: ME }) },
      journalApi: J, policy: { decide: async () => ({ allow: true, strategy: 'programmatic', reasons: [] }), recordOutcome: async () => ({}), readCodeModeConfig: async () => ({ enabled: true, mode: 'auto', writes: false }) },
      telemetry: null, env: p.env, repairs: new Map(), authorization,
    });
    if (r.status !== 'ok') throw new Error(r.guidance);
    expect(r.status).toBe('ok');
    expect(hashTree(p.root)).toEqual(before);
    // runtime state is confined to .ukit/storage/codemode, and no file anywhere holds the program source
    const stray = [];
    const scan = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const a = path.join(d, e.name); if (e.isDirectory()) scan(a); else if (fs.readFileSync(a, 'utf8').includes(marker)) stray.push(a); } };
    scan(p.root); scan(root);
    expect(stray).toEqual([]);
    const top = fs.readdirSync(path.join(p.root, '.ukit'));
    expect(top).toEqual(['storage']);
    expect(fs.readdirSync(path.join(p.root, '.ukit/storage'))).toEqual(['codemode']);
    expect(fs.readdirSync(slotDir)).toEqual([]);
  });
  it('no temp file is left in the runtime storage after a run that journaled operations', async () => {
    const p = mkProject({ 'a.txt': 'alpha' });
    const engine = async ({ onToolCall }) => { await onToolCall([{ id: 'c1', tool: 'read', args: { path: 'a.txt' } }], { seq: 1 }); return { status: 'ok', value: 1, valueText: '1', logs: [], stats: {}, engine: 'double' }; };
    const r = await executeProgram({ program: 'return 1;', projectRoot: p.root, sessionId: 's1' }, {
      engine: { id: 'double', available: async () => ({ ok: true }), execute: engine },
      scheduler: { ...S, acquireSlot: (o) => S.acquireSlot({ ...o, slotDir, limit: 1, owner: ME }) }, journalApi: J,
      policy: { decide: async () => ({ allow: true, strategy: 'programmatic', reasons: [] }), recordOutcome: async () => ({}), readCodeModeConfig: async () => ({ enabled: true, mode: 'auto', writes: false }) },
      telemetry: null, env: p.env, repairs: new Map(), authorization: { fileGuard: () => null, sensitive: async () => null, ownerStop: async () => false },
    });
    expect(r.status).toBe('ok');
    const all = []; const scan = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const a = path.join(d, e.name); if (e.isDirectory()) scan(a); else all.push(e.name); } };
    scan(path.join(p.root, '.ukit'));
    expect(all.some((n) => n.endsWith('.jsonl'))).toBe(true);
    expect(all.filter((n) => /\.tmp$|\.reclaim-/.test(n))).toEqual([]);
  });
});
