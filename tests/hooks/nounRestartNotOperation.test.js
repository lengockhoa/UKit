import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyTaskSemantics as classifySrc } from '../../src/core/executionContracts.js';
import { classifyTaskSemantics as classifyInstalled } from '../../template_project/.claude/ukit/index/route-resolver.mjs';

// Regression (task-3a4f2c92…): the Round 5 closure prompt listed test scenarios "…stale source
// revisions and process restart." The clause splitter cut at "and", leaving "process restart", which
// read as a runtime restart order → MIXED/service-runtime → Stop demanded operation-verification
// for a pure coding task. "restart"/"deploy" used as a noun ("process restart", "after a restart") is
// a described scenario, not an order.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLOSURE = fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'p1', 'round5-closure-prompt.txt'), 'utf8');

describe.each(Object.entries({ src: classifySrc, installed: classifyInstalled }))('noun restart (%s)', (_name, classify) => {
  it('the real closure prompt is a coding task, not an operation', () => {
    const semantic = classify({ promptText: CLOSURE });
    expect(semantic.taskKind).toBe('CODE_IMPLEMENTATION');
    expect(semantic.operationGoal).toBeUndefined();
  });

  it.each([
    'Fix src/a.js and test duplicate delivery, stale source revisions and process restart.',
    'Fix src/a.js; verify state survives a crash restart and after redeploy.',
  ])('noun use stays CODE_IMPLEMENTATION: %j', (promptText) => {
    expect(classify({ promptText }).taskKind).toBe('CODE_IMPLEMENTATION');
  });

  it.each([
    'Restart the api service and verify /health returns 200.',
    'Please restart the worker.',
    'Fix src/a.js, then restart the api service.',
    'Fix the bug and deploy to production.',
  ])('a real order is still an operation: %j', (promptText) => {
    expect(['OPERATIONAL', 'MIXED']).toContain(classify({ promptText }).taskKind);
  });
});
