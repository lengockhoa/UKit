// V5-01/10: explicit master file intake == pasted master; requirement source spans drive redaction refusal.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, feed, loadGraph, persistGraph } from './_wp3-helpers.js';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { getPrompt, listPrompts, readPromptText, recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

beforeEach(() => { process.exitCode = 0; });
afterEach(() => { cleanRoots(); process.exitCode = 0; });

const filler = 'Background notes about the legacy system and its history. '.repeat(700);
const master = `Please add the CSV export button to the report page.\n${filler}\nAlso add pagination to the audit table.`;
const cli = async (c, ...argv) => { const lines = []; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); return lines.join('\n'); };
const writeMaster = (c, text, name = 'master.md') => { fs.writeFileSync(path.join(c.projectRoot, name), text); return name; };

describe('capture --master <file>', () => {
  it('journals a long file as the same side-file artifact a pasted master gets (sha256 verified)', async () => {
    const c = await setup();
    const out = await cli(c, 'capture', '--master', writeMaster(c, master));
    expect(out).toContain('prompt captured');
    const rec = listPrompts(c.projectRoot, c.missionId).find((p) => p.truncated);
    expect(rec).toBeTruthy();
    expect(rec.fullRef).toMatch(/^prompts\/P-\d+\.txt$/);
    const t = readPromptText(c.projectRoot, c.missionId, rec);
    expect(t.complete).toBe(true);
    expect(t.text).toBe(master.trim());
    // identical to what a pasted master of the same text produces
    const pasted = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text: master.trim() });
    expect(pasted.prompt.fullSha256).toBe(rec.fullSha256);
    expect(pasted.prompt.textSha256).toBe(rec.textSha256);
  });
  it('extracts the tail requirement of a file master', async () => {
    const c = await setup();
    await cli(c, 'capture', '--master', writeMaster(c, master));
    const g = await loadGraph(c);
    const texts = Object.values(g.state.reqs).map((r) => r.text);
    expect(texts.some((t) => /pagination/.test(t))).toBe(true);
  });
  it('fails with a usage error for a missing or absent file argument', async () => {
    const c = await setup();
    expect(await cli(c, 'capture', '--master', 'nope.md')).toMatch(/cannot read master file/);
    expect(process.exitCode).toBe(1);
    process.exitCode = 0;
    expect(await cli(c, 'capture', '--master')).toMatch(/--master needs a file/);
    expect(process.exitCode).toBe(1);
  });
  it('an empty master file is rejected', async () => {
    const c = await setup();
    expect(await cli(c, 'capture', '--master', writeMaster(c, '  \n'))).toMatch(/capture needs a prompt/);
    expect(process.exitCode).toBe(1);
  });
  it('a pasted prompt capture still works unchanged', async () => {
    const c = await setup();
    expect(await cli(c, 'capture', 'Add a dark mode toggle.')).toContain('prompt captured');
    expect(listPrompts(c.projectRoot, c.missionId)).toHaveLength(1);
  });
});

describe('requirement source spans', () => {
  it('records {promptId,start,end} offsets that slice back to the requirement text', async () => {
    const c = await setup();
    const { prompt } = await feed(c, 'Add the export button to the report page.\nAdd pagination to the report table.');
    const g = await loadGraph(c);
    const reqs = Object.values(g.state.reqs);
    expect(reqs.length).toBeGreaterThanOrEqual(2);
    for (const r of reqs) {
      expect(r.span).toMatchObject({ promptId: prompt.promptId });
      expect(prompt.text.slice(r.span.start, r.span.end)).toBe(r.text);
    }
  });
  it('spans index the full stored text of a long master (tail requirement)', async () => {
    const c = await setup();
    await cli(c, 'capture', '--master', writeMaster(c, master));
    const g = await loadGraph(c);
    const rec = listPrompts(c.projectRoot, c.missionId).find((p) => p.truncated);
    const full = readPromptText(c.projectRoot, c.missionId, rec).text;
    const tail = Object.values(g.state.reqs).find((r) => /pagination/.test(r.text));
    expect(full.slice(tail.span.start, tail.span.end)).toBe(tail.text);
    expect(tail.span.start).toBeGreaterThan(32 * 1024 - 200);
  });
});

describe('closure redaction refusal by span overlap', () => {
  async function two() {
    const c = await setup();
    const { prompt } = await feed(c, 'Add login support.\nAdd token=abcdef1234567890ZZ handling to the importer.');
    const g = await loadGraph(c);
    for (const r of Object.values(g.state.reqs)) {
      const ac = Object.values(g.state.acs).find((a) => a.reqId === r.id);
      g.recordEvidence(ac.id, { kind: 'test', ref: `vitest#${r.id}` });
    }
    await persistGraph(g, c);
    return { c, prompt, g };
  }
  const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });

  it('refuses only the requirement whose span overlaps a redaction marker', async () => {
    const { c, prompt } = await two();
    expect(prompt.text).toContain('[REDACTED:');
    const r = await check(c);
    const g = await loadGraph(c);
    const clean = Object.values(g.state.reqs).find((q) => /login/.test(q.text));
    expect(r.status).toBe('refused');
    expect(r.refused).toHaveLength(1);
    expect(r.refused[0].id).not.toBe(clean.id);
    expect(r.warnings.map((w) => w.id)).not.toContain(clean.id); // span known -> no span-unknown warning
    expect(r.requirements.satisfied).toBe(1);
  });
  it('the refused requirement span covers exactly its own text, marker included', async () => {
    const { c, g } = await two();
    const red = Object.values(g.state.reqs).find((q) => /REDACTED/.test(q.text));
    expect(red).toBeTruthy();
    expect(red.span.end - red.span.start).toBe(red.text.length);
  });
  it('falls back to span-unknown when the requirement has no span', async () => {
    const c = await setup();
    const r1 = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text: 'Add login. password=hunter2hunter2 must work' });
    const g = await loadGraph(c);
    const rq = g.addRequirement({ promptId: r1.prompt.promptId, text: 'Add login' });
    const t = g.addTask({ reqIds: [rq.id], title: 'impl', paths: ['src/a'] });
    g.recordEvidence(g.addAc({ taskId: t.id, reqId: rq.id }).id, { kind: 'test', ref: 'v#1' });
    await persistGraph(g, c);
    expect(rq.span).toBeUndefined();
    const r = await check(c);
    expect(r.verdict).toBe('closable');
    expect(r.warnings).toEqual([{ id: rq.id, code: 'span-unknown' }]);
    expect(getPrompt(c.projectRoot, c.missionId, r1.prompt.promptId).redactions.length).toBeGreaterThan(0);
  });
});
