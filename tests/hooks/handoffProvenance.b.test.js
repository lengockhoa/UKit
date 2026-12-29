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
it('binds a routed task through the registered Skill hook', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-handoff-route-'));
    try {
      await mkdir(path.join(projectRoot, '.claude'), { recursive: true });
      await copyTemplateClaude(projectRoot);
      const settings = JSON.parse(await readFile(path.join(projectRoot, '.claude/settings.json'), 'utf8'));
      const hook = settings.hooks.PreToolUse.find(entry => entry.matcher === 'Skill').hooks[0].command;
      const expansionHook = settings.hooks.UserPromptExpansion[0].hooks[0].command;
      const invoke = (command, input) => {
        const result = spawnSync('bash', ['-c', command], { cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot }, input: JSON.stringify(input), encoding: 'utf8' });
        expect(result.status, result.stderr).toBe(0);
        return result;
      };
      const session_id = 'session-route';
      invoke('bash "$CLAUDE_PROJECT_DIR/.claude/hooks/skill-router.sh"', { session_id, prompt: 'Implement the handoff changes' });
      const statePath = path.join(projectRoot, '.claude/ukit/skill-router-state.json');
      const routed = JSON.parse(await readFile(statePath, 'utf8'));
      invoke(hook, { hook_event_name: 'PreToolUse', session_id, tool_name: 'Skill', tool_input: { skill: 'unrelated-skill' } });
      expect(JSON.parse(await readFile(statePath, 'utf8'))).toEqual(routed);
      await writeFile(path.join(projectRoot, '.claude/ukit/runtime/compact-threshold.mjs'), 'process.stdout.write(JSON.stringify({systemMessage:"unexpected second document"}));');
      const expansion = invoke(expansionHook, { hook_event_name: 'UserPromptExpansion', session_id, expansion_type: 'slash_command', command_name: 'ukit:handoff-fullstack', prompt: '/ukit:handoff-fullstack' });
      const started = JSON.parse(await readFile(statePath, 'utf8'));
      expect(JSON.parse(expansion.stdout).hookSpecificOutput.additionalContext).toContain(started.handoffRunId);
      expect(started.taskInstanceId).toBe(routed.taskInstanceId);
      expect(started.handoffRunId).toBeTruthy();
      expect((await resolveHandoffApplicability({ projectRoot, sessionId: session_id, taskInstanceId: started.taskInstanceId, routeGeneration: started.routeGeneration, runId: started.handoffRunId })).status).toBe('OWNED');
      invoke(hook, { hook_event_name: 'PreToolUse', session_id, tool_name: 'Skill', tool_input: { skill: 'ukit:handoff-fullstack' } });
      expect(JSON.parse(await readFile(statePath, 'utf8')).handoffRunId).toBe(started.handoffRunId);
      const cursorDir = path.join(projectRoot, 'docs/AI_HANDOFF');
      await mkdir(cursorDir, { recursive: true });
      await writeFile(path.join(cursorDir, 'RUN.md'), `Command: handoff-fullstack\nRunId: ${started.handoffRunId}\nPhase: I3\nNext: finish the owned task\n`);
      const resume = spawnSync('bash', [path.join(projectRoot, '.claude/hooks/handoff-resume.sh')], {
        cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot },
        input: JSON.stringify({ source: 'compact', session_id }), encoding: 'utf8',
      });
      expect(resume.status, resume.stderr).toBe(0);
      expect(resume.stdout).toContain('UKIT HANDOFF RESUME');
      expect(resume.stdout).toContain('finish the owned task');
      const paused = `Command: handoff-fullstack\nRunId: ${started.handoffRunId}\nPhase: I3\nPaused: yes\nNext: finish the owned task\n`;
      await writeFile(path.join(cursorDir, 'RUN.md'), paused);
      const transcript = path.join(projectRoot, 'transcript.jsonl');
      await writeFile(transcript, JSON.stringify({ type: 'user', message: { role: 'user', content: '<command-name>/ukit:handoff-fullstack</command-name>' } }) + '\n');
      const pausedResume = spawnSync('bash', [path.join(projectRoot, '.claude/hooks/handoff-resume.sh')], {
        cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot },
        input: JSON.stringify({ source: 'compact', session_id, transcript_path: transcript }), encoding: 'utf8',
      });
      expect(pausedResume.status, pausedResume.stderr).toBe(0);
      expect(await readFile(path.join(cursorDir, 'RUN.md'), 'utf8')).toBe(paused);
      await writeFile(path.join(cursorDir, 'RUN.md'), paused.replace('Paused: yes', 'Paused: no'));
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });
it('explicitly resumes an existing bound run in a fresh task of the same session', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-handoff-explicit-resume-'));
    try {
      await copyTemplateClaude(projectRoot);
      const invoke = (input) => spawnSync('bash', [path.join(projectRoot, '.claude/hooks/skill-router.sh')], {
        cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot }, input: JSON.stringify(input), encoding: 'utf8',
      });
      const session_id = 'resume-session';
      expect(invoke({ session_id, prompt: 'Start work' }).status).toBe(0);
      const expansion = { hook_event_name: 'UserPromptExpansion', session_id, expansion_type: 'slash_command', command_name: 'ukit:handoff-fullstack' };
      expect(invoke(expansion).status).toBe(0);
      const statePath = path.join(projectRoot, '.claude/ukit/skill-router-state.json');
      const first = JSON.parse(await readFile(statePath, 'utf8'));
      const cursorDir = path.join(projectRoot, 'docs/AI_HANDOFF');
      await mkdir(cursorDir, { recursive: true });
      await writeFile(path.join(cursorDir, 'RUN.md'), `Command: handoff-fullstack\nRunId: ${first.handoffRunId}\nPhase: I3\nPaused: yes\nNext: finish work\n`);
      expect(invoke({ session_id, prompt: 'Now explicitly resume the handoff run' }).status).toBe(0);
      expect(invoke({ ...expansion, command_args: `--resume-run=${first.handoffRunId}` }).status).toBe(0);
      expect((await resolveCursorApplicability({ projectRoot, sessionId: session_id })).status).toBe('OWNED');
      const resumedCursor = await readFile(path.join(cursorDir, 'RUN.md'), 'utf8');
      expect(resumedCursor).toBe(`Command: handoff-fullstack\nRunId: ${first.handoffRunId}\nPhase: I3\nPaused: no\nNext: finish work\n`);
      const settings = JSON.parse(await readFile(path.join(projectRoot, '.claude/settings.json'), 'utf8'));
      const skillResult = spawnSync('bash', ['-c', settings.hooks.PreToolUse.find(entry => entry.matcher === 'Skill').hooks[0].command], {
        cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot }, input: JSON.stringify({ hook_event_name: 'PreToolUse', session_id, tool_name: 'Skill', tool_input: { skill: 'ukit:handoff-fullstack', args: `--resume-run=${first.handoffRunId}` } }), encoding: 'utf8',
      });
      expect(skillResult.status, skillResult.stderr).toBe(0);
      expect(JSON.parse(skillResult.stdout).hookSpecificOutput.permissionDecision).not.toBe('deny');
      const bareContinuation = invoke(expansion);
      expect(bareContinuation.status, bareContinuation.stderr).toBe(0);
      expect(JSON.parse(bareContinuation.stdout).hookSpecificOutput.additionalContext).toContain(first.handoffRunId);
      expect((await resolveCursorApplicability({ projectRoot, sessionId: session_id })).status).toBe('OWNED');
      const { authorityPath } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
      const activePath = authorityPath(projectRoot, first.handoffRunId);
      const active = await readFile(activePath, 'utf8');
      const oldRoute = { sessionId: session_id, taskInstanceId: first.taskInstanceId, routeGeneration: first.routeGeneration, handoffRunId: first.handoffRunId };
      const routePath = path.join(projectRoot, '.ukit/storage/cache/route-state', `${session_id}.json`);
      const currentRoute = await readFile(routePath, 'utf8');
      await rm(activePath);
      expect((await resolveCursorApplicability({ projectRoot, sessionId: session_id })).status).toBe('UNKNOWN');
      await writeFile(routePath, JSON.stringify(oldRoute));
      expect((await resolveCursorApplicability({ projectRoot, sessionId: session_id })).status).toBe('UNKNOWN');
      const { claimHandoffResume } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
      await expect(claimHandoffResume({ projectRoot, sessionId: 'another', taskInstanceId: 'task-another', routeGeneration: 'task-another', runId: first.handoffRunId })).rejects.toThrow();
      await writeFile(activePath, active);
      await writeFile(routePath, JSON.stringify(oldRoute));
      expect((await resolveCursorApplicability({ projectRoot, sessionId: session_id })).status).not.toBe('OWNED');
      await writeFile(activePath, '{broken');
      expect((await resolveCursorApplicability({ projectRoot, sessionId: session_id })).status).toBe('UNKNOWN');
      await expect(claimHandoffResume({ projectRoot, sessionId: 'another', taskInstanceId: 'task-another', routeGeneration: 'task-another', runId: first.handoffRunId })).rejects.toThrow();
      await writeFile(activePath, active);
      await writeFile(routePath, currentRoute);
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });
it('does not unpause or resume a historical cursor without current ownership', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-handoff-resume-'));
    try {
      await copyTemplateClaude(projectRoot);
      const cursorDir = path.join(projectRoot, 'docs/AI_HANDOFF');
      await mkdir(cursorDir, { recursive: true });
      const runPath = path.join(cursorDir, 'RUN.md');
      const original = 'Command: handoff-fullstack\nPhase: I3\nPaused: yes\nNext: historical work\n';
      await writeFile(runPath, original);
      const transcript = path.join(projectRoot, 'transcript.jsonl');
      await writeFile(transcript, JSON.stringify({ type: 'user', message: { role: 'user', content: '<command-name>/ukit:handoff-fullstack</command-name>' } }) + '\n');
      const result = spawnSync('bash', [path.join(projectRoot, '.claude/hooks/handoff-resume.sh')], {
        cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot },
        input: JSON.stringify({ source: 'compact', session_id: 'new-session', transcript_path: transcript }), encoding: 'utf8',
      });
      expect(result.status, result.stderr).toBe(0);
      expect(await readFile(runPath, 'utf8')).toBe(original);
      expect(result.stdout).not.toContain('UKIT HANDOFF RESUME');
      expect(result.stdout).toContain('UNKNOWN');
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });
it('continues a blocked run on an authorized explicit invocation', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-handoff-blocked-'));
    try {
      await copyTemplateClaude(projectRoot);
      const runId = `handoff-${'9'.repeat(64)}`;
      await bindHandoffRun({ projectRoot, sessionId: 'owner', taskInstanceId: 'task-owner', routeGeneration: 'task-owner', runId });
      const dir = path.join(projectRoot, 'docs/AI_HANDOFF');
      await mkdir(dir, { recursive: true });
      const cursor = `Command: handoff-fullstack\nRunId: ${runId}\nPhase: blocked\nPaused: yes\nNext: resolve blocker\n`;
      await writeFile(path.join(dir, 'RUN.md'), cursor);
      const settings = JSON.parse(await readFile(path.join(projectRoot, '.claude/settings.json'), 'utf8'));
      const result = spawnSync('bash', ['-c', settings.hooks.UserPromptExpansion[0].hooks[0].command], { cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot }, input: JSON.stringify({ hook_event_name: 'UserPromptExpansion', session_id: 'new', expansion_type: 'slash_command', command_name: 'ukit:handoff-fullstack', command_args: `--resume-run=${runId}` }), encoding: 'utf8' });
      expect(result.status, result.stderr).toBe(0);
      expect(JSON.parse(result.stdout).decision).not.toBe('block');
      expect(await readFile(path.join(dir, 'RUN.md'), 'utf8')).toBe(cursor.replace('Paused: yes', 'Paused: no'));
      const resume = spawnSync('bash', [path.join(projectRoot, '.claude/hooks/handoff-resume.sh')], { cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot }, input: JSON.stringify({ source: 'compact', session_id: 'new' }), encoding: 'utf8' });
      expect(resume.stdout).toContain('resolve blocker');
    } finally { await rm(projectRoot, { recursive: true, force: true }); }
  });
it('lifts a pause line that carries text after the yes, and keeps the text', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-handoff-paused-text-'));
    try {
      await copyTemplateClaude(projectRoot);
      const runId = `handoff-${'8'.repeat(64)}`;
      await bindHandoffRun({ projectRoot, sessionId: 'owner', taskInstanceId: 'task-owner', routeGeneration: 'task-owner', runId });
      const dir = path.join(projectRoot, 'docs/AI_HANDOFF');
      await mkdir(dir, { recursive: true });
      const cursor = `Command: handoff-fullstack\nRunId: ${runId}\nPhase: blocked\nPaused: yes (waiting for a key)\nPaused: yes.\nNext: resolve blocker\n`;
      await writeFile(path.join(dir, 'RUN.md'), cursor);
      const settings = JSON.parse(await readFile(path.join(projectRoot, '.claude/settings.json'), 'utf8'));
      const result = spawnSync('bash', ['-c', settings.hooks.UserPromptExpansion[0].hooks[0].command], { cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot }, input: JSON.stringify({ hook_event_name: 'UserPromptExpansion', session_id: 'new', expansion_type: 'slash_command', command_name: 'ukit:handoff-fullstack', command_args: `--resume-run=${runId}` }), encoding: 'utf8' });
      expect(result.status, result.stderr).toBe(0);
      expect(await readFile(path.join(dir, 'RUN.md'), 'utf8')).toBe(cursor.replaceAll('Paused: yes', 'Paused: no'));
    } finally { await rm(projectRoot, { recursive: true, force: true }); }
  });
it('refuses ambiguous legacy transfer state rather than recovering it', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-handoff-recover-'));
    try {
      const { claimHandoffResume, provenancePath } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
      const identity = { projectRoot, runId: `handoff-${'d'.repeat(64)}`, sessionId: 'b', taskInstanceId: 'task-b', routeGeneration: 'task-b' };
      await bindHandoffRun({ projectRoot, sessionId: 'a', taskInstanceId: 'task-a', routeGeneration: 'task-a', runId: identity.runId });
      const bindingPath = provenancePath(projectRoot, identity.runId);
      await writeFile(`${bindingPath}.transferred`, JSON.stringify({ version: 1, runId: identity.runId, sessionId: identity.sessionId, taskInstanceId: identity.taskInstanceId, routeGeneration: identity.routeGeneration }));
      await expect(claimHandoffResume(identity)).rejects.toThrow();
      await expect(readFile(`${bindingPath}.active`)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally { await rm(projectRoot, { recursive: true, force: true }); }
  });
it('fails closed on an ambiguous legacy claim with a missing active pointer', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-handoff-claim-crash-'));
    try {
      const { claimHandoffResume, provenancePath, resumeClaimPath } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
      const identity = { projectRoot, runId: `handoff-${'8'.repeat(64)}`, sessionId: 'b', taskInstanceId: 'task-b', routeGeneration: 'task-b' };
      await bindHandoffRun({ projectRoot, sessionId: 'a', taskInstanceId: 'task-a', routeGeneration: 'task-a', runId: identity.runId });
      const bindingPath = provenancePath(projectRoot, identity.runId);
      const crypto = await import('node:crypto');
      const bindingHash = crypto.createHash('sha256').update(await readFile(bindingPath)).digest('hex');
      const claim = { version: 1, runId: identity.runId, sessionId: 'b', taskInstanceId: 'task-b', routeGeneration: 'task-b', bindingHash };
      await writeFile(`${bindingPath}.transferred`, JSON.stringify({ version: 1, runId: identity.runId, sessionId: 'b', taskInstanceId: 'task-b', routeGeneration: 'task-b' }));
      const claimPath = resumeClaimPath(projectRoot, identity);
      await mkdir(path.dirname(claimPath), { recursive: true });
      await writeFile(claimPath, JSON.stringify(claim));
      const beforeBinding = await readFile(bindingPath);
      const beforeMarker = await readFile(`${bindingPath}.transferred`);
      const beforeClaim = await readFile(claimPath);
      await expect(claimHandoffResume(identity)).rejects.toThrow('active resume claim missing');
      expect(await readFile(bindingPath)).toEqual(beforeBinding);
      expect(await readFile(`${bindingPath}.transferred`)).toEqual(beforeMarker);
      expect(await readFile(claimPath)).toEqual(beforeClaim);
      await expect(readFile(`${bindingPath}.active`)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally { await rm(projectRoot, { recursive: true, force: true }); }
  });
it.each(['before'])('fails closed at %s authority commit in a production hook', async (boundary) => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-handoff-commit-crash-'));
    try {
      await copyTemplateClaude(projectRoot);
      const runId = `handoff-${'5'.repeat(64)}`;
      const original = { projectRoot, runId, sessionId: 'old', taskInstanceId: 'old-task', routeGeneration: 'old-task' };
      await bindHandoffRun(original);
      const dir = path.join(projectRoot, 'docs/AI_HANDOFF');
      await mkdir(dir, { recursive: true });
      const cursor = `RunId: ${runId}\nPhase: I3\nPaused: yes\nNext: continue\n`;
      await writeFile(path.join(dir, 'RUN.md'), cursor);
      const preload = path.join(projectRoot, 'crash-preload.cjs');
      await writeFile(preload, `const fs = require('node:fs/promises'); const rename = fs.rename; fs.rename = async (...args) => { if (String(args[1]).endsWith('.authority')) { if (process.env.CRASH_BOUNDARY === 'before') process.exit(74); await rename(...args); process.exit(75); } return rename(...args); };`);
      const settings = JSON.parse(await readFile(path.join(projectRoot, '.claude/settings.json'), 'utf8'));
      const result = spawnSync('bash', ['-c', settings.hooks.UserPromptExpansion[0].hooks[0].command], {
        cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot, NODE_OPTIONS: `--require=${preload}`, CRASH_BOUNDARY: boundary },
        input: JSON.stringify({ hook_event_name: 'UserPromptExpansion', session_id: 'new', expansion_type: 'slash_command', command_name: 'ukit:handoff-fullstack', command_args: `--resume-run=${runId}` }), encoding: 'utf8',
      });
      const { authorityPath } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
      const authority = JSON.parse(await readFile(authorityPath(projectRoot, runId), 'utf8'));
      expect(authority.owner.sessionId).toBe(boundary === 'before' ? 'old' : 'new');
      expect((await resolveHandoffApplicability(original)).status).toBe(boundary === 'before' ? 'OWNED' : 'NOT_OWNED');
      expect(await readFile(path.join(dir, 'RUN.md'), 'utf8')).toBe(cursor);
      const applicability = await resolveCursorApplicability({ projectRoot, sessionId: 'new' });
      expect(applicability).toMatchObject({ status: 'UNKNOWN', reason: 'route identity unavailable' });
      expect(await readFile(path.join(dir, 'RUN.md'), 'utf8')).toBe(cursor);
      expect(result.status).not.toBeNull();
    } finally { await rm(projectRoot, { recursive: true, force: true }); }
  });
it.each(['after'])('fails closed at %s authority commit in a production hook', async (boundary) => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-handoff-commit-crash-'));
    try {
      await copyTemplateClaude(projectRoot);
      const runId = `handoff-${'5'.repeat(64)}`;
      const original = { projectRoot, runId, sessionId: 'old', taskInstanceId: 'old-task', routeGeneration: 'old-task' };
      await bindHandoffRun(original);
      const dir = path.join(projectRoot, 'docs/AI_HANDOFF');
      await mkdir(dir, { recursive: true });
      const cursor = `RunId: ${runId}\nPhase: I3\nPaused: yes\nNext: continue\n`;
      await writeFile(path.join(dir, 'RUN.md'), cursor);
      const preload = path.join(projectRoot, 'crash-preload.cjs');
      await writeFile(preload, `const fs = require('node:fs/promises'); const rename = fs.rename; fs.rename = async (...args) => { if (String(args[1]).endsWith('.authority')) { if (process.env.CRASH_BOUNDARY === 'before') process.exit(74); await rename(...args); process.exit(75); } return rename(...args); };`);
      const settings = JSON.parse(await readFile(path.join(projectRoot, '.claude/settings.json'), 'utf8'));
      const result = spawnSync('bash', ['-c', settings.hooks.UserPromptExpansion[0].hooks[0].command], {
        cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot, NODE_OPTIONS: `--require=${preload}`, CRASH_BOUNDARY: boundary },
        input: JSON.stringify({ hook_event_name: 'UserPromptExpansion', session_id: 'new', expansion_type: 'slash_command', command_name: 'ukit:handoff-fullstack', command_args: `--resume-run=${runId}` }), encoding: 'utf8',
      });
      const { authorityPath } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
      const authority = JSON.parse(await readFile(authorityPath(projectRoot, runId), 'utf8'));
      expect(authority.owner.sessionId).toBe(boundary === 'before' ? 'old' : 'new');
      expect((await resolveHandoffApplicability(original)).status).toBe(boundary === 'before' ? 'OWNED' : 'NOT_OWNED');
      expect(await readFile(path.join(dir, 'RUN.md'), 'utf8')).toBe(cursor);
      const applicability = await resolveCursorApplicability({ projectRoot, sessionId: 'new' });
      expect(applicability).toMatchObject({ status: 'UNKNOWN', reason: 'route identity unavailable' });
      expect(await readFile(path.join(dir, 'RUN.md'), 'utf8')).toBe(cursor);
      expect(result.status).not.toBeNull();
    } finally { await rm(projectRoot, { recursive: true, force: true }); }
  });
it('does not mutate route state when the ownership commit is denied', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-handoff-denied-prepare-'));
    try {
      await copyTemplateClaude(projectRoot);
      const settings = JSON.parse(await readFile(path.join(projectRoot, '.claude/settings.json'), 'utf8'));
      const hook = settings.hooks.UserPromptExpansion[0].hooks[0].command;
      const invoke = (payload, extra = {}) => spawnSync('bash', ['-c', hook], { cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot, ...extra }, input: JSON.stringify(payload), encoding: 'utf8' });
      const expansion = { hook_event_name: 'UserPromptExpansion', session_id: 'old', expansion_type: 'slash_command', command_name: 'ukit:handoff-fullstack' };
      expect(invoke(expansion).status).toBe(0);
      const statePath = path.join(projectRoot, '.claude/ukit/skill-router-state.json');
      const state = await readFile(statePath);
      const runId = JSON.parse(state).handoffRunId;
      const { authorityPath, resumeClaimPath } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
      const authority = authorityPath(projectRoot, runId);
      const beforeAuthority = await readFile(authority);
      const dir = path.join(projectRoot, 'docs/AI_HANDOFF');
      await mkdir(dir, { recursive: true });
      const cursor = `RunId: ${runId}\nPhase: I3\nPaused: yes\nNext: continue\n`;
      await writeFile(path.join(dir, 'RUN.md'), cursor);
      const route = path.join(projectRoot, '.ukit/storage/cache/route-state/new.json');
      const preload = path.join(projectRoot, 'deny-preload.cjs');
      await writeFile(preload, `const fs=require('node:fs/promises'); const rename=fs.rename; fs.rename=async (...a)=>{ if(String(a[1]).endsWith('.authority')) { const e=new Error('injected commit failure'); e.code='EACCES'; throw e; } return rename(...a); };`);
      const result = invoke({ ...expansion, session_id: 'new', command_args: `--resume-run=${runId}` }, { NODE_OPTIONS: `--require=${preload}` });
      expect(result.status, result.stderr).toBe(0);
      expect(JSON.parse(result.stdout).decision).toBe('block');
      expect(await readFile(authority)).toEqual(beforeAuthority);
      expect(await readFile(path.join(dir, 'RUN.md'), 'utf8')).toBe(cursor);
      await expect(readFile(route)).rejects.toMatchObject({ code: 'ENOENT' });
      expect(await readFile(statePath)).toEqual(state);
      const prepared = JSON.parse(await readFile(statePath, 'utf8'));
      await expect(readFile(resumeClaimPath(projectRoot, { runId, sessionId: 'new', taskInstanceId: prepared.taskInstanceId, routeGeneration: prepared.routeGeneration }))).rejects.toMatchObject({ code: 'ENOENT' });
    } finally { await rm(projectRoot, { recursive: true, force: true }); }
  });
});
