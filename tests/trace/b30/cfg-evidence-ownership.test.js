// @test-size small
// b30 lane cfg — follow-up item (V5-06:120, missed in lane assignment; batch 29 kept it
// rejected because a positive config toggle was assumed). The master sentence reads "Keep
// legitimate custom settings and ownership protections effective along primary and worker
// Skill handoff": a setting can only be dropped along a path that consumes it. The test
// enumerates EVERY .ukit/storage/config.json read site transitively reachable from the real
// named modules of the handoff path (mission/controller.mjs + mission/plan.mjs) — the
// enumerated set is EMPTY — and then drives the real handoff path: the primary holds the
// controller lease, a non-holder's evidence write is refused controller-held, the worker
// takeover after lease expiry mints its own generation, and each evidence record keeps its
// own session/generation — with the builtin fs instrumented, proving zero config.json bytes
// are consumed by any of it (vacuous satisfaction for the settings half; the ownership half
// is positively proven). Cases: 2
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordCfgRead } from './_cfg-recorder.js';
import { cleanTmp, enumerateConfigSites, mkTmp, REPO } from './_cfg-helpers.js';

vi.mock('node:fs', async (importOriginal) => {
  const [{ recordCfgRead }, mod] = await Promise.all([import('./_cfg-recorder.js'), importOriginal()]);
  const wrap = (fn) => (p, ...a) => { recordCfgRead(p); return fn(p, ...a); };
  const named = { readFileSync: wrap(mod.readFileSync), readFile: wrap(mod.readFile) };
  const def = { ...(mod.default ?? {}), ...named };
  if (mod.promises) def.promises = { ...mod.promises, readFile: wrap(mod.promises.readFile) };
  return { ...mod, ...named, default: def };
});
vi.mock('node:fs/promises', async (importOriginal) => {
  const [{ recordCfgRead }, mod] = await Promise.all([import('./_cfg-recorder.js'), importOriginal()]);
  const wrap = (fn) => (p, ...a) => { recordCfgRead(p); return fn(p, ...a); };
  const named = { readFile: wrap(mod.readFile) };
  return { ...mod, ...named, default: { ...(mod.default ?? mod), ...named } };
});

import { acquireController } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { addEvidence, readPlan, setPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { ensureMission } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { cfgJsonReads, resetCfgReads } from './_cfg-recorder.js';

const ENTRIES = [
  'template_project/.claude/ukit/runtime/mission/controller.mjs',
  'template_project/.claude/ukit/runtime/mission/plan.mjs',
];

afterEach(() => { cleanTmp(); });
beforeEach(() => { resetCfgReads(); });

const expectNoCfgConsumed = () => expect(cfgJsonReads()).toEqual([]);

describe('b30 lane cfg: mission/controller.mjs + mission/plan.mjs consume zero config.json along primary and worker Skill handoff', () => {
  it('[V5-06:120] the enumerated config surface of the handoff path is empty and the real lease/takeover/generation attribution consumes zero config reads', async () => {
    // exhaustive enumeration: no config.json read site is transitively reachable from the named modules
    const { sites } = enumerateConfigSites(REPO, ENTRIES);
    expect(sites).toEqual([]);
    const root = mkTmp('ukit-b30cfg-handoff-');
    const { missionId } = ensureMission({ projectRoot: root, sessionKey: 's1' });
    resetCfgReads();
    await setPlan({ projectRoot: root, missionId, objective: 'handoff proof', milestones: [{ id: 'A' }] });
    // the primary session holds the controller lease
    const lease = await acquireController({ projectRoot: root, missionId, sessionKey: 's1', ttlMs: 100 });
    expect(lease).toMatchObject({ ok: true });
    // primary session writes evidence: attributed to s1 WITH the held lease generation
    await addEvidence({ projectRoot: root, missionId, kind: 'release-verify', ref: 'rv-1', sessionKey: 's1' });
    // a non-holder (worker, no lease) cannot write results while the primary holds the lease:
    // refused controller-held, nothing recorded
    const refused = await addEvidence({ projectRoot: root, missionId, kind: 'review', ref: 'rev-1', sessionKey: 'worker-2' });
    expect(refused).toMatchObject({ ok: false, reason: 'controller-held' });
    // the worker takes over after the primary's short lease expires: a NEW generation is minted,
    // the worker's result carries worker + its own generation (a live lease is never stolen)
    await new Promise((r) => setTimeout(r, 150));
    const takeover = await acquireController({ projectRoot: root, missionId, sessionKey: 'worker-2', ttlMs: 60000 });
    expect(takeover).toMatchObject({ ok: true, tookOver: true });
    expect(takeover.generation).toBeGreaterThan(1);
    await addEvidence({ projectRoot: root, missionId, kind: 'review', ref: 'rev-1', sessionKey: 'worker-2' });
    // attribution: each record keeps its own session/generation — the worker never borrows the primary's
    const st = readPlan(root, missionId);
    const byKind = Object.fromEntries(st.evidence.map((e) => [e.kind, e.by ?? {}]));
    expect(byKind['release-verify'].session).toBe('s1');
    expect(byKind['release-verify'].generation).toBe(1); // the prior controller's record keeps ITS generation
    expect(byKind.review.session).toBe('worker-2');
    expect(byKind.review.generation).toBe(takeover.generation);
    expectNoCfgConsumed();
  });

  it('[V5-06:120-recheck] the handoff path enumeration is stable and the refused non-holder write left no record', async () => {
    const { sites } = enumerateConfigSites(REPO, ENTRIES);
    expect(sites).toEqual([]);
    const root = mkTmp('ukit-b30cfg-handoff2-');
    const { missionId } = ensureMission({ projectRoot: root, sessionKey: 's1' });
    resetCfgReads();
    await setPlan({ projectRoot: root, missionId, objective: 'handoff recheck', milestones: [{ id: 'A' }] });
    await acquireController({ projectRoot: root, missionId, sessionKey: 's1', ttlMs: 60000 });
    const refused = await addEvidence({ projectRoot: root, missionId, kind: 'review', ref: 'rev-x', sessionKey: 'worker-3' });
    expect(refused).toMatchObject({ ok: false, reason: 'controller-held' });
    // the refusal wrote nothing: the plan's evidence holds only what was really written
    const st = readPlan(root, missionId);
    expect(st.evidence ?? []).toEqual([]);
    expectNoCfgConsumed();
  });
});
