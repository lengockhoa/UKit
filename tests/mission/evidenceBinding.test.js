// V5-08 / V5-10: evidence is bound to mission + candidate + file hashes; foreign receipts rejected; per-file invalidation.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { candidateOf } from '../../template_project/.claude/ukit/runtime/mission/evidence.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';

afterEach(() => cleanRoots());

const write = (c, f, t) => { fs.mkdirSync(path.dirname(path.join(c.projectRoot, f)), { recursive: true }); fs.writeFileSync(path.join(c.projectRoot, f), t); };
// two requirements, each with a task + AC; returns AC ids
async function twoAcs(c) {
  const g = await loadGraph(c);
  const acs = [];
  for (const [i, text] of ['Add the export button to the report page.', 'Add the import dialog to the settings page.'].entries()) {
    const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text });
    const rq = g.addRequirement({ promptId: r.prompt.promptId, text: text.slice(0, 20) });
    const t = g.addTask({ reqIds: [rq.id], title: `impl${i}`, paths: [`src/f${i}.js`] });
    acs.push(g.addAc({ taskId: t.id, reqId: rq.id }).id);
  }
  await persistGraph(g, c);
  return acs;
}
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
async function record(c, acId, ev) { const g = await loadGraph(c); const ok = g.recordEvidence(acId, ev); await persistGraph(g, c); return { ok, g }; }

describe('evidence binding', () => {
  it('bound evidence carries mission, candidate and file hashes; closable while files unchanged', async () => {
    const c = await setup(); write(c, 'src/f0.js', 'a'); write(c, 'src/f1.js', 'b');
    const [a0, a1] = await twoAcs(c);
    await record(c, a0, { kind: 'test', ref: 't0', files: ['src/f0.js'] });
    await record(c, a1, { kind: 'test', ref: 't1', files: ['src/f1.js'] });
    const g = await loadGraph(c);
    const ev = g.state.acs[a0].evidence[0];
    expect(ev.missionId).toBe(c.missionId);
    expect(ev.files).toEqual(['src/f0.js']);
    expect(ev.hashes['src/f0.js']).toMatch(/^[0-9a-f]{40}$/);
    expect(ev).toHaveProperty('candidate');
    expect(await check(c)).toMatchObject({ verdict: 'closable', stale: [] });
  });
  it('modifying one covered file invalidates only that AC', async () => {
    const c = await setup(); write(c, 'src/f0.js', 'a'); write(c, 'src/f1.js', 'b');
    const [a0, a1] = await twoAcs(c);
    await record(c, a0, { kind: 'test', ref: 't0', files: ['src/f0.js'] });
    await record(c, a1, { kind: 'test', ref: 't1', files: ['src/f1.js'] });
    write(c, 'src/f0.js', 'changed');
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.requirements).toMatchObject({ total: 2, satisfied: 1 });
    expect(r.stale).toHaveLength(1);
    expect(r.stale[0].files).toEqual(['src/f0.js']);
  });
  it('replay credits once', async () => {
    const c = await setup(); write(c, 'src/f0.js', 'a');
    const [a0] = await twoAcs(c);
    await record(c, a0, { kind: 'test', ref: 't0', files: ['src/f0.js'] });
    const second = await record(c, a0, { kind: 'test', ref: 't0', files: ['src/f0.js'] });
    expect(second.g.state.acs[a0].evidence).toHaveLength(1);
  });
  it('foreign-mission receipt is rejected and never verifies', async () => {
    const c = await setup();
    const [a0] = await twoAcs(c);
    const { ok, g } = await record(c, a0, { kind: 'receipt', ref: 'r1', missionId: 'm-other' });
    expect(ok).toBe(false);
    expect(g.lastRejection).toBe('foreign-mission');
    expect(g.state.acs[a0].status).not.toBe('verified');
    expect(g.state.acs[a0].evidence || []).toHaveLength(0);
  });
  it('stale review on changed files does not count; fresh test beside it still does', async () => {
    const c = await setup(); write(c, 'src/f0.js', 'a'); write(c, 'src/f1.js', 'b');
    const [a0, a1] = await twoAcs(c);
    await record(c, a0, { kind: 'review', ref: 'sol-1', files: ['src/f0.js'], candidate: { head: 'old', dirtySha: 'x' } });
    await record(c, a1, { kind: 'test', ref: 't1', files: ['src/f1.js'] });
    write(c, 'src/f0.js', 'edited after review');
    expect((await check(c)).stale.map((s) => s.files[0])).toEqual(['src/f0.js']);
    await record(c, a0, { kind: 'test', ref: 'rerun', files: ['src/f0.js'] });
    expect(await check(c)).toMatchObject({ verdict: 'closable' });
  });
  it('evidence without files keeps legacy behaviour reported as candidateUnbound', async () => {
    const c = await setup();
    const [a0, a1] = await twoAcs(c);
    await record(c, a0, { kind: 'test', ref: 't0' }); await record(c, a1, { kind: 'test', ref: 't1' });
    const r = await check(c);
    expect(r.verdict).toBe('closable');
    expect(r.candidateUnbound).toHaveLength(2);
  });
  it('hashless evidence goes stale with candidate-changed when the candidate differs', async () => {
    const c = await setup();
    const [a0, a1] = await twoAcs(c);
    const cur = candidateOf(c.projectRoot);
    await record(c, a0, { kind: 'test', ref: 't0', candidate: { head: 'old', dirtySha: 'x' } });
    await record(c, a1, { kind: 'test', ref: 't1', candidate: cur });
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.stale).toHaveLength(1);
    expect(r.stale[0]).toMatchObject({ reason: 'candidate-changed', files: [] });
    expect(r.items.join('\n')).toContain('candidate-changed');
  });
  it('hashless evidence stays fresh when its verified diff is committed unchanged (new HEAD, same content)', async () => {
    const c = await setup();
    const git = (...a) => execFileSync('git', a, { cwd: c.projectRoot, stdio: 'ignore' });
    git('init', '-q'); git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'base');
    write(c, 'src/x.js', 'x'); git('add', 'src/x.js');
    const [a0, a1] = await twoAcs(c);
    const cand = candidateOf(c.projectRoot);
    await record(c, a0, { kind: 'test', ref: 't0', candidate: cand });
    await record(c, a1, { kind: 'test', ref: 't1', candidate: cand });
    git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'land', '--', 'src/x.js');
    expect(candidateOf(c.projectRoot).head).not.toBe(cand.head);
    expect((await check(c)).stale).toEqual([]);
    write(c, 'src/x.js', 'changed');
    expect((await check(c)).stale.map((x) => x.reason)).toEqual(['candidate-changed', 'candidate-changed']);
  });
  it('per-file hashes stay authoritative over a different candidate', async () => {
    const c = await setup(); write(c, 'src/f0.js', 'a'); write(c, 'src/f1.js', 'b');
    const [a0, a1] = await twoAcs(c);
    await record(c, a0, { kind: 'test', ref: 't0', files: ['src/f0.js'], candidate: { head: 'old', dirtySha: 'x' } });
    await record(c, a1, { kind: 'test', ref: 't1', files: ['src/f1.js'], candidate: { head: 'old', dirtySha: 'x' } });
    expect(await check(c)).toMatchObject({ verdict: 'closable', stale: [] });
  });
  it('files recorded without hashes fall back to the candidate', async () => {
    const c = await setup();
    const [a0, a1] = await twoAcs(c);
    await record(c, a0, { kind: 'test', ref: 't0', files: ['src/missing.js'], candidate: { head: 'old', dirtySha: 'x' } });
    await record(c, a1, { kind: 'test', ref: 't1' });
    const r = await check(c);
    expect(r.stale.map((x) => x.reason)).toEqual(['candidate-changed']);
  });
});
