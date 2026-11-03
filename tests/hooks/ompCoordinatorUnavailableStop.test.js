// Regression: when template_project/.claude/ukit/runtime/stop-coordinator.mjs cannot be
// loaded (partial install, corrupt update), the OMP bridge previously
//  (a) ignored an explicit owner STOP (the early release required the coordinator), and
//  (b) hard-blocked EVERY stop over an active handoff cursor with no finite exit
//      ("UKit handoff ownership UNKNOWN: stop coordinator unavailable"), while the two
//      other UNKNOWN lanes already had the block-once / identical-repeat-releases lifecycle.
// The coordinator-down lane must obey the same contracts: STOP releases, UNKNOWN is finite.
// Logical-stop identity is TURN EVIDENCE (omp has no stop-event id): a stop with no
// before_agent_start since the block is the SAME logical stop (duplicate — block retained);
// a stop after a continuation turn ran is a genuinely later stop (finite exit).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

// Simulate the real production failure: the module itself fails to load. The bridge's
// lazy loader must degrade to coordinator === null (advisory warn), never wedge the host.
vi.mock('../../template_project/.claude/ukit/runtime/stop-coordinator.mjs', () => {
  throw new Error('simulated stop-coordinator module load failure');
});

const HOOK = path.resolve('template_project/.claude/hooks/skill-router.sh');
const CATALOG = path.resolve('template_project/.claude/ukit/index/route-catalog.mjs');
const RUNTIME = path.resolve('template_project/.claude/ukit/runtime');
const CODING = 'Fix the bug in src/auth/login.js where the OMP config merge crashes, then add regression tests and verify';
const CODING_NEXT = 'Add a retry option to src/net/client.js and add a unit test, then verify';
const OWNER_STOP = 'DỪNG THỰC THI PHIÊN NÀY.\n\nĐây là yêu cầu pause/stop của owner, không phải yêu cầu tiếp tục Handoff,\nsửa code, bổ sung evidence hoặc cập nhật tài liệu.\n\nChỉ trả lời một lần:\n- Đã dừng hay chưa.';

let root;
const route = (input) => spawnSync(HOOK, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(input), encoding: 'utf8' });

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-coord-down-'));
  fs.mkdirSync(path.join(root, '.claude/skills/debugging-toolkit'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude/skills/debugging-toolkit/SKILL.md'), '# d\n');
  fs.cpSync(RUNTIME, path.join(root, '.claude/ukit/runtime'), { recursive: true });
  fs.mkdirSync(path.join(root, '.claude/ukit/index'), { recursive: true });
  fs.copyFileSync(CATALOG, path.join(root, '.claude/ukit/index/route-catalog.mjs'));
  fs.copyFileSync(path.join(path.dirname(CATALOG), 'publication-intent.mjs'), path.join(root, '.claude/ukit/index/publication-intent.mjs'));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const bridge = () => import('../../template_project/.omp/hooks/pre/ukit-bridge.js');
const fakePi = () => { const sent = []; return { sent, pi: { exec: async () => ({ code: 0, stdout: '', stderr: '' }), sendMessage: (m, o) => sent.push({ m, o }), logger: { warn() {}, info() {} } } }; };
const ctx = (id) => ({ cwd: root, sessionManager: { getSessionId: () => id, getSessionFile: () => path.join(root, `${id}.jsonl`) } });
const stop = async (id) => {
  const { runSessionStop } = await bridge();
  const f = fakePi();
  return { out: await runSessionStop(f.pi, { type: 'session_stop', session_id: id }, { projectRoot: root, context: ctx(id) }), f };
};
// A continuation turn exactly as production delivers it: the host re-injects the gate's
// block reason as the next prompt and before_agent_start observes it. The bridge marks
// it as its own continuation (system origin), so the router retains the task identity.
const turn = async (id, prompt) => {
  const { runBeforeAgentStart } = await bridge();
  const f = fakePi();
  await runBeforeAgentStart(f.pi, { prompt }, { projectRoot: root, context: ctx(id) });
};
const blockThenRelease = async (id) => {
  const first = (await stop(id)).out;
  expect(first).toMatchObject({ decision: 'block' });
  await turn(id, first.reason); // the blocked stop's continuation turn runs
  const second = (await stop(id)).out;
  expect(second === undefined || second.decision !== 'block').toBe(true);
  return second;
};
const writeCursor = () => {
  fs.mkdirSync(path.join(root, 'docs/AI_HANDOFF'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs/AI_HANDOFF/RUN.md'), [
    `RunId: handoff-${'1'.repeat(64)}`, 'Command: handoff-fullstack', 'Goal: g', 'Base: main',
    'Phase: build', 'Cursor: c', 'Next: TASK-082 do the work', '',
  ].join('\n'));
};
const cursorBytes = () => fs.readFileSync(path.join(root, 'docs/AI_HANDOFF/RUN.md'), 'utf8');
const markerDirAbs = () => path.join(root, '.ukit/storage/cache/omp-bridge-unknown-markers');
const cursorHash = () => crypto.createHash('sha256').update(cursorBytes()).digest('hex');
const DEFAULT_TASK = 'handoff-' + '1'.repeat(64);
const keyHashOf = (sessionId, taskIdentity = DEFAULT_TASK) => crypto.createHash('sha256').update(sessionId + '\u0000' + taskIdentity).digest('hex');
const markerFind = (sessionId, kind, taskIdentity = DEFAULT_TASK) => {
  const dir = markerDirAbs();
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return undefined;
  const prefix = keyHashOf(sessionId, taskIdentity) + '.';
  return fs.readdirSync(dir).find((n) => n.startsWith(prefix) && n.endsWith('.' + kind));
};
const markerRead = (sessionId, kind = 'block', taskIdentity = DEFAULT_TASK) => JSON.parse(fs.readFileSync(path.join(markerDirAbs(), markerFind(sessionId, kind, taskIdentity)), 'utf8'));
// Storage failure for marker writes: the marker directory is moved aside and replaced by a
// regular file, so every create fails. Existing markers are kept and restored afterwards.
const breakMarkerDir = () => { fs.renameSync(markerDirAbs(), markerDirAbs() + '.aside'); fs.writeFileSync(markerDirAbs(), 'not a directory'); };
const restoreMarkerDir = () => { fs.rmSync(markerDirAbs(), { force: true }); fs.renameSync(markerDirAbs() + '.aside', markerDirAbs()); };
const shardDir = () => markerDirAbs();

describe('OMP bridge with an unloadable stop-coordinator module', () => {
  it('an explicit owner STOP still releases (no block, no continuation), cursor untouched', async () => {
    route({ session_id: 'S1', prompt: CODING });
    route({ session_id: 'S1', prompt: OWNER_STOP });
    writeCursor();
    const before = cursorBytes();
    const { out } = await stop('S1');
    expect(out).toBeUndefined();
    expect(cursorBytes()).toBe(before);
  });

  it('ownership UNKNOWN stays finite: first stop blocks once, the continuation turn runs, an identical stop releases', async () => {
    route({ session_id: 'S9', prompt: CODING });
    writeCursor();
    const before = cursorBytes();
    await blockThenRelease('S9');
    expect(cursorBytes()).toBe(before);
  });

  it('a duplicate callback of the SAME stop (no turn ran) retains the block and never consumes the finite exit', async () => {
    route({ session_id: 'S9', prompt: CODING });
    writeCursor();
    const first = (await stop('S9')).out;
    expect(first).toMatchObject({ decision: 'block' });
    // No before_agent_start in between: same logical stop → block retained.
    expect((await stop('S9')).out).toMatchObject({ decision: 'block' });
    // The finite exit is still unconsumed: a genuinely later stop (turn ran) releases.
    await turn('S9', first.reason);
    expect((await stop('S9')).out).toBeUndefined();
  });

  it('a DIFFERENT unknown signature (cursor changed) blocks again — new evidence resets the finite exit', async () => {
    route({ session_id: 'S9', prompt: CODING });
    writeCursor();
    await blockThenRelease('S9');
    fs.appendFileSync(path.join(root, 'docs/AI_HANDOFF/RUN.md'), 'Next: TASK-083 more work\n');
    expect((await stop('S9')).out).toMatchObject({ decision: 'block' });
  });

  it('in-process turn evidence is bounded: 300 sessions never grow the turn or mark maps past 256', async () => {
    const mod = await bridge();
    for (let i = 0; i < 300; i += 1) {
      await mod.runBeforeAgentStart(fakePi().pi, { prompt: 'continue' }, { projectRoot: root, context: ctx(`B${i}`) });
    }
    const sizes = mod.unknownOwnershipStateSizesForTest();
    expect(sizes.turns).toBeLessThanOrEqual(256);
    expect(sizes.turns).toBeGreaterThan(0);
  }, 120000);

  it('same-process duplicate after 300 OTHER sessions evicted the counter still retains the block; a real turn then releases', async () => {
    const mod = await bridge();
    route({ session_id: 'S9', prompt: CODING });
    writeCursor();
    await turn('S9', 'start'); // S9 has a recorded turn counter before its block
    const first = (await stop('S9')).out;
    expect(first).toMatchObject({ decision: 'block' });
    for (let i = 0; i < 300; i += 1) {
      await mod.runBeforeAgentStart(fakePi().pi, { prompt: 'continue' }, { projectRoot: root, context: ctx(`O${i}`) });
    }
    expect(mod.unknownOwnershipStateSizesForTest().turns).toBeLessThanOrEqual(256);
    // S9's counter was evicted: a missing counter is unknown evidence, not a new turn.
    expect((await stop('S9')).out).toMatchObject({ decision: 'block' });
    // A genuine turn re-inserts the counter above the block-time value → the next stop releases.
    await turn('S9', first.reason);
    expect((await stop('S9')).out).toBeUndefined();
  }, 120000);

  it('same-process own record survives eviction of its turn counter by 300 OTHER roots: duplicate retains, a real turn releases', async () => {
    const mod = await bridge();
    const hooks = mod.unknownOwnershipTestHooks();
    writeCursor();
    const reason = 'stop coordinator unavailable';
    expect(await hooks.repeat(root, 'S9', reason, `handoff-${'1'.repeat(64)}`)).toBe('first');
    // 300 other ROOTS run turns: this root's counter is evicted from bounded state.
    for (let i = 0; i < 300; i += 1) hooks.bumpTurn(path.join(root, `other-${i}`), 'S9');
    expect(mod.unknownOwnershipStateSizesForTest().turns).toBeLessThanOrEqual(256);
    // Own shard (process-tagged) with a missing counter → unknown evidence → retain the block.
    expect(await hooks.repeat(root, 'S9', reason, `handoff-${'1'.repeat(64)}`)).toBe('duplicate');
    // A genuine turn in THIS root re-inserts the counter above the recorded value → release.
    hooks.bumpTurn(root, 'S9');
    expect(await hooks.repeat(root, 'S9', reason, `handoff-${'1'.repeat(64)}`)).toBe('repeat');
  }, 120000);

  it('a same-process release is persisted: after its memory record is evicted by 300 other roots, the released stop stays released', async () => {
    const mod = await bridge();
    const hooks = mod.unknownOwnershipTestHooks();
    writeCursor();
    const reason = 'stop coordinator unavailable';
    const taskId = `handoff-${'1'.repeat(64)}`;
    expect(await hooks.repeat(root, 'S9', reason, taskId)).toBe('first');
    hooks.bumpTurn(root, 'S9'); // a genuine later turn → the next identical stop is a release
    expect(await hooks.repeat(root, 'S9', reason, taskId)).toBe('repeat');
    // 300 other roots push S9's memory record AND its turn counter out of bounded state.
    for (let i = 0; i < 300; i += 1) {
      const other = path.join(root, `evict-${i}`);
      await hooks.repeat(other, 'O', reason, taskId);
      hooks.bumpTurn(other, 'O');
    }
    // Without the persisted release, the stale r:0 shard plus the evicted counter would
    // resurrect a block. The release must survive: still 'repeat', never 'duplicate'.
    expect(await hooks.repeat(root, 'S9', reason, taskId)).toBe('repeat');
  }, 120000);

  it('a FAILED release persistence is retried and never re-blocks after memory/counter eviction', async () => {
    const mod = await bridge();
    const hooks = mod.unknownOwnershipTestHooks();
    writeCursor();
    const reason = 'stop coordinator unavailable';
    const taskId = DEFAULT_TASK;
    expect(await hooks.repeat(root, 'S9', reason, taskId)).toBe('first');
    hooks.bumpTurn(root, 'S9');
    // The release CREATE fails (storage failure, not a lock): the release is still proven and returned.
    breakMarkerDir();
    try {
      expect(await hooks.repeat(root, 'S9', reason, taskId)).toBe('repeat');
    } finally { restoreMarkerDir(); }
    expect(markerFind('S9', 'release', taskId)).toBeUndefined();
    // Memory and counter eviction: 300 OTHER roots push S9's memory record and turn counter out.
    for (let i = 0; i < 300; i += 1) {
      const other = path.join(root, `fail-${i}`);
      await hooks.repeat(other, 'O', reason, taskId);
      hooks.bumpTurn(other, 'O');
    }
    // The block marker alone (no counter) would read as 'duplicate'. The retained pending release
    // is retried now that storage is back → 'repeat', and the sticky release marker is persisted.
    expect(await hooks.repeat(root, 'S9', reason, taskId)).toBe('repeat');
    expect(markerFind('S9', 'release', taskId)).toBeDefined();
  }, 180000);

  it('a retry that fails AGAIN keeps the release pending: the block marker still cannot re-block it', async () => {
    const mod = await bridge();
    const hooks = mod.unknownOwnershipTestHooks();
    writeCursor();
    const reason = 'stop coordinator unavailable';
    const taskId = DEFAULT_TASK;
    expect(await hooks.repeat(root, 'S9', reason, taskId)).toBe('first');
    hooks.bumpTurn(root, 'S9');
    breakMarkerDir();
    try {
      expect(await hooks.repeat(root, 'S9', reason, taskId)).toBe('repeat'); // persist fails
      // The retry inside the next verdict ALSO fails: still a release.
      expect(await hooks.repeat(root, 'S9', reason, taskId)).toBe('repeat');
    } finally { restoreMarkerDir(); }
    expect(markerFind('S9', 'release', taskId)).toBeUndefined();
    expect(await hooks.repeat(root, 'S9', reason, taskId)).toBe('repeat');
    expect(markerFind('S9', 'release', taskId)).toBeDefined();
  }, 120000);

  it('module recreation (same process) reuses the durable record: identical stop still releases', async () => {
    route({ session_id: 'S9', prompt: CODING });
    writeCursor();
    const before = cursorBytes();
    await blockThenRelease('S9');
    // Honest scope: vi.resetModules recreates only the MODULE, not the process.
    // The REAL process-recreation proof (two separate node children) lives in
    // tests/hooks/ompCoordinatorDownProcess.test.js. After recreation there is no
    // process-local record and no turn evidence — the durable shard (r:1, sticky)
    // still releases the identical stop.
    vi.resetModules();
    const { runSessionStop } = await bridge();
    const f = fakePi();
    const after = await runSessionStop(f.pi, { type: 'session_stop', session_id: 'S9' }, { projectRoot: root, context: ctx('S9') });
    expect(after === undefined || after.decision !== 'block').toBe(true);
    expect(cursorBytes()).toBe(before);
  });

  it('task isolation: a different RunId in the same session gets its OWN bound (blocks once again)', async () => {
    writeCursor();
    const first = (await stop('S9')).out;
    expect(first).toMatchObject({ decision: 'block' });
    // Never-routed session: the continuation turn keeps RunId the binding identity
    // (the router does not mint a new task for the gate's own continuation), so the
    // identical stop after the turn releases in a single cycle.
    await turn('S9', first.reason);
    expect((await stop('S9')).out).toBeUndefined();
    // A new handoff task (new RunId, route state removed so RunId is the binding
    // identity) in the SAME session is a different task: its first stop blocks once —
    // the old task's finite-exit release must not leak.
    fs.rmSync(path.join(root, '.claude/ukit/skill-router-state.json'), { force: true });
    fs.writeFileSync(path.join(root, 'docs/AI_HANDOFF/RUN.md'), cursorBytes().replace(/^RunId: .*/m, 'RunId: handoff-' + '2'.repeat(64)));
    expect((await stop('S9')).out).toMatchObject({ decision: 'block' });
  });

  it('a corrupt block marker is treated as foreign: one release, and the sticky release is recorded', async () => {
    writeCursor();
    // A published marker is whole, so a damaged body is external corruption. It is FOREIGN:
    // release once (anti-wedge) and never a turn proof. The release marker is recorded.
    fs.mkdirSync(markerDirAbs(), { recursive: true });
    const sigHash = crypto.createHash('sha256').update('stop coordinator unavailable\u0000' + cursorHash()).digest('hex');
    fs.writeFileSync(path.join(markerDirAbs(), keyHashOf('S9') + '.' + sigHash + '.block'), '{not json');
    expect((await stop('S9')).out).toBeUndefined();
    expect(markerFind('S9', 'release')).toBeDefined();
  });

  it('route-state taskInstanceId outruns the cursor RunId: a new routed task in the same session blocks once again', async () => {
    route({ session_id: 'S9', prompt: CODING });
    writeCursor();
    await blockThenRelease('S9');
    // New owner task in the SAME session, cursor bytes unchanged: the route state's
    // new taskInstanceId is the binding identity → its own one-block bound.
    route({ session_id: 'S9', prompt: CODING_NEXT });
    expect((await stop('S9')).out).toMatchObject({ decision: 'block' });
  });

  it('a never-routed session has the same single-cycle finite exit: RunId stays the binding identity across the turn', async () => {
    // With no route state the block binds the cursor RunId; the continuation turn
    // (the gate's own continuation, system origin) does not mint a new task identity,
    // so the identical stop after the turn releases under the same bound. Finite.
    writeCursor();
    const first = (await stop('S9')).out;
    expect(first).toMatchObject({ decision: 'block' });
    await turn('S9', first.reason);
    expect((await stop('S9')).out).toBeUndefined();
  });

  it('concurrent same-process duplicates (no turn between) BOTH retain the block; neither consumes the exit', async () => {
    route({ session_id: 'S9', prompt: CODING });
    writeCursor();
    const [a, b] = await Promise.all([stop('S9'), stop('S9')]);
    expect(a.out).toMatchObject({ decision: 'block' });
    expect(b.out).toMatchObject({ decision: 'block' });
    await turn('S9', a.out.reason);
    expect((await stop('S9')).out).toBeUndefined();
  });

  it('marker cap: at capacity NO existing marker is removed and a new UNKNOWN stop is FAIL-OPEN released (no block, no durable record)', async () => {
    writeCursor();
    fs.mkdirSync(markerDirAbs(), { recursive: true });
    const before = [];
    for (let i = 0; i < 512; i += 1) {
      const name = `${String(i).padStart(64, '0')}.${'a'.repeat(64)}.block`;
      fs.writeFileSync(path.join(markerDirAbs(), name), JSON.stringify({ v: 2, p: 'old', k: 0 }));
      before.push(name);
    }
    const cursor = cursorBytes();
    // Saturation never blocks forever: the new key is released without a completion claim.
    const saturated = await stop('S9');
    expect(saturated.out).toBeUndefined();
    expect(JSON.stringify(saturated.f.sent)).toMatch(/store is saturated/);
    expect(JSON.stringify(saturated.f.sent)).toMatch(/capacity does not recover automatically/);
    // Retention is a HARD cap with no pathname delete of a final marker, and no new durable record.
    const after = fs.readdirSync(markerDirAbs()).filter((n) => /\.(block|release)$/.test(n));
    expect(after.sort()).toEqual(before.sort());
    expect(markerFind('S9', 'block')).toBeUndefined();
    expect(cursorBytes()).toBe(cursor);
  });

  it('storage failure is FAIL-OPEN: an UNKNOWN stop that cannot be recorded is released, never blocked forever; cursor untouched', async () => {
    writeCursor();
    fs.mkdirSync(path.dirname(markerDirAbs()), { recursive: true });
    fs.writeFileSync(markerDirAbs(), 'not a directory'); // every marker mkdir/create fails
    const cursor = cursorBytes();
    const failed = await stop('S10');
    expect(failed.out).toBeUndefined();
    expect(JSON.stringify(failed.f.sent)).toMatch(/store is unavailable/);
    expect(JSON.stringify(failed.f.sent)).not.toMatch(/store is saturated/);
    // A degraded release cannot prove the absence of new evidence: the notice must express uncertainty.
    expect(JSON.stringify(failed.f.sent)).not.toMatch(/no new evidence or authority exists/);
    expect(JSON.stringify(failed.f.sent)).toMatch(/could not be verified/);
    expect(cursorBytes()).toBe(cursor);
  });

  it('an oversized (>8 MiB) handoff cursor is a DEGRADED release, never an endless block; cursor untouched', async () => {
    writeCursor();
    const cursorAbs = path.join(root, 'docs/AI_HANDOFF/RUN.md');
    fs.truncateSync(cursorAbs, 8 * 1024 * 1024 + 1);
    const size = fs.statSync(cursorAbs).size;
    const first = await stop('S12');
    expect(first.out).toBeUndefined();
    expect(JSON.stringify(first.f.sent)).toMatch(/cursor exceeds the fingerprint bound/);
    // The identical stop repeated is released again: no block loop, no completion claim.
    expect((await stop('S12')).out).toBeUndefined();
    expect(fs.statSync(cursorAbs).size).toBe(size);
  });

  it('an UNREADABLE (non-ENOENT) cursor is an explicit degraded release, never collapsed to no-cursor or labelled repeat', async () => {
    const mod = await bridge();
    const hooks = mod.unknownOwnershipTestHooks();
    const reason = 'stop coordinator unavailable';
    writeCursor();
    expect(await hooks.repeat(root, 'U1', reason, `handoff-${'1'.repeat(64)}`)).toBe('first');
    // Evidence changes to an unreadable cursor (EISDIR, not ENOENT): it must not be read as "no cursor".
    const cursorAbs = path.join(root, 'docs/AI_HANDOFF/RUN.md');
    fs.rmSync(cursorAbs);
    fs.mkdirSync(cursorAbs);
    const verdict = await hooks.repeat(root, 'U1', reason, `handoff-${'1'.repeat(64)}`);
    expect(verdict).toBe('degraded:unreadable');
    // A genuinely absent cursor (ENOENT) keeps its own bound and is not degraded.
    fs.rmSync(cursorAbs, { recursive: true, force: true });
    expect(await hooks.repeat(root, 'U2', reason, `handoff-${'2'.repeat(64)}`)).toBe('first');
    expect(await hooks.repeat(root, 'U2', reason, `handoff-${'2'.repeat(64)}`)).toBe('duplicate');
  });

  it('persistent saturation with MANY distinct signatures: every new session is a degraded release, no marker is removed, in-process record stays bounded', async () => {
    const mod = await bridge();
    writeCursor();
    fs.mkdirSync(markerDirAbs(), { recursive: true });
    for (let i = 0; i < 512; i += 1) {
      fs.writeFileSync(path.join(markerDirAbs(), `${String(i).padStart(64, '0')}.${'b'.repeat(64)}.block`), JSON.stringify({ v: 2, p: 'old', k: 0 }));
    }
    const before = fs.readdirSync(markerDirAbs()).sort();
    for (let i = 0; i < 40; i += 1) {
      const s = await stop(`D${i}`);
      expect(s.out).toBeUndefined();
      expect(JSON.stringify(s.f.sent)).toMatch(/store is saturated/);
    }
    expect(fs.readdirSync(markerDirAbs()).sort()).toEqual(before);
    expect(mod.unknownOwnershipStateSizesForTest().reported).toBeLessThanOrEqual(256);
  }, 120000);

  it('turn evidence is scoped per project root: a turn in another root does not release this root', async () => {
    route({ session_id: 'S9', prompt: CODING });
    writeCursor();
    const first = (await stop('S9')).out;
    expect(first).toMatchObject({ decision: 'block' });
    const other = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-coord-down-other-'));
    try {
      const { runBeforeAgentStart } = await bridge();
      const f = fakePi();
      await runBeforeAgentStart(f.pi, { prompt: first.reason }, { projectRoot: other, context: ctx('S9') });
    } finally { fs.rmSync(other, { recursive: true, force: true }); }
    expect((await stop('S9')).out).toMatchObject({ decision: 'block' });
  });
});
