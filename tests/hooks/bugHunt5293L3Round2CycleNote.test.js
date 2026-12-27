// The documented RUN.md field line is `Cycle: <NN>   # ...`; a cursor written from it must still name its cycle.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { allocationPolicy } from '../../template_project/.claude/ukit/runtime/worktree-allocation.mjs';
import { normalizeClaimCycle } from '../../template_project/.claude/ukit/runtime/resumable-run.mjs';
import { normalizeScopeCycle } from '../../template_project/.claude/ukit/runtime/handoff-task-scope.mjs';

const doc = fs.readFileSync(path.resolve('template_project/.claude/commands/ukit/handoff-fullstack.md'), 'utf8');
const line = /^Cycle: <NN>.*$/m.exec(doc)[0].replace('<NN>', '1');
const value = line.slice('Cycle:'.length);
const cursor = (cycleLine) => ['Worktree-Policy: existing-only', cycleLine,
  'TaskScope: cycle-1/TASK-001 = plan:x', 'Worktree-Allow: TASK-001 handoff/task-001 .worktrees/task-001 ok'].join('\n');

describe('Cycle line with its note', () => {
  it('is read as the cycle number', () => {
    expect(allocationPolicy(cursor(line), 'TASK-001').cycle).toBe('1');
    expect(normalizeClaimCycle(value)).toBe('cycle-01');
    expect(normalizeScopeCycle(value)).toBe('cycle-01');
  });
  it('control: other trailing text is still not a cycle', () => {
    expect(() => allocationPolicy(cursor('Cycle: 1 and 2'), 'TASK-001')).toThrow('ambiguous cycle');
    expect(normalizeClaimCycle('1 and 2')).toBeNull();
    expect(normalizeScopeCycle('1#2')).toBeNull();
  });
});
