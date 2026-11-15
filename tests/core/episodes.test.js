import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  safeSegment,
  resolveLedger,
  episodeText,
  buildEpisode,
  writeEpisode,
  backfillEpisodes,
  stripPromptBoilerplate,
} from '../../src/core/memory/episodes.js';
import { queryRecords } from '../../src/core/memory/storeV2.js';

let tmpDir;
let homeDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-episodes-'));
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-episodes-home-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
  await fs.rm(homeDir, { recursive: true, force: true });
});

const ledgerDir = () => path.join(tmpDir, '.ukit', 'storage', 'cache', 'exec-ledger');

async function writeLedger(name, ledger, mtime = null) {
  await fs.mkdir(ledgerDir(), { recursive: true });
  const filePath = path.join(ledgerDir(), `${name}.json`);
  await fs.writeFile(filePath, JSON.stringify(ledger, null, 2));
  if (mtime) await fs.utimes(filePath, mtime, mtime);
  return filePath;
}

function ledgerFixture(overrides = {}) {
  return {
    version: 1,
    sessionKey: 'sess-a',
    sessionId: 'sess-a',
    writeSucceeded: true,
    writeAttempted: true,
    verificationAttempted: true,
    verificationSucceeded: true,
    receipts: [{ ts: 1, kind: 'write', success: true, file: 'src/x.js', command: 'yarn test src/x.js' }],
    ...overrides,
  };
}

async function seedEmptyV2() {
  const v2Dir = path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2');
  await fs.mkdir(v2Dir, { recursive: true });
  await fs.writeFile(path.join(v2Dir, 'records.json'), JSON.stringify({
    schemaVersion: 2, records: [],
  }, null, 2));
  await fs.writeFile(path.join(v2Dir, 'migrated-from-v1.json'), JSON.stringify({
    migratedAt: Date.now(),
    counts: { total: 0, skipped: 0, byType: {} },
    backupDir: null,
  }, null, 2));
}

describe('safeSegment', () => {
  it('sanitizes session ids into ledger file segments', () => {
    expect(safeSegment('abc-123_ok')).toBe('abc-123_ok');
    expect(safeSegment('a/b:c*d')).toBe('a_b_c_d');
    expect(safeSegment('')).toBe('default');
    expect(safeSegment(null)).toBe('default');
  });
});

describe('resolveLedger', () => {
  it('returns the ledger for an explicit session id', async () => {
    await writeLedger('sess-a', ledgerFixture());
    const { ledger, ledgerKey } = await resolveLedger(tmpDir, 'sess-a');
    expect(ledger.sessionId).toBe('sess-a');
    expect(ledgerKey).toBe('sess-a.json');
  });

  it('falls back to the most-recent ledger when no session id is given', async () => {
    const old = new Date(Date.now() - 60_000);
    await writeLedger('sess-old', ledgerFixture({ sessionId: 'sess-old' }), old);
    await writeLedger('sess-new', ledgerFixture({ sessionId: 'sess-new' }));
    const { ledger } = await resolveLedger(tmpDir, null);
    expect(ledger.sessionId).toBe('sess-new');
  });

  it('returns null when no ledger exists', async () => {
    const { ledger } = await resolveLedger(tmpDir, 'missing');
    expect(ledger).toBeNull();
  });
});

describe('episodeText / buildEpisode', () => {
  const contentLedger = (extra = {}) => ledgerFixture({
    taskInstanceId: 'task-1',
    receipts: [
      { ts: 1, kind: 'write', success: true, file: path.join(tmpDir, 'src/a.js') },
      { ts: 2, kind: 'write', success: false, file: 'src/failed.js' },
      { ts: 3, kind: 'verification', success: true, command: 'yarn vitest run tests/a.test.js' },
    ],
    ...extra,
  });
  const route = (prompt, taskInstanceId = 'task-1') => ({
    taskInstanceId, routingContext: { lastExplicitUserPromptText: prompt },
  });

  it('strips orchestrator boilerplate before the length cut so the text carries the real task', () => {
    const cases = [
      ['Complete assignment thoroughly: Restart TASK-C101-003 implementation using test-first RED', 'Task: Restart TASK-C101-003 implementation using test-first RED'],
      ['[ukit-task task-710ec25213f313e6ce9eb60f3712419c] Root-spelling fix please', 'Task: Root-spelling fix please'],
      ['[ukit-task task-abc] Complete assignment thoroughly: Own and finish X', 'Task: Own and finish X'],
      ['TASK-C101-003: tidy the docs', 'Task: tidy the docs'],
      ['khi hoàn thành xong cũng phải dọn dẹp sạch bộ docs nhé', 'Task: khi hoàn thành xong cũng phải dọn dẹp sạch bộ docs nhé'],
    ];
    for (const [prompt, expected] of cases) {
      const text = episodeText(contentLedger(), 'sess-a', { routeState: route(prompt), projectRoot: tmpDir });
      expect(text.startsWith(expected), `${prompt} -> ${text.slice(0, 90)}`).toBe(true);
    }
    // a long boilerplate prefix no longer eats the 240-char budget
    const long = `Complete assignment thoroughly: ${'x'.repeat(230)}`;
    const text = episodeText(contentLedger(), 'sess-a', { routeState: route(long), projectRoot: tmpDir });
    expect(text).toContain('x'.repeat(230));
    // boilerplate-only prompt is kept rather than blanked
    expect(stripPromptBoilerplate('Complete assignment thoroughly:')).toBe('Complete assignment thoroughly:');
  });

  it('carries task, written files, verify result and command', () => {
    const text = episodeText(contentLedger(), 'sess-a', { routeState: route('fix the parser bug'), projectRoot: tmpDir });
    expect(text).toContain('Task: fix the parser bug');
    expect(text).toContain('Wrote: src/a.js');
    expect(text).not.toContain('failed.js');
    expect(text).toContain('Verify: ok via yarn vitest run tests/a.test.js');
    expect(text).not.toContain('Unfinished');
  });

  it('lists only real project-relative files, never pseudo targets like agent:/Main or bash-workspace:<hash>', () => {
    const built = buildEpisode(contentLedger({
      receipts: [
        { ts: 1, kind: 'write', success: true, file: path.join(tmpDir, 'src/a.js') },
        { ts: 2, kind: 'write', success: true, file: 'agent:/Main' },
        { ts: 3, kind: 'write', success: true, file: 'bash-workspace:7190c996060b:e3b0c44298fc1c14' },
        { ts: 4, kind: 'write', success: true, file: 'docs/AI_HANDOFF/tasks/TASK-1.md' },
      ],
    }), { projectRoot: tmpDir });
    expect(built.files).toEqual(['src/a.js', 'docs/AI_HANDOFF/tasks/TASK-1.md']);
    expect(built.text).not.toContain('agent:/Main');
    expect(built.text).not.toContain('bash-workspace');
  });

  it('normalises the project root out of the verification command', () => {
    const cmdOf = (command) => buildEpisode(contentLedger({
      receipts: [
        { ts: 1, kind: 'write', success: true, file: 'src/a.js' },
        { ts: 2, kind: 'verification', success: true, command },
      ],
    }), { projectRoot: tmpDir }).command;
    expect(cmdOf(`cd ${tmpDir}; yarn test x`)).toBe('yarn test x');
    expect(cmdOf(`cd "${tmpDir}" && yarn test x`)).toBe('yarn test x');
    expect(cmdOf(`yarn test ${tmpDir}/tests/a.js`)).toBe('yarn test ./tests/a.js');
    expect(cmdOf('yarn test tests/a.js')).toBe('yarn test tests/a.js');
  });

  it('lists what was left unfinished', () => {
    const noVerify = buildEpisode(contentLedger({
      verificationAttempted: false, verificationSucceeded: false,
      receipts: [{ ts: 1, kind: 'write', success: true, file: 'src/a.js' }],
    }), { projectRoot: tmpDir });
    expect(noVerify.unfinished).toContain('edits written but not verified');
    const failed = buildEpisode(contentLedger({ verificationSucceeded: false }), { projectRoot: tmpDir });
    expect(failed.text).toContain('Unfinished: last verification failed');
  });

  it('returns null without a successful write', () => {
    expect(buildEpisode(ledgerFixture({ writeSucceeded: false, receipts: [{ kind: 'source', success: true }] }))).toBeNull();
    expect(buildEpisode(null)).toBeNull();
  });

  it('ignores the prompt of a different task and bounds long prompts', () => {
    const other = buildEpisode(contentLedger(), { routeState: route('other task', 'task-2'), projectRoot: tmpDir });
    expect(other.text).not.toContain('other task');
    const long = buildEpisode(contentLedger(), { routeState: route('x'.repeat(2000)), projectRoot: tmpDir });
    expect(long.text.length).toBeLessThanOrEqual(900);
    expect(long.text).not.toContain('x'.repeat(300));
  });
});

describe('writeEpisode content', () => {
  async function seedRoute(sessionKey, prompt, taskInstanceId = 'task-1') {
    const dir = path.join(tmpDir, '.ukit', 'storage', 'cache', 'route-state');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, `${sessionKey}.json`), JSON.stringify({
      taskInstanceId, routingContext: { lastExplicitUserPromptText: prompt },
    }));
  }
  const ledger = (extra = {}) => ledgerFixture({
    taskInstanceId: 'task-1',
    receipts: [
      { ts: 1, kind: 'write', success: true, file: 'src/a.js' },
      { ts: 3, kind: 'verification', success: true, command: 'yarn test' },
    ],
    ...extra,
  });

  it('stores task, files in evidence and verify command from ledger + route-state', async () => {
    await seedEmptyV2();
    await seedRoute('sess-a', 'add retry to uploader');
    const res = await writeEpisode(tmpDir, { ledger: ledger(), ledgerKey: 'sess-a.json', homeDir });
    expect(res.status).toBe('recorded');
    const [ep] = await queryRecords(tmpDir, { type: 'episode', homeDir });
    expect(ep.text).toContain('Task: add retry to uploader');
    expect(ep.text).toContain('Wrote: src/a.js');
    expect(ep.text).toContain('Verify: ok via yarn test');
    expect(ep.evidence.map((e) => `${e.kind}:${e.locator}`)).toEqual(
      expect.arrayContaining(['file:src/a.js', 'command:yarn test', 'ledger:sess-a.json']),
    );
    expect(ep.scope).toBe('session');
    expect(ep.provenance).toBe('exec-ledger');
  });

  it('writes no episode when the ledger has no successful write', async () => {
    await seedEmptyV2();
    const res = await writeEpisode(tmpDir, {
      ledger: ledger({ writeSucceeded: false, receipts: [{ ts: 1, kind: 'source', success: true }] }),
      ledgerKey: 'sess-a.json', homeDir,
    });
    expect(res.status).toBe('empty');
    expect(await queryRecords(tmpDir, { type: 'episode', homeDir })).toHaveLength(0);
  });

  it('redacts a secret pasted into the prompt', async () => {
    await seedEmptyV2();
    const secret = `sk-ant-api03-${'A1b2C3d4'.repeat(6)}`;
    await seedRoute('sess-a', `deploy using key ${secret} please`);
    const res = await writeEpisode(tmpDir, { ledger: ledger(), ledgerKey: 'sess-a.json', homeDir });
    expect(['recorded', 'rejected']).toContain(res.status);
    const raw = await fs.readFile(path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2', 'records.json'), 'utf8');
    expect(raw).not.toContain(secret);
  });
});

describe('writeEpisode', () => {
  it('records one episode keyed by the ledger file name, deduped on rerun', async () => {
    await seedEmptyV2();
    const ledger = ledgerFixture();
    const first = await writeEpisode(tmpDir, { ledger, ledgerKey: 'sess-a.json', homeDir });
    expect(first.status).toBe('recorded');
    expect(first.sessionId).toBe('sess-a');

    const second = await writeEpisode(tmpDir, { ledger, ledgerKey: 'sess-a.json', homeDir });
    expect(second.status).toBe('duplicate');

    const episodes = await queryRecords(tmpDir, { type: 'episode', homeDir });
    expect(episodes).toHaveLength(1);
    expect(episodes[0].meta.ledgerKey).toBe('sess-a.json');
  });
});

describe('backfillEpisodes', () => {
  it('records every idle ledger and skips live/duplicate/empty ones', async () => {
    await seedEmptyV2();
    const now = Date.now();
    const idle = new Date(now - 20 * 60 * 1000);
    await writeLedger('sess-a', ledgerFixture({ sessionId: 'sess-a' }), idle);
    await writeLedger('sess-b', ledgerFixture({ sessionId: 'sess-b', receipts: [{ ts: 1, kind: 'write', success: true, file: 'src/b.js' }] }), idle);
    await writeLedger('sess-live', ledgerFixture({ sessionId: 'sess-live' })); // fresh mtime
    await writeLedger('sess-empty', ledgerFixture({ sessionId: 'sess-empty', receipts: [], writeSucceeded: false }), idle);

    const summary = await backfillEpisodes(tmpDir, { homeDir, now });
    expect(summary.scanned).toBe(4);
    expect(summary.recorded).toBe(2);
    expect(summary.failed).toBe(0);

    const episodes = await queryRecords(tmpDir, { type: 'episode', homeDir });
    expect(episodes.map((e) => e.meta.sessionId).sort()).toEqual(['sess-a', 'sess-b']);

    // Rerun is a no-op: every ledger already has an episode or stays skipped.
    const again = await backfillEpisodes(tmpDir, { homeDir, now });
    expect(again.recorded).toBe(0);
  });

  it('reports disabled when autoWrite is off or memoryV2 disabled', async () => {
    const res = await backfillEpisodes(tmpDir, {
      config: { learning: { episodes: { autoWrite: false } } },
      homeDir,
    });
    expect(res.reason).toBe('disabled');
    expect(res.recorded).toBe(0);
  });
});
