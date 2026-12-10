// V5-01 302/304/307: an appendix missing at first intake is recorded, then joins the SAME mission when it appears.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { captureStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { loadGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { listPrompts } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { listMaterials } from '../../template_project/.claude/ukit/runtime/mission/materials.mjs';
import { readEvents, readActive } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { dispatchStart, goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { refreshMaterials } from '../../template_project/.claude/ukit/runtime/mission/materials.mjs';
import { readMasterFile } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';

afterEach(cleanRoots);
const cap = (c, prompt) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey, ukit_harness: 'codex' } });
const master = 'Build the importer described in the attached appendix `appendix-a.md`.\nAlso add pagination to the audit table.';

describe('missing appendix material (V5-01 302/304/307)', () => {
  it('302: an appendix absent at first intake is recorded as missing material on the mission', async () => {
    const c = await setup();
    await cap(c, master);
    const m = listMaterials(c.projectRoot, c.missionId);
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ ref: 'appendix-a.md', status: 'missing', promptId: 'P-1' });
  });
  it('a reference inside a fenced example is not tracked as required material', async () => {
    const c = await setup();
    await cap(c, 'Add pagination.\nExample:\n```\nsee attached appendix ghost.md\n```');
    expect(listMaterials(c.projectRoot, c.missionId)).toEqual([]);
  });
  it('project config/lock files named as "attached" are never adopted as material', async () => {
    const c = await setup();
    await cap(c, 'Use the attached `package.json` and the attached file .env.local and attached secrets.json for setup.');
    expect(listMaterials(c.projectRoot, c.missionId)).toEqual([]);
  });
  it('an ordinary appendix whose name contains "token" is still tracked', async () => {
    const c = await setup();
    await cap(c, 'Build the mapper from the attached appendix `docs/token-map.md`.');
    expect(listMaterials(c.projectRoot, c.missionId).map((m) => m.ref)).toEqual(['docs/token-map.md']);
  });
  it('304: the appendix rejoins the SAME goal and the requirement that referenced it (no new mission, no new goal)', async () => {
    const c = await setup();
    await cap(c, master);
    expect((await dispatchStart({ ...c, toolUseId: 'w-1', description: 'build the importer' })).ok).toBe(true);
    const goalBefore = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(goalBefore?.goalId).toMatch(/^G-/);
    const before = readActive(c.projectRoot).activeMissionId;
    const g0 = await loadGraph(c);
    const origin = Object.values(g0.state.reqs).find((r) => r.text.includes('appendix-a.md'));
    expect(origin).toBeTruthy();
    fs.writeFileSync(path.join(c.projectRoot, 'appendix-a.md'), 'Importer must support CSV and JSON files.\nImporter must reject files over 10 MB.');
    await cap(c, 'Continue with the importer.');
    expect(readActive(c.projectRoot).activeMissionId).toBe(before);
    const goalAfter = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(goalAfter.goalId).toBe(goalBefore.goalId);
    expect(readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'goal.activate')).toHaveLength(1);
    const prompts = listPrompts(c.projectRoot, c.missionId);
    expect(prompts.some((p) => /support CSV and JSON/.test(p.text))).toBe(true);
    const g = await loadGraph(c);
    const added = Object.values(g.state.reqs).filter((r) => /reject files over 10 MB|support CSV and JSON/.test(r.text));
    expect(added.length).toBe(2);
    for (const r of added) {
      expect(r.ws).toBe(origin.ws); // same workstream as the requirement that referenced the appendix
      expect(r.parent).toBe(origin.id); // linked under the original requirement, not a free-standing new line of work
      expect(g.state.edges.some((e) => e.from === r.id && e.to === origin.id && e.type === 'RELATES_TO')).toBe(true);
    }
  });
  it('an appendix whose ingestion fails stays missing and is retried, never marked available', async () => {
    const c = await setup();
    await cap(c, master);
    fs.writeFileSync(path.join(c.projectRoot, 'appendix-a.md'), 'Importer must support CSV and JSON files.');
    const out = await refreshMaterials({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, readFile: readMasterFile, ingest: async () => null });
    expect(out).toEqual([]);
    expect(listMaterials(c.projectRoot, c.missionId)[0].status).toBe('missing');
    await cap(c, 'Continue with the importer.');
    expect(listMaterials(c.projectRoot, c.missionId)[0].status).toBe('available');
  });
  it('307: availability is recorded with the requirements and tasks it unlocked, once', async () => {
    const c = await setup();
    await cap(c, master);
    fs.writeFileSync(path.join(c.projectRoot, 'appendix-a.md'), 'Importer must support CSV and JSON files.');
    await cap(c, 'Continue with the importer.');
    const [m] = listMaterials(c.projectRoot, c.missionId);
    expect(m.status).toBe('available');
    expect(m.unlocked.reqIds.length).toBeGreaterThan(0);
    expect(m.unlocked.taskIds.length).toBeGreaterThan(0);
    const g = await loadGraph(c);
    for (const id of m.unlocked.reqIds) expect(g.state.reqs[id]).toBeTruthy();
    const ev = readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'material.available');
    expect(ev).toHaveLength(1);
    expect(ev[0].data.ref).toBe('appendix-a.md');
    await cap(c, 'Another note about the importer.');
    expect(readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'material.available')).toHaveLength(1);
  });
});
