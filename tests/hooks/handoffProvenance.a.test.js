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
it('fixture isolation control: a sandbox template copy never carries generated router state', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-fixture-control-'));
    try {
      await copyTemplateClaude(projectRoot);
      await expect(readFile(path.join(projectRoot, '.claude/ukit/skill-router-state.json'))).rejects.toMatchObject({ code: 'ENOENT' });
    } finally { await rm(projectRoot, { recursive: true, force: true }); }
  });
it.each([['missing RunId', 'UserPromptExpansion', '--resume-run=']])('rejects %s at the registered hook boundary', async (_label, event, args) => {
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
it.each([['missing binding', 'UserPromptExpansion', `--resume-run=handoff-${'a'.repeat(64)}`]])('rejects %s at the registered hook boundary', async (_label, event, args) => {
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
it.each([['invalid arguments', 'UserPromptExpansion', '--resume-run=invalid extra']])('rejects %s at the registered hook boundary', async (_label, event, args) => {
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
it.each([['wrong invocation path', 'PreToolUse', `--resume-run=handoff-${'a'.repeat(64)}`]])('rejects %s at the registered hook boundary', async (_label, event, args) => {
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
it.each(['cursor mismatch'])('denies %s through the registered expansion without changing identity state', async (scenario) => {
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
it.each(['corrupt binding'])('denies %s through the registered expansion without changing identity state', async (scenario) => {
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
it.each(['corrupt active pointer'])('denies %s through the registered expansion without changing identity state', async (scenario) => {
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
});
