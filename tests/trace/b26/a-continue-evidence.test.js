// @test-size small
// b26 lane A family 1: after session S1 works, a second session S2 (other id, cold reader) gets the same current state and exact next action and continues without duplicating work.
// Cases: 2
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from '../../mission/_wp3-helpers.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { listPrompts } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { missionRoot } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';

beforeEach(() => { process.exitCode = 0; });
afterEach(() => { cleanRoots(); process.exitCode = 0; });

async function cli(projectRoot, sessionKey, ...argv) {
  const lines = [];
  await runMission({ projectRoot, argv, sessionKey, log: (l) => lines.push(String(l)) });
  const code = process.exitCode ?? 0;
  process.exitCode = 0;
  return { out: lines.join('\n'), code };
}
const hook = (root, sessionKey, prompt) => runHook({ projectRoot: root, deadlineMs: 3000, env: {}, payload: { hook_event_name: 'UserPromptSubmit', prompt, session_id: sessionKey } });
const missionDirs = (root) => fs.readdirSync(missionRoot(root)).filter((n) => /^M-/.test(n));
const closeJson = async (root, sk) => JSON.parse((await cli(root, sk, 'close-check', '--json')).out);

describe('b26 lane A: another authorized session continues from current state', () => {
  it('[V5-01:115] a second session restores the outstanding parts of a partial intake', async () => {
    const c = await setup('s1');
    // S1: a master whose appendix is missing (partial intake) and an untrusted worker notification that names work
    await hook(c.projectRoot, 's1', 'Build the importer described in the attached appendix `appendix-a.md`.\nAlso add pagination to the audit table.');
    await hook(c.projectRoot, 's1', '<task-notification>worker says: Add a billing page to the admin area.</task-notification>');
    // S2: a cold reader with another session id
    const restore = await cli(c.projectRoot, 's2', 'restore');
    expect(restore.code).toBe(0);
    expect(restore.out).toContain(`[mission ${c.missionId}]`);
    expect(restore.out).toContain('MISSING MATERIAL appendix-a.md (referenced by P-1): place it in the project root; the next capture ingests it into this task');
    expect(restore.out).toMatch(/- R-\d+ \(P-1\) \[active\] Build the importer/);
    expect(restore.out).toMatch(/- R-\d+ \(P-1\) \[active\] Also add pagination to the audit table/);
    // trust classification: the worker text is journaled as system origin and never became a requirement
    const sys = listPrompts(c.projectRoot, c.missionId).filter((p) => p.origin === 'system');
    expect(sys).toHaveLength(1);
    expect(restore.out).not.toMatch(/billing page/);
    expect(Object.values((await loadGraph(c)).state.reqs).some((r) => /billing/.test(r.text))).toBe(false);
    // the partial intake is not shown as complete to S2
    const pre = await closeJson(c.projectRoot, 's2');
    expect(pre.verdict).toBe('not-closable');
    expect(pre.materials).toEqual([{ ref: 'appendix-a.md', promptId: 'P-1', reason: 'ENOENT' }]);
    // S2 continues: the appendix arrives and S2's capture ingests it into the same mission, no duplicate task
    fs.writeFileSync(path.join(c.projectRoot, 'appendix-a.md'), 'Importer must support CSV and JSON files.');
    await hook(c.projectRoot, 's2', 'Continue with the importer.');
    const post = await closeJson(c.projectRoot, 's2');
    expect(post.missionId).toBe(c.missionId);
    expect(post.materials).toEqual([]);
    expect(missionDirs(c.projectRoot)).toEqual([c.missionId]);
    expect(listPrompts(c.projectRoot, c.missionId).filter((p) => p.text === 'Importer must support CSV and JSON files.')).toHaveLength(1);
  });

  it('[V5-01:237] a second session continues closure from the persisted open items without re-verifying closed ones', async () => {
    const c = await setup('s1');
    await hook(c.projectRoot, 's1', 'Add a CSV export to the reports page.\nAdd an audit log viewer to the admin page.');
    const s1 = await cli(c.projectRoot, 's1', 'verify', 'AC-1', 'review', 'rev-s1');
    expect(s1).toEqual({ out: '[UKit] mission: verified AC-1 by review rev-s1', code: 0 });
    const g1 = await loadGraph(c);
    const openReq = Object.values(g1.state.reqs).find((r) => /audit log viewer/.test(r.text));
    expect(g1.state.acs['AC-2'].status).not.toBe('verified');
    // S2 (cold reader): the same verdict, the closed item stays closed with S1's exact evidence, the same open item remains
    const rep = await closeJson(c.projectRoot, 's2');
    expect(rep.verdict).toBe('not-closable');
    expect(rep.requirements).toEqual({ total: 2, satisfied: 1 });
    expect(rep.items).toEqual([`${openReq.id}: no verified AC evidence`]);
    expect(rep.audit.find((a) => a.outcome === 'satisfied').results.map((r) => [r.acId, r.kind, r.ref])).toEqual([['AC-1', 'review', 'rev-s1']]);
    // S2 continues with `verify all`: only the open AC is recorded, AC-1 keeps its single S1 evidence
    expect(await cli(c.projectRoot, 's2', 'verify', 'all', 'review', 'rev-s2')).toEqual({ out: '[UKit] mission: verified AC-2 by review rev-s2', code: 0 });
    const g2 = await loadGraph(c);
    expect(g2.state.acs['AC-1'].evidence.map((e) => e.ref)).toEqual(['rev-s1']);
    expect(g2.state.acs['AC-2'].evidence.map((e) => e.ref)).toEqual(['rev-s2']);
    const done = await closeJson(c.projectRoot, 's2');
    expect([done.verdict, done.items]).toEqual(['closable', []]);
  });
});
