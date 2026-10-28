import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { proposeCodeFixTasks } from '../../src/learning/codeProposals.js';
import { engageFreeze, FREEZE_REL } from '../../scripts/release/freeze.mjs';

const MODULE_URL = new URL('../../src/learning/codeProposals.js', import.meta.url).href;
const FREEZE_URL = new URL('../../scripts/release/freeze.mjs', import.meta.url).href;

let root;
const TASKS = path.join('docs', 'AI_HANDOFF', 'tasks');
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-freeze-'));
  const file = path.join(root, '.ukit', 'storage', 'cache', 'failure-patterns.json');
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify({ generatedAt: 'x', patterns: [{
    signature: 'node <arg>', count: 5, sessions: 3,
    commands: ['node scripts/x.mjs timed out after 2000ms'], files: ['scripts/x.mjs'] }] }));
});
afterEach(() => fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
const autoFiles = async () => (await fs.readdir(path.join(root, TASKS)).catch(() => [])).filter((n) => n.startsWith('AUTO-'));
const readQueue = async (targetRoot = root) => {
  try {
    const record = JSON.parse(await fs.readFile(path.join(targetRoot, '.ukit/storage/cache/deferred-auto-tasks.json'), 'utf8'));
    return record.deferred;
  } catch {
    return null; // drained or absent
  }
};
const writeRunner = async (targetRoot) => {
  const runner = path.join(targetRoot, 'runner.mjs');
  await fs.writeFile(runner, [
    "import fs from 'node:fs/promises';",
    `import { proposeCodeFixTasks } from ${JSON.stringify(MODULE_URL)};`,
    `import { engageFreeze } from ${JSON.stringify(FREEZE_URL)};`,
    "const [,, rootArg, out, mode] = process.argv;",
    "const thaw = mode === 'frozen' ? engageFreeze(rootArg, { candidate: 'runner' }) : null;",
    "const res = await proposeCodeFixTasks(rootArg, { dryRun: false, now: Date.now() });",
    "if (thaw) thaw();",
    "await fs.writeFile(out, JSON.stringify({ created: res.created, deferred: res.deferred ?? 0, error: res.error ?? null }));",
  ].join('\n'));
  return runner;
};
const runChild = async (runner, targetRoot, mode) => {
  const out = path.join(targetRoot, `out-${mode}-${Math.random().toString(16).slice(2)}.json`);
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [runner, targetRoot, out, mode], { stdio: 'ignore' });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`child exit ${code}`))));
  });
  return JSON.parse(await fs.readFile(out, 'utf8'));
};

describe('self-improve AUTO tasks vs release freeze', () => {
  it('defers (records, never drops) while a live release freeze is engaged, then writes after thaw', async () => {
    const thaw = engageFreeze(root, { candidate: 'abc' });
    const frozen = await proposeCodeFixTasks(root, { dryRun: false });
    expect(await autoFiles()).toEqual([]);
    expect(frozen.created).toBe(0);
    expect(frozen.deferred).toBe(1);
    expect(frozen.results[0]).toMatchObject({ status: 'skipped', reason: 'release-frozen', written: false });
    const record = JSON.parse(await fs.readFile(path.join(root, '.ukit/storage/cache/deferred-auto-tasks.json'), 'utf8'));
    expect(record.deferred[0].signature).toBe('node <arg>');

    thaw();
    const thawed = await proposeCodeFixTasks(root, { dryRun: false });
    expect(thawed.created).toBe(1);
    expect(await autoFiles()).toEqual(['AUTO-001.md']);
  });

  it('merges deferred entries across passes — never overwrites the persistent queue', async () => {
    const thaw = engageFreeze(root, { candidate: 'abc' });
    const first = await proposeCodeFixTasks(root, { dryRun: false, now: 1000 });
    expect(first.deferred).toBe(1);

    // A different pattern arrives; a second frozen pass must preserve entry #1.
    await fs.writeFile(path.join(root, '.ukit', 'storage', 'cache', 'failure-patterns.json'), JSON.stringify({
      generatedAt: 'y',
      patterns: [{
        signature: 'yarn <pkg>', count: 4, sessions: 2,
        commands: ['yarn test timed out after 3000ms'], files: ['src/queue/worker.js'] }],
    }));
    const second = await proposeCodeFixTasks(root, { dryRun: false, now: 2000 });
    expect(second.deferred).toBe(1);

    const record = JSON.parse(await fs.readFile(path.join(root, '.ukit/storage/cache/deferred-auto-tasks.json'), 'utf8'));
    expect(record.deferred.map((e) => e.signature).sort()).toEqual(['node <arg>', 'yarn <pkg>']);
    thaw();
  });

  it('re-deferral is idempotent and preserves the original provenance', async () => {
    const thaw = engageFreeze(root, { candidate: 'abc' });
    const file = path.join(root, '.ukit/storage/cache/deferred-auto-tasks.json');
    await proposeCodeFixTasks(root, { dryRun: false, now: 1000 });
    const first = JSON.parse(await fs.readFile(file, 'utf8'));
    await proposeCodeFixTasks(root, { dryRun: false, now: 2000 });
    const second = JSON.parse(await fs.readFile(file, 'utf8'));
    expect(second.deferred).toHaveLength(1);
    expect(second.deferred[0].deferredAt).toBe(first.deferred[0].deferredAt);
    expect(second.deferred[0].frozenBy).toBe(first.deferred[0].frozenBy);
    thaw();
  });

  it('drains the queue after thaw and never creates duplicate AUTO tasks', async () => {
    const thaw = engageFreeze(root, { candidate: 'abc' });
    await proposeCodeFixTasks(root, { dryRun: false, now: 1000 });
    await proposeCodeFixTasks(root, { dryRun: false, now: 2000 });
    thaw();
    const queueFile = path.join(root, '.ukit/storage/cache/deferred-auto-tasks.json');
    const recovered = await proposeCodeFixTasks(root, { dryRun: false, now: 3000 });
    expect(recovered.created).toBe(1);
    expect(await autoFiles()).toEqual(['AUTO-001.md']);
    await expect(fs.access(queueFile)).rejects.toThrow();
    const replay = await proposeCodeFixTasks(root, { dryRun: false, now: 4000 });
    expect(replay.created).toBe(0);
    expect(await autoFiles()).toEqual(['AUTO-001.md']);
  });

  it('replays a queued deferral from its snapshot after the original pattern disappears — exactly once', async () => {
    const thaw = engageFreeze(root, { candidate: 'abc' });
    await proposeCodeFixTasks(root, { dryRun: false, now: 1000 });
    // The original pattern disappears entirely from the mining artifact.
    await fs.writeFile(path.join(root, '.ukit', 'storage', 'cache', 'failure-patterns.json'),
      JSON.stringify({ generatedAt: 'z', patterns: [] }));
    thaw();
    const recovered = await proposeCodeFixTasks(root, { dryRun: false, now: 3000 });
    expect(recovered.created).toBe(1);
    expect(await autoFiles()).toEqual(['AUTO-001.md']);
    const body = await fs.readFile(path.join(root, TASKS, 'AUTO-001.md'), 'utf8');
    expect(body).toContain('node <arg>');
    expect(body).toContain('"count": 5');
    expect(body).toContain('"sessions": 3');
    const replay = await proposeCodeFixTasks(root, { dryRun: false, now: 4000 });
    expect(replay.created).toBe(0);
    expect(await autoFiles()).toEqual(['AUTO-001.md']);
    await expect(fs.access(path.join(root, '.ukit/storage/cache/deferred-auto-tasks.json'))).rejects.toThrow();
  });

  it('preserves a corrupt deferred queue instead of overwriting it and surfaces the error', async () => {
    const queueFile = path.join(root, '.ukit/storage/cache/deferred-auto-tasks.json');
    await fs.writeFile(queueFile, '{ not json at all');
    const live = await proposeCodeFixTasks(root, { dryRun: false, now: 1000 });
    expect(live.created).toBe(1);
    expect(live.error).toMatch(/corrupt/i);
    await expect(fs.readFile(queueFile, 'utf8')).resolves.toBe('{ not json at all');

    const thaw = engageFreeze(root, { candidate: 'abc' });
    // A fresh live pattern for the frozen segment (the first one is already on disk).
    await fs.writeFile(path.join(root, '.ukit', 'storage', 'cache', 'failure-patterns.json'), JSON.stringify({
      generatedAt: 'y',
      patterns: [{
        signature: 'yarn <pkg>', count: 4, sessions: 2,
        commands: ['yarn test timed out after 3000ms'], files: ['src/queue/worker.js'] }],
    }));
    const frozen = await proposeCodeFixTasks(root, { dryRun: false, now: 2000 });
    expect(frozen.deferred).toBeUndefined();
    expect(frozen.results[0].reason).toBe('release-frozen');
    expect(frozen.error).toMatch(/corrupt/i);
    await expect(autoFiles()).resolves.toEqual(['AUTO-001.md']);
    // No persisted deferral may be claimed when the corrupt queue was preserved.
    await expect(fs.readFile(queueFile, 'utf8')).resolves.toBe('{ not json at all');
    thaw();

    await fs.writeFile(queueFile, '{"deferred": 42}');
    const shape = await proposeCodeFixTasks(root, { dryRun: false, now: 3000 });
    expect(shape.error).toMatch(/corrupt/i);
    await expect(fs.readFile(queueFile, 'utf8')).resolves.toBe('{"deferred": 42}');
  });

  it('preserves malformed queue entries and legacy entries without a snapshot in place', async () => {
    const queueFile = path.join(root, '.ukit/storage/cache/deferred-auto-tasks.json');
    const legacyEntry = {
      signature: 'legacy <sig>', fixClass: 'timeout-hang', targets: ['scripts/old.mjs'],
      deferredAt: 'tLegacy', frozenBy: 7,
    };
    await fs.writeFile(queueFile, JSON.stringify({ deferred: [
      {
        signature: 'node <arg>', fixClass: 'timeout-hang', targets: ['scripts/x.mjs'],
        deferredAt: 't0', frozenBy: 4242,
        pattern: {
          signature: 'node <arg>', count: 5, sessions: 3,
          commands: ['node scripts/x.mjs timed out after 2000ms'], files: ['scripts/x.mjs'],
        },
      },
      legacyEntry,
      'garbage-string', 42, { noSignature: true },
    ] }));
    await proposeCodeFixTasks(root, { dryRun: false, now: 3000 });
    const record = JSON.parse(await fs.readFile(queueFile, 'utf8'));
    // Malformed content survives round-trips untouched, never filtered.
    expect(record.deferred).toContain('garbage-string');
    expect(record.deferred).toContain(42);
    expect(record.deferred).toContainEqual({ noSignature: true });
    // Legacy entry (no pattern snapshot) is preserved verbatim — it only
    // drains once its task actually exists on disk, never silently.
    expect(record.deferred).toContainEqual(legacyEntry);
    // The snapshot-bearing entry was replayed, written, and drained.
    expect(record.deferred.some((e) => e?.signature === 'node <arg>')).toBe(false);
    expect(await autoFiles()).toEqual(['AUTO-001.md']);
  });

  it('preexisting duplicate queue entries: first provenance wins, emitted once', async () => {
    const queueFile = path.join(root, '.ukit/storage/cache/deferred-auto-tasks.json');
    const snapshot = {
      signature: 'node <arg>', count: 5, sessions: 3,
      commands: ['node scripts/x.mjs timed out after 2000ms'], files: ['scripts/x.mjs'],
    };
    await fs.writeFile(queueFile, JSON.stringify({ deferred: [
      { signature: 'node <arg>', fixClass: 'timeout-hang', targets: ['scripts/x.mjs'], deferredAt: 'tFirst', frozenBy: 111, pattern: snapshot },
      { signature: 'node <arg>', fixClass: 'timeout-hang', targets: ['scripts/x.mjs'], deferredAt: 'tSecond', frozenBy: 222, pattern: snapshot },
    ] }));
    const thaw = engageFreeze(root, { candidate: 'abc' });
    const res = await proposeCodeFixTasks(root, { dryRun: false, now: 3000 });
    thaw();
    const record = JSON.parse(await fs.readFile(queueFile, 'utf8'));
    const entries = record.deferred.filter((e) => e?.signature === 'node <arg>');
    expect(entries).toHaveLength(1);
    expect(entries[0].deferredAt).toBe('tFirst');
    expect(entries[0].frozenBy).toBe(111);
    expect(res.deferred ?? 0).toBe(0);
  });

  it('treats an unreadable queue (EISDIR/EACCES) as corrupt — surfaced and preserved', async () => {
    const queueFile = path.join(root, '.ukit/storage/cache/deferred-auto-tasks.json');
    await fs.mkdir(queueFile);
    const res = await proposeCodeFixTasks(root, { dryRun: false, now: 1000 });
    expect(res.error).toMatch(/corrupt/i);
    expect((await fs.stat(queueFile)).isDirectory()).toBe(true);
  });

  it('keeps a queued proposal when the post-thaw write fails (no drain on failed write)', async () => {
    const thaw = engageFreeze(root, { candidate: 'abc' });
    await proposeCodeFixTasks(root, { dryRun: false, now: 1000 });
    thaw();
    // A file where the tasks directory must be forces every task write to fail.
    await fs.mkdir(path.dirname(path.join(root, TASKS)), { recursive: true });
    await fs.writeFile(path.join(root, TASKS), 'not a directory');
    const failed = await proposeCodeFixTasks(root, { dryRun: false, now: 3000 });
    expect(failed.created).toBe(0);
    expect(failed.results[0].reason).toContain('write-failed');
    const record = JSON.parse(await fs.readFile(path.join(root, '.ukit/storage/cache/deferred-auto-tasks.json'), 'utf8'));
    expect(record.deferred.map((e) => e.signature)).toEqual(['node <arg>']);
  });

  it('independent processes: frozen and thawed passes never duplicate or lose the proposal', async () => {
    const runner = await writeRunner(root);
    const outcomes = await Promise.all([runChild(runner, root, 'frozen'), runChild(runner, root, 'thawed')]);
    for (const outcome of outcomes) expect(outcome.error).toBeNull();
    // The proposal survives exactly once — as a task or queued, never both,
    // never neither — regardless of how the two processes interleave. (A thawed
    // child may legitimately start while the frozen child's marker is live:
    // then both defer and the queue holds the entry.)
    const files = await autoFiles();
    const queuedForSig = ((await readQueue(root)) ?? []).filter((e) => e?.signature === 'node <arg>');
    expect(files.length + queuedForSig.length).toBe(1);
    expect(files).toEqual(files.length ? ['AUTO-001.md'] : []);
    if (files.length === 1) expect(queuedForSig).toEqual([]);
  }, 15000);

  it('cross-process merge under parent freeze: preseeded A + concurrent children live B — queue holds A+B', async () => {
    const queueFile = path.join(root, '.ukit/storage/cache/deferred-auto-tasks.json');
    await fs.mkdir(path.dirname(queueFile), { recursive: true });
    await fs.writeFile(queueFile, JSON.stringify({ deferred: [
      {
        signature: 'node <arg>', fixClass: 'timeout-hang', targets: ['scripts/x.mjs'],
        deferredAt: 'tA', frozenBy: 1,
        pattern: {
          signature: 'node <arg>', count: 5, sessions: 3,
          commands: ['node scripts/x.mjs timed out after 2000ms'], files: ['scripts/x.mjs'],
        },
      },
    ] }));
    await fs.writeFile(path.join(root, '.ukit', 'storage', 'cache', 'failure-patterns.json'), JSON.stringify({
      patterns: [{
        signature: 'yarn <pkg>', count: 4, sessions: 2,
        commands: ['yarn test timed out after 3000ms'], files: ['src/queue/worker.js'],
      }],
    }));
    const thaw = engageFreeze(root, { candidate: 'parent' }); // live for both children
    const runner = await writeRunner(root);
    // Children observe the parent's freeze; they must not replace/thaw its marker.
    const outcomes = await Promise.all([runChild(runner, root, 'observe'), runChild(runner, root, 'observe')]);
    thaw();
    for (const outcome of outcomes) expect(outcome.error).toBeNull();
    expect(await autoFiles()).toEqual([]);
    const queued = await readQueue(root);
    const bySignature = new Map(queued.filter((e) => e?.signature).map((e) => [e.signature, e]));
    expect([...bySignature.keys()].sort()).toEqual(['node <arg>', 'yarn <pkg>']);
    expect(bySignature.get('node <arg>').deferredAt).toBe('tA');
  }, 15000);

  it('thaw then two independent children: exactly two task files (A, B), queue drained', async () => {
    const queueFile = path.join(root, '.ukit/storage/cache/deferred-auto-tasks.json');
    await fs.mkdir(path.dirname(queueFile), { recursive: true });
    await fs.writeFile(queueFile, JSON.stringify({ deferred: [
      {
        signature: 'node <arg>', fixClass: 'timeout-hang', targets: ['scripts/x.mjs'],
        deferredAt: 'tA', frozenBy: 1,
        pattern: {
          signature: 'node <arg>', count: 5, sessions: 3,
          commands: ['node scripts/x.mjs timed out after 2000ms'], files: ['scripts/x.mjs'],
        },
      },
      {
        signature: 'yarn <pkg>', fixClass: 'timeout-hang', targets: ['src/queue/worker.js'],
        deferredAt: 'tB', frozenBy: 2,
        pattern: {
          signature: 'yarn <pkg>', count: 4, sessions: 2,
          commands: ['yarn test timed out after 3000ms'], files: ['src/queue/worker.js'],
        },
      },
    ] }));
    const runner = await writeRunner(root);
    const outcomes = await Promise.all([runChild(runner, root, 'thawed'), runChild(runner, root, 'thawed')]);
    for (const outcome of outcomes) expect(outcome.error).toBeNull();
    expect(outcomes.reduce((total, outcome) => total + outcome.created, 0)).toBe(2);
    expect(await autoFiles()).toEqual(['AUTO-001.md', 'AUTO-002.md']);
    const firstBody = await fs.readFile(path.join(root, TASKS, 'AUTO-001.md'), 'utf8');
    const secondBody = await fs.readFile(path.join(root, TASKS, 'AUTO-002.md'), 'utf8');
    expect(firstBody).toContain('node <arg>');
    expect(secondBody).toContain('yarn <pkg>');
    expect(await readQueue(root)).toBeNull();
  }, 15000);

  it('dryRun is read-only: no lock dir, no queue file, no task writes', async () => {
    const thaw = engageFreeze(root, { candidate: 'abc' }); // even with a freeze engaged
    const res = await proposeCodeFixTasks(root, { dryRun: true, now: 1000 });
    thaw();
    expect(res.error).toBeUndefined();
    expect(res.created).toBe(1);
    expect(res.results[0].written).toBe(false);
    const cacheEntries = await fs.readdir(path.join(root, '.ukit/storage/cache'));
    expect(cacheEntries.some((name) => name.startsWith('deferred-auto-tasks.json'))).toBe(false);
    await expect(fs.access(path.join(root, TASKS))).rejects.toThrow();
  });

  it('serializes concurrent passes: queue stays parseable, unique, complete (atomic RMW)', async () => {
    const thaw = engageFreeze(root, { candidate: 'abc' });
    const results = await Promise.all([
      proposeCodeFixTasks(root, { dryRun: false, now: 1000 }),
      proposeCodeFixTasks(root, { dryRun: false, now: 2000 }),
    ]);
    thaw();
    // Atomic write → the file is never observed torn; shared lock → the second
    // pass replays the queued snapshot instead of double-deferring, so the
    // queue holds exactly one entry and neither pass errored.
    for (const result of results) expect(result.error).toBeUndefined();
    const raw = await fs.readFile(path.join(root, '.ukit/storage/cache/deferred-auto-tasks.json'), 'utf8');
    const record = JSON.parse(raw);
    const signatures = record.deferred.map((e) => e.signature);
    expect(new Set(signatures).size).toBe(signatures.length);
    expect(signatures).toEqual(['node <arg>']);
  });

  it('ignores a stale marker whose owner is dead', async () => {
    const file = path.join(root, FREEZE_REL);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify({ pid: 2 ** 22 + 12345, startedAt: new Date().toISOString() }));
    const res = await proposeCodeFixTasks(root, { dryRun: false });
    expect(res.created).toBe(1);
  });

  it('non-frozen behaviour is unchanged', async () => {
    const res = await proposeCodeFixTasks(root, { dryRun: false });
    expect(res.created).toBe(1);
    expect(res.deferred).toBeUndefined();
  });
});
