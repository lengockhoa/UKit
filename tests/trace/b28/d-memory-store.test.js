// @test-size small
// b28 lane D2 — memory store ownership and source: duplicate managed copies reconcile through provenance to their
// current owner (one pending candidate however often proposed; approval promotes in place with provenance naming the
// candidate record), the supported update/resume path (v1→v2 migration and the update snapshot/restore) keeps
// ownership (project binding, scope) and source (provenance, content) intact, concurrent writers to the persistent
// store serialize on the file lock with no lost update, and accepted/in-flight work stays attributable to its
// original operation (idempotency journal, revision conflict). 4 cases.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolveProjectIdentity } from '../../../src/core/memory/projectIdentity.js';
import { addRecord, loadRecords } from '../../../src/core/memory/storeV2.js';
import { proposePatternCandidate, listPendingPatternCandidates, resolvePatternCandidate } from '../../../src/core/memory/store.js';
import { mutateMemory } from '../../../src/core/memory/mutateMemory.js';
import { buildDefaultRuntimeConfig } from '../../../src/core/runtimeConfig.js';
import { buildRuntimePaths } from '../../../src/core/runtimePaths.js';
import { withAsyncLock } from '../../../template_project/.claude/ukit/runtime/async-lock.mjs';
import { createUpdateSnapshot, restoreUpdateSnapshot } from '../../../src/core/updateSafety.js';

let base; let home; let root; let pid;
const paths = () => buildRuntimePaths(root);

async function mkproj(name) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `ukit-b28d-mem-${name}-`)));
  const proj = path.join(dir, 'proj');
  fs.mkdirSync(proj, { recursive: true });
  fs.writeFileSync(path.join(proj, 'package.json'), JSON.stringify({ name: `proj-${name}` }));
  fs.mkdirSync(path.join(proj, '.ukit/storage'), { recursive: true });
  fs.writeFileSync(path.join(proj, '.ukit/storage/config.json'), JSON.stringify(buildDefaultRuntimeConfig()));
  return { dir, proj };
}

beforeAll(async () => {
  ({ dir: base, proj: root } = await mkproj('main'));
  home = path.join(base, 'home');
  fs.mkdirSync(home);
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs', 'notes.md'), '# notes\n');
  pid = (await resolveProjectIdentity(root, { homeDir: home, mint: true })).projectId;
});
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

describe('duplicate managed copies, update/resume path, concurrency and attribution', () => {
  it('[V5-05:085] proposing the same candidate twice reconciles to one pending copy and approval promotes it in place, provenance naming the candidate record it came from', async () => {
    const text = 'omega deploys go through the release script';
    const first = await proposePatternCandidate(root, pid, { text }, { homeDir: home });
    const second = await proposePatternCandidate(root, pid, { text }, { homeDir: home });
    expect(second.id).toBe(first.id); // the duplicate reconciles to the same managed copy
    const pending = await listPendingPatternCandidates(root, pid, { homeDir: home });
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ id: first.id, text, status: 'pending' });
    // the two managed stores (v2 store + legacy mirror) reconcile to exactly one record for the text:
    // the migrated copy carries provenance naming its legacy source and the shared candidate id.
    const records = await loadRecords(root, { homeDir: home });
    const copies = records.filter((r) => String(r.provenance ?? '').includes('pattern-candidate') && r.text === text);
    expect(copies).toHaveLength(1);
    expect(copies[0]).toMatchObject({ provenance: 'legacy:pattern-candidate', scope: 'task', project_id: pid, meta: { legacyStatus: 'pending', id: first.id } });
    const legacyFile = path.join(paths().projectsDir, `${pid}.json`);
    const legacy = JSON.parse(await fsp.readFile(legacyFile, 'utf8'));
    expect(legacy.patternCandidates.filter((c) => c.id === first.id)).toHaveLength(1);
    // approval: the copy is promoted in place — the current owner record carries provenance naming the candidate.
    const approved = await resolvePatternCandidate(root, pid, first.id, 'approve', { homeDir: home });
    expect(approved).toMatchObject({ id: first.id, status: 'approved' });
    expect(approved._recordId).toBe(copies[0].id);
    const after = await loadRecords(root, { homeDir: home });
    const promoted = after.filter((r) => r.text === text);
    expect(promoted).toHaveLength(1); // still one copy, no duplicate created by the promotion
    expect(promoted[0]).toMatchObject({
      type: 'project_rule', scope: 'repo', project_id: pid,
      provenance: `legacy:pattern-candidate;promoted-from:${copies[0].id}`, trust_tier: 'verified', valid_until: null,
      meta: { legacyStatus: 'approved' },
    });
    expect(await listPendingPatternCandidates(root, pid, { homeDir: home })).toHaveLength(0);
    const legacyAfter = JSON.parse(await fsp.readFile(legacyFile, 'utf8'));
    expect(legacyAfter.patternCandidates.find((c) => c.id === first.id).status).toBe('approved');
  });

  it('[V5-17:252] the v1→v2 migration keeps ownership (project binding, scope) and source (provenance) intact and is idempotent, and the update snapshot/restore leaves memory data untouched while restoring managed files', async () => {
    const { dir, proj } = await mkproj('migrate');
    const homeDir = path.join(dir, 'home');
    fs.mkdirSync(homeDir);
    const id = (await resolveProjectIdentity(proj, { homeDir, mint: true })).projectId;
    // pre-update legacy memory: the formats `ukit update`/resume reads after upgrading.
    fs.mkdirSync(path.join(proj, 'docs/memory'), { recursive: true });
    const legacy = {
      id,
      conventions: ['omega uses pnpm workspaces'],
      activeRules: ['omega tests run with vitest'],
      decisions: [{ what: 'omega ships from the release branch', why: 'signed tags only' }],
      updatedAt: 1700000000000,
      patternCandidates: [],
      sessions: [],
    };
    await fsp.mkdir(pathsOf(proj).projectsDir, { recursive: true });
    await fsp.writeFile(path.join(pathsOf(proj).projectsDir, `${id}.json`), JSON.stringify(legacy));
    const userMemory = { preferences: { 'editor.tabs': 2 }, rules: ['always run typecheck'], updatedAt: 1700000000000 };
    await fsp.mkdir(path.dirname(pathsOf(proj).userMemoryPath), { recursive: true });
    await fsp.writeFile(pathsOf(proj).userMemoryPath, JSON.stringify(userMemory));
    // the supported update path: migration runs lazily on the first read.
    const records = await loadRecords(proj, { homeDir });
    const conv = records.find((r) => r.text === 'omega uses pnpm workspaces');
    expect(conv).toMatchObject({ type: 'project_rule', scope: 'repo', project_id: id, provenance: 'legacy:conventions', created_by: 'migration' });
    expect(records.find((r) => r.text === 'omega tests run with vitest')).toMatchObject({ scope: 'repo', provenance: 'legacy:activeRules', project_id: id });
    expect(records.find((r) => r.text === 'omega ships from the release branch — signed tags only')).toMatchObject({ type: 'derived_fact', provenance: 'legacy:decisions', project_id: id });
    expect(records.find((r) => r.text === 'editor.tabs = 2')).toMatchObject({ scope: 'user', provenance: 'legacy:user-preferences' });
    // resume/read again: no second migration, no duplicate copies, ownership unchanged.
    const again = await loadRecords(proj, { homeDir });
    expect(again).toHaveLength(records.length);
    expect(again.filter((r) => r.text === 'omega uses pnpm workspaces')).toHaveLength(1);

    // the update snapshot/restore cycle around a failed refresh: memory data is not managed content.
    const v2RecordsPath = pathsOf(proj).memoryV2RecordsPath;
    const recordsBefore = await fsp.readFile(v2RecordsPath, 'utf8');
    fs.mkdirSync(path.join(proj, '.claude/ukit/.ukit'), { recursive: true });
    fs.writeFileSync(path.join(proj, '.claude/ukit/.ukit/install.json'), JSON.stringify({ version: '5.2.71', files: ['docs/MEMORY.md'] }));
    fs.writeFileSync(path.join(proj, 'docs/MEMORY.md'), '# MEMORY\n\n- omega notes live here\n');
    const snap = await createUpdateSnapshot({ projectRoot: proj, previousGlobalVersion: '5.2.70' });
    expect(snap.manifest.files.map((f) => f.rel)).toEqual(expect.arrayContaining(['docs/MEMORY.md', '.ukit/storage/config.json']));
    // the update then rewrites managed files and tracks a new one in the (failed) install ledger.
    fs.writeFileSync(path.join(proj, 'docs/MEMORY.md'), '# MEMORY rewritten by update\n');
    fs.writeFileSync(path.join(proj, '.ukit/storage/config.json'), JSON.stringify({ broken: true }));
    fs.writeFileSync(path.join(proj, '.claude/ukit/new-file.txt'), 'created by the failed install');
    fs.writeFileSync(path.join(proj, '.claude/ukit/.ukit/install.json'), JSON.stringify({ version: '5.2.72', files: ['docs/MEMORY.md', '.claude/ukit/new-file.txt'] }));
    const restored = await restoreUpdateSnapshot({ projectRoot: proj, snapshotDir: snap.dir });
    expect(restored.ok).toBe(true);
    expect(await fsp.readFile(path.join(proj, 'docs/MEMORY.md'), 'utf8')).toBe('# MEMORY\n\n- omega notes live here\n');
    expect(JSON.parse(await fsp.readFile(path.join(proj, '.ukit/storage/config.json'), 'utf8'))).toEqual(buildDefaultRuntimeConfig());
    expect(fs.existsSync(path.join(proj, '.claude/ukit/new-file.txt'))).toBe(false);
    // ownership/source data is byte-identical after the update path.
    expect(await fsp.readFile(v2RecordsPath, 'utf8')).toBe(recordsBefore);
    const postUpdate = await loadRecords(proj, { homeDir });
    expect(postUpdate.find((r) => r.text === 'omega uses pnpm workspaces')).toMatchObject({ project_id: id, provenance: 'legacy:conventions' });
    await fs.rmSync(dir, { recursive: true, force: true });
  });

  it('[V5-17:197] two concurrent OS processes writing the persistent store while the lock is held lose nothing: both records land serialized and the store stays valid', async () => {
    const childSrc = path.resolve('src/core/memory/storeV2.js');
    const childCode = (text) => `
      import { addRecord } from ${JSON.stringify(childSrc)};
      import fs from 'node:fs';
      // under node -e argv is [execPath, arg1, ...] — slice(1), not slice(2).
      const [root, homeDir, projectId, markerPath] = process.argv.slice(1);
      // signal the parent that this writer is inside its write attempt, then block on the lock.
      fs.writeFileSync(markerPath, String(process.pid));
      const rec = await addRecord(root, { type: 'project_rule', scope: 'repo', text: ${JSON.stringify(text)}, createdBy: 'tester', projectId }, { homeDir });
      console.log(rec.id);
    `;
    const seed = 'seed rule written before the contention window';
    await addRecord(root, { type: 'project_rule', scope: 'repo', text: seed, createdBy: 'tester', projectId: pid }, { homeDir: home });
    const markerA = path.join(base, 'writer-a.started');
    const markerB = path.join(base, 'writer-b.started');
    // real overlap, event-based: the store lock stays held until BOTH separate processes
    // have signalled that they are inside their write attempt contending for the lock.
    const released = withAsyncLock(paths().memoryV2RecordsPath, { deadlineMs: 8000 }, async () => {
      for (;;) {
        if (fs.existsSync(markerA) && fs.existsSync(markerB)) break;
        await new Promise((r) => setTimeout(r, 25));
      }
      return 'held';
    });
    const env = { ...process.env, NODE_OPTIONS: '' };
    // async spawn: the parent keeps its event loop free so the held lock can actually be released
    // while both child processes are contending for it (real OS-process overlap).
    const run = (text, markerPath) => new Promise((resolve) => {
      const child = spawn(process.execPath, ['--input-type=module', '-e', childCode(text), root, home, pid, markerPath], {
        cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'],
      });
      let out = ''; let err = '';
      child.stdout.on('data', (d) => { out += d; });
      child.stderr.on('data', (d) => { err += d; });
      child.on('close', (status) => resolve({ status, out, err }));
    });
    const [a, b] = await Promise.all([
      run('omega concurrent writer A notes the flaky retry lane', markerA),
      run('omega concurrent writer B notes the flaky retry lane', markerB),
    ]);
    expect((await released)?.value).toBe('held');
    expect(a.status, a.err).toBe(0);
    expect(b.status, b.err).toBe(0);
    expect(a.out.trim()).toBeTruthy();
    expect(b.out.trim()).toBeTruthy();
    expect(a.out.trim()).not.toBe(b.out.trim());
    // the resolved outcome: every write landed, nothing lost, store readable and valid.
    const records = await loadRecords(root, { homeDir: home });
    const texts = records.map((r) => r.text);
    expect(texts).toEqual(expect.arrayContaining([seed,
      'omega concurrent writer A notes the flaky retry lane',
      'omega concurrent writer B notes the flaky retry lane']));
  });

  it('[V5-17:060] accepted and in-flight memory work stays attributable to its original operation: the idempotency journal names op+record, a replay is a duplicate of the same record, and a stale revision is a conflict', async () => {
    const add = (text, envelope = {}) => mutateMemory(
      { kind: 'project', projectRoot: root, homeDir: home },
      {
        op: 'add', actor: 'agent',
        payload: { type: 'project_rule', scope: 'repo', text, createdBy: 'agent', projectId: pid, evidence: [{ kind: 'file', locator: 'docs/notes.md', observed_at: Date.now(), fingerprint: null, trust_tier: 'verified' }] },
        ...envelope,
      },
    );
    const first = await add('omega attribute checks bind writes to their operation', { idempotencyKey: 'op-28d-1' });
    expect(first.status).toBe('ok');
    expect(first.record).toMatchObject({ created_by: 'agent', project_id: pid, scope: 'repo' });
    const journal = JSON.parse(await fsp.readFile(path.join(paths().memoryV2Dir, 'mutation-journal.json'), 'utf8'));
    expect(journal.entries['op-28d-1']).toMatchObject({ op: 'add', recordId: first.record.id });
    expect(typeof journal.entries['op-28d-1'].at).toBe('number');
    // a replayed write is attributed to the original operation: duplicate, same record, no second entry.
    const replay = await add('omega attribute checks bind writes to their operation', { idempotencyKey: 'op-28d-1' });
    expect(replay.status).toBe('duplicate');
    expect(replay.record.id).toBe(first.record.id);
    const journalAfter = JSON.parse(await fsp.readFile(path.join(paths().memoryV2Dir, 'mutation-journal.json'), 'utf8'));
    expect(journalAfter.entries['op-28d-1']).toMatchObject({ op: 'add', recordId: first.record.id });
    // in-flight: a concurrent update armed with the wrong revision cannot clobber the original write.
    const conflict = await mutateMemory(
      { kind: 'project', projectRoot: root, homeDir: home },
      { op: 'update', payload: { id: first.record.id, patch: { text: 'clobber attempt' } }, expectedRevision: 99 },
    );
    expect(conflict).toMatchObject({ status: 'conflict', reason: 'revision-mismatch' });
    const still = await loadRecords(root, { homeDir: home });
    expect(still.find((r) => r.id === first.record.id).text).toBe('omega attribute checks bind writes to their operation');
  });
});

function pathsOf(proj) { return buildRuntimePaths(proj); }
