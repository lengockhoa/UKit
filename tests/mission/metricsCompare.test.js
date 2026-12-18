// `ukit mission metrics --compare <a> <b>`: deterministic diff of two recorded runs (synthetic fixture journals).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runMission } from '../../src/cli/commands/mission.js';
import { compareEfficiency, continuationEfficiency } from '../../template_project/.claude/ukit/runtime/mission/metrics.mjs';
import { appendJsonlSync, ensureMission, missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

let roots;
beforeEach(() => { roots = []; process.exitCode = 0; });
afterEach(() => { for (const r of roots) fs.rmSync(r, { recursive: true, force: true }); process.exitCode = 0; });

// fixture run: prompts at the given ts, a close at closeTs, and dispatch/end pairs with idle gaps
function fixture({ prompts, closeTs, dispatches }) {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-cmp-')); roots.push(projectRoot);
  const mid = ensureMission({ projectRoot, sessionKey: 'codex' }).missionId;
  let seq = 0;
  const ev = (kind, ts, data) => { seq += 1; appendJsonlSync(path.join(missionDir(projectRoot, mid), 'events'), { v: 1, seq, id: `e${seq}`, ts, missionId: mid, sessionKey: 'codex', kind, data }); };
  prompts.forEach((ts, i) => appendJsonlSync(path.join(missionDir(projectRoot, mid), 'journal'), { promptId: `P-${i + 1}`, seq: i + 1, ts, origin: 'user', text: 't' }));
  dispatches.forEach(([start, end, extra], i) => { ev('dispatch', start, { toolUseId: `d${i}`, ...(extra || {}) }); ev('dispatch.end', end, { toolUseId: `d${i}`, status: 'completed' }); });
  if (closeTs) ev('goal.close', closeTs, { goalId: 'G', reason: 'closure-verified' });
  return { projectRoot, mid };
}
const run = async (projectRoot, argv) => { const lines = []; await runMission({ projectRoot, argv, log: (l) => lines.push(l) }); return lines.join('\n'); };

describe('compareEfficiency', () => {
  it('diffs recorded fields as candidate - baseline and leaves unrecorded values null', () => {
    const a = { missionId: 'M-a', turns: 5, completion: { closed: true, turnsToCompletion: 5 }, latency: { samples: 2, medianMs: 400, maxMs: 500, totalMs: 800 }, duplicates: { dispatches: 2, verifications: 1 } };
    const b = { missionId: 'M-b', turns: 3, completion: { closed: true, turnsToCompletion: 3 }, latency: { samples: 0, medianMs: null, maxMs: null, totalMs: 0 }, duplicates: { dispatches: 0, verifications: 1 } };
    const d = compareEfficiency(a, b).delta;
    expect(d).toMatchObject({ turns: -2, turnsToCompletion: -2, medianLatencyMs: null, maxLatencyMs: null, totalLatencyMs: -800, duplicateDispatches: -2, duplicateVerifications: 0 });
    expect(compareEfficiency(a, a).delta.turns).toBe(0);
    expect(compareEfficiency(null, null).delta.turns).toBeNull();
  });
});

describe('ukit mission metrics --compare (CLI)', () => {
  it('compares two recorded runs from saved --json files, deterministically', async () => {
    const base = fixture({ prompts: [1000, 2000, 3000, 4000], closeTs: 4500, dispatches: [[1000, 1500, { taskId: 'T-1', taskRevision: 1 }], [1800, 2000, { taskId: 'T-1', taskRevision: 1 }], [2600, 2700]] });
    const cand = fixture({ prompts: [1000, 2000], closeTs: 2500, dispatches: [[1000, 1500, { taskId: 'T-1', taskRevision: 1 }], [1600, 1700]] });
    const fa = path.join(base.projectRoot, 'base.json'); const fb = path.join(cand.projectRoot, 'cand.json');
    fs.writeFileSync(fa, await run(base.projectRoot, ['metrics', '--json']));
    fs.writeFileSync(fb, await run(cand.projectRoot, ['metrics', '--json']));
    const j1 = JSON.parse(await run(base.projectRoot, ['metrics', '--compare', fa, fb, '--json']));
    const j2 = JSON.parse(await run(base.projectRoot, ['metrics', '--compare', fa, fb, '--json']));
    expect(j2).toEqual(j1);
    const ea = continuationEfficiency({ projectRoot: base.projectRoot, missionId: base.mid });
    const eb = continuationEfficiency({ projectRoot: cand.projectRoot, missionId: cand.mid });
    expect(ea.latency.gaps).toEqual([300, 600]); expect(eb.latency.gaps).toEqual([100]);
    expect(j1.delta).toMatchObject({ turns: -2, turnsToCompletion: -2, latencySamples: -1, totalLatencyMs: -800, maxLatencyMs: -500, duplicateDispatches: -1 });
    const text = await run(base.projectRoot, ['metrics', '--compare', fa, fb]);
    expect(text).toMatch(/turns -2; turns to completion -2/);
  });
  it('compares two mission ids inside one project and rejects bad input', async () => {
    const f = fixture({ prompts: [1000], closeTs: 1500, dispatches: [] });
    const same = JSON.parse(await run(f.projectRoot, ['metrics', '--compare', f.mid, f.mid, '--json']));
    expect(same.delta.turns).toBe(0);
    expect(process.exitCode).toBe(0);
    expect(await run(f.projectRoot, ['metrics', '--compare', f.mid])).toMatch(/--compare <baseline> <candidate>/);
    expect(process.exitCode).toBe(1);
    process.exitCode = 0;
    expect(await run(f.projectRoot, ['metrics', '--compare', f.mid, 'missing.json'])).toMatch(/cannot read both runs/);
    expect(process.exitCode).toBe(1);
  });
});
