import { describe, it, expect } from 'vitest';
import path from 'node:path';

const RT = path.resolve('template_project/.claude/ukit/runtime');
const { bashOperationReceipt } = await import(path.join(RT, 'cron-operation-adapter.mjs'));
const { classifyConfirmationReply } = await import(path.join(RT, 'pending-confirmation.mjs'));

describe('bashOperationReceipt: clustered dry-run flags', () => {
  const goal = { domain: 'git-integrity', requiredTargets: ['push'] };
  it.each(['git push -fn origin main', 'git push -nf origin main', 'git push -nu origin main'])('%s is a dry run', (c) => {
    expect(bashOperationReceipt(c, { stdout: '' }, true, goal, { sessionId: 's' })).toBeNull();
  });
  it('git commit -an still a real commit', () => {
    const g = { domain: 'git-integrity', requiredTargets: ['commit'] };
    expect(bashOperationReceipt('git commit -an -m x', { stdout: '' }, true, g, { sessionId: 's' })?.operation?.role).toBe('mutation');
  });
});

describe('classifyConfirmationReply: cứ làm đi', () => {
  it.each(['cứ làm đi', 'Cứ làm luôn nhé'])('%s is yes', (t) => {
    expect(classifyConfirmationReply(t)).toBe('yes');
  });
});

const { parseTaskFile } = await import(path.join(RT, 'task-watchdog.mjs'));

describe('bashOperationReceipt: git global options', () => {
  const g = { domain: 'git-integrity', requiredTargets: ['push'] };
  it.each(['git -C /repo push origin main', 'git -c k=v push origin main', 'git --no-pager push origin main'])('%s mints a push mutation', (c) => {
    expect(bashOperationReceipt(c, { stdout: '' }, true, g, { sessionId: 's' })?.operation?.target).toBe('push');
  });
  it('git -C <dir> push -n is still a dry run', () => {
    expect(bashOperationReceipt('git -C /repo push -n origin main', { stdout: '' }, true, g, { sessionId: 's' })).toBeNull();
  });
});

describe('parseTaskFile: status/size spelling', () => {
  it('hyphenated status keeps the whole word', () => {
    expect(parseTaskFile('# TASK-001\n- Status: `in-progress`\n- Size: `M`\n').status).toBe('in_progress');
  });
  it('lowercase size is recognized', () => {
    expect(parseTaskFile('# TASK-001\n- Status: `ready`\n- Size: `l`\n').size).toBe('L');
  });
});
