// CX-8 (TASK-001) — route-task.mjs shared-state writes must be atomic (tmp+rename)
// and serialized under the owner-token lock protocol used by the claude/omp
// writers. Pre-fix the codex writer used a bare fs.writeFile on
// skill-router-state.json and an unlocked read-modify-write on route-audit.json:
// torn reads parsed as `{}` (premature Stop release) and concurrent writers lost
// audit entries.
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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

  it('rejects a stale session writer after a newer route commits', async () => {
    const { persistSharedRouteState } = await loadRouteTaskModule();
    const statePath = path.join(workRoot, '.claude/ukit/skill-router-state.json');
    const sidecar = path.join(workRoot, '.ukit/storage/cache/route-state/sess-1.json');
    await fs.mkdir(path.dirname(sidecar), { recursive: true });
    const initial = { sessionId: 'sess-1', taskInstanceId: 'old', routeGeneration: 'old' };
    await fs.writeFile(sidecar, JSON.stringify(initial));
    const observed = await fs.readFile(sidecar, 'utf8');
    const newer = { sessionId: 'sess-1', taskInstanceId: 'new', routeGeneration: 'new' };
    await persistSharedRouteState(statePath, newer, { expectedRouteBytes: observed });
    const result = await persistSharedRouteState(statePath, { ...initial, requestKey: 'stale' }, { expectedRouteBytes: observed });
    expect(result.ok).toBe(false);
    expect(JSON.parse(await fs.readFile(sidecar, 'utf8'))).toMatchObject(newer);
  });

  it('refuses a session write without an observed version', async () => {
    const { persistSharedRouteState } = await loadRouteTaskModule();
    const statePath = path.join(workRoot, '.claude/ukit/skill-router-state.json');
    const result = await persistSharedRouteState(statePath, { sessionId: 'sess-1', taskInstanceId: 'new' });
    expect(result).toMatchObject({ ok: false, reason: 'missing-expected-version' });
    await expect(fs.access(statePath)).rejects.toThrow();
  });

  it('rejects a stale writer after byte-identical route ABA', async () => {
    const { persistSharedRouteState } = await loadRouteTaskModule();
    const statePath = path.join(workRoot, '.claude/ukit/skill-router-state.json');
    const sidecar = path.join(workRoot, '.ukit/storage/cache/route-state/sess-1.json');
    const initial = { sessionId: 'sess-1', taskInstanceId: 'old', routeGeneration: 'old' };
    await persistSharedRouteState(statePath, initial, { expectedRouteBytes: null });
    const observed = await fs.readFile(sidecar, 'utf8');
    await persistSharedRouteState(statePath, { ...initial, taskInstanceId: 'new', routeGeneration: 'new' }, { expectedRouteBytes: observed });
    await persistSharedRouteState(statePath, initial, { expectedRouteBytes: await fs.readFile(sidecar, 'utf8') });
    const result = await persistSharedRouteState(statePath, { ...initial, requestKey: 'stale' }, { expectedRouteBytes: observed });
    expect(result.ok).toBe(false);
    expect(await fs.readFile(sidecar, 'utf8')).not.toContain('stale');
  });

  it('reports a sidecar replacement failure and exposes the partial shared write', async () => {
    const { persistSharedRouteState } = await loadRouteTaskModule();
    const statePath = path.join(workRoot, '.claude/ukit/skill-router-state.json');
    const sidecar = path.join(workRoot, '.ukit/storage/cache/route-state/sess-1.json');
    const rename = fs.rename.bind(fs);
    let sidecarRenames = 0;
    const fault = vi.spyOn(fs, 'rename').mockImplementation(async (from, to) => {
      if (to === sidecar && ++sidecarRenames === 2) throw Object.assign(new Error('injected sidecar failure'), { code: 'EIO' });
      return rename(from, to);
    });
    let error;
    try { await persistSharedRouteState(statePath, { sessionId: 'sess-1', taskInstanceId: 'new' }, { expectedRouteBytes: null }); }
    catch (caught) { error = caught; }
    finally { fault.mockRestore(); }
    expect(error?.code).toBe('EIO');
    const shared = JSON.parse(await fs.readFile(statePath, 'utf8'));
    expect(shared.taskInstanceId).toBe('new');
    expect(JSON.parse(await fs.readFile(sidecar, 'utf8'))).toMatchObject({ routePublicationIncomplete: true });
    const { readRouteState } = await import('../../template_project/.claude/ukit/runtime/execution-ledger.mjs');
    expect(await readRouteState(workRoot, { session_id: 'sess-1' })).toMatchObject({ routePublicationIncomplete: true });
  });

  it('does not accept a partial publication as a coherent route', async () => {
    const { readRouteState } = await import('../../template_project/.claude/ukit/runtime/execution-ledger.mjs');
    const statePath = path.join(workRoot, '.claude/ukit/skill-router-state.json');
    const sidecar = path.join(workRoot, '.ukit/storage/cache/route-state/sess-1.json');
    await fs.mkdir(path.dirname(statePath), { recursive: true });
    await fs.mkdir(path.dirname(sidecar), { recursive: true });
    await fs.writeFile(statePath, JSON.stringify({ sessionId: 'sess-1', taskInstanceId: 'new', routePersistenceRevision: 'new' }));
    await fs.writeFile(sidecar, JSON.stringify({ sessionId: 'sess-1', taskInstanceId: 'old', routePersistenceRevision: 'old' }));
    const route = await readRouteState(workRoot, { session_id: 'sess-1' });
    expect(route).toMatchObject({ routePublicationIncomplete: true });
    const evaluator = path.join(repoRoot, 'template_project/.claude/ukit/runtime/execution-ledger.mjs');
    const stopped = spawnSync(process.execPath, [evaluator, '--evaluate-stop'], {
      cwd: workRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: workRoot },
      input: JSON.stringify({ session_id: 'sess-1' }), encoding: 'utf8', timeout: 10_000,
    });
    expect(stopped.status).toBe(0);
    expect(JSON.parse(stopped.stdout)).toMatchObject({ decision: 'block', reason: expect.stringContaining('route publication incomplete') });
  });

  it('does not adopt an uncommitted sidecar when the shared slot belongs to another session', async () => {
    const { readRouteState } = await import('../../template_project/.claude/ukit/runtime/execution-ledger.mjs');
    const statePath = path.join(workRoot, '.claude/ukit/skill-router-state.json');
    const sidecar = path.join(workRoot, '.ukit/storage/cache/route-state/sess-1.json');
    await fs.mkdir(path.dirname(statePath), { recursive: true });
    await fs.mkdir(path.dirname(sidecar), { recursive: true });
    await fs.writeFile(statePath, JSON.stringify({ sessionId: 'other', taskInstanceId: 'other' }));
    await fs.writeFile(sidecar, JSON.stringify({ sessionId: 'sess-1', taskInstanceId: 'partial', routePersistenceRevision: 'new', routePublicationIncomplete: true }));
    const route = await readRouteState(workRoot, { session_id: 'sess-1' });
    expect(route).toMatchObject({ routePublicationIncomplete: true });
    expect(route.taskInstanceId).not.toBe('partial');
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

// C79-11 (TASK-009): the route CLI must never lose its printed route to an
// advisory side-effect failure (hit-count touch, state/audit/recent-cache
// persistence), and a real top-level crash must exit typed (stderr `route-task:
// <msg>` + exitCode 1) instead of an unhandled rejection.
describe('C79-11: advisory cache/state writes never lose the route', () => {
  const routeTaskPath = path.join(
    repoRoot,
    'template_project',
    '.claude',
    'ukit',
    'index',
    'route-task.mjs',
  );

  function runRouteTask(args, { cwd = workRoot, env = {} } = {}) {
    return spawnSync(process.execPath, [routeTaskPath, ...args], {
      cwd,
      encoding: 'utf8',
      // A private HOME keeps a real user-level .ukit/storage/config.json from
      // flipping stage defaults on and changing which code paths run.
      env: { ...process.env, HOME: path.join(workRoot, '.home'), ...env },
      timeout: 60_000,
    });
  }

  function routeArgs(extra = []) {
    return [
      '--root', workRoot,
      '--type', 'trivial',
      'fix typo in header copy',
      ...extra,
    ];
  }

  it('happy path: writable caches persist state, audit, and recent-cache entries', async () => {
    const result = runRouteTask(routeArgs());
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('[ukit:route]');
    expect(result.stdout).toContain('summary:');

    const statePath = path.join(workRoot, '.claude', 'ukit', 'skill-router-state.json');
    const auditPath = path.join(workRoot, '.ukit', 'storage', 'cache', 'route-audit.json');
    const cachePath = path.join(workRoot, '.claude', 'ukit', 'route-cache.json');

    const state = JSON.parse(await fs.readFile(statePath, 'utf8'));
    expect(state.source).toBe('task-route');
    expect(state.contractOrigin).toBe('classified');
    const { semanticContractIdentity } = await import('../../template_project/.claude/ukit/index/publication-intent.mjs');
    expect(state.semanticIdentity).toEqual(semanticContractIdentity({
      promptText: state.routingContext.lastExplicitUserPromptText,
      targetFile: state.routingContext.targetFile || '', taskInstanceId: state.taskInstanceId,
    }));
    const audit = JSON.parse(await fs.readFile(auditPath, 'utf8'));
    expect((audit.entries ?? []).some((entry) => entry.requestKey === state.requestKey)).toBe(true);
    const cache = JSON.parse(await fs.readFile(cachePath, 'utf8'));
    expect((cache.entries ?? []).some((entry) => entry.requestKey === state.requestKey)).toBe(true);
  });

  it('EACCES on the state/audit/cache dirs still prints the route and exits 0', async () => {
    const claudeUkitDir = path.join(workRoot, '.claude', 'ukit');
    const auditDir = path.join(workRoot, '.ukit', 'storage', 'cache');
    await fs.mkdir(claudeUkitDir, { recursive: true });
    await fs.mkdir(auditDir, { recursive: true });
    await fs.chmod(claudeUkitDir, 0o500);
    await fs.chmod(auditDir, 0o500);
    try {
      const result = runRouteTask(routeArgs());
      expect(result.status).toBe(0);
      expect(result.stdout).toContain('[ukit:route]');
      expect(result.stdout).toContain('summary:');
      expect(result.stderr).toMatch(/route-task: state persist degraded/);
    } finally {
      await fs.chmod(claudeUkitDir, 0o700);
      await fs.chmod(auditDir, 0o700);
    }
  });

  it('a rejected cache hit-count touch still reuses and prints the cached route', async () => {
    // First run seeds route-cache.json with the requestKey for this exact route.
    const first = runRouteTask(routeArgs());
    expect(first.status).toBe(0);
    const cachePath = path.join(workRoot, '.claude', 'ukit', 'route-cache.json');
    const seeded = JSON.parse(await fs.readFile(cachePath, 'utf8'));
    expect((seeded.entries ?? []).length).toBeGreaterThan(0);

    // Drop skill-router-state.json so the second run must hit route-cache.json
    // (same requestKey) and reach the advisory `touch: true` hit-count write —
    // which then fails under 0o500.
    await fs.rm(path.join(workRoot, '.claude', 'ukit', 'skill-router-state.json'), { force: true });
    const claudeUkitDir = path.join(workRoot, '.claude', 'ukit');
    const auditDir = path.join(workRoot, '.ukit', 'storage', 'cache');
    await fs.chmod(claudeUkitDir, 0o500);
    await fs.mkdir(auditDir, { recursive: true });
    await fs.chmod(auditDir, 0o500);
    try {
      const second = runRouteTask(routeArgs());
      expect(second.status).toBe(0);
      expect(second.stdout).toContain('[ukit:route]');
      expect(second.stdout).toContain('summary:');
      expect(second.stderr).toMatch(/route-task: state persist degraded/);
    } finally {
      await fs.chmod(claudeUkitDir, 0o700);
      await fs.chmod(auditDir, 0o700);
    }
  });

  it('a thrown failure inside main() exits typed: stderr `route-task:` + exit 1', async () => {
    // Inject a crash inside main(): --import runs this fixture before the route
    // module loads and poisons crypto.createHash — the unconditional
    // buildRouteRequestKey/stableMachineDigest call in main() then throws.
    const fixturePath = path.join(workRoot, 'poison-crypto.mjs');
    await fs.writeFile(
      fixturePath,
      "import crypto from 'node:crypto';\n"
        + "crypto.createHash = () => { throw new Error('injected crypto failure'); };\n",
      'utf8',
    );
    const result = runRouteTask(routeArgs(), {
      env: { NODE_OPTIONS: `--import ${pathToFileURL(fixturePath).href}` },
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/route-task: .*injected crypto failure/);
  });
});
