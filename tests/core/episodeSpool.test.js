import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { backfillEpisodes, writeEpisode } from '../../src/core/memory/episodes.js';
import { queryRecords } from '../../src/core/memory/storeV2.js';

const LEDGER_MOD = path.resolve('template_project/.claude/ukit/runtime/execution-ledger.mjs');

let root;
let home;
let ledger;
const SESSION = 'sess-multi';
const ledgerDir = () => path.join(root, '.ukit', 'storage', 'cache', 'exec-ledger');

async function route(taskInstanceId, prompt) {
  const dir = path.join(root, '.claude', 'ukit');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'skill-router-state.json'), JSON.stringify({
    sessionId: SESSION, requestKey: `req-${taskInstanceId}`, taskInstanceId,
    fingerprint: `fp-${taskInstanceId}`,
    routingContext: { lastExplicitUserPromptText: prompt },
  }));
}

const receipt = (r) => ledger.recordLedgerEvent(
  { type: 'receipt', receipt: { ts: Date.now(), toolUseId: `tu-${Math.random()}`, ...r } },
  { projectRoot: root, payload: { session_id: SESSION }, harness: 'test' },
);

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-spool-'));
  home = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-spool-home-'));
  ledger = await import(`${pathToFileURL(LEDGER_MOD).href}?${Math.random()}`);
  const v2 = path.join(root, '.ukit', 'storage', 'memory', 'v2');
  await fs.mkdir(v2, { recursive: true });
  await fs.writeFile(path.join(v2, 'records.json'), JSON.stringify({ schemaVersion: 2, records: [] }));
  await fs.writeFile(path.join(v2, 'migrated-from-v1.json'), JSON.stringify({ migratedAt: 1, counts: { total: 0, skipped: 0, byType: {} }, backupDir: null }));
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(home, { recursive: true, force: true });
});

async function threeTasks({ secret = '' } = {}) {
  await route('task-1', `add retry to uploader ${secret}`);
  await receipt({ kind: 'write', success: true, toolName: 'Edit', file: path.join(root, 'src/up.js') });
  await receipt({ kind: 'verification', success: true, toolName: 'Bash', command: 'yarn test up' });
  await route('task-2', 'explain how the router works');
  await receipt({ kind: 'source', success: true, toolName: 'Read', file: 'src/router.js' });
  await route('task-3', 'fix the parser crash');
  await receipt({ kind: 'write', success: true, toolName: 'Edit', file: path.join(root, 'src/parse.js') });
}

describe('a vanished project is never recreated by a background episode run (M8)', () => {
  it('start mode against a root with no .ukit/storage creates nothing and does not throw', async () => {
    const gone = path.join(root, 'deleted-project');
    const res = await backfillEpisodes(gone, { homeDir: home, spoolsOnly: true });
    expect(res).toMatchObject({ recorded: 0, reason: 'project gone' });
    await expect(fs.stat(gone)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('a project whose storage was removed after ledgers existed records nothing and is not recreated', async () => {
    await threeTasks();
    await fs.rm(path.join(root, '.ukit', 'storage'), { recursive: true, force: true });
    const res = await backfillEpisodes(root, { homeDir: home, spoolsOnly: true });
    expect(res).toMatchObject({ recorded: 0, reason: 'project gone' });
    await expect(fs.stat(path.join(root, '.ukit', 'storage'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
});

describe('per-task episodes via the ledger spool', () => {
  it('three tasks (two with writes) yield exactly two episodes with their own prompt and files; rerun adds none', async () => {
    await threeTasks();
    const live = JSON.parse(await fs.readFile(path.join(ledgerDir(), `${SESSION}.json`), 'utf8'));
    expect(live.taskInstanceId).toBe('task-3');

    const first = await backfillEpisodes(root, { homeDir: home, idleMs: 0, now: Date.now() + 1000 });
    expect(first.recorded).toBe(2);
    const eps = await queryRecords(root, { type: 'episode', homeDir: home });
    expect(eps).toHaveLength(2);
    const byTask = Object.fromEntries(eps.map((e) => [e.meta.taskInstanceId, e.text]));
    expect(byTask['task-1']).toContain('Task: add retry to uploader');
    expect(byTask['task-1']).toContain('Wrote: src/up.js');
    expect(byTask['task-1']).toContain('Verify: ok via yarn test up');
    expect(byTask['task-1']).not.toContain('parser');
    expect(byTask['task-3']).toContain('Task: fix the parser crash');
    expect(byTask['task-3']).toContain('Wrote: src/parse.js');
    expect(byTask['task-3']).toContain('edits written but not verified');
    expect(byTask['task-2']).toBeUndefined();

    const again = await backfillEpisodes(root, { homeDir: home, idleMs: 0, now: Date.now() + 1000 });
    expect(again.recorded).toBe(0);
    expect(await queryRecords(root, { type: 'episode', homeDir: home })).toHaveLength(2);
  });

  it('spoolsOnly: a live (non-idle) ledger records its finished tasks, never its open task; repeat is a no-op', async () => {
    await threeTasks();
    const first = await backfillEpisodes(root, { homeDir: home, spoolsOnly: true });
    expect(first.recorded).toBe(1);
    const eps = await queryRecords(root, { type: 'episode', homeDir: home });
    expect(eps.map((e) => e.meta.taskInstanceId)).toEqual(['task-1']);
    expect((await backfillEpisodes(root, { homeDir: home, spoolsOnly: true })).recorded).toBe(0);
    // The default (end-of-session style) pass still skips the live ledger entirely.
    expect((await backfillEpisodes(root, { homeDir: home })).recorded).toBe(0);
  });

  async function seedLedger(name, ledgerBody, ageMs) {
    await fs.mkdir(ledgerDir(), { recursive: true });
    const file = path.join(ledgerDir(), name);
    await fs.writeFile(file, JSON.stringify(ledgerBody));
    const t = new Date(Date.now() - ageMs);
    await fs.utimes(file, t, t);
  }
  const wr = (file) => ({ kind: 'write', success: true, toolName: 'Edit', file });

  it('spoolsOnly on a store shaped like a long project: ended-session ledgers, live spool, pseudo-path-only tasks', async () => {
    await threeTasks(); // live session: task-1 spooled, task-3 open
    const HOUR = 3_600_000;
    // ended sessions that never saw a SessionEnd (idle for hours): a real write, and a task-less one
    await seedLedger('ended-a.json', { sessionId: 'ended-a', taskInstanceId: 'task-a', taskPrompt: 'old fix', writeSucceeded: true, receipts: [wr(path.join(root, 'src/old.js'))] }, 5 * HOUR);
    await seedLedger('ended-b.json', { sessionId: 'ended-b', writeSucceeded: true, receipts: [wr('src/legacy.js')] }, 6 * HOUR);
    // writes only to pseudo targets / outside the project: must be `empty`, never a content-free record
    await seedLedger('ended-c.json', { sessionId: 'ended-c', taskInstanceId: 'task-c', writeSucceeded: true, receipts: [wr('agent:/Main'), wr('/elsewhere/outside.js')] }, 7 * HOUR);

    const res = await backfillEpisodes(root, { homeDir: home, spoolsOnly: true });
    const eps = await queryRecords(root, { type: 'episode', homeDir: home });
    const byKey = Object.fromEntries(eps.map((e) => [e.meta.taskKey, e]));
    expect(Object.keys(byKey).sort()).toEqual([
      'ended-a.json#task-a', 'ended-b.json', `${SESSION}.json#task-1`,
    ].sort());
    expect(byKey['ended-a.json#task-a'].text).toContain('Wrote: src/old.js');
    expect(eps.every((e) => e.evidence.some((v) => v.kind === 'file'))).toBe(true);
    expect(eps.some((e) => e.meta.taskInstanceId === 'task-3')).toBe(false); // the open task
    expect(res.failed).toBe(0);
    expect((await backfillEpisodes(root, { homeDir: home, spoolsOnly: true })).recorded).toBe(0);
  });

  it('spoolsOnly bounds the writes per run, newest first, and finishes on the next run', async () => {
    const HOUR = 3_600_000;
    for (let i = 0; i < 5; i += 1) {
      await seedLedger(`old-${i}.json`, { sessionId: `old-${i}`, taskInstanceId: `t${i}`, writeSucceeded: true, receipts: [wr(path.join(root, `src/f${i}.js`))] }, (i + 2) * HOUR);
    }
    expect((await backfillEpisodes(root, { homeDir: home, spoolsOnly: true, limit: 2 })).recorded).toBe(2);
    expect((await queryRecords(root, { type: 'episode', homeDir: home })).map((e) => e.meta.ledgerKey).sort())
      .toEqual(['old-0.json', 'old-1.json']);
    expect((await backfillEpisodes(root, { homeDir: home, spoolsOnly: true, limit: 10 })).recorded).toBe(3);
  });

  it('a receipt spelled through a symlinked root (macOS /var vs /private/var) still counts as a project file', async () => {
    const link = `${root}-link`;
    await fs.symlink(root, link);
    try {
      await seedLedger('via-link.json', { sessionId: 'via-link', taskInstanceId: 'tl', writeSucceeded: true, receipts: [wr(path.join(link, 'src/linked.js'))] }, 5 * 3_600_000);
      expect((await backfillEpisodes(root, { homeDir: home })).recorded).toBe(1);
      const [e] = await queryRecords(root, { type: 'episode', homeDir: home });
      expect(e.text).toContain('Wrote: src/linked.js');
    } finally {
      await fs.unlink(link);
    }
  });

  it('a task whose writes are all pseudo/outside-project paths is empty: no record', async () => {
    await seedLedger('only-pseudo.json', { sessionId: 'only-pseudo', taskInstanceId: 'tp', writeSucceeded: true, receipts: [wr('bash-workspace:abc:def'), wr('/tmp/elsewhere.txt')] }, 5 * 3_600_000);
    const res = await backfillEpisodes(root, { homeDir: home });
    expect(res.recorded).toBe(0);
    expect(await queryRecords(root, { type: 'episode', homeDir: home })).toHaveLength(0);
  });

  it('consumes a spool whose ledger file was evicted, honouring the idle rule on the spool mtime', async () => {
    await threeTasks();
    await fs.rm(path.join(ledgerDir(), `${SESSION}.json`));
    const spool = path.join(ledgerDir(), `${SESSION}.json.episodes`);
    await fs.access(spool);

    const busy = await backfillEpisodes(root, { homeDir: home, idleMs: 60_000, now: Date.now() });
    expect(busy.recorded).toBe(0);
    expect(await queryRecords(root, { type: 'episode', homeDir: home })).toHaveLength(0);

    const res = await backfillEpisodes(root, { homeDir: home, idleMs: 0, now: Date.now() + 1000 });
    expect(res.recorded).toBe(1);
    const eps = await queryRecords(root, { type: 'episode', homeDir: home });
    expect(eps).toHaveLength(1);
    expect(eps[0].meta.taskInstanceId).toBe('task-1');
    expect(eps[0].text).toContain('Task: add retry to uploader');

    const again = await backfillEpisodes(root, { homeDir: home, idleMs: 0, now: Date.now() + 1000 });
    expect(again.recorded).toBe(0);
  });

  it('a legacy record keyed only by ledgerKey still dedupes a task-less ledger', async () => {
    const l = { sessionKey: 's', writeSucceeded: true, receipts: [{ kind: 'write', success: true, file: 'a.js' }] };
    expect((await writeEpisode(root, { ledger: l, ledgerKey: 's.json', homeDir: home })).status).toBe('recorded');
    expect((await writeEpisode(root, { ledger: l, ledgerKey: 's.json', homeDir: home })).status).toBe('duplicate');
  });

  it('redacts a secret in a spooled prompt', async () => {
    const secret = `sk-ant-api03-${'A1b2C3d4'.repeat(6)}`;
    await threeTasks({ secret });
    await backfillEpisodes(root, { homeDir: home, idleMs: 0, now: Date.now() + 1000 });
    const raw = await fs.readFile(path.join(root, '.ukit', 'storage', 'memory', 'v2', 'records.json'), 'utf8');
    expect(raw).not.toContain(secret);
  });

  it('caps the spool at 32 entries, dropping the oldest', async () => {
    for (let i = 1; i <= 35; i += 1) {
      await route(`task-${i}`, `prompt ${i}`);
      await receipt({ kind: 'write', success: true, toolName: 'Edit', file: path.join(root, `src/f${i}.js`) });
    }
    const spool = JSON.parse(await fs.readFile(path.join(ledgerDir(), `${SESSION}.json.episodes`), 'utf8'));
    expect(spool).toHaveLength(32);
    expect(spool[0].taskInstanceId).toBe('task-3');
    expect(spool.at(-1).taskInstanceId).toBe('task-34');
  });

  it('a failing spool write does not change the ledger event result', async () => {
    await route('task-1', 'one');
    await receipt({ kind: 'write', success: true, toolName: 'Edit', file: path.join(root, 'src/a.js') });
    // A directory squatting on the spool path makes the spool rename/read fail.
    await fs.mkdir(path.join(ledgerDir(), `${SESSION}.json.episodes`), { recursive: true });
    await route('task-2', 'two');
    const res = await receipt({ kind: 'write', success: true, toolName: 'Edit', file: path.join(root, 'src/b.js') });
    expect(res.committed).toBe(true);
    const live = JSON.parse(await fs.readFile(path.join(ledgerDir(), `${SESSION}.json`), 'utf8'));
    expect(live.taskInstanceId).toBe('task-2');
  });
});
