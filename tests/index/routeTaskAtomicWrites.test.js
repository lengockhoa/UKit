// CX-8 (TASK-001) — route-task.mjs shared-state writes must be atomic (tmp+rename)
// and serialized under the owner-token lock protocol used by the claude/omp
// writers. Pre-fix the codex writer used a bare fs.writeFile on
// skill-router-state.json and an unlocked read-modify-write on route-audit.json:
// torn reads parsed as `{}` (premature Stop release) and concurrent writers lost
// audit entries.
import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const routeTaskSourcePath = path.join(repoRoot, 'template_project', '.claude', 'ukit', 'index', 'route-task.mjs');
const loadRouteTaskModule = () => import('../../template_project/.claude/ukit/index/route-task.mjs');

let workRoot;

beforeEach(async () => {
  workRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-route-atomic-'));
});

afterEach(async () => {
  await fs.rm(workRoot, { recursive: true, force: true });
});

function auditEntry(requestKey, extra = {}) {
  return {
    ts: Date.now(),
    source: 'task-route',
    requestKey,
    adapter: 'codex',
    promptFingerprint: `fp-${requestKey}`,
    targetFile: 'src/app.js',
    taskType: 'simple',
    executionMode: 'local-fix',
    nextActionType: 'edit',
    nextMilestone: null,
    repeatCount: 0,
    rescueMode: null,
    wideningBlocked: null,
    ...extra,
  };
}

// A live foreign holder: fresh mtime + owner stamped with the pid of a real
// child process kept alive for the test's duration. Post-RC-4 the async lock
// reclaims a same-pid owner with no in-process holder inside the acquisition
// budget, so stamping our own pid let withAsyncLock steal the "foreign" lock
// ~600ms in. A live foreign pid with no pstart stamp is never reclaimed.
async function holdLockExternally(filePath) {
  const lockPath = `${filePath}.lock`;
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
    stdio: 'ignore',
  });
  await new Promise((resolve, reject) => {
    child.once('spawn', resolve);
    child.once('error', reject);
  });
  child.unref();
  await fs.mkdir(lockPath, { recursive: true });
  await fs.writeFile(
    path.join(lockPath, 'owner'),
    `${JSON.stringify({ pid: child.pid, token: 'external-holder', ts: Date.now() })}\n`,
    'utf8',
  );
  return { lockPath, child };
}

describe('CX-8: route-task shared-state writes are atomic and locked', () => {
  it('state write produces a complete parseable JSON document', async () => {
    const { writeJsonAtomic } = await loadRouteTaskModule();
    expect(typeof writeJsonAtomic).toBe('function');

    const statePath = path.join(workRoot, '.claude', 'ukit', 'skill-router-state.json');
    const state = {
      ts: Date.now(),
      source: 'task-route',
      requestKey: 'req-1',
      sessionId: 'sess-1',
      routeSummary: { executionMode: 'local-fix' },
      fingerprint: 'fp',
    };
    await writeJsonAtomic(statePath, state);

    const parsed = JSON.parse(await fs.readFile(statePath, 'utf8'));
    expect(parsed).toEqual(state);
    // No torn-write debris: tmp files must be renamed away, never left behind.
    const siblings = await fs.readdir(path.dirname(statePath));
    expect(siblings.filter((name) => name.includes('.tmp-'))).toEqual([]);
  });

  it('serializes concurrent route-audit writers without losing updates', async () => {
    const { appendRouteAuditEntry } = await loadRouteTaskModule();
    expect(typeof appendRouteAuditEntry).toBe('function');

    const auditPath = path.join(workRoot, '.ukit', 'storage', 'cache', 'route-audit.json');
    const writers = Array.from({ length: 16 }, (_, index) =>
      appendRouteAuditEntry(auditPath, auditEntry(`req-${index}`)));
    await Promise.all(writers);

    const parsed = JSON.parse(await fs.readFile(auditPath, 'utf8'));
    const keys = new Set((parsed.entries ?? []).map((entry) => entry.requestKey));
    for (let index = 0; index < 16; index += 1) {
      expect(keys.has(`req-${index}`), `lost audit entry req-${index}`).toBe(true);
    }
  });

  it('fails closed on the state write when the lock is held by a live holder', async () => {
    const { persistSharedRouteState } = await loadRouteTaskModule();
    expect(typeof persistSharedRouteState).toBe('function');

    const statePath = path.join(workRoot, '.claude', 'ukit', 'skill-router-state.json');
    const { lockPath, child } = await holdLockExternally(statePath);
    try {
      await persistSharedRouteState(statePath, { ts: Date.now(), requestKey: 'req-blocked' });
      // Fail-closed: a busy lock skips the write — it must NOT write unlocked.
      await expect(fs.access(statePath)).rejects.toThrow();
    } finally {
      child.kill('SIGKILL');
      await fs.rm(lockPath, { recursive: true, force: true });
    }
  });

  it('keeps a route-audit entry staged when the merge lock stays busy', async () => {
    const { appendRouteAuditEntry } = await loadRouteTaskModule();
    expect(typeof appendRouteAuditEntry).toBe('function');

    const auditPath = path.join(workRoot, '.ukit', 'storage', 'cache', 'route-audit.json');
    const { lockPath, child } = await holdLockExternally(auditPath);
    try {
      await appendRouteAuditEntry(auditPath, auditEntry('req-staged'));
      // Fail-closed on the merge, but the entry is staged in the append-only
      // sidecar so the next locked merge (or the exit fold) cannot lose it.
      const sidecar = await fs.readFile(`${auditPath}.unlocked.jsonl`, 'utf8');
      expect(sidecar).toContain('req-staged');
    } finally {
      child.kill('SIGKILL');
      await fs.rm(lockPath, { recursive: true, force: true });
    }
  });

  it('uses tmp+rename and the owner-token lock instead of bare fs.writeFile', async () => {
    const source = await fs.readFile(routeTaskSourcePath, 'utf8');
    // The shared-state writer must be atomic: tmp file + rename, never a bare
    // writeFile on the destination path (the torn-read class from CX-8).
    expect(source).not.toMatch(/await fs\.writeFile\(\s*filePath/);
    expect(source).toMatch(/fs\.rename\(/);
    // Both writes must serialize under the established owner-token lock
    // (async-lock.mjs is protocol-compatible with token-utils withFileLock).
    expect(source).toContain('withAsyncLock');
    expect(source).toContain('../runtime/async-lock.mjs');
  });
});
