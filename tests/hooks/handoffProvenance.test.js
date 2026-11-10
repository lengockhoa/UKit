import { describe, expect, it } from 'vitest';
import { mkdtemp, rm, mkdir, cp, readFile, writeFile } from 'node:fs/promises';
import { spawn, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { bindHandoffRun, resolveHandoffApplicability, resolveCursorApplicability } from '../../template_project/.claude/ukit/runtime/handoff-provenance.mjs';

// Fixture isolation: template_project/.claude may carry generated runtime state
// (e.g. skill-router-state.json written by a real session in this repo). Sandbox
// copies must exclude it so tests can prove which side actually created state.
const copyTemplateClaude = (projectRoot) => cp(
  path.resolve('template_project/.claude'),
  path.join(projectRoot, '.claude'),
  { recursive: true, filter: (src) => path.basename(src) !== 'skill-router-state.json' },
);

describe('handoff provenance', () => {
  it('fixture isolation control: a sandbox template copy never carries generated router state', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-fixture-control-'));
    try {
      await copyTemplateClaude(projectRoot);
      await expect(readFile(path.join(projectRoot, '.claude/ukit/skill-router-state.json'))).rejects.toMatchObject({ code: 'ENOENT' });
    } finally { await rm(projectRoot, { recursive: true, force: true }); }
  });
  it.each([
    ['missing RunId', 'UserPromptExpansion', '--resume-run='],
    ['missing binding', 'UserPromptExpansion', `--resume-run=handoff-${'a'.repeat(64)}`],
    ['invalid arguments', 'UserPromptExpansion', '--resume-run=invalid extra'],
    ['wrong invocation path', 'PreToolUse', `--resume-run=handoff-${'a'.repeat(64)}`],
  ])('rejects %s at the registered hook boundary', async (_label, event, args) => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-resume-deny-'));
    try {
      await copyTemplateClaude(projectRoot);
      const dir = path.join(projectRoot, 'docs/AI_HANDOFF');
      await mkdir(dir, { recursive: true });
      const cursor = `Command: handoff-fullstack\nRunId: handoff-${'a'.repeat(64)}\nPhase: I3\nNext: continue\n`;
      const cursorPath = path.join(dir, 'RUN.md');
      await writeFile(cursorPath, cursor);
      const settings = JSON.parse(await readFile(path.join(projectRoot, '.claude/settings.json'), 'utf8'));
      const command = event === 'PreToolUse' ? settings.hooks.PreToolUse.find(e => e.matcher === 'Skill').hooks[0].command : settings.hooks.UserPromptExpansion[0].hooks[0].command;
      const input = event === 'PreToolUse'
        ? { hook_event_name: event, session_id: 's', tool_name: 'Skill', tool_input: { skill: 'ukit:handoff-fullstack', args } }
        : { hook_event_name: event, session_id: 's', expansion_type: 'slash_command', command_name: 'ukit:handoff-fullstack', command_args: args };
      const result = spawnSync('bash', ['-c', command], { cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot }, input: JSON.stringify(input), encoding: 'utf8' });
      expect(result.status, result.stderr).toBe(0);
      const output = JSON.parse(result.stdout);
      if (event === 'PreToolUse') {
        expect(output.hookSpecificOutput.permissionDecision).toBe('deny');
        expect(output.hookSpecificOutput.permissionDecisionReason).toBeTruthy();
      } else {
        expect(output.decision).toBe('block');
        expect(output.reason).toBeTruthy();
        expect(output.hookSpecificOutput?.decision).toBeUndefined();
      }
      expect(await readFile(cursorPath, 'utf8')).toBe(cursor);
      await expect(readFile(path.join(projectRoot, '.claude/ukit/skill-router-state.json'))).rejects.toMatchObject({ code: 'ENOENT' });
    } finally { await rm(projectRoot, { recursive: true, force: true }); }
  });
  it.each(['cursor mismatch', 'corrupt binding', 'corrupt active pointer'])('denies %s through the registered expansion without changing identity state', async (scenario) => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-handoff-corrupt-'));
    try {
      await copyTemplateClaude(projectRoot);
      const runId = `handoff-${'b'.repeat(64)}`;
      const { provenancePath } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
      await bindHandoffRun({ projectRoot, sessionId: 'owner', taskInstanceId: 'owner-task', routeGeneration: 'owner-task', runId });
      const bindingPath = provenancePath(projectRoot, runId);
      if (scenario === 'corrupt binding') await writeFile(bindingPath, '{broken');
      if (scenario === 'corrupt active pointer') await writeFile(`${bindingPath}.active`, '{broken');
      const binding = await readFile(bindingPath, 'utf8');
      const cursorDir = path.join(projectRoot, 'docs/AI_HANDOFF');
      await mkdir(cursorDir, { recursive: true });
      const cursor = `Command: handoff-fullstack\nRunId: ${scenario === 'cursor mismatch' ? `handoff-${'c'.repeat(64)}` : runId}\nPhase: I3\nNext: continue\n`;
      await writeFile(path.join(cursorDir, 'RUN.md'), cursor);
      const settings = JSON.parse(await readFile(path.join(projectRoot, '.claude/settings.json'), 'utf8'));
      const result = spawnSync('bash', ['-c', settings.hooks.UserPromptExpansion[0].hooks[0].command], {
        cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot },
        input: JSON.stringify({ hook_event_name: 'UserPromptExpansion', session_id: 'new', expansion_type: 'slash_command', command_name: 'ukit:handoff-fullstack', command_args: `--resume-run=${runId}` }), encoding: 'utf8',
      });
      expect(result.status, result.stderr).toBe(0);
      expect(result.stderr).toBe('');
      expect(JSON.parse(result.stdout).decision).toBe('block');
      expect(await readFile(path.join(cursorDir, 'RUN.md'), 'utf8')).toBe(cursor);
      expect(await readFile(bindingPath, 'utf8')).toBe(binding);
      await expect(readFile(path.join(projectRoot, '.claude/ukit/skill-router-state.json'))).rejects.toMatchObject({ code: 'ENOENT' });
      await expect(readFile(`${bindingPath}.transferred`)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally { await rm(projectRoot, { recursive: true, force: true }); }
  });
  it('rejects bare invocation from a fresh task when a live cursor already exists', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-handoff-bare-'));
    try {
      await copyTemplateClaude(projectRoot);
      const cursorDir = path.join(projectRoot, 'docs/AI_HANDOFF');
      await mkdir(cursorDir, { recursive: true });
      const cursor = `Command: handoff-fullstack\nRunId: handoff-${'a'.repeat(64)}\nPhase: I3\nNext: preserve old run\n`;
      await writeFile(path.join(cursorDir, 'RUN.md'), cursor);
      const settings = JSON.parse(await readFile(path.join(projectRoot, '.claude/settings.json'), 'utf8'));
      const command = settings.hooks.UserPromptExpansion[0].hooks[0].command;
      const result = spawnSync('bash', ['-c', command], { cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot }, input: JSON.stringify({ hook_event_name: 'UserPromptExpansion', session_id: 'fresh', expansion_type: 'slash_command', command_name: 'ukit:handoff-fullstack' }), encoding: 'utf8' });
      expect(result.status, result.stderr).toBe(0);
      expect(JSON.parse(result.stdout).decision).toBe('block');
      expect(await readFile(path.join(cursorDir, 'RUN.md'), 'utf8')).toBe(cursor);
      await expect(readFile(path.join(projectRoot, '.claude/ukit/skill-router-state.json'))).rejects.toMatchObject({ code: 'ENOENT' });
    } finally { await rm(projectRoot, { recursive: true, force: true }); }
  });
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
      await writeFile(path.join(projectRoot, '.claude/ukit/runtime/execution-ledger.mjs'), '');
      const stop = spawnSync(process.execPath, [path.join(projectRoot, '.claude/ukit/runtime/stop-coordinator.mjs'), '--evaluate-stop'], {
        cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot },
        input: JSON.stringify({ hook_event_name: 'Stop', session_id }), encoding: 'utf8',
      });
      expect(stop.status, stop.stderr).toBe(0);
      const decision = JSON.parse(stop.stdout);
      expect(decision.policyOwner).toBe('handoff-cursor');
      expect(decision.reason).toContain('finish the owned task');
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
  it.each(['before', 'after'])('fails closed at %s authority commit in a production hook', async (boundary) => {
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
      const { evaluateHandoffCursor } = await import('../../template_project/.claude/ukit/runtime/stop-coordinator.mjs');
      const stop = await evaluateHandoffCursor({ projectRoot, ownership: applicability });
      expect(stop).toMatchObject({ kind: 'advisory', blockedOutcome: true });
      expect(stop.systemMessage).toContain('ownership UNKNOWN');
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
  it.each(['sidecar', 'shared'])('reports committed but unreconciled when %s route persistence fails', async target => {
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
      await new Promise(resolve => setTimeout(resolve, 10500));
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
      await new Promise(resolve => setTimeout(resolve, 10500));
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
      await new Promise(resolve => setTimeout(resolve, 10500));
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
      await new Promise(resolve => setTimeout(resolve, 10500));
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
      await writeFile(preload, `const fs=require('node:fs/promises'); const rename=fs.rename; fs.rename=async (...a)=>{ await rename(...a); if(String(a[1]).endsWith('.authority')) { await fs.writeFile(process.env.MARKER,'1'); await new Promise(r=>setTimeout(r,1200)); } };`);
      const settings = JSON.parse(await readFile(path.join(projectRoot, '.claude/settings.json'), 'utf8'));
      const command = settings.hooks.UserPromptExpansion[0].hooks[0].command;
      const payload = JSON.stringify({ hook_event_name: 'UserPromptExpansion', session_id: 'same', expansion_type: 'slash_command', command_name: 'ukit:handoff-fullstack', command_args: `--resume-run=${runId}` });
      const run = extra => new Promise((resolve, reject) => {
        const child = spawn('bash', ['-c', command], { cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot, ...extra } });
        let stdout = '', stderr = '';
        child.stdout.on('data', data => { stdout += data; }); child.stderr.on('data', data => { stderr += data; });
        child.on('error', reject); child.on('close', status => resolve({ status, stdout, stderr })); child.stdin.end(payload);
      });
      const first = run({ NODE_OPTIONS: `--require=${preload}`, MARKER: marker });
      for (let i = 0; i < 100; i++) {
        try { await readFile(marker); break; } catch { await new Promise(resolve => setTimeout(resolve, 20)); }
      }
      await readFile(marker);
      const second = run({});
      const results = await Promise.all([first, second]);
      for (const result of results) expect(result.status, result.stderr).toBe(0);
      const { authorityPath } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
      const authority = JSON.parse(await readFile(authorityPath(projectRoot, runId), 'utf8'));
      const route = JSON.parse(await readFile(path.join(projectRoot, '.ukit/storage/cache/route-state/same.json'), 'utf8'));
      expect(route.taskInstanceId).toBe(authority.owner.taskInstanceId);
      expect((await resolveCursorApplicability({ projectRoot, sessionId: 'same' })).status).toBe('OWNED');
    } finally { await rm(projectRoot, { recursive: true, force: true }); }
  }, 15000);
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
  it.each(['different task', 'same task'])('does not let a delayed ordinary writer replace a newer %s route', async (scenario) => {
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
      await writeFile(preload, `const fs=require('node:fs/promises'); const read=fs.readFile; let reads=0; fs.readFile=async (...a)=>{const v=await read(...a); if(String(a[0]).endsWith('/route-state/same.json') && ++reads === 2) { await fs.writeFile(process.env.MARKER,'1'); await new Promise(r=>setTimeout(r,700));} return v;};`);
      const settings = JSON.parse(await readFile(path.join(projectRoot, '.claude/settings.json'), 'utf8'));
      const command = settings.hooks.UserPromptExpansion[0].hooks[0].command;
      const recovery = new Promise((resolve, reject) => {
        const child = spawn('bash', ['-c', command], { cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot, NODE_OPTIONS: `--require=${preload}`, MARKER: marker } });
        let stdout = '', stderr = ''; child.stdout.on('data', d => { stdout += d; }); child.stderr.on('data', d => { stderr += d; });
        child.on('error', reject); child.on('close', status => resolve({ status, stdout, stderr }));
        child.stdin.end(JSON.stringify({ hook_event_name: 'UserPromptExpansion', session_id: 'same', expansion_type: 'slash_command', command_name: 'ukit:handoff-fullstack', command_args: `--recover-run=${runId} --generation=0` }));
      });
      for (let i = 0; i < 150; i++) { try { await readFile(marker); break; } catch { await new Promise(resolve => setTimeout(resolve, 20)); } }
      await readFile(marker);
      const ordinary = spawn('bash', [path.join(projectRoot, '.claude/hooks/skill-router.sh')], { cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot } });
      const ordinaryExit = new Promise((resolve, reject) => { ordinary.on('error', reject); ordinary.on('close', resolve); });
      ordinary.stdin.end(JSON.stringify({ session_id: 'same', prompt: 'Implement unrelated feature' }));
      expect(await ordinaryExit).toBe(0);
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
  it('does not report an ownership failure when no cursor exists', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-handoff-absent-'));
    try {
      const { evaluateHandoffCursor } = await import('../../template_project/.claude/ukit/runtime/stop-coordinator.mjs');
      expect((await evaluateHandoffCursor({ projectRoot })).kind).toBe('none');
      expect(await resolveCursorApplicability({ projectRoot })).toMatchObject({ reason: 'run cursor absent' });
      const stop = spawnSync(process.execPath, [path.resolve('template_project/.claude/ukit/runtime/stop-coordinator.mjs'), '--evaluate-stop'], {
        cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot },
        input: JSON.stringify({ hook_event_name: 'Stop' }), encoding: 'utf8',
      });
      expect(stop.status, stop.stderr).toBe(0);
      expect(JSON.parse(stop.stdout).terminalOutcome).not.toBe('BLOCKED_AND_STOP');
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });
  it('does not mutate a cursor when the evaluator is called without ownership', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-handoff-unowned-'));
    try {
      const cursorDir = path.join(projectRoot, 'docs/AI_HANDOFF');
      await mkdir(cursorDir, { recursive: true });
      const runPath = path.join(cursorDir, 'RUN.md');
      const original = 'Command: handoff-fullstack\nPhase: I3\nCursor: stuck\nNext: continue\n';
      await writeFile(runPath, original);
      const { evaluateHandoffCursor } = await import('../../template_project/.claude/ukit/runtime/stop-coordinator.mjs');
      for (let i = 0; i < 5; i += 1) {
        const result = await evaluateHandoffCursor({ projectRoot });
        expect(result.kind).toBe('advisory');
        expect(result.systemMessage).toContain('UNKNOWN');
      }
      expect(await readFile(runPath, 'utf8')).toBe(original);
      await expect(readFile(path.join(projectRoot, '.ukit/storage/cache/stop-coordinator/state.json'))).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });
  // Field telemetry (3.4.81 audit): one project with a stale pre-RunId cursor marked ~2000 ordinary stops
  // BLOCKED ("run cursor identity unavailable"). A legacy cursor has no authority record at all, so a
  // session whose published route holds no handoff binding provably never claimed it.
  it('treats a legacy cursor as NOT_OWNED for a session with no handoff binding, and never marks its stop BLOCKED', async () => {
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
      const stop = () => spawnSync(process.execPath, [path.resolve('template_project/.claude/ukit/runtime/stop-coordinator.mjs'), '--evaluate-stop'], {
        cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot },
        input: JSON.stringify({ hook_event_name: 'Stop', session_id: 'session-a' }), encoding: 'utf8',
      });
      const bystander = stop();
      expect(bystander.status, bystander.stderr).toBe(0);
      expect(JSON.parse(bystander.stdout).terminalOutcome).not.toBe('BLOCKED_AND_STOP');
      expect(bystander.stdout).not.toContain('ownership UNKNOWN');
      expect(await readFile(runPath, 'utf8')).toBe(legacy);

      // Fail-closed controls: every ambiguous shape stays UNKNOWN.
      await writeFile(routePath, JSON.stringify({ ...route, handoffRunId: 'run-a' }));
      expect(await cursor()).toMatchObject({ status: 'UNKNOWN', reason: 'run cursor identity unavailable' });
      const bound = stop();
      expect(bound.stdout).toContain('ownership UNKNOWN');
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
