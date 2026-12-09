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
it.each(['sidecar'])('reports committed but unreconciled when %s route persistence fails', async target => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-handoff-route-failure-'));
    try {
      await copyTemplateClaude(projectRoot);
      const settings = JSON.parse(await readFile(path.join(projectRoot, '.claude/settings.json'), 'utf8'));
      const command = settings.hooks.UserPromptExpansion[0].hooks[0].command;
      const invoke = (payload, extra = {}) => spawnSync('bash', ['-c', command], { cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot, ...extra }, input: JSON.stringify(payload), encoding: 'utf8' });
      const base = { hook_event_name: 'UserPromptExpansion', session_id: 'old', expansion_type: 'slash_command', command_name: 'ukit:handoff-fullstack' };
      expect(invoke(base).status).toBe(0);
      const state = JSON.parse(await readFile(path.join(projectRoot, '.claude/ukit/skill-router-state.json'), 'utf8'));
      const dir = path.join(projectRoot, 'docs/AI_HANDOFF');
      await mkdir(dir, { recursive: true });
      const cursor = `RunId: ${state.handoffRunId}\nPhase: I3\nPaused: yes\nNext: continue\n`;
      await writeFile(path.join(dir, 'RUN.md'), cursor);
      const preload = path.join(projectRoot, 'deny-route.cjs');
      await writeFile(preload, `const fs=require('node:fs/promises'); const rename=fs.rename; fs.rename=async (...a)=>{ const p=String(a[1]); if(process.env.TARGET==='sidecar' ? p.endsWith('/route-state/new.json') : p.endsWith('/skill-router-state.json')) { const e=new Error('injected route failure'); e.code='EACCES'; throw e; } return rename(...a); };`);
      const result = invoke({ ...base, session_id: 'new', command_args: `--resume-run=${state.handoffRunId}` }, { NODE_OPTIONS: `--require=${preload}`, TARGET: target });
      const { authorityPath } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
      const committed = JSON.parse(await readFile(authorityPath(projectRoot, state.handoffRunId), 'utf8'));
      expect(committed.owner.sessionId).toBe('new');
      expect(result.status, result.stderr).toBe(0);
      const response = JSON.parse(result.stdout);
      expect(response.decision).toBe('block');
      expect(response.reason).toContain('committed-but-unreconciled');
      expect(response.reason).toContain(`/ukit:handoff-fullstack --recover-run=${state.handoffRunId} --generation=${committed.generation}`);
      expect(await readFile(path.join(dir, 'RUN.md'), 'utf8')).toBe(cursor);
      const recovery = invoke({ ...base, session_id: 'new', command_args: `--recover-run=${state.handoffRunId} --generation=${committed.generation}` });
      expect(JSON.parse(recovery.stdout).decision).not.toBe('block');
      expect(JSON.parse(await readFile(authorityPath(projectRoot, state.handoffRunId), 'utf8'))).toEqual(committed);
      expect((await resolveCursorApplicability({ projectRoot, sessionId: 'new' })).status).toBe('OWNED');
    } finally { await rm(projectRoot, { recursive: true, force: true }); }
  });
it.each(['shared'])('reports committed but unreconciled when %s route persistence fails', async target => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-handoff-route-failure-'));
    try {
      await copyTemplateClaude(projectRoot);
      const settings = JSON.parse(await readFile(path.join(projectRoot, '.claude/settings.json'), 'utf8'));
      const command = settings.hooks.UserPromptExpansion[0].hooks[0].command;
      const invoke = (payload, extra = {}) => spawnSync('bash', ['-c', command], { cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot, ...extra }, input: JSON.stringify(payload), encoding: 'utf8' });
      const base = { hook_event_name: 'UserPromptExpansion', session_id: 'old', expansion_type: 'slash_command', command_name: 'ukit:handoff-fullstack' };
      expect(invoke(base).status).toBe(0);
      const state = JSON.parse(await readFile(path.join(projectRoot, '.claude/ukit/skill-router-state.json'), 'utf8'));
      const dir = path.join(projectRoot, 'docs/AI_HANDOFF');
      await mkdir(dir, { recursive: true });
      const cursor = `RunId: ${state.handoffRunId}\nPhase: I3\nPaused: yes\nNext: continue\n`;
      await writeFile(path.join(dir, 'RUN.md'), cursor);
      const preload = path.join(projectRoot, 'deny-route.cjs');
      await writeFile(preload, `const fs=require('node:fs/promises'); const rename=fs.rename; fs.rename=async (...a)=>{ const p=String(a[1]); if(process.env.TARGET==='sidecar' ? p.endsWith('/route-state/new.json') : p.endsWith('/skill-router-state.json')) { const e=new Error('injected route failure'); e.code='EACCES'; throw e; } return rename(...a); };`);
      const result = invoke({ ...base, session_id: 'new', command_args: `--resume-run=${state.handoffRunId}` }, { NODE_OPTIONS: `--require=${preload}`, TARGET: target });
      const { authorityPath } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
      const committed = JSON.parse(await readFile(authorityPath(projectRoot, state.handoffRunId), 'utf8'));
      expect(committed.owner.sessionId).toBe('new');
      expect(result.status, result.stderr).toBe(0);
      const response = JSON.parse(result.stdout);
      expect(response.decision).toBe('block');
      expect(response.reason).toContain('committed-but-unreconciled');
      expect(response.reason).toContain(`/ukit:handoff-fullstack --recover-run=${state.handoffRunId} --generation=${committed.generation}`);
      expect(await readFile(path.join(dir, 'RUN.md'), 'utf8')).toBe(cursor);
      const recovery = invoke({ ...base, session_id: 'new', command_args: `--recover-run=${state.handoffRunId} --generation=${committed.generation}` });
      expect(JSON.parse(recovery.stdout).decision).not.toBe('block');
      expect(JSON.parse(await readFile(authorityPath(projectRoot, state.handoffRunId), 'utf8'))).toEqual(committed);
      expect((await resolveCursorApplicability({ projectRoot, sessionId: 'new' })).status).toBe('OWNED');
    } finally { await rm(projectRoot, { recursive: true, force: true }); }
  });
it('preserves pause after a crash following route persistence and permits only owner recovery', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-handoff-route-crash-'));
    try {
      await copyTemplateClaude(projectRoot);
      const settings = JSON.parse(await readFile(path.join(projectRoot, '.claude/settings.json'), 'utf8'));
      const command = settings.hooks.UserPromptExpansion[0].hooks[0].command;
      const invoke = (payload, extra = {}) => spawnSync('bash', ['-c', command], { cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot, ...extra }, input: JSON.stringify(payload), encoding: 'utf8' });
      const base = { hook_event_name: 'UserPromptExpansion', session_id: 'old', expansion_type: 'slash_command', command_name: 'ukit:handoff-fullstack' };
      expect(invoke(base).status).toBe(0);
      const state = JSON.parse(await readFile(path.join(projectRoot, '.claude/ukit/skill-router-state.json'), 'utf8'));
      const dir = path.join(projectRoot, 'docs/AI_HANDOFF'); await mkdir(dir, { recursive: true });
      const cursor = `RunId: ${state.handoffRunId}\nPhase: I3\nPaused: yes\nNext: continue\n`;
      await writeFile(path.join(dir, 'RUN.md'), cursor);
      const preload = path.join(projectRoot, 'crash-route.cjs');
      await writeFile(preload, `const fs=require('node:fs/promises'); const rename=fs.rename; let writes=0; fs.rename=async (...a)=>{ await rename(...a); if(String(a[1]).endsWith('/route-state/new.json') && ++writes===2) process.exit(76); };`);
      invoke({ ...base, session_id: 'new', command_args: `--resume-run=${state.handoffRunId}` }, { NODE_OPTIONS: `--require=${preload}` });
      const { authorityPath } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
      const committed = JSON.parse(await readFile(authorityPath(projectRoot, state.handoffRunId), 'utf8'));
      expect((await resolveCursorApplicability({ projectRoot, sessionId: 'new' })).status).toBe('OWNED');
      expect(await readFile(path.join(dir, 'RUN.md'), 'utf8')).toBe(cursor);
      await ageLocks(projectRoot);
      const args = `--recover-run=${state.handoffRunId} --generation=${committed.generation}`;
      expect(JSON.parse(invoke({ ...base, session_id: 'old', command_args: args }).stdout).decision).toBe('block');
      expect(await readFile(path.join(dir, 'RUN.md'), 'utf8')).toBe(cursor);
      expect(JSON.parse(invoke({ ...base, session_id: 'new', command_args: args }).stdout).decision).not.toBe('block');
      expect(await readFile(path.join(dir, 'RUN.md'), 'utf8')).toBe(cursor);
      expect(JSON.parse(await readFile(authorityPath(projectRoot, state.handoffRunId), 'utf8'))).toEqual(committed);
      const resume = invoke({ ...base, session_id: 'new' });
      expect(resume.status, resume.stderr).toBe(0);
      expect(JSON.parse(resume.stdout).decision).not.toBe('block');
      expect(await readFile(path.join(dir, 'RUN.md'), 'utf8')).toBe(cursor.replace('Paused: yes', 'Paused: no'));
      expect(JSON.parse(await readFile(authorityPath(projectRoot, state.handoffRunId), 'utf8'))).toEqual(committed);
    } finally { await rm(projectRoot, { recursive: true, force: true }); }
  }, 30000);
it('explicitly reconciles a committed generation without transferring ownership', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-handoff-reconcile-'));
    try {
      await copyTemplateClaude(projectRoot);
      const settings = JSON.parse(await readFile(path.join(projectRoot, '.claude/settings.json'), 'utf8'));
      const command = settings.hooks.UserPromptExpansion[0].hooks[0].command;
      const invoke = (payload, extra = {}) => spawnSync('bash', ['-c', command], { cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot, ...extra }, input: JSON.stringify(payload), encoding: 'utf8' });
      const base = { hook_event_name: 'UserPromptExpansion', session_id: 'old', expansion_type: 'slash_command', command_name: 'ukit:handoff-fullstack' };
      expect(invoke(base).status).toBe(0);
      const state = JSON.parse(await readFile(path.join(projectRoot, '.claude/ukit/skill-router-state.json'), 'utf8'));
      const dir = path.join(projectRoot, 'docs/AI_HANDOFF');
      await mkdir(dir, { recursive: true });
      const cursor = `RunId: ${state.handoffRunId}\nPhase: I3\nPaused: yes\nNext: continue\n`;
      await writeFile(path.join(dir, 'RUN.md'), cursor);
      const preload = path.join(projectRoot, 'crash-preload.cjs');
      await writeFile(preload, `const fs=require('node:fs/promises'); const rename=fs.rename; fs.rename=async (...a)=>{ if(String(a[1]).endsWith('.authority')) { await rename(...a); process.exit(75); } return rename(...a); };`);
      invoke({ ...base, session_id: 'new', command_args: `--resume-run=${state.handoffRunId}` }, { NODE_OPTIONS: `--require=${preload}` });
      const { authorityPath } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
      const authority = authorityPath(projectRoot, state.handoffRunId);
      const committed = JSON.parse(await readFile(authority, 'utf8'));
      expect(committed.owner.sessionId).toBe('new');
      await ageLocks(projectRoot);
      const args = `--recover-run=${state.handoffRunId} --generation=${committed.generation}`;
      const guidance = invoke({ ...base, session_id: 'new' });
      expect(JSON.parse(guidance.stdout).reason).toContain(`/ukit:handoff-fullstack ${args}`);
      const skillCommand = settings.hooks.PreToolUse.find(entry => entry.matcher === 'Skill').hooks[0].command;
      const directSkill = spawnSync('bash', ['-c', skillCommand], {
        cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot }, encoding: 'utf8',
        input: JSON.stringify({ hook_event_name: 'PreToolUse', session_id: 'new', tool_name: 'Skill', tool_input: { skill: 'ukit:handoff-fullstack', args } })
      });
      expect(JSON.parse(directSkill.stdout).hookSpecificOutput.permissionDecision).toBe('deny');
      const statePath = path.join(projectRoot, '.claude/ukit/skill-router-state.json');
      const beforeState = await readFile(statePath);
      for (const invalid of [
        { ...base, session_id: 'foreign', command_args: args },
        { ...base, session_id: 'new', command_args: `--recover-run=${state.handoffRunId} --generation=${committed.generation - 1}` }
      ]) {
        const denied = invoke(invalid);
        expect(denied.status, denied.stderr).toBe(0);
        expect(JSON.parse(denied.stdout).decision).toBe('block');
        expect(JSON.parse(await readFile(authority, 'utf8'))).toEqual(committed);
        expect(await readFile(statePath)).toEqual(beforeState);
        expect(await readFile(path.join(dir, 'RUN.md'), 'utf8')).toBe(cursor);
        await expect(readFile(path.join(projectRoot, '.ukit/storage/cache/route-state', `${invalid.session_id}.json`))).rejects.toMatchObject({ code: 'ENOENT' });
      }
      const recovered = invoke({ ...base, session_id: 'new', command_args: args });
      expect(recovered.status, recovered.stderr).toBe(0);
      expect(JSON.parse(recovered.stdout).decision).not.toBe('block');
      expect(JSON.parse(await readFile(authority, 'utf8'))).toEqual(committed);
      expect((await resolveCursorApplicability({ projectRoot, sessionId: 'new' })).status).toBe('OWNED');
      const skill = spawnSync('bash', ['-c', skillCommand], {
        cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot }, encoding: 'utf8',
        input: JSON.stringify({ hook_event_name: 'PreToolUse', session_id: 'new', tool_name: 'Skill', tool_input: { skill: 'ukit:handoff-fullstack', args } })
      });
      expect(skill.status, skill.stderr).toBe(0);
      expect(skill.stdout ? JSON.parse(skill.stdout).hookSpecificOutput?.permissionDecision : undefined).not.toBe('deny');
      expect(JSON.parse(await readFile(authority, 'utf8'))).toEqual(committed);
    } finally { await rm(projectRoot, { recursive: true, force: true }); }
  }, 30000);
it('treats a new explicit invocation after interruption as a new transfer', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-handoff-no-route-'));
    try {
      await copyTemplateClaude(projectRoot);
      const settings = JSON.parse(await readFile(path.join(projectRoot, '.claude/settings.json'), 'utf8'));
      const hook = settings.hooks.UserPromptExpansion[0].hooks[0].command;
      const invoke = (payload, extra = {}) => spawnSync('bash', ['-c', hook], { cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot, ...extra }, input: JSON.stringify(payload), encoding: 'utf8' });
      const original = { hook_event_name: 'UserPromptExpansion', session_id: 'old', expansion_type: 'slash_command', command_name: 'ukit:handoff-fullstack' };
      expect(invoke(original).status).toBe(0);
      const first = JSON.parse(await readFile(path.join(projectRoot, '.claude/ukit/skill-router-state.json'), 'utf8'));
      const dir = path.join(projectRoot, 'docs/AI_HANDOFF');
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, 'RUN.md'), `RunId: ${first.handoffRunId}\nPhase: I3\nPaused: yes\nNext: continue\n`);
      const input = { ...original, session_id: 'new', command_args: `--resume-run=${first.handoffRunId}` };
      const preload = path.join(projectRoot, 'crash-preload.cjs');
      await writeFile(preload, `const fs=require('node:fs/promises'); const rename=fs.rename; fs.rename=async (...a)=>{ if(String(a[1]).endsWith('.authority')) { await rename(...a); process.exit(75); } return rename(...a); };`);
      invoke(input, { NODE_OPTIONS: `--require=${preload}` });
      const { authorityPath } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
      const authority = authorityPath(projectRoot, first.handoffRunId);
      const committed = JSON.parse(await readFile(authority, 'utf8'));
      expect(committed.owner.sessionId).toBe('new');
      await ageLocks(projectRoot);
      const retry = invoke(input);
      expect(retry.status, retry.stderr).toBe(0);
      expect(JSON.parse(retry.stdout).decision).not.toBe('block');
      const transferred = JSON.parse(await readFile(authority, 'utf8'));
      expect(transferred.generation).toBe(committed.generation + 1);
      expect(transferred.owner.taskInstanceId).not.toBe(committed.owner.taskInstanceId);
      expect((await resolveCursorApplicability({ projectRoot, sessionId: 'new' })).status).toBe('OWNED');
    } finally { await rm(projectRoot, { recursive: true, force: true }); }
  }, 30000);
it('does not infer retry identity from a pre-existing same-session route', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-handoff-retry-'));
    try {
      await copyTemplateClaude(projectRoot);
      const runId = `handoff-${'4'.repeat(64)}`;
      const settings = JSON.parse(await readFile(path.join(projectRoot, '.claude/settings.json'), 'utf8'));
      const hook = settings.hooks.UserPromptExpansion[0].hooks[0].command;
      const input = { hook_event_name: 'UserPromptExpansion', session_id: 'new', expansion_type: 'slash_command', command_name: 'ukit:handoff-fullstack', command_args: `--resume-run=${runId}` };
      const invoke = (command, payload, extra = {}) => spawnSync('bash', ['-c', command], { cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot, ...extra }, input: JSON.stringify(payload), encoding: 'utf8' });
      const start = invoke('bash "$CLAUDE_PROJECT_DIR/.claude/hooks/skill-router.sh"', { session_id: 'old', prompt: 'Implement the handoff task' });
      expect(start.status, start.stderr).toBe(0);
      const original = JSON.parse(await readFile(path.join(projectRoot, '.claude/ukit/skill-router-state.json'), 'utf8'));
      await bindHandoffRun({ projectRoot, runId, sessionId: 'old', taskInstanceId: original.taskInstanceId, routeGeneration: original.taskInstanceId });
      const dir = path.join(projectRoot, 'docs/AI_HANDOFF');
      await mkdir(dir, { recursive: true });
      const cursor = `RunId: ${runId}\nPhase: I3\nPaused: yes\nNext: continue\n`;
      await writeFile(path.join(dir, 'RUN.md'), cursor);
      expect(invoke('bash "$CLAUDE_PROJECT_DIR/.claude/hooks/skill-router.sh"', { session_id: 'new', prompt: 'Resume the handoff task' }).status).toBe(0);
      const preload = path.join(projectRoot, 'crash-preload.cjs');
      await writeFile(preload, `const fs=require('node:fs/promises'); const rename=fs.rename; fs.rename=async (...a)=>{ if(String(a[1]).endsWith('.authority')) { await rename(...a); process.exit(75); } return rename(...a); };`);
      invoke(hook, input, { NODE_OPTIONS: `--require=${preload}` });
      const { authorityPath } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
      const file = authorityPath(projectRoot, runId);
      const committed = JSON.parse(await readFile(file, 'utf8'));
      expect(committed.owner.sessionId).toBe('new');
      expect(await readFile(path.join(dir, 'RUN.md'), 'utf8')).toBe(cursor);
      await ageLocks(projectRoot);
      const retry = invoke(hook, input);
      expect(retry.status, retry.stderr).toBe(0);
      expect(JSON.parse(retry.stdout).decision).not.toBe('block');
      const transferred = JSON.parse(await readFile(file, 'utf8'));
      expect(transferred.generation).toBe(committed.generation + 1);
      expect(transferred.owner.taskInstanceId).not.toBe(committed.owner.taskInstanceId);
      expect((await resolveCursorApplicability({ projectRoot, sessionId: 'new' })).status).toBe('OWNED');
      expect(await readFile(path.join(dir, 'RUN.md'), 'utf8')).toBe(cursor.replace('Paused: yes', 'Paused: no'));
    } finally { await rm(projectRoot, { recursive: true, force: true }); }
  }, 30000);
it('serializes competing explicit invocations across production hook processes', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-handoff-hook-concurrent-'));
    try {
      await copyTemplateClaude(projectRoot);
      const runId = `handoff-${'6'.repeat(64)}`;
      await bindHandoffRun({ projectRoot, runId, sessionId: 'original', taskInstanceId: 'original', routeGeneration: 'original' });
      const cursorDir = path.join(projectRoot, 'docs/AI_HANDOFF');
      await mkdir(cursorDir, { recursive: true });
      await writeFile(path.join(cursorDir, 'RUN.md'), `RunId: ${runId}\nPhase: I3\nPaused: yes\nNext: continue\n`);
      const settings = JSON.parse(await readFile(path.join(projectRoot, '.claude/settings.json'), 'utf8'));
      const command = settings.hooks.UserPromptExpansion[0].hooks[0].command;
      const invoke = session => new Promise((resolve, reject) => {
        const child = spawn('bash', ['-c', command], { cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot } });
        let stdout = '', stderr = '';
        child.stdout.on('data', data => { stdout += data; });
        child.stderr.on('data', data => { stderr += data; });
        child.on('error', reject);
        child.on('close', status => resolve({ status, stdout, stderr }));
        child.stdin.end(JSON.stringify({ hook_event_name: 'UserPromptExpansion', session_id: session, expansion_type: 'slash_command', command_name: 'ukit:handoff-fullstack', command_args: `--resume-run=${runId}` }));
      });
      const results = await Promise.all(['one', 'two'].map(invoke));
      for (const result of results) expect(result.status, result.stderr).toBe(0);
      const statuses = await Promise.all(['one', 'two'].map(sessionId => resolveCursorApplicability({ projectRoot, sessionId })));
      expect(statuses.filter(result => result.status === 'OWNED')).toHaveLength(1);
      const { authorityPath } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
      const authority = JSON.parse(await readFile(authorityPath(projectRoot, runId), 'utf8'));
      expect(authority.owner.sessionId).toBe(['one', 'two'][statuses.findIndex(result => result.status === 'OWNED')]);
    } finally { await rm(projectRoot, { recursive: true, force: true }); }
  });
it('prevents a delayed same-session claimant from overwriting the winning route', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-handoff-same-session-race-'));
    try {
      await copyTemplateClaude(projectRoot);
      const runId = `handoff-${'9'.repeat(64)}`;
      await bindHandoffRun({ projectRoot, runId, sessionId: 'old', taskInstanceId: 'old', routeGeneration: 'old' });
      const dir = path.join(projectRoot, 'docs/AI_HANDOFF');
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, 'RUN.md'), `RunId: ${runId}\nPhase: I3\nPaused: yes\nNext: continue\n`);
      const preload = path.join(projectRoot, 'delay.cjs');
      const marker = path.join(projectRoot, 'committed');
      await writeFile(preload, `const fs=require('node:fs/promises'); const rename=fs.rename; fs.rename=async (...a)=>{ await rename(...a); if(String(a[1]).endsWith('.authority')) { await fs.writeFile(process.env.MARKER,'1'); for (let i=0;i<1000;i++){ try { await fs.access(process.env.GATE); break; } catch { await new Promise(r=>setTimeout(r,10)); } } } };`);
      // Contender preload: records the first EEXIST on a '.lock' dir (proof it hit the held lock) instead of a fixed sleep.
      const contendPreload = path.join(projectRoot, 'contend.cjs');
      const gate = path.join(projectRoot, 'gate');
      await writeFile(contendPreload, `const fs=require('node:fs/promises'); const mk=fs.mkdir; fs.mkdir=async (...a)=>{ try { return await mk(...a); } catch (e) { if (e && e.code==='EEXIST' && String(a[0]).endsWith('.lock')) await fs.writeFile(process.env.CONTEND,'1').catch(()=>{}); throw e; } };`);
      const settings = JSON.parse(await readFile(path.join(projectRoot, '.claude/settings.json'), 'utf8'));
      const command = settings.hooks.UserPromptExpansion[0].hooks[0].command;
      const payload = JSON.stringify({ hook_event_name: 'UserPromptExpansion', session_id: 'same', expansion_type: 'slash_command', command_name: 'ukit:handoff-fullstack', command_args: `--resume-run=${runId}` });
      const run = extra => new Promise((resolve, reject) => {
        const child = spawn('bash', ['-c', command], { cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot, ...extra } });
        let stdout = '', stderr = '';
        child.stdout.on('data', data => { stdout += data; }); child.stderr.on('data', data => { stderr += data; });
        child.on('error', reject); child.on('close', status => resolve({ status, stdout, stderr })); child.stdin.end(payload);
      });
      const first = run({ NODE_OPTIONS: `--require=${preload}`, MARKER: marker, GATE: gate });
      // Wait for the first claimant to commit (marker) — condition-based, not a fixed 2 s budget: under release-load
      // contention the bash + hook-chain spawn can exceed 2 s. If the child exits without committing, fail with its stderr.
      let firstDone = null; first.then((r) => { firstDone = r; });
      for (let i = 0; i < 1000 && !firstDone; i++) {
        try { await readFile(marker); break; } catch { await new Promise(resolve => setTimeout(resolve, 10)); }
      }
      await readFile(marker).catch((e) => { throw new Error(`first claimant never committed: ${firstDone ? `exit ${firstDone.status} ${firstDone.stderr}` : e.message}`); });
      const contended = path.join(projectRoot, 'contended');
      const second = run({ NODE_OPTIONS: `--require=${contendPreload}`, CONTEND: contended });
      // Release the held lock as soon as the second process has hit it (or after a 5 s safety cap).
      for (let i = 0; i < 500; i++) { try { await readFile(contended); break; } catch { await new Promise(resolve => setTimeout(resolve, 10)); } }
      await writeFile(gate, '1');
      const results = await Promise.all([first, second]);
      for (const result of results) expect(result.status, result.stderr).toBe(0);
      const { authorityPath } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
      const authority = JSON.parse(await readFile(authorityPath(projectRoot, runId), 'utf8'));
      const route = JSON.parse(await readFile(path.join(projectRoot, '.ukit/storage/cache/route-state/same.json'), 'utf8'));
      expect(route.taskInstanceId).toBe(authority.owner.taskInstanceId);
      expect((await resolveCursorApplicability({ projectRoot, sessionId: 'same' })).status).toBe('OWNED');
    } finally { await rm(projectRoot, { recursive: true, force: true }); }
  }, 30000);
it('does not replace existing authority when the immutable binding is missing', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-handoff-missing-binding-'));
    try {
      const { claimHandoffResume, provenancePath, authorityPath } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
      const runId = `handoff-${'7'.repeat(64)}`;
      const original = { projectRoot, runId, sessionId: 'original', taskInstanceId: 'task-original', routeGeneration: 'task-original' };
      await bindHandoffRun(original);
      await claimHandoffResume({ ...original, sessionId: 'next', taskInstanceId: 'task-next', routeGeneration: 'task-next' });
      const authority = authorityPath(projectRoot, runId);
      const before = await readFile(authority);
      await rm(provenancePath(projectRoot, runId));
      await expect(bindHandoffRun(original)).rejects.toThrow();
      expect(await readFile(authority)).toEqual(before);
      expect((await resolveHandoffApplicability(original)).status).toBe('UNKNOWN');
    } finally { await rm(projectRoot, { recursive: true, force: true }); }
  });
});
