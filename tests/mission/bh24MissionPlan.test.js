import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { appendJsonlSync, ensureMission, missionDir, readJsonl } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { endJob, readPlan, setPlan, startJob } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { classifyConfirmationReply } from '../../template_project/.claude/ukit/runtime/pending-confirmation.mjs';
import { cleanRoots, setup } from './_wp3-helpers.js';

afterEach(() => {
  vi.restoreAllMocks();
  cleanRoots();
});

const planContext = async () => {
  const { projectRoot } = await setup('bh24-plan');
  const { missionId } = await ensureMission(projectRoot, 'bh24-plan', { create: true });
  return { projectRoot, missionId };
};

describe('bh24 mission plan and journal', () => {
  it('refuses two milestones with one id', async () => {
    const ctx = await planContext();
    const r = await setPlan({ ...ctx, objective: 'o', milestones: [{ id: 'M1' }, { id: 'M1' }] });
    expect(r).toEqual({ ok: false, reason: 'duplicate-milestone-id' });
  });

  it('does not reuse a job id that left the folded list', async () => {
    const ctx = await planContext();
    await setPlan({ ...ctx, objective: 'o', milestones: [{ id: 'M1' }] });
    for (let i = 0; i <= 41; i += 1) {
      await startJob({ ...ctx, jobId: `j${i}`, kind: 'test', key: `k${i}` });
      await endJob({ ...ctx, jobId: `j${i}`, outcome: 'success' });
    }
    expect(readPlan(ctx.projectRoot, ctx.missionId).jobs.some((j) => j.jobId === 'j0')).toBe(false);
    expect((await startJob({ ...ctx, jobId: 'j0', kind: 'test', key: 'again' })).reason).toBe('duplicate-job-id');
    // the same without the job-id index, as on a journal written before it existed
    fs.rmSync(path.join(missionDir(ctx.projectRoot, ctx.missionId), 'job-ids.json'));
    expect((await startJob({ ...ctx, jobId: 'j1', kind: 'test', key: 'again' })).reason).toBe('duplicate-job-id');
  });

  it('rotates the journal where hard links are not supported', async () => {
    const { projectRoot } = await setup('bh24-rotate');
    const base = path.join(projectRoot, 'journal', 'events');
    vi.spyOn(fs, 'linkSync').mockImplementation(() => { throw Object.assign(new Error('ENOTSUP'), { code: 'ENOTSUP' }); });
    for (let i = 0; i < 40; i += 1) appendJsonlSync(base, { seq: i, pad: 'x'.repeat(100) }, { maxBytes: 1024 });
    const sizes = fs.readdirSync(path.dirname(base)).map((n) => fs.statSync(path.join(path.dirname(base), n)).size);
    expect(sizes.length).toBeGreaterThan(1);
    expect(Math.max(...sizes)).toBeLessThan(1200);
  });
});

describe('bh24 pending confirmation replies', () => {
  it('reads a polite Vietnamese refusal as a refusal', () => {
    for (const reply of ['Dạ không', 'dạ không ạ', 'Dạ thôi', 'Dạ bỏ qua']) expect(classifyConfirmationReply(reply)).toBe('no');
    expect(classifyConfirmationReply('Dạ có')).toBe('yes');
    expect(classifyConfirmationReply('Dạ')).toBe('yes');
  });

  it('never renames onto a segment name another writer has just taken', async () => {
    const { projectRoot } = await setup('bh24-rotate-race');
    const base = path.join(projectRoot, 'journal', 'events');
    vi.spyOn(fs, 'linkSync').mockImplementation(() => { throw Object.assign(new Error('ENOTSUP'), { code: 'ENOTSUP' }); });
    appendJsonlSync(base, { seq: 1, pad: 'x'.repeat(100) }, { maxBytes: 50 });
    const open = fs.openSync.bind(fs);
    vi.spyOn(fs, 'openSync').mockImplementation((file, flags, ...rest) => {
      if (flags === 'wx' && String(file).endsWith('.0001.jsonl') && !fs.existsSync(file)) fs.writeFileSync(file, '{"seq":0}\n');
      return open(file, flags, ...rest);
    });
    appendJsonlSync(base, { seq: 2 }, { maxBytes: 50 });
    expect(readJsonl(base).map((e) => e.seq)).toEqual([0, 1, 2]);
  });
});
