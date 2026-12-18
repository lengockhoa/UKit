// @test-size medium
// V5-01: sol packets keep an exact recovery condition for a material failure and retain requirement references;
// requirement extraction states what it could not observe and validates before the downstream effect.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { makeWorld, load, advice, item } from './w62SolHarness.js';

const adv = await load('sol-advisor.mjs');
const journal = await load('mission/journal.mjs');
const hooks = await load('mission/hooks.mjs');
const closure = await load('mission/closure.mjs');
const graphMod = await load('mission/graph.mjs');
const SID = 'sess-w131rec';
let w; let tmp;
beforeEach(() => { w = makeWorld('w131rec'); tmp = w.tmp; });
afterEach(() => { w.cleanup(); });
const say = (text) => journal.recordPrompt({ projectRoot: tmp, sessionKey: SID, sessionId: SID, text, origin: 'user' });
const ask = (over = {}) => adv.runAdvise({ projectRoot: tmp, sessionId: SID, stage: 'implementation', question: `q-${Math.random()}`, ownerStop: () => false, ...over });

describe('sol packet recovery and references', () => {
  // V5-01 #209
  it('after repeated material failures the refusal names the exact instant new calls are admitted and makes no model call', async () => {
    await say('Export rows.');
    process.env.FAKE_MODE = 'quota';
    for (let i = 0; i < 3; i += 1) expect((await ask()).status).toBe('unavailable');
    const before = w.calls().length;
    const r = await ask();
    expect(before).toBe(3);
    expect(w.calls()).toHaveLength(3);
    const last = adv.readAdvisorLedger(tmp, SID, 'session').calls.at(-1);
    expect(r.retryAt).toBe(new Date(Date.parse(last.at) + 10 * 60 * 1000).toISOString());
    expect(r.reason).toContain(r.retryAt);
    expect(r).toMatchObject({ status: 'unavailable', unavailableReason: 'quota' });
  });

  // V5-01 #220
  it('a changed requirement keeps the explicit requirement references: the packet lists the original and the superseding prompt revision', async () => {
    await say('Export every row to CSV.');
    advice([item('Header row missing')]);
    await ask({ question: 'first' });
    await say('Instead export JSON, not CSV.');
    await ask({ question: 'second' });
    const p = w.calls()[1].input;
    expect(p).toContain('Export every row to CSV.');
    expect(p).toContain('Instead export JSON, not CSV.');
    expect(p).toContain('prompt revisions: P-1, P-2');
    expect(p).toMatch(/STEERING REVISIONS \(P-ids after the ORIGINAL, in order: P-2/);
    const f = adv.readAdvisorLedger(tmp, SID, 'session').findings[0];
    expect(f.binding.promptRevs).toEqual(['P-1']);
  });
});

describe('requirement extraction status and validation', () => {
  const cap = (prompt, extra = {}) => hooks.captureStep({ projectRoot: tmp, payload: { prompt, session_id: SID, ukit_harness: 'codex', ...extra } });
  const check = () => closure.closureCheck({ projectRoot: tmp, missionId: journalMission(), sessionKey: SID });
  const journalMission = () => { const d = path.join(tmp, '.ukit', 'storage', 'mission'); return fs.readdirSync(d).find((n) => n.startsWith('M-')); };
  const graph = async () => graphMod.loadGraph({ projectRoot: tmp, missionId: journalMission() });

  // V5-01 #95
  it('a part of the master the adapter cannot read is reported as missing material with its reason, while readable requirements still extract', async () => {
    await cap('Build the importer described in the attached appendix `appendix-z.md`.\nAlso add pagination to the audit table.');
    const g = await graph();
    expect(Object.values(g.state.reqs).map((r) => r.text)).toContain('Also add pagination to the audit table');
    const r = await check();
    expect(r.materials).toEqual([{ ref: 'appendix-z.md', promptId: 'P-1', reason: 'ENOENT' }]);
    expect(r.verdict).toBe('not-closable');
  });

  // V5-01 #96
  it('system-origin text is validated out before extraction: it creates no requirement, while the same text from the user does', async () => {
    await cap('Add a CSV export to src/report.js.');
    await cap('<task-notification>Add a PDF export to src/pdf.js.</task-notification>');
    expect(Object.values((await graph()).state.reqs).map((r) => r.text)).toEqual(['Add a CSV export to src/report.js']);
    await cap('Add a PDF export to src/pdf.js.');
    expect(Object.values((await graph()).state.reqs).map((r) => r.text)).toContain('Add a PDF export to src/pdf.js');
  });
});
