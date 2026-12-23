// V5-14: the plan keeps a bounded evidence list; results unrelated to the release must not push out proof that still counts.
import { afterEach, expect, it } from 'vitest';
import fs from 'node:fs';
import { cleanRoots, setup } from './_wp3-helpers.js';
import {
  _planFoldFile, addEvidence, grantRelease, publishDecision, readPlan, setCandidate, setPlan,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);

it('80 later test results keep the list bounded and the recorded release proof valid, warm and from a cold replay', async () => {
  const c = await setup('codex');
  await setPlan({ ...c, objective: 'ship', releaseGates: ['release-verify', 'review', 'release-grant'], milestones: [{ id: 'p', title: 'p' }] });
  await setCandidate({ ...c, id: 'cand-1', version: '2.0.0' });
  await addEvidence({ ...c, kind: 'release-verify', ref: 'rv' });
  await addEvidence({ ...c, kind: 'review', ref: 'rev' });
  await grantRelease({ ...c, version: '2.0.0', by: 'owner' });
  await grantRelease({ ...c, version: '2.0.1', by: 'owner' });
  for (let i = 0; i < 80; i += 1) await addEvidence({ ...c, kind: 'test', ref: `run-${i}` });
  const check = () => {
    const st = readPlan(c.projectRoot, c.missionId);
    expect(st.evidence).toHaveLength(60);
    expect(st.evidence.at(-1).ref).toBe('run-79');
    expect(st.evidence.slice(0, 4).map((x) => x.kind)).toEqual(['release-verify', 'review', 'release-grant', 'release-grant']);
    expect(publishDecision(st, { version: '2.0.0' })).toEqual({ decision: 'eligible', missing: [] });
    expect(publishDecision(st, { version: '2.0.1' }).decision).toBe('eligible');
  };
  check();
  fs.rmSync(_planFoldFile(c.projectRoot, c.missionId), { force: true });
  check();
  // the kept proof is still bound to its candidate
  await setCandidate({ ...c, id: 'cand-2', version: '2.0.0' });
  expect(publishDecision(readPlan(c.projectRoot, c.missionId), { version: '2.0.0' }).missing).toEqual(['release-verify', 'review', 'release-grant']);
});

it('when every row says something different the oldest one goes', async () => {
  const c = await setup('codex');
  await setPlan({ ...c, objective: 'ship', milestones: [{ id: 'p', title: 'p' }] });
  for (let i = 0; i < 61; i += 1) await addEvidence({ ...c, kind: `k${i}`, ref: 'r' });
  expect(readPlan(c.projectRoot, c.missionId).evidence.map((x) => x.kind)).toEqual(Array.from({ length: 60 }, (_, i) => `k${i + 1}`));
});

it('a stored fold of the previous rule is rebuilt from the events, so an update brings the lost release proof back', async () => {
  const c = await setup('codex');
  await setPlan({ ...c, objective: 'ship', releaseGates: ['review'], milestones: [{ id: 'p', title: 'p' }] });
  await setCandidate({ ...c, id: 'cand-1', version: '2.0.0' });
  await addEvidence({ ...c, kind: 'review', ref: 'rev' });
  for (let i = 0; i < 60; i += 1) await addEvidence({ ...c, kind: 'test', ref: `run-${i}` });
  readPlan(c.projectRoot, c.missionId);
  const f = _planFoldFile(c.projectRoot, c.missionId);
  // what 5.2.83 keeps on disk for these events: fold version 2, last 60 rows only
  const fold = JSON.parse(fs.readFileSync(f, 'utf8'));
  const key = Object.keys(fold).find((k) => fold[k] === 3);
  const text = JSON.stringify({ ...fold, [key]: 2 }, (k, v) => (k === 'evidence' && Array.isArray(v) ? v.filter((x) => x.kind !== 'review') : v));
  expect(text).not.toContain('"rev"');
  fs.writeFileSync(f, text);
  expect(publishDecision(readPlan(c.projectRoot, c.missionId), { version: '2.0.0' })).toEqual({ decision: 'eligible', missing: [] });
});
