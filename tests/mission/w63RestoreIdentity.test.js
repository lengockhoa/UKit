// V5-08 wave 6: restore keeps the master, its English representation, repo identity and a bounded fallback.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, feed, loadGraph, persistGraph } from './_wp3-helpers.js';
import { bindDelivery, putNormalized } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { writeCheckpoint } from '../../template_project/.claude/ukit/runtime/mission/checkpoint.mjs';
import { raw } from '../../template_project/.claude/ukit/runtime/mission/recall.mjs';
import { missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const VI = '001. Phải thêm nút xuất báo cáo CSV vào trang báo cáo.\n002. Không được đổi tên các cột hiện có trong bảng báo cáo.';
const EN = '001. Must add a CSV export button to the reports page.\n002. Do not rename the existing columns in the report table.';

describe('V5-08 restore identity and evidence', () => {
  // V5-08 #44
  it('restore keeps the original master verbatim and points at the stored English representation by digest', async () => {
    const c = await setup();
    bindDelivery({ projectRoot: c.projectRoot, missionId: c.missionId, config: { language: { operating: 'en', delivery: 'vi' } } });
    const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text: VI });
    const sha = r.prompt.textSha256;
    expect(putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha, english: EN, source: VI, model: 'm1' }).ok).toBe(true);
    const out = (await renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'fresh-session' })).text;
    expect(out).toContain(`normalized/${sha}.json`);
    expect(raw('P-1', c)).toBe(VI);
    const rec = JSON.parse(fs.readFileSync(path.join(missionDir(c.projectRoot, c.missionId), 'normalized', `${sha}.json`), 'utf8'));
    expect(rec.english).toBe(EN);
    expect(rec.sourceSha256).toBe(sha);
  });

  // V5-08 #387
  it('restored state records the branch, head, checkpoint number and graph revision it was authenticated against', async () => {
    const c = await setup();
    await feed(c, 'Implement the invoice export.');
    const git = { head: 'abc1234deadbeef', branch: 'feature/x', dirty: false };
    const cp = await writeCheckpoint({ ...c, trigger: 'precompact', git });
    const out = (await renderRestore({ ...c, git })).text;
    expect(out).toContain(`repo feature/x@abc1234 | checkpoint #${cp.seq} (precompact) | graph rev ${cp.graphRev}`);
    const dirty = (await renderRestore({ ...c, sessionKey: 'other', git: { ...git, dirty: true } })).text;
    expect(dirty).toContain('repo feature/x@abc1234 dirty');
  });

  // V5-08 #242
  it('a long master keeps current work pending and completed work out of the pending list, with the whole master recoverable', async () => {
    const c = await setup();
    const items = Array.from({ length: 30 }, (_, i) => `${i + 1}. Add the module number ${i + 1} to the billing portal.`);
    const master = `Build the billing portal.\n${items.join('\n')}`;
    await feed(c, master);
    let g = await loadGraph(c);
    const tasks = Object.values(g.state.tasks);
    expect(tasks.length).toBeGreaterThanOrEqual(30);
    for (const t of tasks.slice(0, 2)) {
      const acs = t.acIds?.length ? t.acIds : [g.addAc({ taskId: t.id, reqId: t.reqIds[0] }).id];
      for (const id of acs) expect(g.recordEvidence(id, { kind: 'test', ref: `done-${t.id}`, taskId: t.id })).toBe(true);
    }
    await persistGraph(g, c);
    g = await loadGraph(c);
    const done = Object.values(g.state.tasks).filter((t) => t.status === 'verified').map((t) => t.id);
    expect(done).toHaveLength(2);
    const out = (await renderRestore({ ...c, sessionKey: 'resumed' })).text;
    expect(out).toMatch(new RegExp(`PENDING \\(${tasks.length - 2} open tasks\\)`));
    for (const id of done) expect(out).not.toMatch(new RegExp(`- ${id} (pending|ready|in_progress)`));
    expect(raw('P-1', c)).toBe(master);
  });
});
