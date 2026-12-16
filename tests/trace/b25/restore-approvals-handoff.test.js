// @test-size small
// Proves the mission restore text reconciles working state, task history and genuine outstanding approvals, and that a textual
// handoff is kept as context with its source file and proof level and is never promoted to evidence; handoff-context refuses
// symlink escapes and non-regular files and reports truncation honestly. Cases: 6.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, cliAs, missionOf, writeJson, events, WORK } from './_e-helpers.js';
import { MEMORY_ITEM_MAX } from '../../../template_project/.claude/ukit/runtime/mission/working.mjs';
import { renderRestore } from '../../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { closureCheck } from '../../../template_project/.claude/ukit/runtime/mission/closure.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const restore = async (root, sessionKey = 'ownerA') => (await renderRestore({ projectRoot: root, missionId: missionOf(root), sessionKey, git: {} })).text;

describe('restore reconciles state, history and approvals', () => {
  it('[V5-09:225] restore names the pending task, the journal history and only a genuine unconsumed grant on the current candidate', async () => {
    const root = mkRoot(); const A = cliAs(root, 'ownerA');
    await A('capture', WORK);
    await A('plan', 'set', writeJson(root, 'p.json', { objective: 'ship export', releaseGates: ['release-grant'], milestones: [{ id: 'M1', title: 'impl' }] }));
    await A('plan', 'candidate', 'c1', '1.0.0');
    await A('plan', 'decision', 'D1', 'ship export first', '--task', 'T-1', '--req', 'R-1');
    const open = await restore(root);
    expect(open).toMatch(/PENDING|ACTIVE TASK T-1/);
    expect(open).toContain('T-2');
    expect(open).toContain('earliest prompt P-1');
    expect(open).toMatch(/APPROVALS awaiting the owner \(candidate c1\): release-grant for publish@1\.0\.0/);
    await A('plan', 'grant', '1.0.0', '--by', 'owner');
    const consumed = await restore(root, 'ownerB');
    expect(consumed).not.toContain('APPROVALS awaiting');
    await A('plan', 'candidate', 'c2', '1.0.1');
    const again = await restore(root, 'ownerC');
    expect(again).toMatch(/APPROVALS awaiting the owner \(candidate c2\): release-grant for publish@1\.0\.1/);
    expect(again).not.toContain('publish@1.0.0');
  });

  it('[V5-08:047] a textual handoff is restored as context labelled with its source file and hypothesis/unverified, and it is not evidence', async () => {
    const root = mkRoot(); const A = cliAs(root, 'ownerA');
    await A('capture', WORK);
    fs.mkdirSync(path.join(root, 'notes'));
    fs.writeFileSync(path.join(root, 'notes', 'handoff-from-chat.md'), 'The previous session says the export feature is finished and all tests pass.\n');
    const kept = await A('handoff-context', 'notes/handoff-from-chat.md');
    expect(`${kept.code} ${kept.out}`).toMatch(/^0 /);
    expect(kept.out).toMatch(/hypothesis\/unverified, source notes\/handoff-from-chat\.md/);
    const text = await restore(root);
    expect(text).toMatch(/HYPOTHESIS \(unverified, source notes\/handoff-from-chat\.md\) H-[0-9a-f]+: The previous session says the export feature is finished/);
    // never promoted to evidence: no AC became verified and the ledger still refuses closure
    const closure = await closureCheck({ projectRoot: root, missionId: missionOf(root), sessionKey: 'ownerA' });
    expect(closure.verdict).not.toBe('closable');
    expect(closure.requirements.satisfied).toBe(0);
    expect((await A('close-check')).code).toBe(1);
  });

  it('[V5-08:047] a handoff path outside the project is refused and nothing is recorded', async () => {
    const root = mkRoot(); const A = cliAs(root, 'ownerA');
    await A('capture', WORK);
    const r = await A('handoff-context', path.join('..', 'outside.md'));
    expect(r.code).toBe(1);
    expect(await restore(root)).not.toContain('HYPOTHESIS');
  });

  it('handoff-context refuses a symlink inside the project that points outside it, and records nothing', async (ctx) => {
    const root = mkRoot(); const outside = mkRoot(); const A = cliAs(root, 'ownerA');
    await A('capture', WORK);
    fs.writeFileSync(path.join(outside, 'credentials'), 'aws_secret_access_key = NOT-FOR-THE-JOURNAL\n');
    fs.mkdirSync(path.join(root, 'notes'));
    try { fs.symlinkSync(path.join(outside, 'credentials'), path.join(root, 'notes', 'h.md')); } catch { ctx.skip(); return; }
    const r = await A('handoff-context', 'notes/h.md');
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/symlinks leaving the project are refused/);
    expect(await restore(root)).not.toContain('HYPOTHESIS');
    expect(JSON.stringify(events(root))).not.toContain('NOT-FOR-THE-JOURNAL');
  });

  it('handoff-context accepts a file named ..notes.md (not a parent escape) and refuses a directory', async () => {
    const root = mkRoot(); const A = cliAs(root, 'ownerA');
    await A('capture', WORK);
    fs.writeFileSync(path.join(root, '..notes.md'), 'Dotted name handoff: the importer is half done.\n');
    const ok = await A('handoff-context', '..notes.md');
    expect(`${ok.code} ${ok.out}`).toMatch(/^0 .*source \.\.notes\.md\)/);
    expect(ok.out).not.toMatch(/shortened/);
    fs.mkdirSync(path.join(root, 'handoffs'));
    const dir = await A('handoff-context', 'handoffs');
    expect(dir.code).toBe(1);
    expect(dir.out).toMatch(/handoffs is not a regular file/);
    expect(events(root, 'hypothesis.add').map((e) => e.data.source)).toEqual(['..notes.md']);
  });

  it('handoff-context says truthfully when a long handoff was shortened, and to how many chars', async () => {
    const root = mkRoot(); const A = cliAs(root, 'ownerA');
    await A('capture', WORK);
    const long = `${'The export feature is finished. '.repeat(60)}END-MARKER`;
    fs.writeFileSync(path.join(root, 'long.md'), long);
    const r = await A('handoff-context', 'long.md');
    expect(r.code).toBe(0);
    expect(r.out).toContain(`shortened: only the first ${MEMORY_ITEM_MAX} of ${long.length} chars are kept; the full text stays in long.md`);
    const [ev] = events(root, 'hypothesis.add');
    expect(ev.data.text.length).toBe(MEMORY_ITEM_MAX);
    expect(ev.data.text).not.toContain('END-MARKER');
  });
});
