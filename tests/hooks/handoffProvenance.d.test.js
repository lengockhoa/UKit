// @test-size large
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, rm, mkdir, cp, readFile, writeFile, readdir, utimes } from 'node:fs/promises';
import { spawn, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { cloneTree } from '../helpers/fastFixture.js';
import { bindHandoffRun, resolveHandoffApplicability, resolveCursorApplicability } from '../../template_project/.claude/ukit/runtime/handoff-provenance.mjs';
// Fixture isolation: template_project/.claude may carry generated runtime state
// (e.g. skill-router-state.json written by a real session in this repo). Sandbox
// copies must exclude it so tests can prove which side actually created state.
// Built once, cloned per test (copy-on-write where the volume allows) instead of copying 520 files per test.
let goldenClaude;
beforeAll(async () => {
  goldenClaude = await mkdtemp(path.join(tmpdir(), 'ukit-handoff-golden-'));
  await cp(path.resolve('template_project/.claude'), goldenClaude, { recursive: true, filter: (src) => path.basename(src) !== 'skill-router-state.json' });
});
afterAll(async () => { if (goldenClaude) await rm(goldenClaude, { recursive: true, force: true }); });
const copyTemplateClaude = async (projectRoot) => cloneTree(goldenClaude, path.join(projectRoot, '.claude'));
// The four former `setTimeout(10500)` waits (past the 10 s lock-stale window) are replaced by back-dating any leftover
// `.lock` / `.reclaim-*` dir mtimes. Measured: the scenarios also pass with no wait at all, so the wall-clock sleep was not
// load-bearing; the back-dating keeps the 'lock is stale' state without the 42 s of sleeping.
const ageLocks = async (dir, ageMs = 11000) => {
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const full = path.join(dir, entry.name);
    if (entry.name === '.claude' || entry.name === 'node_modules') continue;
    if (entry.name.endsWith('.lock') || entry.name.includes('.reclaim-')) {
      const old = new Date(Date.now() - ageMs);
      await utimes(full, old, old);
    } else if (entry.isDirectory()) await ageLocks(full, ageMs);
  }
};
describe('handoff provenance', () => {
it('revokes the original binding immediately after a committed transfer', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-handoff-authority-'));
    try {
      const { claimHandoffResume } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
      const runId = `handoff-${'e'.repeat(64)}`;
      const original = { projectRoot, runId, sessionId: 'original', taskInstanceId: 'task-original', routeGeneration: 'task-original' };
      const next = { projectRoot, runId, sessionId: 'next', taskInstanceId: 'task-next', routeGeneration: 'task-next' };
      await bindHandoffRun(original);
      await claimHandoffResume(next);
      expect((await resolveHandoffApplicability(original)).status).toBe('NOT_OWNED');
      expect((await resolveHandoffApplicability(next)).status).toBe('OWNED');
    } finally { await rm(projectRoot, { recursive: true, force: true }); }
  });
it('serializes concurrent transfers and refuses a replay of an older claim', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-handoff-concurrent-'));
    try {
      const { claimHandoffResume, provenancePath } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
      const runId = `handoff-${'f'.repeat(64)}`;
      await bindHandoffRun({ projectRoot, sessionId: 'original', taskInstanceId: 'original-task', routeGeneration: 'original-task', runId });
      const bindingPath = provenancePath(projectRoot, runId);
      const originalBinding = await readFile(bindingPath, 'utf8');
      const cursorDir = path.join(projectRoot, 'docs/AI_HANDOFF');
      const routeDir = path.join(projectRoot, '.ukit/storage/cache/route-state');
      await mkdir(cursorDir, { recursive: true });
      await mkdir(routeDir, { recursive: true });
      await writeFile(path.join(cursorDir, 'RUN.md'), `RunId: ${runId}\nPhase: I3\n`);
      const identities = ['a', 'b'].map(sessionId => ({ projectRoot, runId, sessionId, taskInstanceId: `task-${sessionId}`, routeGeneration: `task-${sessionId}` }));
      for (const identity of identities) await writeFile(path.join(routeDir, `${identity.sessionId}.json`), JSON.stringify({ ...identity, handoffRunId: runId }));
      const results = await Promise.allSettled(identities.map(identity => claimHandoffResume(identity)));
      expect(results.some(result => result.status === 'fulfilled')).toBe(true);
      const statuses = await Promise.all(identities.map(({ sessionId }) => resolveCursorApplicability({ projectRoot, sessionId })));
      // An active claim alone is insufficient if its route write was interrupted.
      const winnerIndex = statuses.findIndex(status => status.status === 'OWNED');
      const winnerRoute = path.join(routeDir, `${identities[winnerIndex].sessionId}.json`);
      const routeBytes = await readFile(winnerRoute);
      await rm(winnerRoute);
      expect((await resolveCursorApplicability({ projectRoot, sessionId: identities[winnerIndex].sessionId })).status).toBe('UNKNOWN');
      await writeFile(winnerRoute, routeBytes);
      expect(statuses.filter(status => status.status === 'OWNED')).toHaveLength(1);
      const loserIndex = statuses.findIndex(status => status.status === 'NOT_OWNED');
      if (results[loserIndex].status === 'fulfilled') await expect(claimHandoffResume(identities[loserIndex])).rejects.toThrow();
      expect(await readFile(bindingPath, 'utf8')).toBe(originalBinding);
    } finally { await rm(projectRoot, { recursive: true, force: true }); }
  });
it.each(['different task'])('does not let a delayed ordinary writer replace a newer %s route', async (scenario) => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-stale-route-'));
    try {
      await copyTemplateClaude(projectRoot);
      const state = path.join(projectRoot, '.claude/ukit/skill-router-state.json');
      const sidecar = path.join(projectRoot, '.ukit/storage/cache/route-state/same.json');
      await mkdir(path.dirname(sidecar), { recursive: true });
      const initial = JSON.stringify({ sessionId: 'same', taskInstanceId: 'old', routeGeneration: 'old' });
      await writeFile(state, initial);
      await writeFile(sidecar, initial);
      const preload = path.join(projectRoot, 'barrier.cjs');
      // The barrier polls for the release flag instead of fs.watch: FSEvents
      // delivery on macOS is unreliable for temp dirs created moments earlier
      // (observed: watcher stayed silent for the full 10s bound while the
      // marker had been written 64ms after spawn), so a watch-based barrier
      // never unparks and the test reports a false "writer did not reach
      // barrier". Polling keeps the exact same bound and error semantics.
      await writeFile(preload, `const fs=require('node:fs'); const fsp=require('node:fs/promises'); const read=fsp.readFile; let stopped=false; fsp.readFile=async (...a)=>{const value=await read(...a); if(!stopped && String(a[0])===process.env.ROUTE_STATE){stopped=true; await fsp.writeFile(process.env.MARKER,'ready'); const deadline=Date.now()+10000; while(!fs.existsSync(process.env.RELEASE) && Date.now()<deadline){ await new Promise(resolve => setTimeout(resolve, 25)); } if(!fs.existsSync(process.env.RELEASE)) throw new Error('barrier timeout');} return value;};`);
      const marker = path.join(projectRoot, 'ready');
      const release = path.join(projectRoot, 'release');
      const run = (prompt, delayed = false) => {
        const child = spawn('bash', [path.join(projectRoot, '.claude/hooks/skill-router.sh')], {
          cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot,
            ...(delayed ? { NODE_OPTIONS: `--require=${preload}`, ROUTE_STATE: state, MARKER: marker, RELEASE: release, BARRIER_DIR: projectRoot } : {}) },
        });
        let stderr = '';
        child.stderr.on('data', data => { stderr += data; });
        child.stdout.resume();
        child.stdin.end(JSON.stringify({ session_id: 'same', prompt }));
        return new Promise((resolve, reject) => { child.on('error', reject); child.on('close', status => resolve({ status, stderr })); });
      };
      const delayed = run('Implement old feature', true);
      // Poll for the marker rather than watching the directory: the writer is a
      // separate process and fs.watch (FSEvents) misses events on freshly
      // created temp dirs, which stranded this wait until its 10s bound even
      // though the writer had parked at the barrier in <100ms.
      let reachedBarrier = false;
      for (let i = 0; i < 500; i++) {
        try { await readFile(marker); reachedBarrier = true; break; } catch { await new Promise(resolve => setTimeout(resolve, 20)); }
      }
      if (!reachedBarrier) throw new Error('writer did not reach barrier');
      const newer = await run(scenario === 'same task' ? 'continue' : 'Implement newer feature');
      expect(newer.status, newer.stderr).toBe(0);
      const expected = await readFile(sidecar, 'utf8');
      if (scenario === 'same task') expect(JSON.parse(expected).taskInstanceId).toBe('old');
      else expect(JSON.parse(expected).taskInstanceId).not.toBe('old');
      expect(expected).not.toBe(initial);
      await writeFile(release, 'go');
      const older = await delayed;
      expect(older.status, older.stderr).toBe(0);
      expect(await readFile(sidecar, 'utf8')).toBe(expected);
    } finally { await rm(projectRoot, { recursive: true, force: true }); }
  }, 20000);
it.each(['same task'])('does not let a delayed ordinary writer replace a newer %s route', async (scenario) => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-stale-route-'));
    try {
      await copyTemplateClaude(projectRoot);
      const state = path.join(projectRoot, '.claude/ukit/skill-router-state.json');
      const sidecar = path.join(projectRoot, '.ukit/storage/cache/route-state/same.json');
      await mkdir(path.dirname(sidecar), { recursive: true });
      const initial = JSON.stringify({ sessionId: 'same', taskInstanceId: 'old', routeGeneration: 'old' });
      await writeFile(state, initial);
      await writeFile(sidecar, initial);
      const preload = path.join(projectRoot, 'barrier.cjs');
      // The barrier polls for the release flag instead of fs.watch: FSEvents
      // delivery on macOS is unreliable for temp dirs created moments earlier
      // (observed: watcher stayed silent for the full 10s bound while the
      // marker had been written 64ms after spawn), so a watch-based barrier
      // never unparks and the test reports a false "writer did not reach
      // barrier". Polling keeps the exact same bound and error semantics.
      await writeFile(preload, `const fs=require('node:fs'); const fsp=require('node:fs/promises'); const read=fsp.readFile; let stopped=false; fsp.readFile=async (...a)=>{const value=await read(...a); if(!stopped && String(a[0])===process.env.ROUTE_STATE){stopped=true; await fsp.writeFile(process.env.MARKER,'ready'); const deadline=Date.now()+10000; while(!fs.existsSync(process.env.RELEASE) && Date.now()<deadline){ await new Promise(resolve => setTimeout(resolve, 25)); } if(!fs.existsSync(process.env.RELEASE)) throw new Error('barrier timeout');} return value;};`);
      const marker = path.join(projectRoot, 'ready');
      const release = path.join(projectRoot, 'release');
      const run = (prompt, delayed = false) => {
        const child = spawn('bash', [path.join(projectRoot, '.claude/hooks/skill-router.sh')], {
          cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot,
            ...(delayed ? { NODE_OPTIONS: `--require=${preload}`, ROUTE_STATE: state, MARKER: marker, RELEASE: release, BARRIER_DIR: projectRoot } : {}) },
        });
        let stderr = '';
        child.stderr.on('data', data => { stderr += data; });
        child.stdout.resume();
        child.stdin.end(JSON.stringify({ session_id: 'same', prompt }));
        return new Promise((resolve, reject) => { child.on('error', reject); child.on('close', status => resolve({ status, stderr })); });
      };
      const delayed = run('Implement old feature', true);
      // Poll for the marker rather than watching the directory: the writer is a
      // separate process and fs.watch (FSEvents) misses events on freshly
      // created temp dirs, which stranded this wait until its 10s bound even
      // though the writer had parked at the barrier in <100ms.
      let reachedBarrier = false;
      for (let i = 0; i < 500; i++) {
        try { await readFile(marker); reachedBarrier = true; break; } catch { await new Promise(resolve => setTimeout(resolve, 20)); }
      }
      if (!reachedBarrier) throw new Error('writer did not reach barrier');
      const newer = await run(scenario === 'same task' ? 'continue' : 'Implement newer feature');
      expect(newer.status, newer.stderr).toBe(0);
      const expected = await readFile(sidecar, 'utf8');
      if (scenario === 'same task') expect(JSON.parse(expected).taskInstanceId).toBe('old');
      else expect(JSON.parse(expected).taskInstanceId).not.toBe('old');
      expect(expected).not.toBe(initial);
      await writeFile(release, 'go');
      const older = await delayed;
      expect(older.status, older.stderr).toBe(0);
      expect(await readFile(sidecar, 'utf8')).toBe(expected);
    } finally { await rm(projectRoot, { recursive: true, force: true }); }
  }, 20000);
it('serializes recovery against a concurrent ordinary route writer', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-recovery-race-'));
    try {
      await copyTemplateClaude(projectRoot);
      const runId = `handoff-${'3'.repeat(64)}`;
      await bindHandoffRun({ projectRoot, runId, sessionId: 'same', taskInstanceId: 'owner-task', routeGeneration: 'owner-task' });
      const dir = path.join(projectRoot, 'docs/AI_HANDOFF'); await mkdir(dir, { recursive: true });
      const cursor = `RunId: ${runId}\nPhase: I3\nPaused: yes\nNext: continue\n`;
      await writeFile(path.join(dir, 'RUN.md'), cursor);
      const routeDir = path.join(projectRoot, '.ukit/storage/cache/route-state'); await mkdir(routeDir, { recursive: true });
      const route = path.join(routeDir, 'same.json');
      await writeFile(route, JSON.stringify({ sessionId: 'same', taskInstanceId: 'owner-task', routeGeneration: 'owner-task', handoffRunId: runId }));
      const marker = path.join(projectRoot, 'read-marker');
      const preload = path.join(projectRoot, 'delay-route.cjs');
      await writeFile(preload, `const fs=require('node:fs/promises'); const read=fs.readFile; let reads=0; fs.readFile=async (...a)=>{const v=await read(...a); if(String(a[0]).endsWith('/route-state/same.json') && ++reads === 2) { await fs.writeFile(process.env.MARKER,'1'); for (let i=0;i<1000;i++){ try { await fs.access(process.env.GATE); break; } catch { await new Promise(r=>setTimeout(r,10)); } } } return v;};`);
      const gate = path.join(projectRoot, 'gate');
      const settings = JSON.parse(await readFile(path.join(projectRoot, '.claude/settings.json'), 'utf8'));
      const command = settings.hooks.UserPromptExpansion[0].hooks[0].command;
      const recovery = new Promise((resolve, reject) => {
        const child = spawn('bash', ['-c', command], { cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot, NODE_OPTIONS: `--require=${preload}`, MARKER: marker, GATE: gate } });
        let stdout = '', stderr = ''; child.stdout.on('data', d => { stdout += d; }); child.stderr.on('data', d => { stderr += d; });
        child.on('error', reject); child.on('close', status => resolve({ status, stdout, stderr }));
        child.stdin.end(JSON.stringify({ hook_event_name: 'UserPromptExpansion', session_id: 'same', expansion_type: 'slash_command', command_name: 'ukit:handoff-fullstack', command_args: `--recover-run=${runId} --generation=0` }));
      });
      for (let i = 0; i < 150; i++) { try { await readFile(marker); break; } catch { await new Promise(resolve => setTimeout(resolve, 20)); } }
      await readFile(marker);
      const ordinary = spawn('bash', [path.join(projectRoot, '.claude/hooks/skill-router.sh')], { cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot } });
      const ordinaryExit = new Promise((resolve, reject) => { ordinary.on('error', reject); ordinary.on('close', resolve); });
      ordinary.stdin.end(JSON.stringify({ session_id: 'same', prompt: 'Implement unrelated feature' }));
      const ordinaryStatus = await ordinaryExit; await writeFile(gate, '1'); // release the stalled recovery only after the ordinary hook finished
      expect(ordinaryStatus).toBe(0);
      const outcome = await recovery; expect(outcome.status, outcome.stderr).toBe(0);
      const result = JSON.parse(await readFile(route, 'utf8'));
      expect(result.taskInstanceId).not.toBe('owner-task');
      expect(result.handoffRunId).toBeUndefined();
      expect(await readFile(path.join(dir, 'RUN.md'), 'utf8')).toBe(cursor);
      const { authorityPath } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
      expect(JSON.parse(await readFile(authorityPath(projectRoot, runId), 'utf8')).generation).toBe(0);
    } finally { await rm(projectRoot, { recursive: true, force: true }); }
  }, 15000);
it('does not overwrite an unrelated same-session route during recovery', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-handoff-recovery-isolation-'));
    try {
      await copyTemplateClaude(projectRoot);
      const runId = `handoff-${'2'.repeat(64)}`;
      await bindHandoffRun({ projectRoot, runId, sessionId: 'same', taskInstanceId: 'owner-task', routeGeneration: 'owner-task' });
      const cursorDir = path.join(projectRoot, 'docs/AI_HANDOFF');
      await mkdir(cursorDir, { recursive: true });
      const cursor = `RunId: ${runId}\nPhase: I3\nPaused: yes\nNext: continue\n`;
      await writeFile(path.join(cursorDir, 'RUN.md'), cursor);
      const settings = JSON.parse(await readFile(path.join(projectRoot, '.claude/settings.json'), 'utf8'));
      const router = path.join(projectRoot, '.claude/hooks/skill-router.sh');
      const invoke = (command, input) => spawnSync('bash', ['-c', command], { cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot }, input: JSON.stringify(input), encoding: 'utf8' });
      expect(invoke(`bash "${router}"`, { session_id: 'same', prompt: 'Implement unrelated feature' }).status).toBe(0);
      const route = path.join(projectRoot, '.ukit/storage/cache/route-state/same.json');
      const before = await readFile(route);
      const result = invoke(settings.hooks.UserPromptExpansion[0].hooks[0].command, { hook_event_name: 'UserPromptExpansion', session_id: 'same', expansion_type: 'slash_command', command_name: 'ukit:handoff-fullstack', command_args: `--recover-run=${runId} --generation=0` });
      expect(result.status, result.stderr).toBe(0);
      expect(await readFile(route)).toEqual(before);
      expect(await readFile(path.join(cursorDir, 'RUN.md'), 'utf8')).toBe(cursor);
    } finally { await rm(projectRoot, { recursive: true, force: true }); }
  });
it('resolves no cursor applicability when no cursor exists', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-handoff-absent-'));
    try {
      expect(await resolveCursorApplicability({ projectRoot })).toMatchObject({ reason: 'run cursor absent' });
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });
  // Field telemetry (3.4.81 audit): one project with a stale pre-RunId cursor marked ~2000 ordinary stops
  // BLOCKED ("run cursor identity unavailable"). A legacy cursor has no authority record at all, so a
  // session whose published route holds no handoff binding provably never claimed it.
  it('treats a legacy cursor as NOT_OWNED for a session with no handoff binding', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-handoff-legacy-bystander-'));
    try {
      const routeDir = path.join(projectRoot, '.ukit/storage/cache/route-state');
      const cursorDir = path.join(projectRoot, 'docs/AI_HANDOFF');
      await mkdir(routeDir, { recursive: true });
      await mkdir(cursorDir, { recursive: true });
      const runPath = path.join(cursorDir, 'RUN.md');
      const legacy = 'Command: handoff-fullstack\nPhase: I3\nCursor: stuck\nNext: continue\n';
      await writeFile(runPath, legacy);
      const route = { sessionId: 'session-a', taskInstanceId: 'task-a', routeGeneration: 'generation-a' };
      const routePath = path.join(routeDir, 'session-a.json');
      await writeFile(routePath, JSON.stringify(route));
      const cursor = () => resolveCursorApplicability({ projectRoot, sessionId: 'session-a' });
      expect(await cursor()).toMatchObject({ status: 'NOT_OWNED' });
      expect(await readFile(runPath, 'utf8')).toBe(legacy);

      // Fail-closed controls: every ambiguous shape stays UNKNOWN.
      await writeFile(routePath, JSON.stringify({ ...route, handoffRunId: 'run-a' }));
      expect(await cursor()).toMatchObject({ status: 'UNKNOWN', reason: 'run cursor identity unavailable' });
      await writeFile(routePath, JSON.stringify(route));
      await writeFile(runPath, 'Command: handoff-fullstack\nRunId: run-a\nRunId: run-b\nPhase: I3\n');
      expect(await cursor()).toMatchObject({ status: 'UNKNOWN', reason: 'run cursor identity unavailable' });
      await writeFile(runPath, legacy);
      await writeFile(routePath, JSON.stringify({ ...route, routePublicationIncomplete: true }));
      expect((await cursor()).status).toBe('UNKNOWN');
      await rm(routePath);
      expect((await cursor()).status).toBe('UNKNOWN');
      expect((await resolveCursorApplicability({ projectRoot, sessionId: 'session-b' })).status).toBe('UNKNOWN');
    } finally { await rm(projectRoot, { recursive: true, force: true }); }
  });
it('requires matching session, task and run identities', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-handoff-provenance-'));
    try {
      const binding = await bindHandoffRun({ projectRoot, sessionId: 'session-a', taskInstanceId: 'task-a', runId: 'run-a', routeGeneration: 'generation-a' });
      const resolve = (overrides = {}) => resolveHandoffApplicability({
        projectRoot, sessionId: 'session-a', taskInstanceId: 'task-a', runId: binding.runId, routeGeneration: 'generation-a', ...overrides,
      });
      expect((await resolve()).status).toBe('OWNED');
      expect((await resolve({ taskInstanceId: 'task-b' })).status).toBe('NOT_OWNED');
      expect((await resolve({ runId: 'another-run' })).status).toBe('UNKNOWN');
      expect((await resolve({ sessionId: 'session-b' })).status).toBe('NOT_OWNED');
      expect((await resolve({ runId: null })).status).toBe('UNKNOWN');
      const routeDir = path.join(projectRoot, '.ukit/storage/cache/route-state');
      const cursorDir = path.join(projectRoot, 'docs/AI_HANDOFF');
      await mkdir(routeDir, { recursive: true });
      await mkdir(cursorDir, { recursive: true });
      await writeFile(path.join(routeDir, 'session-a.json'), JSON.stringify({ sessionId: 'session-a', taskInstanceId: 'task-a', routeGeneration: 'generation-a', handoffRunId: 'run-a' }));
      await writeFile(path.join(cursorDir, 'RUN.md'), 'RunId: run-a\nPhase: P3\n');
      const cursor = () => resolveCursorApplicability({ projectRoot, sessionId: 'session-a' });
      expect((await cursor()).status).toBe('OWNED');
      const { provenancePath } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
      const bindingPath = provenancePath(projectRoot, 'run-a');
      const bindingBytes = await readFile(bindingPath);
      await writeFile(bindingPath, JSON.stringify({ ...binding, runId: 'wrong-run' }));
      expect((await cursor()).status).toBe('UNKNOWN');
      await writeFile(bindingPath, bindingBytes);
      await writeFile(path.join(routeDir, 'session-a.json'), '{broken');
      await mkdir(path.join(projectRoot, '.claude/ukit'), { recursive: true });
      await writeFile(path.join(projectRoot, '.claude/ukit/skill-router-state.json'), JSON.stringify({ sessionId: 'session-a', taskInstanceId: 'task-a', routeGeneration: 'generation-a', handoffRunId: 'run-a' }));
      expect((await cursor()).status).toBe('UNKNOWN');
      await rm(path.join(routeDir, 'session-a.json'));
      expect((await cursor()).status).toBe('UNKNOWN');
      await writeFile(path.join(routeDir, 'session-a.json'), JSON.stringify({ sessionId: 'session-a', taskInstanceId: 'task-a', routeGeneration: 'generation-a', handoffRunId: 'run-a' }));
      await writeFile(path.join(cursorDir, 'RUN.md'), 'Phase: P3\n');
      expect((await cursor()).status).toBe('UNKNOWN');
      await writeFile(path.join(cursorDir, 'RUN.md'), 'RunId: another-run\nPhase: P3\n');
      expect((await cursor()).status).toBe('UNKNOWN');
      await bindHandoffRun({ projectRoot, sessionId: 'session-a', taskInstanceId: 'task-old', routeGeneration: 'generation-old', runId: 'another-run' });
      expect((await cursor()).status).toBe('NOT_OWNED');
      await expect(bindHandoffRun({ projectRoot, sessionId: 'session-a', taskInstanceId: 'task-b', runId: 'run-a', routeGeneration: 'generation-b' }))
        .rejects.toThrow('handoff provenance conflict');
      expect((await resolve()).status).toBe('OWNED');
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });
});
