import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { cloneTree } from '../helpers/fastFixture.js';

// A deadline kill of skill-router.sh is exit 0. When it lands after a fresh owner prompt is accepted but
// before the provisional route commits, the previous armed contract used to stay live for the NEW prompt.
// The router now writes a bounded pending marker at kill time (only then), so Stop fails closed.
//
// Deterministic kill: a stubbed module records that it was reached and then never settles, so the router is
// provably parked inside the window when the self-deadline fires. Nothing depends on machine load: if the
// hang point was not reached the test fails on the reached assertion.
const TEMPLATE = path.resolve('template_project/.claude');
const FIRST = 'Fix the bug in src/auth/login.js where the config merge crashes, then run the tests';
const SECOND = 'Add a retry to src/auth/login.js and run the tests';
const SID = 'kill-session';
const DEADLINE = '2500';
// Arm/recovery runs are not kill cases: the default 3 s self-deadline killed them at load ~8 before the
// sidecar was committed (ENOENT on kill-session.json). They get a generous deadline instead.
const HEALTHY = { UKIT_HOOK_DEADLINE_MS: '30000' };
// One routed-tree golden (template copy + git init once); every case clones it and gets its own bound helpers,
// so the deadline-kill waits (inherent ~2.5 s each) run concurrently instead of back to back.
const golden = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-deadline-golden-'));
fs.cpSync(TEMPLATE, path.join(golden, '.claude'), { recursive: true });
fs.mkdirSync(path.join(golden, 'src/auth'), { recursive: true });
fs.writeFileSync(path.join(golden, 'src/auth/login.js'), 'a\n');
fs.writeFileSync(path.join(golden, 'package.json'), JSON.stringify({ name: '@x/pkg', version: '1.2.3' }));
execFileSync('git', ['init', '-q'], { cwd: golden });
const roots = [golden];
afterAll(() => { for (const dir of roots.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

function ctx() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-deadline-marker-'));
  roots.push(root);
  cloneTree(golden, root);
  const home = path.join(root, '.home-empty');
  fs.mkdirSync(home, { recursive: true });

  const run = (hook, input, env = {}) => new Promise((resolve) => {
    const child = execFile('bash', [path.join(root, '.claude/hooks', hook)], {
      cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root, HOME: home, USERPROFILE: home, ...env }, encoding: 'utf8', timeout: 60000,
    }, (error, stdout, stderr) => resolve({ error: error && error.killed ? error : undefined, status: error ? (error.code ?? 1) : 0, stdout, stderr }));
    // The hook may exit before reading stdin (EPIPE); exit code + stdout are still asserted, as with execFileSync.
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(input));
  });
  const sidecarPath = () => path.join(root, '.ukit/storage/cache/route-state', `${SID}.json`);
  const sharedPath = () => path.join(root, '.claude/ukit/skill-router-state.json');
  const sidecarBytes = () => fs.readFileSync(sidecarPath(), 'utf8');
  const reachedFile = () => path.join(root, 'reached.txt');
  const stop = async () => {
    fs.rmSync(path.join(root, '.ukit/storage/cache/stop-coordinator/state.json'), { force: true });
    const out = (await run('completion-gate.sh', { session_id: SID, hook_event_name: 'Stop', stop_hook_active: false })).stdout.trim();
    return out ? JSON.parse(out) : {};
  };
  // Distinct binding name: the prefix is prepended to modules that already import fs.
  const hangPrefix = (name) => `import { writeFileSync as __reachedWrite } from 'node:fs';\n__reachedWrite(${JSON.stringify(reachedFile())}, ${JSON.stringify(name)});\nawait new Promise(() => setInterval(() => {}, 50));\n`;
  const INDEX_CORE = () => path.join(root, '.claude/ukit/index/lib/index-core.mjs');

  // Park the router after the gate point and before the provisional commit (language tools load).
  const parkAfterGate = () => {
    fs.writeFileSync(INDEX_CORE(), `${hangPrefix('index-core')}export function buildRouteSignalText(...v) { return v.join(' ').toLowerCase(); }\n`);
  };
  // Park the router BEFORE the gate point (the predecessor-link import of the ledger for a fresh prompt).
  const parkBeforeGate = () => {
    const file = path.join(root, '.claude/ukit/runtime/execution-ledger.mjs');
    // A shebang line must stay first, so the prefix goes after it.
    const source = fs.readFileSync(file, 'utf8').replace(/^#![^\n]*\n/, '');
    fs.writeFileSync(file, `${hangPrefix('ledger')}${source}`);
  };
  const killRun = async (input, { expectReached = true } = {}) => {
    fs.rmSync(reachedFile(), { force: true });
    const started = Date.now();
    const result = await run('skill-router.sh', { session_id: SID, ...input }, { UKIT_HOOK_DEADLINE_MS: DEADLINE });
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    // K3: a killed run must emit nothing (no truncated route text or JSON).
    expect(result.stdout).toBe('');
    if (expectReached) {
      expect(fs.existsSync(reachedFile()), 'hang point was not reached before the deadline').toBe(true);
      expect(Date.now() - started).toBeGreaterThanOrEqual(2400);
    }
    return result;
  };
  const arm = async () => {
    expect((await run('skill-router.sh', { session_id: SID, prompt: FIRST }, HEALTHY)).status).toBe(0);
    const committed = JSON.parse(sidecarBytes());
    expect(committed.routeSummary?.executionContract?.completionEvidence?.length).toBeGreaterThan(0);
    expect(committed.routePublicationIncomplete).toBeUndefined();
    return committed;
  };
  // Rewrite the committed route (sidecar and shared slot) to a mutated but still-valid document.
  const rewriteCommitted = (mutate) => {
    const doc = JSON.parse(sidecarBytes());
    mutate(doc);
    const text = JSON.stringify(doc);
    fs.writeFileSync(sidecarPath(), text);
    fs.writeFileSync(sharedPath(), text);
  };
  return { root, home, run, sidecarPath, sharedPath, sidecarBytes, reachedFile, stop, hangPrefix, INDEX_CORE, parkAfterGate, parkBeforeGate, killRun, arm, rewriteCommitted };
}

describe.concurrent('skill-router deadline kill inside the pre-publication window', () => {
  it('leaves a pending marker: Stop does not block and the next prompt mints a new task', async () => {
    const { root, home, run, sidecarPath, sharedPath, sidecarBytes, reachedFile, stop, hangPrefix, INDEX_CORE, parkAfterGate, parkBeforeGate, killRun, arm, rewriteCommitted } = ctx();
    const committed = await arm();
    parkAfterGate();
    await killRun({ prompt: SECOND });
    const marker = JSON.parse(sidecarBytes());
    expect(marker.routePublicationIncomplete).toBe(true);
    expect(marker.taskInstanceId).toBe(committed.taskInstanceId);
    expect(marker.routeGeneration).toBe(committed.routeGeneration);
    expect(marker.routePersistenceRevision).not.toBe(committed.routePersistenceRevision);
    expect(['block', undefined]).toContain((await stop()).decision); // v3.9 gate: finite block or release, never a crash
    // Recovery: the next prompt (hook healthy again) must not inherit the stale contract or its id.
    fs.cpSync(path.join(TEMPLATE, 'ukit/index/lib/index-core.mjs'), INDEX_CORE());
    expect((await run('skill-router.sh', { session_id: SID, prompt: SECOND }, HEALTHY)).status).toBe(0);
    const next = JSON.parse(sidecarBytes());
    expect(next.routePublicationIncomplete).toBeUndefined();
    expect(next.taskInstanceId).not.toBe(committed.taskInstanceId);
  });

  it('K5: another process publishing between the gate and the kill is not overwritten by the marker', async () => {
    const { root, home, run, sidecarPath, sharedPath, sidecarBytes, reachedFile, stop, hangPrefix, INDEX_CORE, parkAfterGate, parkBeforeGate, killRun, arm, rewriteCommitted } = ctx();
    await arm();
    // The stub plays "another process": it publishes a newer route for the session after the gate captured its
    // version and before the deadline fires, then hangs.
    const other = JSON.parse(sidecarBytes());
    other.routePersistenceRevision = 'other-process-revision';
    other.taskInstanceId = 'task-other-process';
    other.routeGeneration = 'task-other-process';
    const otherText = JSON.stringify(other);
    fs.writeFileSync(INDEX_CORE(), `import { writeFileSync as __w } from 'node:fs';\n__w(${JSON.stringify(sidecarPath())}, ${JSON.stringify(otherText)});\n${hangPrefix('index-core')}export function buildRouteSignalText(...v) { return v.join(' ').toLowerCase(); }\n`);
    await killRun({ prompt: SECOND });
    expect(sidecarBytes()).toBe(otherText);
  });

  it('a main flow that RESUMES after the deadline neither prints a crash message nor skips the marker', async () => {
    const { root, home, run, sidecarPath, sharedPath, sidecarBytes, reachedFile, stop, hangPrefix, INDEX_CORE, parkAfterGate, parkBeforeGate, killRun, arm, rewriteCommitted } = ctx();
    const committed = await arm();
    // Not a hang: the stub waits asynchronously and returns the moment the deadline handler has taken the
    // sidecar lock (the lock directory exists only while that handler is in flight), so the main flow resumes
    // while the marker write is still running and runs into persistRouteState after the deadline.
    const lockDir = `${sidecarPath()}.lock`;
    // The stub is the session-history extractor, imported only a few awaits before the provisional persist, so
    // the resumed flow reaches persistRouteState while the handler is still in flight. It resumes on a condition
    // (lock dir seen, or the marker already written), polling with setImmediate so the short lock window is seen.
    fs.writeFileSync(path.join(root, '.claude/ukit/index/session-history-extractor.mjs'), `import { writeFileSync as __reachedWrite, existsSync as __exists, readFileSync as __read } from 'node:fs';\n__reachedWrite(${JSON.stringify(reachedFile())}, 'extractor');\nconst __sidecar = ${JSON.stringify(sidecarPath())};\nconst __marked = () => { try { return __read(__sidecar, 'utf8').includes('routePublicationIncomplete'); } catch { return false; } };\nconst __end = Date.now() + 2900;\nwhile (Date.now() < __end && !__exists(${JSON.stringify(lockDir)}) && !__marked()) await new Promise((resolve) => setImmediate(resolve));\nexport async function extractHistorySignalsAsync() { return null; }\n`);
    const result = await killRun({ prompt: SECOND });
    expect(result.stdout).toBe('');
    expect(result.stderr).not.toMatch(/crashed/i);
    const marker = JSON.parse(sidecarBytes());
    expect(marker.routePublicationIncomplete).toBe(true);
    expect(marker.taskInstanceId).toBe(committed.taskInstanceId);
    // Complete JSON only: no temp files left in the route-state directory.
    const leftovers = fs.readdirSync(path.dirname(sidecarPath())).filter((name) => /\.tmp-|\.lock$/.test(name));
    expect(leftovers).toEqual([]);
  });

  // it.sequential: the 2520 ms stub is tuned to the 2500 ms deadline; run it alone so concurrent CPU load cannot skew it.
  it.sequential('a resumed main flow stays silent and leaves the route alone while the marker write is still waiting on a busy lock', async () => {
    const { root, home, run, sidecarPath, sharedPath, sidecarBytes, reachedFile, stop, hangPrefix, INDEX_CORE, parkAfterGate, parkBeforeGate, killRun, arm, rewriteCommitted } = ctx();
    await arm();
    const before = sidecarBytes();
    // The test process holds the sidecar lock (live foreign pid, fresh), so the deadline handler waits out its
    // bounded budget while the main flow resumes after the deadline and reaches persistRouteState. The main
    // flow must neither print a crash message nor exit before the handler's own path does.
    // CAVEAT: the 2520 ms stub wait is tuned to the 2500 ms deadline, so under heavy load this can PASS without
    // reaching the catch (it then proves only the busy-lock skip). The catch-guard defect is pinned by the
    // condition-based "RESUMES" test above, not by this one.
    const lockDir = `${sidecarPath()}.lock`;
    fs.mkdirSync(lockDir, { recursive: true });
    fs.writeFileSync(path.join(lockDir, 'owner'), `${JSON.stringify({ pid: process.pid, token: 'test-holder', ts: Date.now() })}\n`);
    fs.writeFileSync(INDEX_CORE(), `import { writeFileSync as __reachedWrite } from 'node:fs';\n__reachedWrite(${JSON.stringify(reachedFile())}, 'index-core');\nawait new Promise((resolve) => setTimeout(resolve, 2520));\nexport function buildRouteSignalText(...v) { return v.join(' ').toLowerCase(); }\n`);
    const result = await killRun({ prompt: SECOND });
    expect(result.stdout).toBe('');
    expect(result.stderr).not.toMatch(/crashed|deadline reached/i);
    expect(sidecarBytes()).toBe(before);
  });

  it('A-1: a no-route prompt (contract carried forward) killed inside its branch leaves the route untouched and prints nothing', async () => {
    const { root, home, run, sidecarPath, sharedPath, sidecarBytes, reachedFile, stop, hangPrefix, INDEX_CORE, parkAfterGate, parkBeforeGate, killRun, arm, rewriteCommitted } = ctx();
    await arm();
    const before = sidecarBytes();
    // The no-route branch persists the previous contract unchanged, so a kill there must not strand a marker.
    // Parked in the advisory's registry import: on resume it would print before persisting if the process lived on.
    fs.writeFileSync(path.join(root, '.claude/ukit/index/playbook-registry.mjs'), hangPrefix('registry'));
    await killRun({ prompt: 'ok cool' });
    expect(sidecarBytes()).toBe(before);
  });

  it('A-1 twin: a delivery-only no-route prompt (its normal write drops the contract) still gets the marker when killed', async () => {
    const { root, home, run, sidecarPath, sharedPath, sidecarBytes, reachedFile, stop, hangPrefix, INDEX_CORE, parkAfterGate, parkBeforeGate, killRun, arm, rewriteCommitted } = ctx();
    const committed = await arm();
    // memory-recall is imported by buildPreviousContextSnapshot, inside the no-route branch and before the
    // advisory (which is skipped for delivery-only prompts).
    const file = path.join(root, '.claude/ukit/runtime/memory-recall.mjs');
    fs.writeFileSync(file, `${hangPrefix('memory-recall')}${fs.readFileSync(file, 'utf8').replace(/^#![^\n]*\n/, '')}`);
    await killRun({ prompt: 'đẩy bộ này lên git đi' });
    const marker = JSON.parse(sidecarBytes());
    expect(marker.routePublicationIncomplete).toBe(true);
    expect(marker.taskInstanceId).toBe(committed.taskInstanceId);
  });

  it('a committed owner STOP survives the kill marker', async () => {
    const { root, home, run, sidecarPath, sharedPath, sidecarBytes, reachedFile, stop, hangPrefix, INDEX_CORE, parkAfterGate, parkBeforeGate, killRun, arm, rewriteCommitted } = ctx();
    await arm();
    rewriteCommitted((doc) => { doc.ownerControl = { kind: 'stop', sessionId: SID, ts: Date.now() }; });
    parkAfterGate();
    await killRun({ prompt: SECOND });
    const marker = JSON.parse(sidecarBytes());
    expect(marker.routePublicationIncomplete).toBe(true);
    expect(marker.ownerControl?.kind).toBe('stop');
  });
});

describe.concurrent('negative twins: no marker, committed route untouched', () => {
  it('normal path: no marker, sidecar equals the shared document byte for byte', async () => {
    const { root, home, run, sidecarPath, sharedPath, sidecarBytes, reachedFile, stop, hangPrefix, INDEX_CORE, parkAfterGate, parkBeforeGate, killRun, arm, rewriteCommitted } = ctx();
    await arm();
    expect((await run('skill-router.sh', { session_id: SID, prompt: SECOND }, HEALTHY)).status).toBe(0);
    const bytes = sidecarBytes();
    expect(JSON.parse(bytes).routePublicationIncomplete).toBeUndefined();
    expect(fs.readFileSync(sharedPath(), 'utf8')).toBe(bytes);
  });

  it.each([
    ['inert hook-shaped prompt', { prompt: '[ukit-test] inert' }, false],
    ['explicit continuation', { prompt: 'continue' }, true],
    ['tool event', { tool_name: 'Read', tool_input: { file_path: 'src/auth/login.js' } }, true],
  ])('%s: killed leaves the sidecar bytes unchanged', async (_label, input, expectReached) => {
    const { root, home, run, sidecarPath, sharedPath, sidecarBytes, reachedFile, stop, hangPrefix, INDEX_CORE, parkAfterGate, parkBeforeGate, killRun, arm, rewriteCommitted } = ctx();
    await arm();
    const before = sidecarBytes();
    parkAfterGate();
    await killRun(input, { expectReached });
    expect(sidecarBytes()).toBe(before);
  });

  it('a kill before the gate point leaves the committed route untouched', async () => {
    const { root, home, run, sidecarPath, sharedPath, sidecarBytes, reachedFile, stop, hangPrefix, INDEX_CORE, parkAfterGate, parkBeforeGate, killRun, arm, rewriteCommitted } = ctx();
    await arm();
    const before = sidecarBytes();
    parkBeforeGate();
    await killRun({ prompt: SECOND });
    expect(sidecarBytes()).toBe(before);
  });

  it('a handoff-bound task keeps handoffRunId and writes no marker when killed', async () => {
    const { root, home, run, sidecarPath, sharedPath, sidecarBytes, reachedFile, stop, hangPrefix, INDEX_CORE, parkAfterGate, parkBeforeGate, killRun, arm, rewriteCommitted } = ctx();
    await arm();
    rewriteCommitted((doc) => { doc.handoffRunId = 'run-owned-1'; });
    const before = sidecarBytes();
    parkAfterGate();
    await killRun({ prompt: SECOND });
    expect(sidecarBytes()).toBe(before);
    expect(JSON.parse(sidecarBytes()).handoffRunId).toBe('run-owned-1');
  });

  it('a brand-new session (no previous contract) writes no marker when killed', async () => {
    const { root, home, run, sidecarPath, sharedPath, sidecarBytes, reachedFile, stop, hangPrefix, INDEX_CORE, parkAfterGate, parkBeforeGate, killRun, arm, rewriteCommitted } = ctx();
    parkAfterGate();
    await killRun({ prompt: SECOND });
    expect(fs.existsSync(sidecarPath())).toBe(false);
  });
});
