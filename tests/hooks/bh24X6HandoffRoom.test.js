// @test-size medium
// bh24 x6-text fix 1: a handoff run with 150 tasks in ScopePlans, ScopeQueue and TaskScope (and long Next / Authorization)
// must not push the session-start entry past the 10,000-character host limit. Each list is bounded with a pointer to
// RUN.md, and with little room left (UKIT_HOOK_CONTEXT_USED) a short form names the next step and RUN.md. Cases: 3
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const TPL = path.resolve('template_project');
const SID = 'sess-room';
const N = 150;
const runId = `handoff-${'e'.repeat(64)}`;
const ids = { taskInstanceId: 'task-1', routeGeneration: 'task-1' };

let project;
beforeEach(() => { project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'bh24-x6-room-')); });
afterEach(() => { fs.rmSync(project, { recursive: true, force: true, maxRetries: 5 }); });

const put = (rel, value) => {
  fs.mkdirSync(path.dirname(path.join(project, rel)), { recursive: true });
  fs.writeFileSync(path.join(project, rel), typeof value === 'string' ? value : JSON.stringify(value));
};
const task = (i) => `cycle-01/TASK-${String(i).padStart(3, '0')}`;
async function bigRun() {
  for (const rel of ['.claude/hooks/handoff-resume.sh', '.claude/ukit']) fs.cpSync(path.join(TPL, rel), path.join(project, rel), { recursive: true });
  const provenance = await import(pathToFileURL(path.join(project, '.claude/ukit/runtime/handoff-provenance.mjs')).href);
  await provenance.bindHandoffRun({ projectRoot: project, sessionId: SID, ...ids, runId });
  put(`.ukit/storage/cache/route-state/${SID}.json`, { sessionId: SID, ...ids, handoffRunId: runId });
  put('docs/AI_HANDOFF/RUN.md', [
    `RunId: ${runId}`, 'Command: handoff-fullstack', 'Phase: I1', 'Cycle: 01', 'Base: main',
    'Goal: ship the invoice export', 'Cursor: task-002', 'CurrentTask: task-002',
    `Next: finish task-002 FIRST-WORDS ${'then run the next queued task, '.repeat(40)}`,
    `ScopePlans: ${Array.from({ length: N }, (_, i) => `docs/AI_HANDOFF/PLAN-${i}.md`).join(', ')}`,
    `ScopeQueue: ${Array.from({ length: N }, (_, i) => task(i)).join(', ')}`,
    `Authorization: ${'owner granted the queue in prompt 3, '.repeat(30)}`,
    ...Array.from({ length: N }, (_, i) => `TaskScope: ${task(i)} = queue:TASK-${i}`),
    '',
  ].join('\n'));
  put('t.jsonl', `${JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: '/ukit:handoff-fullstack' }] } })}\n`);
}
const resume = (env = {}) => spawnSync('bash', [path.join(project, '.claude/hooks/handoff-resume.sh')], {
  cwd: project, encoding: 'utf8', timeout: 30_000,
  input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'compact', session_id: SID, cwd: project, transcript_path: path.join(project, 't.jsonl') }),
  env: { ...process.env, HOME: project, USERPROFILE: project, CLAUDE_PROJECT_DIR: project, ...env },
});

describe('a handoff run with 150 tasks', () => {
  it('bounds ScopePlans, ScopeQueue, Authorization, Next and the task map, each pointing at RUN.md', async () => {
    await bigRun();
    const { stdout, status } = resume();
    expect(status).toBe(0);
    expect(stdout).toContain('UKIT HANDOFF RESUME');
    expect(stdout).toContain('This is a CONTINUATION');
    expect(stdout.length).toBeLessThan(5000);
    for (const field of ['ScopePlans:', 'ScopeQueue:', 'Authorization:', 'Next:']) {
      const line = stdout.split('\n').find((l) => l.trim().startsWith(field));
      expect(line, field).toMatch(/… \(whole in docs\/AI_HANDOFF\/RUN\.md\)$/);
      expect(line.length, field).toBeLessThan(480);
    }
    expect(stdout).toContain('FIRST-WORDS');
    expect(stdout).toMatch(/more TaskScope mapping line\(s\) withheld/);
  });

  it('with little room left in the entry it gives the short form with the next step and RUN.md', async () => {
    await bigRun();
    const { stdout } = resume({ UKIT_HOOK_CONTEXT_USED: '6500' });
    expect(stdout.length).toBeLessThanOrEqual(1001);
    expect(stdout).toContain('CONTINUATION');
    expect(stdout).toContain('FIRST-WORDS');
    expect(stdout).toContain('docs/AI_HANDOFF/RUN.md');
    expect(stdout).not.toContain('TaskScope:');
  });

  it('short fields stay word for word', async () => {
    await bigRun();
    put('docs/AI_HANDOFF/RUN.md', fs.readFileSync(path.join(project, 'docs/AI_HANDOFF/RUN.md'), 'utf8')
      .split('\n').map((l) => (l.startsWith('ScopeQueue:') ? 'ScopeQueue: alpha, beta' : l.startsWith('Next:') ? 'Next: finish task-002' : l)).join('\n'));
    const { stdout } = resume();
    expect(stdout).toContain('ScopeQueue: alpha, beta\n');
    expect(stdout).toContain('Next:   finish task-002\n');
  });
});
