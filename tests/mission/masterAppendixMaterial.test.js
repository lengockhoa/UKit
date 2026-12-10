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
    await cap(c, 'Add pagination.\n```\nsee attached appendix ghost.md\n```');
    expect(listMaterials(c.projectRoot, c.missionId)).toEqual([]);
  });
  it('304: the appendix arriving later joins the SAME mission and goal (no new mission)', async () => {
    const c = await setup();
    await cap(c, master);
    const before = readActive(c.projectRoot).activeMissionId;
    fs.writeFileSync(path.join(c.projectRoot, 'appendix-a.md'), 'Importer must support CSV and JSON files.\nImporter must reject files over 10 MB.');
    await cap(c, 'Continue with the importer.');
    expect(readActive(c.projectRoot).activeMissionId).toBe(before);
    const prompts = listPrompts(c.projectRoot, c.missionId);
    expect(prompts.some((p) => /support CSV and JSON/.test(p.text))).toBe(true);
    const g = await loadGraph(c);
    expect(Object.values(g.state.reqs).some((r) => /reject files over 10 MB/.test(r.text))).toBe(true);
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
