import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { setPlan, setNext, readPlan, renderPlan, renderTrace } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

// G22-H019: "The cursor records a valid Next step -> the trace shows the corresponding action and its result."
// Plan: 6 unit cases (runtime fold + render + fold-cache upgrade) + 1 CLI case (Codex path). Temp roots, cleaned per test.
afterEach(cleanRoots);

const MS = [{ id: 'A', title: 'first' }, { id: 'B', title: 'second' }];
async function planned(ctx) {
  expect((await setPlan({ ...ctx, objective: 'trace objective', milestones: MS })).ok).toBe(true);
}

describe('mission plan Next -> executed action -> result trace (G22-H019)', () => {
  it('links the recorded Next to the action reported as executed and its result', async () => {
    const ctx = await setup();
    await planned(ctx);
    await setNext({ ...ctx, action: 'run tests for A' });
    await setNext({ ...ctx, action: 'start B', verified: 'ran tests for A: 12 passed' });
    const st = readPlan(ctx.projectRoot, ctx.missionId);
    expect(st.trace).toHaveLength(1);
    expect(st.trace[0]).toMatchObject({ next: 'run tests for A', executed: 'ran tests for A: 12 passed', result: 'ok' });
    expect(st.trace[0].nextAt).toBeTypeOf('number');
    expect(st.next.action).toBe('start B'); // the new Next is the cursor for the following step, not part of this entry
  });

  it('records a failed step and keeps steps in order', async () => {
    const ctx = await setup();
    await planned(ctx);
    await setNext({ ...ctx, action: 'build' });
    await setNext({ ...ctx, action: 'fix build', verified: 'build: 2 type errors', result: 'fail' });
    await setNext({ ...ctx, action: 'release', verified: 'fixed types; build green' });
    const st = readPlan(ctx.projectRoot, ctx.missionId);
    expect(st.trace.map((x) => [x.next, x.result])).toEqual([['build', 'fail'], ['fix build', 'ok']]);
    const text = renderTrace(st);
    expect(text).toMatch(/1\. \[fail\] next: build -> executed: build: 2 type errors/);
    expect(text).toMatch(/2\. \[ok\] next: fix build -> executed: fixed types; build green/);
  });

  it('rejects an unknown result value and writes nothing', async () => {
    const ctx = await setup();
    await planned(ctx);
    await setNext({ ...ctx, action: 'build' });
    expect(await setNext({ ...ctx, verified: 'built', result: 'maybe' })).toMatchObject({ ok: false, reason: 'invalid-result' });
    expect(readPlan(ctx.projectRoot, ctx.missionId).trace).toEqual([]);
    // a result without an executed step is rejected, never silently dropped
    expect(await setNext({ ...ctx, action: 'x', result: 'fail' })).toMatchObject({ ok: false, reason: 'invalid-result' });
    expect(readPlan(ctx.projectRoot, ctx.missionId).next.action).toBe('build');
  });

  it('a verified step without a prior Next is traced honestly as having no recorded next', async () => {
    const ctx = await setup();
    await planned(ctx);
    await setNext({ ...ctx, verified: 'ad-hoc hotfix' });
    const st = readPlan(ctx.projectRoot, ctx.missionId);
    expect(st.trace[0]).toMatchObject({ next: '', executed: 'ad-hoc hotfix', result: 'ok' });
    expect(renderPlan(st)).toMatch(/last step: \(no recorded next\) -> executed "ad-hoc hotfix" -> ok/);
  });

  it('a recorded Next is linked to at most one executed step', async () => {
    const ctx = await setup();
    await planned(ctx);
    await setNext({ ...ctx, action: 'A' });
    await setNext({ ...ctx, verified: 'did A' }); // verified-only: Next stays 'A' for resume
    expect(readPlan(ctx.projectRoot, ctx.missionId).next.action).toBe('A');
    await setNext({ ...ctx, action: 'B', verified: 'did X' });
    await setNext({ ...ctx, action: 'C', verified: 'did B' });
    const st = readPlan(ctx.projectRoot, ctx.missionId);
    expect(st.trace.map((x) => [x.next, x.executed])).toEqual([['A', 'did A'], ['', 'did X'], ['B', 'did B']]);
    // several verified-only steps in a row after one Next: only the first links it
    await setNext({ ...ctx, verified: 'did C' });
    await setNext({ ...ctx, verified: 'did Y' });
    await setNext({ ...ctx, verified: 'did Z' });
    expect(readPlan(ctx.projectRoot, ctx.missionId).trace.slice(-3).map((x) => x.next)).toEqual(['C', '', '']);
  });

  it('renderPlan shows the last traced step; the trace is capped at 20 entries', async () => {
    const ctx = await setup();
    await planned(ctx);
    for (let i = 0; i < 23; i += 1) await setNext({ ...ctx, action: `step ${i + 1}`, verified: `done ${i}` });
    const st = readPlan(ctx.projectRoot, ctx.missionId);
    expect(st.trace).toHaveLength(20);
    expect(st.trace[19]).toMatchObject({ next: 'step 22', executed: 'done 22' });
    expect(renderPlan(st)).toMatch(/last step: next "step 22" -> executed "done 22" -> ok/);
  });

  it('a pre-trace fold snapshot is rebuilt so earlier steps are not lost', async () => {
    const ctx = await setup();
    await planned(ctx);
    await setNext({ ...ctx, action: 'deploy' });
    await setNext({ ...ctx, action: 'verify', verified: 'deployed' });
    expect(readPlan(ctx.projectRoot, ctx.missionId).trace).toHaveLength(1); // writes the fold snapshot
    const dir = path.join(ctx.projectRoot, '.ukit');
    const snaps = [];
    const walk = (d) => { for (const n of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, n.name); if (n.isDirectory()) walk(p); else if (/plan.*fold|fold.*plan/i.test(n.name)) snaps.push(p); } };
    walk(dir);
    expect(snaps.length).toBe(1);
    const snap = JSON.parse(fs.readFileSync(snaps[0], 'utf8'));
    delete snap.state.trace; snap.v = 1; // what a 5.2.32 runtime wrote
    fs.writeFileSync(snaps[0], JSON.stringify(snap));
    expect(readPlan(ctx.projectRoot, ctx.missionId).trace).toEqual([expect.objectContaining({ next: 'deploy', executed: 'deployed' })]);
    // a 5.2.32 runtime wrote next.set events with verified but no result: traced as 'unknown', never assumed 'ok'
    const evFiles = [];
    const walk2 = (d) => { for (const n of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, n.name); if (n.isDirectory()) walk2(p); else if (/\.jsonl$/.test(n.name)) evFiles.push(p); } };
    walk2(dir);
    let patched = 0;
    for (const f of evFiles) {
      const out = fs.readFileSync(f, 'utf8').split('\n').map((l) => { if (!l.includes('"next.set"')) return l; try { const e = JSON.parse(l); const data = e.data || e.payload; if (data && data.verified) { delete data.result; patched += 1; return JSON.stringify(e); } } catch { /* keep */ } return l; }).join('\n');
      fs.writeFileSync(f, out);
    }
    expect(patched).toBe(1);
    for (const p of snaps) fs.rmSync(p, { force: true });
    expect(readPlan(ctx.projectRoot, ctx.missionId).trace[0]).toMatchObject({ next: 'deploy', executed: 'deployed', result: 'unknown' });
  });
});

describe('ukit mission plan next/trace (Codex path)', () => {
  it('records Next, then the executed action + result, and prints the trace', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-plan-trace-'));
    const lines = [];
    const run = (...argv) => runMission({ projectRoot: root, argv, log: (l) => lines.push(l) });
    try {
      process.exitCode = 0;
      await run('capture', 'Ship the CSV export in three steps.');
      fs.writeFileSync(path.join(root, 'plan.json'), JSON.stringify({ objective: 'csv export', milestones: MS }));
      await run('plan', 'set', 'plan.json');
      await run('plan', 'next', 'write the exporter');
      await run('plan', 'next', 'add tests', '--verified', 'exporter written', '--result', 'ok');
      lines.length = 0;
      await run('plan', 'trace');
      expect(lines.join('\n')).toMatch(/1\. \[ok\] next: write the exporter -> executed: exporter written/);
      lines.length = 0;
      await run('plan', 'show');
      expect(lines.join('\n')).toMatch(/last step: next "write the exporter" -> executed "exporter written" -> ok/);
      expect(process.exitCode).toBe(0);
      await run('plan', 'next', 'y', '--result', 'fail'); // result without --verified
      expect(process.exitCode).not.toBe(0);
      process.exitCode = 0;
      await run('plan', 'next', 'z', '--verified', 'did z', '--result'); // bare --result
      expect(process.exitCode).not.toBe(0);
      process.exitCode = 0;
      lines.length = 0;
      await run('plan', 'trace');
      expect(lines.join('\n').match(/^\d+\./gm)).toHaveLength(1); // neither rejected call was recorded
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
      process.exitCode = 0;
    }
  });
});
