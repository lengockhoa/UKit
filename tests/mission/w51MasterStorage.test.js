// V5-01 wave-5: immutable master storage. File-backed input keeps its exact bytes; a host text value is compared by the
// sha256 of the original text; the full master is stored once (side file) and never duplicated into the event or graph
// logs beyond the extracted sentences; a stored reference never reads a foreign mission or a tampered side file;
// conditional outcomes split over paragraphs keep their exact source ranges; the inventory reaches the final appendix.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from './_wp3-helpers.js';
import { captureStep, readMasterFile } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { getPrompt, listPrompts, readPromptText, PROMPT_TEXT_CAP } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const send = (c, prompt) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey, ukit_harness: 'codex' } });
const cli = async (c, ...argv) => { const lines = []; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); return lines.join('\n'); };
const filler = Array.from({ length: 450 }, (_, i) => `Context sentence number ${i} describes the legacy background of the importer only.`).join(' ');
const APPENDIX = 'The release gate must set maxConcurrentSubagents=8.';
const LONG = ['Add a CSV export to the reports page.', filler, 'Appendix', APPENDIX].join('\n');
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));

describe('byte identity and equivalence', () => {
  // V5-01 #63
  it('a file-backed master keeps its exact bytes through CLI capture: CRLF, BOM-free unicode and surrounding whitespace survive', async () => {
    const c = await setup();
    const body = '\n  Add a CSV export to the reports page.\r\nThêm nút xuất “báo cáo”.\r\n\n';
    fs.writeFileSync(path.join(c.projectRoot, 'master.md'), body);
    expect(readMasterFile(c.projectRoot, 'master.md')).toMatchObject({ ok: true, text: body });
    await cli(c, 'capture', '--master', 'master.md');
    const rec = listPrompts(c.projectRoot, c.missionId)[0];
    expect(readPromptText(c.projectRoot, c.missionId, rec)).toEqual({ text: body, complete: true });
    expect(rec.textSha256).toBe(sha(fs.readFileSync(path.join(c.projectRoot, 'master.md'))));
    fs.writeFileSync(path.join(c.projectRoot, 'blank.md'), ' \n\t\n');
    expect(readMasterFile(c.projectRoot, 'blank.md')).toEqual({ ok: false, reason: 'empty' });
  });

  // V5-01 #64
  it('when the host only supplies a text value, equivalence is the sha256 of that original text, independent of redaction and cap', async () => {
    const c = await setup();
    const secret = 'Deploy with token ghp_abcdefghijklmnopqrstuvwxyz0123456789AB to staging.';
    await send(c, secret);
    await send(c, LONG);
    const [p1, p2] = listPrompts(c.projectRoot, c.missionId);
    expect(p1.text).toContain('[REDACTED:');
    expect(p1.text).not.toContain('ghp_');
    expect(p1.textSha256).toBe(sha(secret)); // the stored digest is of the original value, not the redacted copy
    expect(p1.textSha256).not.toBe(sha(p1.text));
    expect(p2.truncated).toBe(true);
    expect(p2.textSha256).toBe(sha(LONG));
    expect(p2.fullSha256).toBe(sha(readPromptText(c.projectRoot, c.missionId, p2).text));
  });
});

describe('scoped persistence', () => {
  // V5-01 #66
  it('the long master body is stored once as a side file; the inline record is capped and the event log never carries it', async () => {
    const c = await setup();
    await send(c, LONG);
    const dir = missionDir(c.projectRoot, c.missionId);
    const tail = filler.slice(-200);
    const holders = walk(dir).filter((f) => fs.readFileSync(f, 'utf8').includes(LONG));
    expect(holders.map((f) => path.relative(dir, f))).toEqual([path.join('prompts', 'P-1.txt')]);
    const ev = walk(dir).filter((f) => /events/.test(path.basename(f)));
    expect(ev.length).toBeGreaterThan(0);
    for (const f of ev) expect(fs.readFileSync(f, 'utf8')).not.toContain(tail.slice(0, 120) + 'Appendix');
    expect(Buffer.byteLength(getPrompt(c.projectRoot, c.missionId, 'P-1').text)).toBeLessThanOrEqual(PROMPT_TEXT_CAP);
    const evText = ev.map((f) => fs.readFileSync(f, 'utf8')).join('');
    expect(evText).toContain('"kind":"prompt"');
    expect(evText).not.toContain(LONG.slice(0, 2000));
  });
});

describe('authorization and identity of a stored reference', () => {
  // V5-01 #67
  it('a stored reference resolves only inside its own mission and a master file only inside the project root', async () => {
    const c = await setup();
    await send(c, 'Add a CSV export to the reports page.');
    const rec = getPrompt(c.projectRoot, c.missionId, 'P-1');
    const other = 'M-foreign00000';
    expect(readPromptText(c.projectRoot, other, rec)).toEqual({ text: null, complete: false });
    expect(readPromptText(c.projectRoot, c.missionId, rec)).toEqual({ text: 'Add a CSV export to the reports page.', complete: true });
    expect(readMasterFile(c.projectRoot, path.relative(c.projectRoot, '/etc/hosts'))).toEqual({ ok: false, reason: 'outside-project-root' });
    const out = await cli(c, 'capture', '--master', '/etc/hosts');
    expect(out).toMatch(/cannot read master file: outside-project-root/);
    expect(listPrompts(c.projectRoot, c.missionId)).toHaveLength(1);
  });

  // V5-01 #76
  it('a fresh-session retrieval is invalidated by a changed side file: the hash check reports it incomplete', async () => {
    const c = await setup();
    await send(c, LONG);
    const rec = getPrompt(c.projectRoot, c.missionId, 'P-1');
    expect(readPromptText(c.projectRoot, c.missionId, 'P-1').complete).toBe(true);
    const file = path.join(missionDir(c.projectRoot, c.missionId), rec.fullRef);
    fs.writeFileSync(file, LONG.replace('maxConcurrentSubagents=8', 'maxConcurrentSubagents=2'));
    const r = readPromptText(c.projectRoot, c.missionId, 'P-1');
    expect(r.complete).toBe(false);
    expect(r.text).toBe(rec.text); // only the capped inline prefix is offered, never the altered bytes
    expect(r.text).not.toContain('maxConcurrentSubagents=2');
  });

  // V5-01 #77
  it('a mismatched source identity is reconciled before use: closure refuses requirements whose source is no longer complete', async () => {
    const c = await setup();
    // Over the inline cap (so the source lives in a side file) with few sentences: closure work stays small under load.
    const words = Array.from({ length: 480 }, (_, i) => `legacyword${i}`).join(' ');
    const FEW = ['Add a CSV export to the reports page.', ...Array.from({ length: 6 }, (_, i) => `Background note ${i} lists ${words} for context.`), APPENDIX].join('\n');
    expect(Buffer.byteLength(FEW)).toBeGreaterThan(PROMPT_TEXT_CAP);
    await send(c, FEW);
    const { mutateGraph } = await import('../../template_project/.claude/ukit/runtime/mission/graph.mjs');
    await mutateGraph(c, (g) => { for (const a of Object.keys(g.state.acs)) g.recordEvidence(a, { kind: 'test', ref: `ok ${a}` }); return true; });
    expect((await closureCheck(c)).verdict).toBe('closable');
    const rec = getPrompt(c.projectRoot, c.missionId, 'P-1');
    fs.appendFileSync(path.join(missionDir(c.projectRoot, c.missionId), rec.fullRef), 'tampered');
    const r = await closureCheck(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.refused.length).toBe(r.requirements.total);
    expect(r.refused[0]).toEqual({ id: 'R-1', promptId: 'P-1', reason: 'source-prompt-incomplete' });
  });
});

describe('source ranges and inventory', () => {
  // V5-01 #83
  it('a conditional outcome split over two paragraphs keeps the exact source range of each part', async () => {
    const c = await setup();
    const text = 'Add a CSV export to the reports page.\n\nIf the export has more than 100 rows,\n\nthen the export must be paginated.';
    await send(c, text);
    const g = await loadGraph(c);
    const reqs = Object.values(g.state.reqs);
    const trig = reqs.find((r) => r.text.startsWith('If the export'));
    const cons = reqs.find((r) => r.text.startsWith('then the export'));
    expect(text.slice(trig.span.start, trig.span.end)).toBe(trig.text);
    expect(text.slice(cons.span.start, cons.span.end)).toBe(cons.text);
    expect(trig.span.end).toBeLessThan(cons.span.start);
    expect(cons.kind).toBe('constraint');
  });

  // V5-01 #92
  it('an independent inventory of source spans covers the final appendix and every span slices back to its requirement', async () => {
    const c = await setup();
    await send(c, LONG);
    const g = await loadGraph(c);
    const src = readPromptText(c.projectRoot, c.missionId, 'P-1').text;
    const reqs = Object.values(g.state.reqs);
    for (const r of reqs) expect(src.slice(r.span.start, r.span.end)).toBe(r.text);
    const last = reqs.at(-1);
    expect(last.text).toBe(APPENDIX.replace(/\.$/, ''));
    expect(last.span.end).toBe(src.length - 1);
    const starts = reqs.map((r) => r.span.start);
    expect(starts).toEqual([...starts].sort((a, b) => a - b));
  });

  // V5-01 #98
  it('each requirement keeps explicit references to its source prompt, task and acceptance condition', async () => {
    const c = await setup();
    await send(c, 'Add a CSV export to the reports page.\nAdd an audit log viewer to the admin page.');
    const g = await loadGraph(c);
    for (const r of Object.values(g.state.reqs)) {
      const tasks = g.tasksForReq(r.id);
      expect(tasks).toHaveLength(1);
      const acs = tasks[0].acIds.map((a) => g.state.acs[a]);
      expect(acs.map((a) => [a.reqId, a.taskId])).toEqual([[r.id, tasks[0].id]]);
      expect(r.promptId).toBe('P-1');
    }
  });
});
