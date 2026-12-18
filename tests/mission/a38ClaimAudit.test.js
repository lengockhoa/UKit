// A38 / V5-10 claim audit: a completion claim whose acceptance rests on missing, unavailable (UNKNOWN) or stale evidence is refused,
// and the refusal names the item - on the hook path (captured by runHook, checked by closureCheck) and the Codex CLI path (`ukit mission`).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { runMission } from '../../src/cli/commands/mission.js';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { mutateGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { readActive } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { main as traceMain, readRows, reconcileRows } from '../../scripts/release/trace-master.mjs';

let root; let lines;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-a38c-')); lines = []; process.exitCode = 0; });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); process.exitCode = 0; });

const hookPrompt = (sid, text) => runHook({ projectRoot: root, deadlineMs: 3000, payload: { session_id: sid, hook_event_name: 'UserPromptSubmit', prompt: text } });
const cli = (sid, ...argv) => runMission({ projectRoot: root, argv: [...argv, '--session', sid], log: (l) => lines.push(l) });
const out = () => lines.join('\n');
const midOf = (sid) => readActive(root).sessions[sid].missionId;
const ask = 'Add a CSV export to the reports page and confirm it against the live gateway.';
const withTask = (sid) => mutateGraph({ projectRoot: root, missionId: midOf(sid) }, (g) => {
  const rq = Object.values(g.state.reqs)[0];
  const t = g.addTask({ reqIds: [rq.id], title: 'impl', paths: ['src/a'] });
  g.addAc({ taskId: t.id, reqId: rq.id });
  return true;
}, { shouldPersist: (v) => v });

describe('A38 claim audit (hook path)', () => {
  it('a hook-captured requirement with no evidence cannot be claimed complete and is named', async () => {
    await hookPrompt('h1', ask); await withTask('h1');
    const r = await closureCheck({ projectRoot: root, missionId: midOf('h1'), sessionKey: 'h1' });
    expect(r.verdict).toBe('not-closable');
    expect(r.unverified).toHaveLength(1);
    expect(r.items.join('\n')).toContain(`${r.unverified[0].id}: no verified AC evidence`);
  });
  it('evidence recorded as UNKNOWN or unavailable is refused and does not close the claim', async () => {
    await hookPrompt('h2', ask); await withTask('h2');
    const mid = midOf('h2');
    const res = [];
    await mutateGraph({ projectRoot: root, missionId: mid }, (g) => {
      for (const id of Object.keys(g.state.acs)) for (const ref of ['UNKNOWN', 'unavailable', ' Unavailable ']) res.push([g.recordEvidence(id, { kind: 'receipt', ref, missionId: mid }), g.lastRejection]);
      return true;
    }, { shouldPersist: (v) => v });
    expect(res.every(([ok, why]) => ok === false && why === 'unavailable-evidence')).toBe(true);
    const r = await closureCheck({ projectRoot: root, missionId: mid, sessionKey: 'h2' });
    expect(r.verdict).toBe('not-closable');
    expect(r.items.join('\n')).toMatch(/no verified AC evidence/);
  });
  it('evidence for an older task revision is stale and the claim is refused naming the requirement', async () => {
    await hookPrompt('h3', ask); await withTask('h3');
    const mid = midOf('h3');
    await mutateGraph({ projectRoot: root, missionId: mid }, (g) => { for (const id of Object.keys(g.state.acs)) g.recordEvidence(id, { kind: 'test', ref: 'true # vitest#live', missionId: mid }); return true; }, { shouldPersist: (v) => v });
    expect((await closureCheck({ projectRoot: root, missionId: mid, sessionKey: 'h3' })).verdict).toBe('closable');
    await mutateGraph({ projectRoot: root, missionId: mid }, (g) => { const t = Object.values(g.state.tasks)[0]; g.apply('task.update', { id: t.id, patch: { revision: 2 } }); return true; }, { shouldPersist: (v) => v });
    const r = await closureCheck({ projectRoot: root, missionId: mid, sessionKey: 'h3' });
    expect(r.verdict).toBe('not-closable');
    expect(r.items.join('\n')).toContain(`${r.stale[0].id}: stale evidence (revision-changed)`);
  });
});

describe('A38 claim audit (Codex CLI path)', () => {
  it('close-check exits 1 and names the requirement when nothing was verified', async () => {
    await cli('c1', 'capture', ask); await withTask('c1');
    lines = []; await cli('c1', 'close-check');
    expect(process.exitCode).toBe(1);
    expect(out()).toMatch(/close-check: not-closable/);
    expect(out()).toMatch(/- \S+: no verified AC evidence/);
  });
  it('`verify ... UNKNOWN` is refused (exit 1) and close-check stays not-closable', async () => {
    await cli('c2', 'capture', ask); await withTask('c2');
    lines = []; await cli('c2', 'verify', 'all', 'receipt', 'UNKNOWN');
    expect(process.exitCode).toBe(1);
    expect(out()).toContain('unavailable-evidence');
    process.exitCode = 0; lines = []; await cli('c2', 'close-check', '--json');
    const rep = JSON.parse(out());
    expect(rep.verdict).toBe('not-closable');
    expect(rep.unverified).toHaveLength(1);
  });
  it('real evidence closes it; a revision bump makes close-check refuse again naming the stale requirement', async () => {
    await cli('c3', 'capture', ask); await withTask('c3');
    await cli('c3', 'verify', 'all', 'test', 'true # vitest#live', '--run');
    process.exitCode = 0; lines = []; await cli('c3', 'close-check', '--json');
    expect(JSON.parse(out()).verdict).toBe('closable');
    await mutateGraph({ projectRoot: root, missionId: midOf('c3') }, (g) => { g.apply('task.update', { id: Object.values(g.state.tasks)[0].id, patch: { revision: 2 } }); return true; }, { shouldPersist: (v) => v });
    lines = []; await cli('c3', 'close-check');
    expect(process.exitCode).toBe(1);
    expect(out()).toMatch(/- \S+: stale evidence \(revision-changed\)/);
  });
});

describe('A38 real trace ledger', () => {
  const repo = path.resolve(import.meta.dirname, '../..');
  it('every done requirement in docs/release/v5-trace resolves to an existing commit or test name (0 stale)', () => {
    const rows = readRows(path.join(repo, 'docs/release/v5-trace'));
    expect(rows.length).toBeGreaterThan(0);
    const stale = reconcileRows(rows, repo).flatMap((r) => r.stale.map((s) => `${r.row}/${s.id}: ${s.reason}`));
    expect(stale).toEqual([]);
  });
  it('the reconcile subcommand exits 0 against the real ledger', () => {
    expect(traceMain(['reconcile', '--root', repo])).toBe(0);
  });
});
