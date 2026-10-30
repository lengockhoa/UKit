import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

// Real-hook fixture for the optional durable scope fields on /ukit:handoff-fullstack.
// Proves: compact echoes ScopePlans/ScopeQueue/Authorization verbatim; startup stays
// notice-only and never prints the resume block (so it never widens authority).

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOK = path.join(ROOT, 'template_project', '.claude', 'hooks', 'handoff-resume.sh');

let sandbox;

async function writeRun(lines) {
  const { bindHandoffRun } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
  const runId = `handoff-${'b'.repeat(64)}`;
  await bindHandoffRun({ projectRoot: sandbox, runId, sessionId: 'owned', taskInstanceId: 'task-owned', routeGeneration: 'task-owned' });
  const routeDir = path.join(sandbox, '.ukit/storage/cache/route-state');
  fs.mkdirSync(routeDir, { recursive: true });
  fs.writeFileSync(path.join(routeDir, 'owned.json'), JSON.stringify({ sessionId: 'owned', taskInstanceId: 'task-owned', routeGeneration: 'task-owned', handoffRunId: runId }));
  fs.cpSync(path.join(ROOT, 'template_project/.claude/ukit/runtime'), path.join(sandbox, '.claude/ukit/runtime'), { recursive: true });
  lines = [`RunId: ${runId}`, ...lines];
  const dir = path.join(sandbox, 'docs', 'AI_HANDOFF');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'RUN.md'), `${lines.join('\n')}\n`, 'utf8');
}

function runHook(source) {
  const hookDir = path.join(sandbox, '.claude', 'hooks');
  fs.mkdirSync(hookDir, { recursive: true });
  const hookPath = path.join(hookDir, 'handoff-resume.sh');
  fs.copyFileSync(HOOK, hookPath);
  const result = spawnSync('bash', [hookPath], {
    input: JSON.stringify({ source, cwd: sandbox, session_id: 'owned' }),
    env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox },
    encoding: 'utf8',
    timeout: 20_000,
  });
  return { status: result.status, stdout: result.stdout || '' };
}

const SCOPED_RUN = [
  'Command: handoff-fullstack',
  'Goal: finish scoped work',
  'Base: main',
  'Phase: I3',
  'Cursor: wave 1 done',
  'Next: wave 2',
  'ScopePlans: alpha,beta',
  'ScopeQueue: early',
  'Authorization: user invocation 2026-10-23',
  'ExitPredicate: all(index:all-done)',
];

beforeEach(() => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-scope-hook-'));
});

afterEach(() => {
  fs.rmSync(sandbox, { recursive: true, force: true });
});

describe('resume hook carries durable scope fields (real hook)', () => {
  it('compact resume prints ScopePlans, ScopeQueue and Authorization verbatim', async () => {
    await writeRun(SCOPED_RUN);
    const { status, stdout } = runHook('compact');
    expect(status).toBe(0);
    expect(stdout).toContain('UKIT HANDOFF RESUME');
    expect(stdout).toContain('ScopePlans: alpha,beta');
    expect(stdout).toContain('ScopeQueue: early');
    expect(stdout).toContain('Authorization: user invocation 2026-10-23');
  });

  it('legacy RUN without scope fields prints no scope lines (backward compatible)', async () => {
    await writeRun(SCOPED_RUN.filter((l) => !/^(ScopePlans|ScopeQueue|Authorization):/.test(l)));
    const { stdout } = runHook('compact');
    expect(stdout).toContain('UKIT HANDOFF RESUME');
    expect(stdout).not.toMatch(/ScopePlans:|ScopeQueue:|Authorization:/);
  });

  it('startup stays notice-only: no resume block, no scope lines, no authority from scope', async () => {
    await writeRun(SCOPED_RUN);
    const { status, stdout } = runHook('startup');
    expect(status).toBe(0);
    expect(stdout).toContain('belongs to an earlier session');
    expect(stdout).not.toContain('UKIT HANDOFF RESUME');
    expect(stdout).not.toMatch(/ScopePlans:|ScopeQueue:|Authorization:/);
  });

  it('a planning-cursor run is still routed to the planning note, not resumed', async () => {
    await writeRun(SCOPED_RUN.map((l) => (l.startsWith('Command:') ? 'Command: handoff-create' : l)));
    const { stdout } = runHook('compact');
    expect(stdout).not.toContain('UKIT HANDOFF RESUME');
    expect(stdout).toContain('planning-only');
  });
});
