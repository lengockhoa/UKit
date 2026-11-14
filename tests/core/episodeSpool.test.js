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
