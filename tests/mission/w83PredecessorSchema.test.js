// Wave 8 (N=3) V5-11: mission state written by the REAL v4.0.0 runtime (tests/fixtures/mission/v4.0.0, generated from
// `git archive v4.0.0` runtime; claims/ markers intentionally absent) is read, continued and closed by the current
// runtime through the graph API, the capture hook and the hookless CLI path (Codex). Temp project dirs only.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { claimPromptId, readEvents, readJsonl } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { captureStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

const REPO = path.resolve(import.meta.dirname, '../..');
const FIX = path.join(REPO, 'tests/fixtures/mission/v4.0.0/mission');
const MID = 'M-mxhvwo9o775d';
let base; let n = 0;
beforeAll(() => { base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'w83-v4-'))); });
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));
function seed() {
  const root = path.join(base, `p${n++}`);
  fs.cpSync(FIX, path.join(root, '.ukit/storage/mission'), { recursive: true });
  return root;
}
const mdir = (root) => path.join(root, '.ukit/storage/mission', MID);
const cli = async (root, ...argv) => { const lines = []; await runMission({ projectRoot: root, argv, log: (l) => lines.push(String(l)), sessionKey: 'codex' }); return lines.join('\n'); };
const taskRows = (g) => Object.values(g.state.tasks).map((t) => [t.id, t.status, t.reqIds, t.acIds]);
const counters = (c) => [c.R, c.T, c.AC, c.W];
const capture = (root, prompt) => captureStep({ projectRoot: root, payload: { prompt, session_id: 'sess-new', ukit_harness: 'codex' }, config: { mission: { enabled: true } } });

describe('the fixture is genuine predecessor state', () => {
  // V5-11 #455
  it('the fixture carries the v4.0.0 layout: active pointer, journal, events, snapshot, bindings and meta, without claim markers', () => {
    expect(JSON.parse(fs.readFileSync(path.join(FIX, 'active.json'), 'utf8')).missionId ?? JSON.stringify(JSON.parse(fs.readFileSync(path.join(FIX, 'active.json'), 'utf8')))).toContain(MID);
    expect(fs.readdirSync(path.join(FIX, MID)).sort()).toEqual(['bindings.json', 'events.jsonl', 'graph.json', 'journal.jsonl', 'meta.json']);
  });

  // V5-11 #262
  it('the predecessor state is representative: requirements, tasks, ACs, verified evidence, a binding, a blocker and an edge', () => {
    const snap = JSON.parse(fs.readFileSync(path.join(FIX, MID, 'graph.json'), 'utf8'));
    const text = JSON.stringify(snap);
    expect(counters(snap.counters ?? snap.state?.counters)).toEqual([3, 3, 3, 1]);
    expect(text).toContain('logo asset missing');
    expect(text).toContain('RELATES_TO');
    expect(text).toContain('vitest tests/reports/export.test.js');
  });
});

describe('ids stay stable across the schema transition (warm and cold)', () => {
  // V5-11 #102
  it('warm load from the v4 snapshot keeps every task id, status and AC link', async () => {
    const g = await loadGraph({ projectRoot: seed(), missionId: MID });
    expect(taskRows(g).map((r) => r[0])).toEqual(['T-1', 'T-2', 'T-3']);
    expect(Object.keys(g.state.reqs)).toEqual(['R-1', 'R-2', 'R-3']);
    expect(Object.values(g.state.acs).map((a) => [a.id, a.reqId])).toEqual([['AC-1', 'R-1'], ['AC-2', 'R-2'], ['AC-3', 'R-3']]);
    expect(counters(g.state.counters)).toEqual([3, 3, 3, 1]);
  });

  // V5-11 #102
  it('cold rebuild from the v4 event log with the snapshot removed yields the same tasks and counters as the warm load', async () => {
    const warm = await loadGraph({ projectRoot: seed(), missionId: MID });
    const root = seed();
    fs.rmSync(path.join(mdir(root), 'graph.json'));
    const cold = await loadGraph({ projectRoot: root, missionId: MID });
    expect(taskRows(cold)).toEqual(taskRows(warm));
    expect(counters(cold.state.counters)).toEqual([3, 3, 3, 1]);
  });

  // V5-11 #102
  it('new ids continue after the predecessor ids instead of restarting', async () => {
    const g = await loadGraph({ projectRoot: seed(), missionId: MID });
    const r = g.addRequirement({ promptId: 'P-3', text: 'new thing' });
    expect(r.id).toBe('R-4');
    expect(g.addTask({ reqIds: [r.id], title: 'new' }).id).toBe('T-4');
  });

  // V5-11 #102
  it('a predecessor work-item binding still resolves to its task, and a new instance bound to a blocked task inherits the blocker', async () => {
    const g = await loadGraph({ projectRoot: seed(), missionId: MID });
    expect(g.getBinding('todo:csv')).toMatchObject({ taskId: 'T-1', reqIds: ['R-1'] });
    g.bindTaskInstance('todo:pdf', 'T-2');
    expect(g.blockerForInstance('todo:pdf')).toMatchObject({ taskId: 'T-2', blocker: { code: 'needs-owner', reason: 'logo asset missing' } });
  });

  // V5-11 #444
  it('the valid prior state keeps its completion semantics: unverified requirements and the ready set', async () => {
    const g = await loadGraph({ projectRoot: seed(), missionId: MID });
    expect(g.isComplete()).toMatchObject({ complete: false });
    expect(JSON.stringify(g.isComplete())).toContain('R-2');
    expect(g.readySet().map((t) => t.id)).toEqual(['T-3']);
  });
});

describe('product fix: prompt ids never collide with the predecessor journal when claim markers are absent', () => {
  // V5-11 #102
  it('claimPromptId on the v4 mission without claims continues after the highest journal prompt id', () => {
    const root = seed();
    expect(fs.existsSync(path.join(mdir(root), 'claims'))).toBe(false);
    expect(claimPromptId(root, MID)).toBe('P-3');
    expect(claimPromptId(root, MID)).toBe('P-4');
  });

  // V5-11 #102
  it('a new prompt captured through the hook path gets a fresh prompt id, so journal prompt ids stay unique', async () => {
    const root = seed();
    await capture(root, 'Also add an XLSX export to the reports page.');
    const ids = readJsonl(path.join(mdir(root), 'journal')).map((p) => p.promptId).filter(Boolean);
    expect(ids).toEqual(['P-1', 'P-2', 'P-3']);
  });

  // V5-11 #102
  it('existing claim markers still win when present, so the journal scan is not consulted', () => {
    const root = seed();
    fs.mkdirSync(path.join(mdir(root), 'claims'), { recursive: true });
    fs.writeFileSync(path.join(mdir(root), 'claims', '7'), '');
    expect(claimPromptId(root, MID)).toBe('P-8');
  });
});

describe('the current runtime continues the predecessor mission', () => {
  // V5-11 #113
  it('capturing a new prompt adds R-4/T-4/AC-4 next to the predecessor items', async () => {
    const root = seed();
    await capture(root, 'Also add an XLSX export to the reports page.');
    const g = await loadGraph({ projectRoot: root, missionId: MID });
    expect(Object.keys(g.state.reqs)).toEqual(['R-1', 'R-2', 'R-3', 'R-4']);
    expect(Object.keys(g.state.tasks)).toEqual(['T-1', 'T-2', 'T-3', 'T-4']);
    expect(Object.keys(g.state.acs)).toContain('AC-4');
  });

  // V5-11 #114
  it('event sequence numbers stay contiguous across the predecessor log and the new events', async () => {
    const root = seed();
    await capture(root, 'Also add an XLSX export to the reports page.');
    const seqs = readEvents(root, MID).map((e) => e.seq);
    expect(seqs.length).toBeGreaterThan(18);
    expect(seqs).toEqual(seqs.map((_, i) => i + 1));
  });
});

describe('hookless CLI path (Codex) over predecessor state', () => {
  // V5-11 #101
  it('status reports the predecessor counts, unverified requirements and the ready task', async () => {
    const out = await cli(seed(), 'status');
    expect(out).toContain('3 requirement(s), 3 task(s), 3 AC(s)');
    expect(out).toMatch(/unverified: R-2, R-3/);
    expect(out).toMatch(/ready: T-3/);
  });

  // V5-11 #109
  it('verify records evidence on a predecessor AC and the graph reflects it', async () => {
    const root = seed();
    await cli(root, 'verify', 'AC-3', 'test', 'true # vitest logo.test.js', '--run');
    const g = await loadGraph({ projectRoot: root, missionId: MID });
    expect(g.state.acs['AC-3'].status).toBe('verified');
    expect(g.state.acs['AC-2'].status).not.toBe('verified');
  });

  // V5-11 #110
  it('close-check refuses to close while a predecessor requirement lacks verified evidence', async () => {
    const out = await cli(seed(), 'close-check');
    expect(out).toMatch(/R-2: no verified AC evidence/);
  });

  // V5-11 #42
  it('restore of the older v4.0.0 segment names the blocked task with its reason and the active task', async () => {
    const out = await cli(seed(), 'restore');
    expect(out).toContain('T-2 blocked [needs-owner]: logo asset missing');
    expect(out).toMatch(/T-3/);
  });

  // V5-11 #246
  it('restore lists the predecessor requirements together with their prompt ids', async () => {
    const out = await cli(seed(), 'restore');
    for (const r of ['R-1', 'R-2', 'R-3']) expect(out).toContain(r);
    expect(out).toMatch(/P-1/);
    expect(out).toMatch(/P-2/);
  });
});
