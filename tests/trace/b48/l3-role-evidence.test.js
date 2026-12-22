import { afterEach, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { setPlan, readPlan, addRoleEvidence } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
afterEach(cleanRoots);
it('V5-05:190 folds scoped role evidence without changing Director state', async () => {
  const c = await setup();
  await setPlan({ ...c, objective: 'Build', milestones: [{ id: 'M1', title: 'Build' }] });
  const before = readPlan(c.projectRoot, c.missionId);
  expect((await addRoleEvidence({ ...c, role: 'Tester', scope: 'tests', kind: 'test', ref: 'result' })).ok).toBe(true);
  const after = readPlan(c.projectRoot, c.missionId);
  expect(after.roleEvidence).toHaveLength(1);
  expect(after.roleEvidence[0]).toMatchObject({ role: 'Tester', scope: 'tests', kind: 'test', ref: 'result' });
  const { roleEvidence, ...rest } = after;
  const { roleEvidence: previous, ...original } = before;
  expect(rest).toEqual(original);
  expect((await addRoleEvidence({ ...c, role: 'Director', scope: 'all', kind: 'test', ref: 'x' })).ok).toBe(false);
});
