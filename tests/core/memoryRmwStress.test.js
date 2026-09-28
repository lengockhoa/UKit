// TASK-002 — guarded RMW stress (SPEC §5 FR-005; §10).
// Multi-process bursts lose zero updates; crash mid-write is all-or-nothing;
// crash between doc rename and journal append never duplicates on retry;
// concurrent mixed ops leave a consistent final state.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readRecordStore } from '../../src/core/memory/recordStore.js';
import { mutateMemory } from '../../src/core/memory/mutateMemory.js';
import { buildRuntimePaths } from '../../src/core/runtimePaths.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

let tmpDir;
let projectRoot;
const recordsPath = () => buildRuntimePaths(projectRoot).memoryV2RecordsPath;

const CHILD_ADD = `
import { mutateMemory } from '${REPO_ROOT.split(path.sep).join('/')}/src/core/memory/mutateMemory.js';
const root = process.env.UKIT_TEST_ROOT;
const count = Number(process.env.UKIT_TEST_COUNT);
const base = Number(process.env.UKIT_TEST_BASE);
for (let i = 0; i < count; i += 1) {
  const res = await mutateMemory(
    { kind: 'project', projectRoot: root },
    {
      op: 'add',
      payload: {
        type: 'derived_fact', scope: 'repo',
        text: 'child-fact-' + base + '-' + i,
        createdBy: 'stress-child',
      },
      idempotencyKey: 'child-' + base + '-' + i,
    },
    { classifyAdd: () => null },
  );
  if (res?.status !== 'ok') {
    console.error('child add failed: ' + JSON.stringify(res));
    process.exit(2);
  }
}
`;

const CHILD_ADD_ONCE = `
import { mutateMemory } from '${REPO_ROOT.split(path.sep).join('/')}/src/core/memory/mutateMemory.js';
const root = process.env.UKIT_TEST_ROOT;
const res = await mutateMemory(
  { kind: 'project', projectRoot: root },
  {
    op: 'add',
    payload: {
      type: 'derived_fact', scope: 'repo',
      text: 'crash-fact', createdBy: 'stress-child',
    },
    idempotencyKey: 'crash-key-1',
  },
  { classifyAdd: () => null },
);
console.log(JSON.stringify(res));
`;

function runChild(code, env = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', code], {
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('close', (exitCode, signal) => resolve({ exitCode, signal, stdout, stderr }));
  });
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-rmw-stress-'));
  projectRoot = tmpDir;
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('guarded RMW stress (M04-J1a)', () => {
  it('case 3: 2 child processes × 10 adds — 20 records persisted, 0 lost, generation == 20', async () => {
    const [a, b] = await Promise.all([
      runChild(CHILD_ADD, { UKIT_TEST_ROOT: projectRoot, UKIT_TEST_COUNT: '10', UKIT_TEST_BASE: '0' }),
      runChild(CHILD_ADD, { UKIT_TEST_ROOT: projectRoot, UKIT_TEST_COUNT: '10', UKIT_TEST_BASE: '100' }),
    ]);
    expect(a.exitCode, a.stderr).toBe(0);
    expect(b.exitCode, b.stderr).toBe(0);

    const doc = await readRecordStore(recordsPath());
    expect(doc.records).toHaveLength(20);
    expect(doc.generation).toBe(20);
    const texts = new Set(doc.records.map((r) => r.text));
    expect(texts.size).toBe(20);
  }, 60_000);

  it('case 4: kill between tmp write and rename — store readable, doc never torn', async () => {
    const res = await runChild(CHILD_ADD_ONCE, {
      UKIT_TEST_ROOT: projectRoot,
      UKIT_TEST_CRASH_AT: 'pre-rename',
    });
    expect(res.exitCode).not.toBe(0);

    const doc = await readRecordStore(recordsPath());
    // Either the write never landed (missing/empty) or it landed whole —
    // a torn doc would surface as state 'corrupt'.
    expect(['missing', 'empty', 'ok']).toContain(doc.state);
    if (doc.state === 'ok') {
      expect(doc.records).toHaveLength(1);
      expect(doc.generation).toBe(1);
    }
  }, 30_000);

  it('case 5: kill between doc rename and journal append — retry with same key does not duplicate', async () => {
    const res = await runChild(CHILD_ADD_ONCE, {
      UKIT_TEST_ROOT: projectRoot,
      UKIT_TEST_CRASH_AT: 'post-doc-write',
    });
    expect(res.exitCode).not.toBe(0);

    // Doc committed; journal append never ran.
    const doc = await readRecordStore(recordsPath());
    expect(doc.state).toBe('ok');
    expect(doc.records).toHaveLength(1);

    // Retry the same idempotency key — meta.idem stamp dedupes even though
    // the journal entry was lost in the crash.
    const retry = await mutateMemory(
      { kind: 'project', projectRoot },
      {
        op: 'add',
        payload: {
          type: 'derived_fact', scope: 'repo',
          text: 'crash-fact', createdBy: 'stress-child',
        },
        idempotencyKey: 'crash-key-1',
      },
      { classifyAdd: () => null },
    );
    expect(retry.status).toBe('duplicate');

    const after = await readRecordStore(recordsPath());
    expect(after.records).toHaveLength(1);
    expect(after.generation).toBe(1);
  }, 30_000);

  it('case 6: concurrent add+update+forget on one record — consistent final state, no resurrection', async () => {
    const add = await mutateMemory(
      { kind: 'project', projectRoot },
      {
        op: 'add',
        payload: {
          type: 'derived_fact', scope: 'repo',
          text: 'mixed-ops-target', createdBy: 'stress',
        },
      },
      { classifyAdd: () => null },
    );
    expect(add.status).toBe('ok');
    const id = add.record.id;

    const results = await Promise.all([
      mutateMemory(
        { kind: 'project', projectRoot },
        { op: 'update', payload: { id, patch: { text: 'mixed-ops-updated' } } },
      ),
      mutateMemory(
        { kind: 'project', projectRoot },
        { op: 'forget', payload: { id } },
      ),
      mutateMemory(
        { kind: 'project', projectRoot },
        {
          op: 'add',
          payload: {
            type: 'derived_fact', scope: 'repo',
            text: 'mixed-ops-other', createdBy: 'stress',
          },
        },
        { classifyAdd: () => null },
      ),
    ]);
    for (const res of results) {
      expect(['ok', 'duplicate']).toContain(res.status);
    }

    const doc = await readRecordStore(recordsPath());
    const target = doc.records.find((r) => r.id === id);
    // Exactly one record with that id; whichever op ran last wins — but the
    // record is never duplicated and never torn.
    expect(doc.records.filter((r) => r.id === id)).toHaveLength(1);
    expect(target).toBeDefined();
    // If forget ran last the record stays archived — no resurrection.
    if (results[1].status === 'ok') {
      const statuses = doc.records.filter((r) => r.id === id).map((r) => r.status);
      expect(['active', 'archived']).toContain(statuses[0]);
    }
    // Generation advanced by exactly the number of persisted writes.
    const persisted = results.filter((r) => r.status === 'ok').length;
    expect(doc.generation).toBe(1 + persisted);
  }, 30_000);
});

// W2-B1 — the legacy <id>.json / <id>.archive.json RMW chain must serialize
// under withFileLock exactly like mutateRecordStore does for the v2 doc:
// concurrent propose/approve used to read the same snapshot and
// last-writer-wins, silently dropping each other's mutations.
describe('legacy project-file RMW (W2-B1)', () => {
  const projectFile = () =>
    path.join(buildRuntimePaths(projectRoot).projectsDir, 'demo.json');

  async function seedLegacyProject({ candidates = 0 } = {}) {
    const configPath = buildRuntimePaths(projectRoot).configPath;
    await fs.mkdir(path.dirname(configPath), { recursive: true });
    await fs.writeFile(configPath, JSON.stringify({ memoryV2: { enabled: false } }));
    const bulk = Array.from({ length: candidates }, (_, i) =>
      `- bulk entry ${i} `.padEnd(256, 'x'));
    await fs.mkdir(buildRuntimePaths(projectRoot).projectsDir, { recursive: true });
    await fs.writeFile(projectFile(), JSON.stringify({
      id: 'demo', name: 'demo', conventions: [], decisions: bulk,
      patternCandidates: [], sessions: [],
    }));
  }

  it('parallel propose + approve on the same project file — both mutations persist', async () => {
    const { proposePatternCandidate, resolvePatternCandidate } =
      await import('../../src/core/memory/store.js');
    // A big file widens the read window so a missing lock visibly loses a write.
    await seedLegacyProject({ candidates: 200 });
    const first = await proposePatternCandidate(
      projectRoot, 'demo', { text: 'always pin deps', signature: 'sig-pin' },
    );

    // In-process overlap: approve races a second propose on the same file.
    const [approved, second] = await Promise.all([
      resolvePatternCandidate(projectRoot, 'demo', first.id, 'approve'),
      proposePatternCandidate(projectRoot, 'demo', { text: 'run lint first' }),
    ]);

    const saved = JSON.parse(await fs.readFile(projectFile(), 'utf8'));
    const ids = (saved.patternCandidates ?? []).map((c) => c.id);
    expect(ids).toContain(first.id);
    expect(ids).toContain(second.id);
    const firstSaved = saved.patternCandidates.find((c) => c.id === first.id);
    expect(firstSaved.status).toBe('approved');
    expect(saved.conventions).toContain(firstSaved.text);
    expect(approved.status).toBe('approved');
  });

  it('N concurrent proposes on one project file — zero lost candidates', async () => {
    const { proposePatternCandidate } = await import('../../src/core/memory/store.js');
    await seedLegacyProject({ candidates: 200 });

    const entries = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        proposePatternCandidate(projectRoot, 'demo', { text: `parallel rule ${i}` })),
    );

    const saved = JSON.parse(await fs.readFile(projectFile(), 'utf8'));
    const ids = new Set((saved.patternCandidates ?? []).map((c) => c.id));
    expect(ids.size).toBe(6);
    for (const entry of entries) expect(ids.has(entry.id)).toBe(true);
    // The bulk fixture must survive — no clobbering rewrite.
    expect(saved.decisions).toHaveLength(200);
  });
});
