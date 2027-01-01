import { describe, expect, it } from 'vitest';
import { planModelApplication } from '../../template_project/.claude/ukit/runtime/mission/route-fallback.mjs';

describe('planModelApplication inherit bind (decision)', () => {
  const base = { engine: 'claude', tier: 'lite', inherits: true };
  it.each([
    ['smart -> lite (downgrade)', { tier: 'lite', fromTier: 'smart' }, { applied: 'applied-host-input', model: 'haiku', bind: 'inherit' }],
    ['no fromTier -> code', { tier: 'code' }, { applied: 'applied-host-input', model: 'sonnet', bind: 'inherit' }],
    ['smart lane', { tier: 'smart' }, { applied: 'applied-host-input', model: 'opus', bind: 'inherit' }],
    ['explicit model not overridden', { explicitModel: 'opus' }, null],
    ['batch not bound', { batch: true }, null],
    ['omp not bound', { engine: 'omp' }, null],
    ['codex not bound', { engine: 'codex' }, null],
    ['toggle off', { bindInherit: false }, null],
    ['not inheriting', { inherits: false }, null],
    ['plan mode still binds (no allow needed)', { permissionMode: 'plan', tier: 'code' }, { applied: 'applied-host-input', model: 'sonnet', bind: 'inherit' }],
  ])('%s', (_n, over, want) => { expect(planModelApplication({ ...base, ...over })).toEqual(want); });
  it('existing upgrade path is unchanged (no bind marker)', () => {
    expect(planModelApplication({ engine: 'claude', tier: 'smart', fromTier: 'code', permissionMode: 'default' })).toEqual({ applied: 'applied-host-input', model: 'opus' });
    expect(planModelApplication({ engine: 'claude', tier: 'lite', fromTier: 'code', permissionMode: 'default' })).toEqual({ applied: 'advisory', why: 'would-downgrade' });
  });
});
