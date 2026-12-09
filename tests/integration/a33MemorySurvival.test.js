// A33 / V5-17 — memory survives the project-refresh half of `ukit update`.
// `ukit update` = `npm install -g` + `ukit install` in the project; the first
// half needs the network and mutates the machine, so it is not run here. The
// second half is exactly the CLI install re-run, executed for real (child
// process, temp HOME, temp git project) over a store holding active, forgotten,
// superseded and legacy-v1-shape memory.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { mutateMemory } from '../../src/core/memory/mutateMemory.js';
import { loadRecordsDetailed } from '../../src/core/memory/storeV2.js';
import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';
import { buildRuntimePaths } from '../../src/core/runtimePaths.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BIN = path.join(REPO, 'bin', 'ukit');
const LEGACY = path.join(REPO, 'tests/fixtures/memory-baseline/legacy-v1/repo/.ukit/storage/memory');

let tmp;
let home;
let root;
let ids;
let before;
let projectIdBefore;
let legacyIdsBefore;

function ukit(...args) {
  const r = spawnSync(process.execPath, [BIN, ...args], {
    cwd: root,
    encoding: 'utf8',
    timeout: 120_000,
    env: {
      PATH: process.env.PATH, HOME: home, USERPROFILE: home,
      UKIT_CODEX_PLUGIN: 'off', UKIT_NO_UPDATE_CHECK: '1',
    },
  });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

const add = (text, extra = {}, classifyAdd = () => null) => mutateMemory(
  { kind: 'project', projectRoot: root, homeDir: home },
  { op: 'add', payload: { type: 'derived_fact', scope: 'repo', text, createdBy: 'a33', projectId: projectIdBefore, ...extra }, idempotencyKey: `a33-${text}` },
  { classifyAdd },
);

const snapshot = async () => {
  const { state, records } = await loadRecordsDetailed(root, { homeDir: home });
  return { state, byId: Object.fromEntries(records.map((r) => [r.id, r])) };
};

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-a33-'));
  home = path.join(tmp, 'home');
  root = path.join(tmp, 'project');
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(root, { recursive: true });
  spawnSync('git', ['init', '-q'], { cwd: root });
  expect(ukit('install', '--tools=claude').status).toBe(0);

  // Older store shape: legacy v1 files that only exist in the pre-v2 layout.
  const mem = buildRuntimePaths(root).memoryRoot;
  fs.mkdirSync(path.join(mem, 'projects'), { recursive: true });
  fs.copyFileSync(path.join(LEGACY, 'projects', 'demo.json'), path.join(mem, 'projects', 'demo.json'));
  projectIdBefore = (await resolveProjectIdentity(root, { homeDir: home }))?.projectId;
  const keep = await add('a33 keeps the zebra deployment checklist in docs');
  const old = await add('a33 deploy target is the legacy walrus cluster');
  const next = await add('a33 deploy target is the new walrus cluster', { supersedes: [old.record.id] },
    () => ({ action: 'SUPERSEDE', targetId: old.record.id }));
  const gone = await add('a33 forgettable narwhal credential rotation note');
  ids = { keep: keep.record.id, old: old.record.id, next: next.record.id, gone: gone.record.id };
  expect(ukit('memory', 'forget', ids.gone).status).toBe(0);

  before = await snapshot();

  legacyIdsBefore = Object.keys(before.byId);

  // "update" project refresh, twice (idempotent), against the populated store.
  expect(ukit('install', '--tools=claude').status).toBe(0);
  expect(ukit('install', '--tools=claude').status).toBe(0);
}, 360_000);

afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('A33 memory survival across update', { timeout: 120_000 }, () => {
  it('setup produced active, superseded and forgotten records', () => {
    expect(before.byId[ids.keep].status).toBe('active');
    expect(before.byId[ids.old].status).toBe('archived');
    expect(before.byId[ids.old].superseded_by).toBe(ids.next);
    expect(before.byId[ids.gone].status).toBe('archived');
    expect(projectIdBefore).toBeTruthy();
  });

  it('every pre-update record survives with identical content', async () => {
    const after = await snapshot();
    for (const id of legacyIdsBefore) {
      expect(after.byId[id], id).toBeTruthy();
      expect(after.byId[id].text).toBe(before.byId[id].text);
      expect(after.byId[id].status).toBe(before.byId[id].status);
    }
  });

  it('forgotten stays forgotten after update', async () => {
    const after = await snapshot();
    expect(after.byId[ids.gone].status).toBe('archived');
    const recall = ukit('memory', 'recall', 'narwhal credential rotation');
    expect(recall.out).not.toContain('narwhal');
  });

  it('supersession links are preserved', async () => {
    const after = await snapshot();
    expect(after.byId[ids.old].superseded_by).toBe(ids.next);
    expect(after.byId[ids.next].supersedes).toEqual([ids.old]);
    expect(after.byId[ids.next].status).toBe('active');
  });

  it('project id is unchanged', async () => {
    const identity = await resolveProjectIdentity(root, { homeDir: home, mint: false });
    expect(identity?.projectId).toBe(projectIdBefore);
  });

  it('CLI recall returns the active record after update', () => {
    const recall = ukit('memory', 'recall', 'zebra deployment checklist');
    expect(recall.status).toBe(0);
    expect(recall.out).toContain('zebra');
  });

  it('CLI recall serves the superseding record, not the superseded one', () => {
    const recall = ukit('memory', 'recall', 'deploy target walrus cluster');
    expect(recall.out).toContain('new walrus');
    expect(recall.out).not.toContain('legacy walrus');
  });

  it('older v1-shape store is migrated on the first v2 read after update', async () => {
    const after = await snapshot();
    expect(after.state).toBe('ok');
    const texts = Object.values(after.byId).map((r) => r.text).join('\n');
    expect(texts).toContain('use ESM modules everywhere');
    const marker = path.join(buildRuntimePaths(root).memoryV2Dir, 'migrated-from-v1.json');
    expect(fs.existsSync(marker)).toBe(true);
  });
});
