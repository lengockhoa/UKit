// @test-size small
import { describe, it, expect } from 'vitest';
import { classifyHeavy, resolveHeavyCap, declaredFiles, fileConflict } from '../../template_project/.claude/ukit/runtime/mission/schedule.mjs';
import { decideSlots } from '../../template_project/.claude/ukit/index/uve-resources.mjs';

describe('parallel assignments only where write scopes and resource budgets allow (V5-15)', () => {
  // V5-15 #14
  it('disjoint write scopes may overlap and a shared file is refused with its owner named', () => {
    const running = [{ toolUseId: 'tu1', files: ['src/a.js'] }];
    expect(fileConflict(['src/b.js'], running)).toBeNull();
    expect(fileConflict(['src/a.js', 'src/c.js'], running)).toEqual({ owner: 'tu1', file: 'src/a.js' });
  });
  // V5-15 #14
  it('write scope is taken from the explicit files field, else from a write-intent brief only', () => {
    expect(declaredFiles({ files: ['./src/x.js'] }, '')).toEqual(['src/x.js']);
    expect(declaredFiles({}, 'Edit src/lib/y.js to add a flag')).toEqual(['src/lib/y.js']);
    expect(declaredFiles({}, 'Read src/lib/y.js and explain it')).toEqual([]);
  });
  // V5-15 #14
  it('resource budget: heavy jobs default to a cap of 1 and the configured cap is clamped to 1..8', () => {
    expect(resolveHeavyCap(null)).toBe(1);
    expect(resolveHeavyCap({ orchestration: { heavyJobCap: 3 } })).toBe(3);
    expect(resolveHeavyCap({ orchestration: { heavyJobCap: 99 } })).toBe(8);
    expect(resolveHeavyCap({ orchestration: { heavyJobCap: 0 } })).toBe(1);
    expect(classifyHeavy('node .claude/ukit/index/test-batches.mjs run')).toBe('test-suite');
    expect(classifyHeavy('git status')).toBeNull();
  });
  // V5-15 #14
  it('worker budget is shared: a second runner on a busy machine gets its fair share, not a full pool', () => {
    expect(decideSlots({ requested: 8, budget: 8 }).slots).toBe(8);
    expect(decideSlots({ requested: 8, budget: 8, held: 4, holders: 1 }).slots).toBe(4);
  });
});
