// Round-5 memory bug regressions. Temp dirs only; no real HOME touched.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { mapLegacySources } from '../../src/core/memory/migrateMapping.js';
import { addRecord } from '../../src/core/memory/storeV2.js';
import { loadMergedRecords } from '../../src/core/memory/userMemory.js';
import { createBackup, restoreBackup } from '../../src/core/memory/storeBackup.js';
import { mutateMemory } from '../../src/core/memory/mutateMemory.js';
import { archiveLegacyEpisodes } from '../../src/core/memory/episodeArchive.js';
import { buildRuntimePaths } from '../../src/core/runtimePaths.js';
import { buildUserPaths } from '../../src/core/userPaths.js';

const tmps = [];
afterEach(() => { for (const d of tmps.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });
const mk = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r5-')); tmps.push(d); return d; };
const disableV2InHome = (homeDir) => {
  const { configPath } = buildUserPaths({ homeDir });
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  fs.writeFileSync(configPath, JSON.stringify({ memoryV2: { enabled: false } }));
};
const seed = (root, homeDir, text = 'rule one for the demo') => addRecord(root, {
  type: 'project_rule', scope: 'repo', text, createdBy: 'tester', projectId: 'p1',
}, { homeDir });

describe('migrateMapping', () => {
  it('a decision without `what` does not become the literal "undefined — why"', () => {
    const { records } = mapLegacySources({ projects: [{ id: 'p', content: { decisions: [{ why: 'because' }] } }] });
    expect(records.some((r) => r.text.includes('undefined'))).toBe(false);
  });
  it('a session with an ISO-string startedAt is migrated, not dropped', () => {
    const { records, plan } = mapLegacySources({
      sessions: [{ session: { taskDescription: 'did a thing', startedAt: '2026-01-01T00:00:00.000Z' } }],
    });
    expect(plan.some((p) => p.reason === 'invalid-record')).toBe(false);
    expect(records).toHaveLength(1);
    expect(Number.isFinite(records[0].created_at)).toBe(true);
  });
});

describe('homeDir propagation', () => {
  it('loadMergedRecords honours the given home config (memoryV2 disabled -> no project records)', async () => {
    const root = mk(); const home = mk();
    await seed(root, home);
    disableV2InHome(home);
    const merged = await loadMergedRecords(root, { homeDir: home });
    expect(merged).toHaveLength(0);
  });
  it('restoreBackup honours the given home config (memoryV2 disabled -> nothing restored)', async () => {
    const root = mk(); const home = mk();
    await seed(root, home);
    const { backupDir } = await createBackup({ projectRoot: root, homeDir: home });
    fs.rmSync(buildRuntimePaths(root).memoryV2RecordsPath);
    disableV2InHome(home);
    const res = await restoreBackup(backupDir, { projectRoot: root, homeDir: home });
    expect(res.restored).toBe(0);
  });
});

describe('mutateMemory', () => {
  it('an update that yields an invalid record is a typed rejection, not a throw', async () => {
    const root = mk(); const home = mk();
    const rec = await seed(root, home);
    const res = await mutateMemory({ kind: 'project', projectRoot: root, homeDir: home },
      { op: 'update', payload: { id: rec.id, patch: { text: '' } } });
    expect(res).toMatchObject({ status: 'rejected', reason: 'invalid-record' });
  });
  it('a null entry in tombstones does not crash add', async () => {
    const root = mk(); const home = mk();
    const p = buildRuntimePaths(root).memoryV2RecordsPath;
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, JSON.stringify({ schemaVersion: 2, generation: 1, tombstones: [null], records: [] }));
    const res = await mutateMemory({ kind: 'project', projectRoot: root, homeDir: home },
      { op: 'add', payload: { type: 'project_rule', scope: 'repo', text: 'fresh rule text', createdBy: 'tester' } });
    expect(res.status).toBe('ok');
  });
});

describe('episodeArchive', () => {
  it('a corrupt archive file is preserved aside, not overwritten', async () => {
    const root = mk(); const home = mk();
    await addRecord(root, {
      type: 'episode', scope: 'session', createdBy: 'tester', projectId: 'p1',
      text: 'Session abc: writeOk, verify=ok, 1 receipts, last command yarn test',
    }, { homeDir: home });
    const v2 = buildRuntimePaths(root).memoryV2Dir;
    fs.mkdirSync(v2, { recursive: true });
    fs.writeFileSync(path.join(v2, 'episodes-archive.json'), '{"records": [GARBAGE-MARKER');
    const res = await archiveLegacyEpisodes(root, { homeDir: home });
    expect(res.status).toBe('ok');
    const found = [];
    const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f); else if (fs.readFileSync(f, 'utf8').includes('GARBAGE-MARKER')) found.push(f);
    } };
    walk(v2);
    expect(found.length).toBe(1);
  });
});
