// A38 / V5-10: closure reconciles every captured owner requirement (satisfied | deferred | cancelled | superseded) and the trace ledger reconciler.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph, feed } from './_wp3-helpers.js';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { reconcileRows, main as traceMain } from '../../scripts/release/trace-master.mjs';

afterEach(() => cleanRoots());

async function req(c, text, { verify = true } = {}) {
  const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text });
  const g = await loadGraph(c);
  const rq = g.addRequirement({ promptId: r.prompt.promptId, text: r.prompt.text.slice(0, 20) });
  const t = g.addTask({ reqIds: [rq.id], title: 'impl', paths: ['src/a'] });
  const ac = g.addAc({ taskId: t.id, reqId: rq.id });
  if (verify) g.recordEvidence(ac.id, { kind: 'test', ref: 'vitest#1' });
  await persistGraph(g, c);
  return { rq, t, ac };
}
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const mutate = async (c, fn) => { const g = await loadGraph(c); fn(g); await persistGraph(g, c); };

describe('A38 closure reconcile', () => {
  it('a requirement silently dropped (unknown status) blocks closure and is listed', async () => {
    const c = await setup();
    await req(c, 'Add the export button to the report page.');
    const b = await req(c, 'Add pagination to the report table.');
    await mutate(c, (g) => g.setReqStatus(b.rq.id, 'dropped'));
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.dropped).toEqual([{ id: b.rq.id, reason: 'unknown-status' }]);
    expect(r.items.join('\n')).toContain(`${b.rq.id}: dropped requirement`);
  });
  it('a deferred requirement with a reason does not block and is reported', async () => {
    const c = await setup();
    await req(c, 'Add the export button to the report page.');
    const b = await req(c, 'Add pagination to the report table.', { verify: false });
    await mutate(c, (g) => expect(g.deferRequirement(b.rq.id, 'owner moved to next cycle')).toBe(true));
    const r = await check(c);
    expect(r.verdict).toBe('closable');
    expect(r.deferred).toEqual([{ id: b.rq.id, reason: 'owner moved to next cycle' }]);
  });
  it('defer or cancel without a reason is refused by the graph, and a reasonless status still blocks', async () => {
    const c = await setup();
    const a = await req(c, 'Add the export button to the report page.', { verify: false });
    await mutate(c, (g) => { expect(g.deferRequirement(a.rq.id, '  ')).toBe(false); expect(g.cancelRequirement(a.rq.id, '')).toBe(false); g.setReqStatus(a.rq.id, 'deferred'); });
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.dropped).toEqual([{ id: a.rq.id, reason: 'deferred-without-reason' }]);
  });
  it('a cancelled requirement with a reason does not block and cancels its open tasks', async () => {
    const c = await setup();
    const a = await req(c, 'Add the export button to the report page.', { verify: false });
    await mutate(c, (g) => g.cancelRequirement(a.rq.id, 'owner withdrew it'));
    const r = await check(c);
    expect(r).toMatchObject({ verdict: 'closable', cancelled: [{ id: a.rq.id, reason: 'owner withdrew it' }] });
  });
  it('a superseded requirement is not blocking', async () => {
    const c = await setup();
    const a = await req(c, 'Add the export button to the report page.', { verify: false });
    const b = await req(c, 'Add CSV export instead of the button.');
    await mutate(c, (g) => { g.setReqStatus(a.rq.id, 'superseded'); g.state.reqs[a.rq.id].supersededBy = b.rq.id; });
    const r = await check(c);
    expect(r.verdict).toBe('closable');
    expect(r.dropped).toEqual([]);
  });
  it('evidence recorded for an old task revision is not counted', async () => {
    const c = await setup();
    const a = await req(c, 'Add the export button to the report page.');
    expect((await check(c)).verdict).toBe('closable');
    await mutate(c, (g) => g.apply('task.update', { id: a.t.id, patch: { revision: 2 } }));
    const rep = await check(c);
    expect(rep.verdict).toBe('not-closable');
    expect(rep.stale[0]).toMatchObject({ id: a.rq.id, reason: 'revision-changed' });
  });
  it('evidence recorded at the current revision counts', async () => {
    const c = await setup();
    const a = await req(c, 'Add the export button to the report page.', { verify: false });
    await mutate(c, (g) => { g.apply('task.update', { id: a.t.id, patch: { revision: 2 } }); g.recordEvidence(a.ac.id, { kind: 'test', ref: 'vitest#2' }); });
    const rep = await check(c);
    expect(rep.verdict).toBe('closable');
  });
});

describe('A38 trace ledger reconcile', () => {
  const mkRepo = () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'a38-trace-'));
    fs.mkdirSync(path.join(root, 'tests'), { recursive: true });
    fs.writeFileSync(path.join(root, 'tests', 'x.test.js'), "it('does the thing', () => {});\n");
    return root;
  };
  const row = () => ({
    row: 'V5-99', refs: { r1: 'test:tests/x.test.js#does the thing', r2: 'test:tests/x.test.js#gone name', r3: 'doc:nope.md' },
    requirements: [
      { id: '001', textSha: 'a'.repeat(16), status: 'done', evidence: ['r1'] },
      { id: '002', textSha: 'b'.repeat(16), status: 'done', evidence: ['r2'] },
      { id: '003', textSha: 'c'.repeat(16), status: 'done', evidence: ['r3'] },
      { id: '004', textSha: 'd'.repeat(16), status: 'partial', evidence: [], gap: 'x' },
      { id: '005', textSha: 'e'.repeat(16), status: 'open', evidence: [], gap: 'y' },
    ],
  });
  it('reports done requirements whose refs no longer resolve plus partial/open counts', () => {
    const root = mkRepo();
    const [rep] = reconcileRows([row()], root);
    expect(rep).toMatchObject({ row: 'V5-99', total: 5, done: 3, partial: 1, open: 1 });
    expect(rep.stale.map((s) => s.id)).toEqual(['002', '003']);
    fs.rmSync(root, { recursive: true, force: true });
  });
  it('reconcile subcommand exits 1 on stale done requirements and 2 on an unknown row', () => {
    const root = mkRepo();
    const out = path.join(root, 'trace'); fs.mkdirSync(out);
    fs.writeFileSync(path.join(out, 'V5-99.json'), JSON.stringify(row()));
    expect(traceMain(['reconcile', '--row', 'V5-99', '--root', root, '--out', 'trace'])).toBe(1);
    expect(traceMain(['reconcile', '--row', 'V5-77', '--root', root, '--out', 'trace'])).toBe(2);
    fs.rmSync(root, { recursive: true, force: true });
  });
});
