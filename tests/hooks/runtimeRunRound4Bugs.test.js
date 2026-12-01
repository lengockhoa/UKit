import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';

const execFileAsync = promisify(execFile);
const RT = path.resolve(import.meta.dirname, '../../template_project/.claude/ukit/runtime');
const load = (f) => import(pathToFileURL(path.join(RT, f)));
const resumable = await load('resumable-run.mjs');
const compact = await load('compact-threshold.mjs');
const playbook = await load('playbook-execution.mjs');
const budget = await load('context-budget-policy.mjs');

let root;
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-r4-'));
  await fs.mkdir(path.join(root, '.ukit', 'storage'), { recursive: true });
  await fs.writeFile(path.join(root, '.ukit', 'storage', 'config.json'),
    JSON.stringify({ continuity: { resumableRun: { stage: 'shadow' } } }));
});
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

describe('round 4 runtime bugs', () => {
  it('suspend keeps working once completedBlocks reaches the 32-entry bound', async () => {
    let last;
    for (let i = 0; i < 40; i += 1) {
      last = await resumable.suspendResumableRun(root, { taskId: 'task-cap', taskBoundary: 'b', phase: `phase-${i}` });
      expect(last.ok, `suspend #${i}: ${last.reason} ${JSON.stringify(last.errors)}`).toBe(true);
    }
    expect(last.record.workflow.completedBlocks.length).toBeLessThanOrEqual(32);
    expect(last.record.workflow.completedBlocks).toContain('phase-38');
  });

  it('suspend CLI: a value-less flag does not swallow the following flag', async () => {
    const { stdout } = await execFileAsync(process.execPath, [
      path.join(RT, 'resumable-run.mjs'), 'suspend', root, 'task-cli', '--next', '--phase', 'review',
    ]);
    const out = JSON.parse(stdout);
    expect(out.record.workflow.phase).toBe('review');
    expect(out.record.nextAction).toBeNull();
  });

  it('registerOutputPressure with omitted token counts estimates from the summary', async () => {
    const summary = `build output ${'warning: something noisy happened here. '.repeat(120)}`;
    const state = await compact.registerOutputPressure(null, { command: 'yarn build', summary }, {});
    expect(state.recentOutputs[0].tokensBefore).toBeGreaterThan(100);
    expect(state.sessionTokens).toBeGreaterThan(100);
  });

  it('handback scope keeps in-root names that merely start with two dots', () => {
    const hb = playbook.buildHandbackRecord({
      projectRoot: root,
      toolInput: { subagent_type: 'feature-implementer', prompt: '[ukit-task t1] [ukit-scope ..hidden/file.js, src/a.js] go' },
      toolResponse: { content: [{ type: 'text', text: 'done' }] },
    });
    expect(hb.scope).toContain('..hidden/file.js');
    expect(hb.scope).toContain('src/a.js');
  });

  it('handback scope still rejects real parent escapes', () => {
    const hb = playbook.buildHandbackRecord({
      projectRoot: root,
      toolInput: { subagent_type: 'feature-implementer', prompt: '[ukit-task t1] [ukit-scope ../outside.js, ../../x] go' },
      toolResponse: { content: [{ type: 'text', text: 'done' }] },
    });
    expect(hb.scope).toEqual([]);
  });

  it.each([
    'The tests did not pass.',
    'Tests failed; not verified.',
    'Build is not passing yet.',
  ])('claimedPass is false for negated prose: %s', (text) => {
    const hb = playbook.buildHandbackRecord({
      toolInput: { subagent_type: 'feature-implementer', prompt: '[ukit-task t1] go' },
      toolResponse: { content: [{ type: 'text', text }] },
    });
    expect(hb.claimedPass).toBe(false);
  });

  it('claimedPass stays true for a plain pass claim', () => {
    const hb = playbook.buildHandbackRecord({
      toolInput: { subagent_type: 'feature-implementer', prompt: '[ukit-task t1] go' },
      toolResponse: { content: [{ type: 'text', text: 'All 12 tests passed.' }] },
    });
    expect(hb.claimedPass).toBe(true);
  });

  it('unlabelled reviewer reply "no CRITICAL issues" is not a CRITICAL verdict', () => {
    const hb = playbook.buildHandbackRecord({
      toolInput: { subagent_type: 'code-reviewer', prompt: '[ukit-task t1] review' },
      toolResponse: { content: [{ type: 'text', text: 'Looks good. No CRITICAL issues found.' }] },
    });
    if (hb) expect(hb.reviewVerdict).not.toBe('CRITICAL');
  });

  it('applySubtaskStatus pending makes a done task dispatchable again', () => {
    const plan = { decompose: true, done: ['p.1'], running: [], tasks: [{ id: 'p.1', deps: [] }] };
    const next = budget.applySubtaskStatus(plan, 'p.1', 'pending');
    expect(next.done).not.toContain('p.1');
    expect(budget.checkDispatch(next, 'p.1').ok).toBe(true);
  });
});
