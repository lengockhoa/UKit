// V5-05:190: the Director owns canonical plan state; BA/Tester/Implement/QC contribute scoped evidence beside it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { setPlan, setCandidate, addEvidence, readPlan, addRoleEvidence } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const CAPTURE = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/evidence/v5-b48-l3-role-evidence.json'), 'utf8'));
const without = ({ roleEvidence, ...rest }) => rest;
afterEach(cleanRoots);

async function directed() {
  const c = await setup();
  await setPlan({ ...c, objective: 'Build', milestones: [{ id: 'M1', title: 'Build' }], roleSignals: { newBehavior: true, testsChanged: true } });
  await setCandidate({ ...c, id: 'cand-1' });
  await addEvidence({ ...c, kind: 'review', ref: 'director-review' });
  return c;
}

it('V5-05:190 every team role contributes scoped evidence and no Director-owned plan field changes', async () => {
  const c = await directed();
  const before = readPlan(c.projectRoot, c.missionId);
  for (const role of ['BA', 'Tester', 'Implement', 'QC']) expect((await addRoleEvidence({ ...c, role, scope: `${role}-part`, kind: 'review', ref: `${role}-ref`, ok: role !== 'QC' })).ok).toBe(true);
  const after = readPlan(c.projectRoot, c.missionId);
  expect(after.roleEvidence.map((e) => [e.role, e.scope, e.ok, e.candidate])).toEqual([['BA', 'BA-part', true, 'cand-1'], ['Tester', 'Tester-part', true, 'cand-1'], ['Implement', 'Implement-part', true, 'cand-1'], ['QC', 'QC-part', false, 'cand-1']]);
  expect(without(after)).toEqual(without(before));
});

it('V5-05:190 the CLI used by Codex and omp refuses an unknown role or an unscoped contribution and keeps contributions across a plan revision', async () => {
  const c = await directed();
  const cli = async (...a) => { const out = []; process.exitCode = 0; await runMission({ projectRoot: c.projectRoot, argv: ['--session', c.sessionKey, 'plan', 'evidence', ...a], log: (m) => out.push(m) }); const code = process.exitCode; process.exitCode = 0; return { code, out: out.join('\n') }; };
  expect((await cli('test', 'r1', '--role', 'Director', '--scope', 'all')).code).toBe(1);
  expect((await cli('test', 'r1', '--role', 'Tester')).code).toBe(1);
  expect(readPlan(c.projectRoot, c.missionId).roleEvidence).toEqual([]);
  expect((await cli('test', 'r1', '--role', 'Tester', '--scope', 'tests')).code).toBe(0);
  await setPlan({ ...c, objective: 'Build more', revision: 2, milestones: [{ id: 'M1', title: 'Build' }] });
  await setCandidate({ ...c, id: 'cand-2' });
  const st = readPlan(c.projectRoot, c.missionId);
  expect(st.roleEvidence).toMatchObject([{ role: 'Tester', ref: 'r1', candidate: 'cand-1', stale: true }]);
  expect(st.roleFlow.director.owns).toEqual(['integration', 'canonical-state']);
});

it('V5-05:190 live installed run: a real Claude subagent contributed as Tester and only roleEvidence changed', () => {
  const agent = CAPTURE.calls.find((x) => x.tool === 'Agent');
  const contribution = CAPTURE.calls.filter((x) => String(x.input.command || '').includes('plan evidence'));
  expect(contribution).toHaveLength(1);
  expect(contribution[0]).toMatchObject({ by: 'subagent', parent: agent.id });
  expect(contribution[0].output).toContain('Tester evidence test');
  const { planBefore: b, planAfter: a } = CAPTURE;
  expect(b.roleFlow.director.owns).toContain('canonical-state');
  expect(b.candidate.id).toBe('cand-1');
  expect(a.roleEvidence.slice(0, -1)).toEqual(b.roleEvidence);
  expect(a.roleEvidence.at(-1)).toMatchObject({ role: 'Tester', scope: 'README.md', ref: 'readme-read', candidate: 'cand-1' });
  expect(without(a)).toEqual(without(b));
});
