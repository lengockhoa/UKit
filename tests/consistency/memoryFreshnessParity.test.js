import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// TASK-004 (M05-01, FR-008): the shipped runtime mirror must resolve the
// identical freshness verdicts as src/core/memory/memoryFreshness.js on the
// shared fs-fingerprint matrix — self-contained, no src/ import — and both
// shipped mirrors label v2 record snippets [stale]/[unknown].
import * as srcFreshness from '../../src/core/memory/memoryFreshness.js';
import * as mirrorFreshness from '../../template_project/.claude/ukit/runtime/memory-freshness.mjs';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const REINJECT_SCRIPT = path.join(
  PACKAGE_ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'reinject-context.mjs',
);
const ROUTE_TASK_SCRIPT = path.join(
  PACKAGE_ROOT, 'template_project', '.claude', 'ukit', 'index', 'route-task.mjs',
);

let tmp;

function baseRecord(overrides = {}) {
  return {
    id: 'mem_abcdef123456',
    type: 'derived_fact',
    scope: 'repo',
    status: 'active',
    text: 'demo',
    created_at: 1000,
    revision: 1,
    evidence: [],
    ...overrides,
  };
}

async function writeTmp(rel, content = 'x') {
  const abs = path.join(tmp, rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, content);
  return abs;
}

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-fresh-parity-'));
});

afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(tmp, { recursive: true, force: true });
});

describe('memory-freshness mirror — unit verdicts', () => {
  it('1. file evidence + matching fs: fingerprint → fresh', async () => {
    const abs = await writeTmp('src/x.js', 'code');
    const fp = await mirrorFreshness.fileFingerprint(abs);
    const rec = baseRecord({
      evidence: [{ kind: 'file', locator: 'src/x.js', observed_at: 1, fingerprint: fp }],
    });
    const res = await mirrorFreshness.resolveRecordFreshness(rec, { projectRoot: tmp });
    expect(res.state).toBe('fresh');
  });

  it('2. file deleted → stale/file-missing', async () => {
    const rec = baseRecord({
      evidence: [{ kind: 'file', locator: 'gone.js', observed_at: 1, fingerprint: 'fs:1:1' }],
    });
    const res = await mirrorFreshness.resolveRecordFreshness(rec, { projectRoot: tmp });
    expect(res).toEqual({ state: 'stale', detail: 'file-missing' });
  });

  it('3. file modified after fingerprint → stale/file-changed', async () => {
    const abs = await writeTmp('f.js', 'a');
    const fp = await mirrorFreshness.fileFingerprint(abs);
    await fs.appendFile(abs, 'more-content');
    const rec = baseRecord({
      evidence: [{ kind: 'file', locator: 'f.js', observed_at: 1, fingerprint: fp }],
    });
    const res = await mirrorFreshness.resolveRecordFreshness(rec, { projectRoot: tmp });
    expect(res).toEqual({ state: 'stale', detail: 'file-changed' });
  });

  it('4. non-file evidence → unknown (no watermarks shipped)', async () => {
    const rec = baseRecord({
      evidence: [{ kind: 'command', locator: 'abc123', observed_at: 1 }],
    });
    const res = await mirrorFreshness.resolveRecordFreshness(rec, { projectRoot: tmp });
    expect(res.state).toBe('unknown');
  });
});

describe('memory-freshness parity — mirror ≡ src on shared matrix', () => {
  it('7. identical {state, detail} for every shared case', async () => {
    const freshAbs = await writeTmp('keep.js', 'stable');
    const freshFp = await srcFreshness.fileFingerprint(freshAbs);
    const changedAbs = await writeTmp('changed.js', 'v1');
    const changedFp = await srcFreshness.fileFingerprint(changedAbs);
    await fs.appendFile(changedAbs, 'v2');

    const matrix = [
      baseRecord({
        evidence: [{ kind: 'file', locator: 'keep.js', observed_at: 1, fingerprint: freshFp }],
      }),
      baseRecord({
        evidence: [{ kind: 'file', locator: 'missing.js', observed_at: 1, fingerprint: 'fs:1:1' }],
      }),
      baseRecord({
        evidence: [{ kind: 'file', locator: 'changed.js', observed_at: 1, fingerprint: changedFp }],
      }),
      baseRecord({
        evidence: [{ kind: 'file', locator: '../outside.js', observed_at: 1, fingerprint: 'fs:1:1' }],
      }),
      baseRecord({ evidence: [] }),
      baseRecord({
        evidence: [{ kind: 'command', locator: 'deadbeef', observed_at: 1 }],
      }),
      baseRecord({
        evidence: [
          { kind: 'file', locator: 'keep.js', observed_at: 1, fingerprint: freshFp },
          { kind: 'file', locator: 'missing.js', observed_at: 1, fingerprint: 'fs:1:1' },
        ],
      }),
    ];

    for (const [index, rec] of matrix.entries()) {
      // Src resolver called WITHOUT watermarks — the shipped-runtime
      // equivalent input surface (FR-008).
      const src = await srcFreshness.resolveRecordFreshness(rec, { projectRoot: tmp });
      const mirror = await mirrorFreshness.resolveRecordFreshness(rec, { projectRoot: tmp });
      expect(mirror, `case ${index}`).toEqual(src);
    }
  });

  it('8. malformed record / unreadable evidence → unknown, never rejects', async () => {
    const malformed = [
      null,
      undefined,
      'not-a-record',
      { evidence: 'nope' },
      { evidence: [null, 42, { kind: 'file' }] },
      { evidence: [{ kind: 'file', locator: 123, fingerprint: {} }] },
    ];
    for (const rec of malformed) {
      const res = await mirrorFreshness.resolveRecordFreshness(rec, { projectRoot: tmp });
      expect(res.state).toBe('unknown');
    }
    // Non-file at the locator path → stale/file-missing (same as src).
    const dirOnly = path.join(tmp, 'a-dir');
    await fs.mkdir(dirOnly);
    const rec = baseRecord({
      evidence: [{ kind: 'file', locator: 'a-dir', observed_at: 1, fingerprint: 'fs:1:1' }],
    });
    const res = await mirrorFreshness.resolveRecordFreshness(rec, { projectRoot: tmp });
    expect(res).toEqual({ state: 'stale', detail: 'file-missing' });
  });

  it('C90-07 symlink defense — an in-project symlink to an outside target is unverifiable on BOTH resolvers', async (t) => {
    if (process.platform === 'win32') return t.skip('symlink fixture is POSIX-only');
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-outside-'));
    const outsideFile = path.join(outside, 'passwd-like');
    await fs.writeFile(outsideFile, 'root:x:0:0');
    try {
      await fs.symlink(outsideFile, path.join(tmp, 'escape'));
      const escaped = baseRecord({
        evidence: [{ kind: 'file', locator: 'escape', observed_at: 1, fingerprint: 'fs:1:1' }],
      });
      const escapedSha = baseRecord({
        evidence: [{ kind: 'file', locator: 'escape', observed_at: 1, fingerprint: 'sha1:0'.padEnd(41, '0') }],
      });
      for (const rec of [escaped, escapedSha]) {
        const src = await srcFreshness.resolveRecordFreshness(rec, { projectRoot: tmp });
        const mirror = await mirrorFreshness.resolveRecordFreshness(rec, { projectRoot: tmp });
        expect(mirror).toEqual(src);
        expect(mirror).toEqual({ state: 'unknown', detail: 'locator-unverifiable' });
      }
      // Positive control: a symlink that stays INSIDE projectRoot resolves
      // normally — the defense is containment, not a blanket symlink refusal.
      // projectRoot itself may sit behind a symlink (macOS /var → /private/var),
      // so the containment check runs against the realpath'd root here.
      const realTmp = await fs.realpath(tmp);
      const inside = await writeTmp('real.js', 'stable');
      await fs.symlink(inside, path.join(tmp, 'link.js'));
      const fp = await srcFreshness.fileFingerprint(inside);
      const linked = baseRecord({
        evidence: [{ kind: 'file', locator: 'link.js', observed_at: 1, fingerprint: fp }],
      });
      const src = await srcFreshness.resolveRecordFreshness(linked, { projectRoot: realTmp });
      const mirror = await mirrorFreshness.resolveRecordFreshness(linked, { projectRoot: realTmp });
      expect(mirror).toEqual(src);
      expect(mirror.state).toBe('fresh');
    } finally {
      await fs.rm(outside, { recursive: true, force: true });
    }
  });

  it('mirror is self-contained — no src/ import', async () => {
    const source = await fs.readFile(
      path.join(PACKAGE_ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'memory-freshness.mjs'),
      'utf8',
    );
    expect(source).not.toMatch(/from\s+['"][^'"]*src\//);
    expect(source).not.toMatch(/import\s*\(/);
  });
});

// ---- case 9: shipped-runtime snippet labels ----

const PROJECT_ID = 'demo-project';

function makeRouteRecord(overrides = {}) {
  return {
    id: `mem_${Math.random().toString(16).slice(2, 14).padEnd(12, '0')}`,
    type: 'project_rule',
    scope: 'repo',
    text: 'default record text',
    provenance: null,
    source_fingerprint: null,
    confidence: 1.0,
    created_by: 'test',
    created_at: Date.now(),
    valid_until: null,
    status: 'active',
    project_id: PROJECT_ID,
    meta: {},
    ...overrides,
  };
}

async function seedRuntimeRoot(name) {
  const root = path.join(tmp, name);
  await fs.mkdir(path.join(root, '.ukit', 'storage', 'memory', 'v2'), { recursive: true });
  await fs.mkdir(path.join(root, '.ukit', 'storage', 'cache'), { recursive: true });
  await fs.mkdir(path.join(root, '.claude', 'ukit'), { recursive: true });
  await fs.writeFile(
    path.join(root, 'package.json'),
    JSON.stringify({ name: PROJECT_ID }, null, 2) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(root, '.ukit', 'storage', 'config.json'),
    JSON.stringify({ memory: { enabled: true, progressiveRetrieval: true, maxInjectionTokens: 200 } }),
    'utf8',
  );
  await fs.writeFile(
    path.join(root, '.claude', 'ukit', 'skill-router-state.json'),
    JSON.stringify({
      ts: Date.now(),
      routingContext: {
        taskType: 'non-trivial',
        promptText: 'idempotent checkout rule',
        lastExplicitUserPromptText: 'idempotent checkout rule',
      },
    }),
    'utf8',
  );
  return root;
}

// Registry-backed project binding: repo-scoped records are denied unless the
// resolved projectId matches, so tests mint a registry entry under a temp
// HOME (os.homedir is spied for in-process routeTask; env for the reinject
// subprocess).
async function seedRegistry(root) {
  const homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-fresh-home-'));
  const realRoot = await fs.realpath(root);
  await fs.mkdir(path.join(homeDir, '.ukit', 'storage', 'projects'), { recursive: true });
  await fs.writeFile(
    path.join(homeDir, '.ukit', 'storage', 'projects', 'registry.json'),
    JSON.stringify({
      schemaVersion: 1,
      projects: {
        [PROJECT_ID]: {
          roots: [realRoot],
          gitCommonDirs: [],
          aliases: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      },
      aliasIndex: {},
    }, null, 2),
    'utf8',
  );
  return homeDir;
}

async function writeV2Records(root, records) {
  const recordsPath = path.join(root, '.ukit', 'storage', 'memory', 'v2', 'records.json');
  await fs.writeFile(recordsPath, JSON.stringify({ schemaVersion: 2, records }, null, 2) + '\n', 'utf8');
}

function runReinject(root, homeDir) {
  // input:'' closes stdin — the hook reads it to EOF when not a TTY.
  return execFileSync(process.execPath, [REINJECT_SCRIPT], {
    cwd: root,
    env: { ...process.env, CLAUDE_PROJECT_DIR: root, HOME: homeDir, USERPROFILE: homeDir },
    encoding: 'utf8',
    timeout: 20_000,
    input: '',
  });
}

describe('shipped mirrors — record snippet freshness labels', () => {
  it('9a. route-task labels [stale] when evidence file deleted; unlabeled when fresh', async () => {
    const { routeTask } = await import(pathToFileURL(ROUTE_TASK_SCRIPT).href);

    const staleRoot = await seedRuntimeRoot('route-stale');
    const staleHome = await seedRegistry(staleRoot);
    await writeV2Records(staleRoot, [
      makeRouteRecord({
        id: 'mem_stale0000001',
        text: 'idempotent checkout rule',
        evidence: [{ kind: 'file', locator: 'gone.js', observed_at: 1, fingerprint: 'fs:1:1' }],
      }),
    ]);
    vi.spyOn(os, 'homedir').mockReturnValue(staleHome);
    const staleResult = await routeTask(
      { rootDir: staleRoot, promptText: 'idempotent checkout rule', adapter: 'claude', commandNamespace: '.claude' },
      { deadlineMs: 20_000 },
    );
    const staleLine = staleResult.previousContext?.line ?? '';
    expect(staleLine).toContain('idempotent checkout rule');
    expect(staleLine).toContain('[stale]');

    const freshRoot = await seedRuntimeRoot('route-fresh');
    const freshHome = await seedRegistry(freshRoot);
    const evidenceAbs = path.join(freshRoot, 'keep.js');
    await fs.writeFile(evidenceAbs, 'stable');
    const fp = await mirrorFreshness.fileFingerprint(evidenceAbs);
    await writeV2Records(freshRoot, [
      makeRouteRecord({
        id: 'mem_fresh0000001',
        text: 'idempotent checkout rule',
        evidence: [{ kind: 'file', locator: 'keep.js', observed_at: 1, fingerprint: fp }],
      }),
    ]);
    vi.spyOn(os, 'homedir').mockReturnValue(freshHome);
    const freshResult = await routeTask(
      { rootDir: freshRoot, promptText: 'idempotent checkout rule', adapter: 'claude', commandNamespace: '.claude' },
      { deadlineMs: 20_000 },
    );
    const freshLine = freshResult.previousContext?.line ?? '';
    expect(freshLine).toContain('idempotent checkout rule');
    expect(freshLine).not.toContain('[stale]');
    expect(freshLine).not.toContain('[unknown]');
  });

  it('9b. reinject-context labels [stale] when evidence file deleted', { timeout: 30_000 }, async () => {
    const root = await seedRuntimeRoot('reinject-stale');
    const homeDir = await seedRegistry(root);
    await writeV2Records(root, [
      makeRouteRecord({
        id: 'mem_stale0000002',
        text: 'idempotent checkout rule',
        evidence: [{ kind: 'file', locator: 'gone.js', observed_at: 1, fingerprint: 'fs:1:1' }],
      }),
    ]);
    const output = await runReinject(root, homeDir);
    expect(output).toContain('idempotent checkout rule');
    expect(output).toContain('[stale]');
  });
});
