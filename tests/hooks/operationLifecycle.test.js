import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { cronOperationReceipt } from '../../template_project/.claude/ukit/runtime/cron-operation-adapter.mjs';
const options = { sessionId: 'test-session', harness: 'omp' };
describe('trusted native operation normalization', () => {
  it('registers Claude accepted and failed native callbacks through the shared recorder', () => {
    const settings = JSON.parse(fs.readFileSync('template_project/.claude/settings.json', 'utf8'));
    const success = settings.hooks.PostToolUse.find((group) => group.matcher === 'CronDelete|CronList|TaskStop|TaskOutput');
    const failure = settings.hooks.PostToolUseFailure.find((group) => group.matcher === '.*');
    expect(success.hooks[0].command).toContain('record-execution.mjs');
    expect(failure.hooks[0].command).toContain('record-execution.mjs');
  });
  it('normalizes OMP output and trusted scope', () => {
    expect(cronOperationReceipt('CronDelete', { id: 'abcd1234', session_id: 'forged' }, { output: 'Cancelled abcd1234' }, true, options)).toMatchObject({ success: true, operation: { scope: 'session:test-session', target: 'abcd1234' } });
  });
  it('normalizes OMP structured complete listing', () => {
    expect(cronOperationReceipt('CronList', {}, { details: { jobs: [] } }, true, options)).toMatchObject({ success: true, operation: { complete: true, presentTargets: [] } });
  });
  it.each([{}, { jobs: [null] }, { jobs: [], partial: true }, { content: [{ type: 'image', text: 'No scheduled jobs' }] },
    { jobs: [null], output: 'No scheduled jobs' },
    { output: 'No scheduled jobs', content: [{ type: 'image' }] },
    { output: 'No scheduled jobs', details: { jobs: [], hasMore: true } },
    { output: 'No scheduled jobs', complete: false, details: { jobs: [] } }])('fails closed for unsupported or partial output %j', (response) => {
    expect(cronOperationReceipt('CronList', {}, response, true, options).success).toBe(false);
  });
  it('cannot mint trusted scope from tool input', () => {
    expect(cronOperationReceipt('CronList', { session_id: 'forged' }, 'No scheduled jobs', true).success).toBe(false);
  });
  it('transport failure never becomes semantic success', () => {
    expect(cronOperationReceipt('CronDelete', { id: 'abcd1234' }, 'Cancelled abcd1234', false, options).success).toBe(false);
  });
});
