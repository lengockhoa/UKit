import { describe, it, expect } from 'vitest';
import { classifyTaskSemantics, applyTaskSemantics, buildExecutionContract } from '../../src/core/executionContracts.js';
import { classifyTaskSemantics as shippedClassify, applyTaskSemantics as shippedApply } from '../../template_project/.claude/ukit/index/route-resolver.mjs';

describe('task category independent of strategy', () => {
  it.each(['Delete cron abcd1234', 'Audit scheduler source', 'Modify settings.json configuration', 'Delete cron abcd1234 and modify scheduler code'])('canonical and shipped semantic policy agree: %s', (promptText) => {
    const semantic = classifyTaskSemantics({ promptText });
    expect(shippedClassify({ promptText })).toEqual(semantic);
    expect(shippedApply(buildExecutionContract('shared-edit'), semantic)).toEqual(applyTaskSemantics(buildExecutionContract('shared-edit'), semantic));
  });
  it.each(['Delete scheduled cron task abcd1234', 'Xóa cron abcd1234', 'Hủy tác vụ cron abcd1234', 'Cancel scheduled task abcd1234'])('operational: %s', (promptText) => {
    const semantic = classifyTaskSemantics({ promptText });
    expect(semantic.taskKind).toBe('OPERATIONAL');
    expect(semantic.operationGoal).toMatchObject({ target: 'abcd1234', desiredState: 'absent', completionSemantics: 'execute-and-verify' });
    expect(applyTaskSemantics(buildExecutionContract('shared-edit'), semantic).completionEvidence).toEqual(['operation-verification']);
  });
  it.each(['Implement cron cancellation in source', 'Fix scheduler deletion logic'])('source: %s', (promptText) => {
    expect(classifyTaskSemantics({ promptText }).taskKind).toBe('CODE_IMPLEMENTATION');
  });
  it.each(['Review how to delete cron abcd1234 in scheduler.ts', 'Explain how to cancel scheduled task abcd1234', 'Audit scheduler.ts; do not delete cron abcd1234'])('read-only operation discussion: %s', (promptText) => {
    expect(classifyTaskSemantics({ promptText }).taskKind).toBe('READ_ONLY');
    expect(shippedClassify({ promptText })).toEqual(classifyTaskSemantics({ promptText }));
  });
  it('ensure-state derives presence instead of assuming deletion', () => {
    expect(classifyTaskSemantics({ promptText: 'Ensure cron abcd1234 is present' }).operationGoal).toMatchObject({ desiredState: 'present', completionSemantics: 'ensure-state' });
  });
  it('a constraint on a source edit cannot erase its mixed source obligation', () => {
    const promptText = 'Delete cron abcd1234 and modify scheduler code without changing the API';
    expect(classifyTaskSemantics({ promptText }).taskKind).toBe('MIXED');
    expect(shippedClassify({ promptText })).toEqual(classifyTaskSemantics({ promptText }));
  });
  it('mixed intent retains source evidence', () => {
    const semantic = classifyTaskSemantics({ promptText: 'Delete cron abcd1234 and modify scheduler code' });
    expect(semantic.taskKind).toBe('MIXED');
    expect(applyTaskSemantics(buildExecutionContract('shared-edit'), semantic).completionEvidence).toEqual(['write-evidence', 'verification-evidence', 'operation-verification']);
  });
  it('read-only inspection requires observation not mutation', () => {
    const semantic = classifyTaskSemantics({ promptText: 'Audit scheduler source without changes' });
    expect(semantic.taskKind).toBe('READ_ONLY');
    expect(applyTaskSemantics(buildExecutionContract('shared-edit'), semantic).completionEvidence).toEqual(['impact-evidence']);
  });
  it('configuration separates external state from repository edits', () => {
    expect(classifyTaskSemantics({ promptText: 'Set runtime configuration toggle to false' })).toMatchObject({ taskKind: 'CONFIGURATION', configurationScope: 'external' });
    expect(classifyTaskSemantics({ promptText: 'Modify settings.json configuration' })).toMatchObject({ taskKind: 'CONFIGURATION', configurationScope: 'repository' });
  });
});
