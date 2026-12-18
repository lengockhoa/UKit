// @test-size medium
// b24 lane E: affected evidence is flagged for re-run after an integration, a source change and material owner steering,
// unaffected proof is kept, and the re-run clears it (449). 3 cases, real git repo + real mission graph/closure in a temp project.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from '../../mission/_wp3-helpers.js';
import { closureCheck } from '../../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { candidateOf } from '../../../template_project/.claude/ukit/runtime/mission/evidence.mjs';
import { recordPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { captureStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { mutateGraph } from '../../../template_project/.claude/ukit/runtime/mission/graph.mjs';

afterEach(cleanRoots);
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const write = (c, f, t) => { fs.mkdirSync(path.dirname(path.join(c.projectRoot, f)), { recursive: true }); fs.writeFileSync(path.join(c.projectRoot, f), t); };
const git = (c, ...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: c.projectRoot, stdio: 'ignore' });
async function threeAcs(c) {
  const g = await loadGraph(c);
  const ids = [];
  for (const [i, text] of ['Add the export button to the report page.', 'Add the import dialog to the settings page.', 'Add the audit viewer to the admin page.'].entries()) {
    const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text });
    const rq = g.addRequirement({ promptId: r.prompt.promptId, text: text.slice(0, 20) });
    const t = g.addTask({ reqIds: [rq.id], title: `impl${i}`, paths: [`src/f${i}.js`] });
    ids.push(g.addAc({ taskId: t.id, reqId: rq.id }).id);
  }
  await persistGraph(g, c);
  return ids;
}
const record = (c, acId, ev) => mutateGraph(c, (g) => g.recordEvidence(acId, ev));

describe('affected evidence is re-run after integration, source change and owner steering', () => {
  it('[b24-449] integration flags only the proof the merged work affects; re-running it closes again', async () => {
    const c = await setup();
    git(c, 'init', '-q', '-b', 'main');
    write(c, 'src/f0.js', 'a0'); write(c, 'src/f1.js', 'a1'); write(c, 'src/f2.js', 'a2');
    git(c, 'add', 'src'); git(c, 'commit', '-q', '-m', 'base');
    const [a0, a1, a2] = await threeAcs(c);
    const cand = candidateOf(c.projectRoot);
    await record(c, a0, { kind: 'test', ref: 't0', files: ['src/f0.js'] });
    await record(c, a1, { kind: 'test', ref: 't1', files: ['src/f1.js'] });
    await record(c, a2, { kind: 'test', ref: 't2', candidate: cand }); // hashless: bound only to the candidate
    expect(await check(c)).toMatchObject({ verdict: 'closable', stale: [] });
    // integration: another branch lands a change to f0 (and a new file) into main
    git(c, 'checkout', '-q', '-b', 'feature');
    write(c, 'src/f0.js', 'a0 from feature'); write(c, 'src/new.js', 'n');
    git(c, 'add', 'src'); git(c, 'commit', '-q', '-m', 'feature');
    git(c, 'checkout', '-q', 'main');
    write(c, 'src/f9.js', 'main side'); git(c, 'add', 'src'); git(c, 'commit', '-q', '-m', 'main side');
    git(c, 'merge', '-q', '--no-ff', '-m', 'integrate', 'feature');
    expect(candidateOf(c.projectRoot).head).not.toBe(cand.head);
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    // affected: f0 (file content changed by the merge) and the candidate-bound proof; f1's proof is untouched and kept
    expect(r.stale.map((x) => x.reason ?? x.files.join())).toEqual(expect.arrayContaining(['src/f0.js', 'candidate-changed']));
    expect(r.stale).toHaveLength(2);
    expect(r.items.join('\n')).not.toMatch(/src\/f1\.js/);
    // re-run: fresh proof on the integrated tree for the affected ACs only
    await record(c, a0, { kind: 'test', ref: 't0 after integration', files: ['src/f0.js'] });
    await record(c, a2, { kind: 'test', ref: 't2 after integration', candidate: candidateOf(c.projectRoot) });
    expect(await check(c)).toMatchObject({ verdict: 'closable', stale: [] });
    expect((await loadGraph(c)).state.acs[a1].evidence).toHaveLength(1); // unaffected proof was not redone
  });

  it('[b24-449] a source change flags the proof over that file and the re-run clears it', async () => {
    const c = await setup();
    write(c, 'src/f0.js', 'a'); write(c, 'src/f1.js', 'b'); write(c, 'src/f2.js', 'c');
    const [a0, a1, a2] = await threeAcs(c);
    for (const [i, a] of [a0, a1, a2].entries()) await record(c, a, { kind: 'test', ref: `t${i}`, files: [`src/f${i}.js`] });
    write(c, 'src/f1.js', 'edited');
    const r = await check(c);
    expect(r.stale).toEqual([expect.objectContaining({ files: ['src/f1.js'] })]);
    await record(c, a1, { kind: 'test', ref: 't1 rerun', files: ['src/f1.js'] });
    expect(await check(c)).toMatchObject({ verdict: 'closable', stale: [] });
  });

  it('[b24-449] material owner steering flags the steered task proof for re-verification, then the re-run restores it', async () => {
    const c = await setup();
    const send = (prompt) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey, ukit_harness: 'codex' } });
    await send('Add a CSV export to the reports page.');
    await record(c, 'AC-1', { kind: 'test', ref: 'csv r1' });
    expect(await check(c)).toMatchObject({ verdict: 'closable', stale: [] });
    await send('Update the CSV export on the reports page to use semicolons.');
    expect((await loadGraph(c)).state.acs['AC-1'].status).toBe('stale');
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.items).toContain('R-1: no verified AC evidence'); // the r1 proof no longer counts for the steered task
    await record(c, 'AC-1', { kind: 'test', ref: 'csv r2 semicolons' }); // the re-run, bound to the steered revision
    expect((await loadGraph(c)).state.acs['AC-1']).toMatchObject({ status: 'verified' });
    expect((await check(c)).items).not.toContain('R-1: no verified AC evidence');
  });
});
