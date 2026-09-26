// TASK-002 (M06-02, SPEC §5 FR-006, §10, §11) — memory stack end-to-end matrix
// on the real artifact path: fresh install → write/recall, update preserves the
// store, uninstall preserves user memory data + owner files, corrupt v2 doc
// degrades typed (never overwritten, never trusted-empty), concurrent writers
// lose no updates, file-evidence invalidation flags stale, offline decision
// falls back deterministically inside a bounded deadline.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';
import { uninstallUkit } from '../../src/core/uninstall.js';
import { buildRuntimePaths } from '../../src/core/runtimePaths.js';
import { loadRecords, loadRecordsDetailed } from '../../src/core/memory/storeV2.js';
import { mutateMemory } from '../../src/core/memory/mutateMemory.js';
import { resolveRecordFreshness, fileFingerprint } from '../../src/core/memory/memoryFreshness.js';
import { createDecisionClient } from '../../src/decision/client.js';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

let tmpDir;
let projectRoot;

const recordsPath = () => buildRuntimePaths(projectRoot).memoryV2RecordsPath;
const memoryRoot = () => buildRuntimePaths(projectRoot).memoryRoot;

function pathConfig() {
  return {
    projectRoot,
    templatesRoot: path.join(PACKAGE_ROOT, 'template_project'),
    manifestPath: path.join(PACKAGE_ROOT, 'manifests', 'platform.full.yaml'),
    installMetaPath: path.join(projectRoot, '.claude', 'ukit', '.ukit', 'install.json'),
  };
}

async function install() {
  return runInstallPipeline({
    packageVersion: '0.1.0-e2e',
    pathConfig: pathConfig(),
    dryRun: false,
  });
}

async function addFact(text, extra = {}) {
  return mutateMemory(
    { kind: 'project', projectRoot },
    {
      op: 'add',
      payload: {
        type: 'derived_fact',
        scope: 'repo',
        text,
        createdBy: 'memory-e2e',
        ...extra,
      },
      idempotencyKey: `e2e-${text}`,
    },
    { classifyAdd: () => null },
  );
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-memory-e2e-'));
  projectRoot = path.join(tmpDir, 'project');
  await fs.mkdir(projectRoot, { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('memory e2e matrix (M06-02)', { timeout: 120_000 }, () => {
  it('case 1: fresh install leaves the memory store functional — write + recall', async () => {
    await install();

    const res = await addFact('install-e2e-fact');
    expect(res.status).toBe('ok');
    expect(res.record?.text).toBe('install-e2e-fact');

    const records = await loadRecords(projectRoot);
    expect(records.some((r) => r.text === 'install-e2e-fact')).toBe(true);
  });

  it('case 2: update over an existing install preserves the store and its records', async () => {
    await install();
    const first = await addFact('pre-update-fact');
    expect(first.status).toBe('ok');
    const beforeBytes = await fs.readFile(recordsPath(), 'utf8');

    // Reinstall = the update lane (same pipeline, isReinstall path).
    await install();

    const afterBytes = await fs.readFile(recordsPath(), 'utf8');
    expect(afterBytes).toBe(beforeBytes);
    const records = await loadRecords(projectRoot);
    expect(records.some((r) => r.text === 'pre-update-fact')).toBe(true);
  });

  it('case 3: uninstall preserves .ukit/storage/memory user data and owner files', async () => {
    await install();
    const res = await addFact('keep-me-across-uninstall');
    expect(res.status).toBe('ok');
    const ownerBytes = Buffer.from('# Owner rules — never delete.\n', 'utf8');
    await fs.writeFile(path.join(projectRoot, 'PROJECT_IMPORTANT.md'), ownerBytes);

    const result = await uninstallUkit({ projectRoot });
    expect(result.wasInstalled).toBe(true);

    // User memory data survives — it is not a UKit-managed tracked file.
    const doc = JSON.parse(await fs.readFile(recordsPath(), 'utf8'));
    expect(doc.records.some((r) => r.text === 'keep-me-across-uninstall')).toBe(true);
    await expect(fs.stat(memoryRoot())).resolves.toBeTruthy();

    // Owner file is never deleted or moved.
    const preserved = await fs.readFile(path.join(projectRoot, 'PROJECT_IMPORTANT.md'));
    expect(preserved.equals(ownerBytes)).toBe(true);

    // Managed files really were removed (this was a real uninstall).
    await expect(fs.access(path.join(projectRoot, '.claude', 'commands', 'ukit.md')))
      .rejects.toThrow();
  });

  it('case 4: corrupt v2 doc → typed corrupt state, bytes untouched, never trusted-empty', async () => {
    await install();
    const corruptBytes = Buffer.from('{{{{ not json at all', 'utf8');
    await fs.mkdir(path.dirname(recordsPath()), { recursive: true });
    await fs.writeFile(recordsPath(), corruptBytes);

    const detailed = await loadRecordsDetailed(projectRoot);
    expect(detailed.state).toBe('corrupt');
    expect(detailed.records).toEqual([]);

    // Read path never writes — the corrupt file stays byte-identical.
    expect((await fs.readFile(recordsPath())).equals(corruptBytes)).toBe(true);

    // A write attempt fails typed — never silently proceeds on an empty store.
    const res = await addFact('must-not-land');
    expect(res.status).toBe('corrupt');
    expect((await fs.readFile(recordsPath())).equals(corruptBytes)).toBe(true);
    const after = await loadRecordsDetailed(projectRoot);
    expect(after.state).toBe('corrupt');
  });

  it('case 5: two concurrent writers lose no updates (locked RMW)', async () => {
    await install();
    const writers = Array.from({ length: 8 }, (_, i) =>
      addFact(`concurrent-fact-${i}`));
    const results = await Promise.all(writers);
    for (const res of results) {
      expect(res.status).toBe('ok');
    }
    const records = await loadRecords(projectRoot);
    const texts = new Set(records.map((r) => r.text));
    for (let i = 0; i < 8; i += 1) {
      expect(texts.has(`concurrent-fact-${i}`)).toBe(true);
    }
  });

  it('case 5b: concurrent writers across processes lose no updates', async () => {
    await install();
    const childCode = `
      import { mutateMemory } from '${PACKAGE_ROOT.split(path.sep).join('/')}/src/core/memory/mutateMemory.js';
      const root = process.env.UKIT_TEST_ROOT;
      const base = Number(process.env.UKIT_TEST_BASE);
      for (let i = 0; i < 4; i += 1) {
        const res = await mutateMemory(
          { kind: 'project', projectRoot: root },
          { op: 'add',
            payload: { type: 'derived_fact', scope: 'repo',
              text: 'proc-fact-' + base + '-' + i, createdBy: 'e2e-child' },
            idempotencyKey: 'proc-' + base + '-' + i },
          { classifyAdd: () => null },
        );
        if (res?.status !== 'ok') {
          console.error('child add failed: ' + JSON.stringify(res));
          process.exit(2);
        }
      }
    `;
    const runChild = (base) => new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ['--input-type=module', '-e', childCode], {
        env: { ...process.env, UKIT_TEST_ROOT: projectRoot, UKIT_TEST_BASE: String(base) },
        stdio: ['ignore', 'ignore', 'pipe'],
      });
      let err = '';
      child.stderr.on('data', (d) => { err += d; });
      child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`child ${base} exited ${code}: ${err}`))));
      child.on('error', reject);
    });

    await Promise.all([runChild(0), runChild(1)]);

    const records = await loadRecords(projectRoot);
    const texts = new Set(records.map((r) => r.text));
    for (const base of [0, 1]) {
      for (let i = 0; i < 4; i += 1) {
        expect(texts.has(`proc-fact-${base}-${i}`)).toBe(true);
      }
    }
  });

  it('case 6: evidence file change between recalls → stale (cache-key bust)', async () => {
    await install();
    const evidenceRel = 'src/evidence.js';
    const evidenceAbs = path.join(projectRoot, evidenceRel);
    await fs.mkdir(path.dirname(evidenceAbs), { recursive: true });
    await fs.writeFile(evidenceAbs, 'export const v = 1;\n', 'utf8');
    const fp = await fileFingerprint(evidenceAbs);
    expect(fp).toBeTruthy();

    const res = await addFact('evidence-bound-fact', {
      evidence: [{
        kind: 'file',
        locator: evidenceRel,
        observed_at: Date.now(),
        fingerprint: fp,
        trust_tier: 'verified',
      }],
    });
    expect(res.status).toBe('ok');

    const fresh = await resolveRecordFreshness(res.record, { projectRoot });
    expect(fresh.state).toBe('fresh');

    // Modify the evidence file — the next recall must not serve a stale hit.
    await fs.writeFile(evidenceAbs, 'export const v = 2; // changed\n', 'utf8');
    const stale = await resolveRecordFreshness(res.record, { projectRoot });
    expect(stale.state).toBe('stale');
    expect(stale.detail).toBe('file-changed');
  });

  it('case 7: offline decision — unreachable gateway degrades typed, bounded, no hang', async () => {
    // Reserve then release a port so nothing listens on it (ECONNREFUSED).
    const port = await new Promise((resolve, reject) => {
      const srv = net.createServer();
      srv.once('error', reject);
      srv.listen(0, '127.0.0.1', () => {
        const p = srv.address().port;
        srv.close(() => resolve(p));
      });
    });

    const client = createDecisionClient({
      config: { decisionPlane: { enabled: true, timeoutMs: 800 } },
      env: { UKIT_DECISION_BASE_URL: `http://127.0.0.1:${port}`, UKIT_DECISION_API_KEY: 'test-key' },
      projectRoot,
      homeDir: path.join(tmpDir, 'home'),
    });

    const started = Date.now();
    const result = await client.requestBatch({
      statePacket: { goal: 'pick a candidate' },
      questions: [{
        decisionKey: 'rank',
        kind: 'choice',
        instruction: 'pick the best candidate',
        candidates: ['a', 'b'],
      }],
      deadlineMs: 800,
    });
    const elapsed = Date.now() - started;

    expect(result.status).toBe('unavailable');
    expect(result.fallbackCode).toBe('transport-error');
    expect(result.answers).toEqual([]);
    expect(elapsed).toBeLessThan(10_000);
  });

  it('case 7b: offline decision — hanging gateway aborts at the deadline', async () => {
    const client = createDecisionClient({
      config: { decisionPlane: { enabled: true, timeoutMs: 300 } },
      env: { UKIT_DECISION_BASE_URL: 'http://127.0.0.1:1', UKIT_DECISION_API_KEY: 'test-key' },
      projectRoot,
      homeDir: path.join(tmpDir, 'home'),
      // Transport that never resolves — only the client's own deadline can
      // bound the call.
      transport: (url, init) => new Promise((resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          const err = new Error('aborted');
          err.name = 'AbortError';
          reject(err);
        });
      }),
    });

    const started = Date.now();
    const result = await client.requestBatch({
      statePacket: { goal: 'pick a candidate' },
      questions: [{
        decisionKey: 'rank',
        kind: 'choice',
        instruction: 'pick the best candidate',
        candidates: ['a', 'b'],
      }],
      deadlineMs: 300,
    });
    const elapsed = Date.now() - started;

    expect(result.status).toBe('timeout');
    expect(result.fallbackCode).toBe('deadline-exceeded');
    expect(elapsed).toBeLessThan(5_000);
  });

  it('case 8: secret-bearing write is rejected even while the store is healthy', async () => {
    await install();
    const res = await mutateMemory(
      { kind: 'project', projectRoot },
      {
        op: 'add',
        payload: {
          type: 'derived_fact',
          scope: 'repo',
          text: 'token is sk-proj-AbCdEfGhIjKlMnOpQrStUvWx12345678 ok',
          createdBy: 'memory-e2e',
        },
        idempotencyKey: 'e2e-secret',
      },
      { classifyAdd: () => null },
    );
    expect(res.status).toBe('rejected');
    expect(res.reason).toBe('secret-detected');
    // Leak-safety: labels only, never the secret value.
    expect(JSON.stringify(res)).not.toContain('sk-proj-AbCdEfGhIjKlMnOpQrStUvWx12345678');

    const records = await loadRecords(projectRoot);
    expect(records.some((r) => (r.text ?? '').includes('sk-proj-'))).toBe(false);
  });
});
