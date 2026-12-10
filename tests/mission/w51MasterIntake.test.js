// V5-01 wave-5: master intake. The whole original (tables, nested lists, notes, appendices) is inventoried; literals,
// versions, paths and exceptions survive; obligation kinds are distinguished; conditions stay with their requirement;
// positions and look-alike titles are handled; identity and normalization never alter the original; the master body is
// not copied into dispatch, restore or diagnostics records.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import { captureStep, dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { classifyKind } from '../../template_project/.claude/ukit/runtime/mission/classify.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { listPrompts, readPromptText, recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { getNormalized, putNormalized } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { missionDir, readActive } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(cleanRoots);
const cap = (c, prompt) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey, ukit_harness: 'codex' } });
const mid = (c) => readActive(c.projectRoot).activeMissionId;
const ctx = (c) => ({ projectRoot: c.projectRoot, missionId: mid(c), sessionKey: c.sessionKey });
const reqsOf = async (c) => Object.values((await loadGraph(ctx(c))).state.reqs);
const hasTask = (g, r) => Object.values(g.state.tasks).some((t) => (t.reqIds || []).includes(r.id));
const check = (c) => closureCheck(ctx(c));
async function verify(c, reqId, ref) {
  const g = await loadGraph(ctx(c));
  const ac = Object.values(g.state.acs).find((a) => a.reqId === reqId);
  const ok = g.recordEvidence(ac.id, { kind: 'test', ref, taskId: ac.taskId });
  await persistGraph(g, ctx(c));
  return ok;
}

const MASTER = [
  '# Reports master plan',
  '',
  '## 1. Scope',
  '- Never touch the legacy billing module.',
  '- Add the CSV export to the reports page.',
  '  - The export must include a header row.',
  '  - Optionally, stream rows for large reports.',
  '',
  '> Note: the export must use UTF-8 with a BOM.',
  '',
  '| Item | Rule |',
  '| --- | --- |',
  '| Node | Require Node >=20.11 <23 for the exporter |',
  '| Path | Keep src/Reports/CSVExport.ts as the only export entry |',
  '',
  '## 2. Rules',
  'If the report has more than 10000 rows, the export must be streamed.',
  'Except for admins, users must not export other teams reports.',
  'Decision: the export delimiter is a comma.',
  '',
  '## Appendix A',
  'Deferred: add a PDF export later.',
  'Example: a report with 3 rows yields 4 lines.',
  'The CSV export must be covered by a unit test.',
].join('\n');

describe('inventory of the whole original', () => {
  // V5-01 #82
  it('inventories obligations from tables, nested lists, notes and appendices while headings and table layout are not obligations', async () => {
    const c = await setup();
    await cap(c, MASTER);
    const texts = (await reqsOf(c)).map((r) => r.text);
    expect(texts).toEqual(expect.arrayContaining([
      'The export must include a header row', // nested list item
      'Note: the export must use UTF-8 with a BOM', // blockquote note
      '| Node | Require Node >=20.11 <23 for the exporter |', // table data row
      '| Path | Keep src/Reports/CSVExport.ts as the only export entry |',
      'The CSV export must be covered by a unit test', // appendix tail
    ]));
    expect(texts.some((t) => /^#|Reports master plan|^Scope$|^Rules$|Appendix A|\| --- \||\| Item \| Rule \|/.test(t))).toBe(false);
    expect(texts).toHaveLength(13);
  });

  // V5-01 #84
  it('keeps literal casing, version constraints, file paths and exceptional cases verbatim in the extracted requirements', async () => {
    const c = await setup();
    await cap(c, MASTER);
    const rs = await reqsOf(c);
    const node = rs.find((r) => r.text.includes('Node'));
    expect(node.text).toContain('>=20.11 <23');
    const p = rs.find((r) => r.text.includes('CSVExport'));
    expect(p.text).toContain('src/Reports/CSVExport.ts');
    const g = await loadGraph(ctx(c));
    expect(g.tasksForReq(p.id)[0].paths).toEqual(['src/Reports/CSVExport.ts']); // case-exact path, not lowercased
    const exc = rs.find((r) => r.text.startsWith('Except for admins'));
    expect(exc.text).toBe('Except for admins, users must not export other teams reports'); // the exception stays attached
  });
});

describe('obligation kinds', () => {
  // V5-01 #85
  it('distinguishes mandatory requirements, accepted decisions, suggestions, examples, exclusions and deferred work', async () => {
    const c = await setup();
    await cap(c, MASTER);
    const g = await loadGraph(ctx(c));
    const by = (re) => Object.values(g.state.reqs).find((r) => re.test(r.text));
    const mandatory = by(/must include a header row/);
    const decision = by(/^Decision:/);
    const suggestion = by(/^Optionally/);
    const example = by(/^Example:/);
    const exclusion = by(/^Never touch/);
    const deferred = by(/^Deferred:/);
    expect([mandatory, decision, suggestion, example, exclusion, deferred].map((r) => r.kind))
      .toEqual(['constraint', 'decision', 'suggestion', 'example', 'prohibition', 'deferred']);
    expect([mandatory, decision, suggestion, example, exclusion].map((r) => hasTask(g, r))).toEqual([true, true, false, false, false]);
    expect(deferred).toMatchObject({ status: 'deferred', reason: 'deferred by the source: Deferred: add a PDF export later' });
    expect(hasTask(g, deferred)).toBe(false);
    const r = await check(c);
    expect(r.deferred).toEqual([{ id: deferred.id, reason: deferred.reason }]);
    const live = r.unverified.map((u) => u.id);
    expect(live).toContain(mandatory.id);
    expect(live).toContain(decision.id);
    expect(live).not.toContain(example.id);
    expect(live).not.toContain(suggestion.id);
  });

  // V5-01 #85 (5.2.37 review): an imperative that merely starts with Defer/Postpone is a real obligation, not deferred work
  it('keeps imperative Defer or Postpone instructions as requirements while explicit deferrals stay deferred', () => {
    const kinds = [
      'Defer loading images until they are visible in the viewport.',
      'Postpone the retry by 5 seconds after a 429 response.',
      'Defer the retry until the lock is released.',
      'Defer deletion until the next worker exits.',
      'Defer X to later stages of processing.',
      'Defer the cleanup until the next cycle of the event loop.',
      'Postpone writes until the next release of the lock.',
      'Defer cleanup until version 2 of the protocol is negotiated.',
      'Defer writes to v2 of the API when a client requests it.',
      'Defer cleanup until objects go out of scope.',
      'Defer writes until the next release; persist them for now.',
      'Postpone: retry requests when the server is ready.',
      'Defer the Windows installer to v2.',
      'Defer telemetry until the next release.',
      'Postpone the export feature for now.',
      'Defer writes until the lock is released, and log each attempt for now.',
      'Defer retries until the server recovers and show an error for now.',
    ].map((t) => classifyKind(t));
    expect(kinds.every((k) => k !== 'deferred')).toBe(true);
    expect(classifyKind('Deferred: add telemetry in v2.')).toBe('deferred');
  });

  // V5-01 #86
  it('keeps an applicability condition linked to the requirement it qualifies, inside one requirement and its source span', async () => {
    const c = await setup();
    await cap(c, MASTER);
    const rs = await reqsOf(c);
    const cond = rs.find((r) => r.text.startsWith('If the report has more than 10000 rows'));
    expect(cond.text).toBe('If the report has more than 10000 rows, the export must be streamed');
    const src = readPromptText(c.projectRoot, mid(c), listPrompts(c.projectRoot, mid(c))[0]).text;
    expect(src.slice(cond.span.start, cond.span.end)).toBe(cond.text);
    expect(rs.some((r) => r.text === 'the export must be streamed')).toBe(false); // the consequence is never split from its trigger
    const g = await loadGraph(ctx(c));
    expect(g.tasksForReq(cond.id)[0].title).toContain('more than 10000 rows');
  });

  // V5-01 #283
  it('an explicit exclusion early, an optional alternative in the middle and a mandatory requirement last are each kept with the right weight', async () => {
    const c = await setup();
    const filler = 'Background on the reporting module and its history. '.repeat(900);
    await cap(c, `Never change the public reports API.\n${filler}\nConsider a streaming writer for the export.\n${filler}\nThe export must write a header row.`);
    const g = await loadGraph(ctx(c));
    const rs = Object.values(g.state.reqs);
    const ex = rs.find((r) => r.text === 'Never change the public reports API');
    const opt = rs.find((r) => r.text === 'Consider a streaming writer for the export');
    const last = rs.find((r) => r.text === 'The export must write a header row');
    expect([ex.kind, opt.kind, last.kind]).toEqual(['prohibition', 'suggestion', 'constraint']);
    expect([hasTask(g, ex), hasTask(g, opt), hasTask(g, last)]).toEqual([false, false, true]);
    expect(ex.span.start).toBeLessThan(opt.span.start);
    expect(opt.span.start).toBeLessThan(last.span.start);
    expect(listPrompts(c.projectRoot, mid(c))[0].truncated).toBe(true); // the mandatory tail sits past the inline cap
  });
});

describe('look-alikes, literals and the tail', () => {
  // V5-01 #285
  it('two similar requirement titles get different source spans and separate proof', async () => {
    const c = await setup();
    await cap(c, '## Reports\nAdd the export button to the reports page.\n## Audit\nAdd the export button to the audit page.');
    const rs = await reqsOf(c);
    const [a, b] = ['reports', 'audit'].map((w) => rs.find((r) => r.text === `Add the export button to the ${w} page`));
    expect(a.span.start).not.toBe(b.span.start);
    const src = listPrompts(c.projectRoot, mid(c))[0].text;
    expect(src.slice(b.span.start, b.span.end)).toBe(b.text);
    expect(await verify(c, a.id, 'reports export ok')).toBe(true);
    const r = await check(c);
    expect(r.unverified.map((u) => u.id)).toEqual([b.id]); // proof of the look-alike never satisfies the other
  });

  // V5-01 #286
  it('a case-sensitive literal and a negative requirement are reconciled with their exact original wording', async () => {
    const c = await setup();
    const text = 'Do not rename `UserID` to `userId` in src/Auth/Session.ts.\nAdd the `X-Request-ID` header to every API call.';
    await cap(c, text);
    const rs = await reqsOf(c);
    const neg = rs.find((r) => r.kind === 'prohibition');
    const lit = rs.find((r) => r.text.includes('X-Request-ID'));
    expect(neg.text).toBe('Do not rename `UserID` to `userId` in src/Auth/Session.ts');
    expect(text.slice(neg.span.start, neg.span.end)).toBe(neg.text);
    expect(text.slice(lit.span.start, lit.span.end)).toBe('Add the `X-Request-ID` header to every API call');
    expect(neg.text).not.toBe(neg.text.toLowerCase());
  });

  // V5-01 #287
  it('withholding proof for the mandatory tail item keeps the final decision open and names it', async () => {
    const c = await setup();
    const filler = `Log excerpt:\n\`\`\`log\n${'export ok rows=3 took=12ms\n'.repeat(1500)}\`\`\``; // inert log block pushes the tail past the inline cap
    await cap(c, `Add the CSV export to the reports page.\n${filler}\nThe export must be covered by a unit test.`);
    const rs = await reqsOf(c);
    const tail = rs.find((r) => r.text === 'The export must be covered by a unit test');
    for (const r of rs) if (r.id !== tail.id && (await loadGraph(ctx(c))).tasksForReq(r.id).length) await verify(c, r.id, `ok ${r.id}`);
    const res = await check(c);
    expect(res.verdict).toBe('not-closable');
    expect(res.items).toEqual([`${tail.id}: no verified AC evidence`]);
    await verify(c, tail.id, 'tail test PASS');
    expect((await check(c)).verdict).toBe('closable');
  });
});

describe('original, identity and bounded records', () => {
  // V5-01 #45
  it('preserves literal whitespace, escape-like syntax and code fences byte for byte, inline and in the side file', async () => {
    const c = await setup();
    const body = 'Keep\tthe tab and  two spaces.\nLiteral \\n and \\t and ${HOME} and %s and \\u00e9 stay as typed.\n```js\nconst re = /\\d+\\s*/g;\n```\n   indented line\n';
    const short = await recordPrompt({ ...ctx(c), missionId: c.missionId, text: body });
    expect(readPromptText(c.projectRoot, c.missionId, short.prompt)).toEqual({ text: body, complete: true });
    const long = body + 'pad '.repeat(10000) + '\n~~~\nraw ~~~ block\n~~~';
    const big = await recordPrompt({ ...ctx(c), missionId: c.missionId, text: long });
    expect(big.prompt.truncated).toBe(true);
    const back = readPromptText(c.projectRoot, c.missionId, big.prompt);
    expect(back.complete).toBe(true);
    expect(Buffer.from(back.text, 'utf8').equals(Buffer.from(long, 'utf8'))).toBe(true);
    // file master: every byte survives, including the surrounding blank lines
    fs.writeFileSync(path.join(c.projectRoot, 'm.md'), `\n${body}\n`);
    const lines = [];
    await runMission({ projectRoot: c.projectRoot, argv: ['capture', '--master', 'm.md'], log: (l) => lines.push(l), sessionKey: c.sessionKey });
    const rec = listPrompts(c.projectRoot, c.missionId).at(-1);
    expect(readPromptText(c.projectRoot, c.missionId, rec).text).toBe(`\n${body}\n`);
  });

  // V5-01 #65
  it('keeps the original independent of its derived English representation and source map', async () => {
    const c = await setup();
    const vi = '## 1. Mục tiêu\nThêm nút xuất CSV vào trang báo cáo `src/report.js`.\n## 2. Ràng buộc\nKhông được đổi API công khai.';
    await cap(c, vi);
    const rec = listPrompts(c.projectRoot, mid(c))[0];
    const dir = missionDir(c.projectRoot, mid(c));
    const journalBefore = fs.readFileSync(path.join(dir, 'journal.jsonl'), 'utf8');
    const reqsBefore = (await reqsOf(c)).map((r) => [r.id, r.text]);
    const en = '## 1. Goal\nAdd a CSV export button to the report page `src/report.js`.\n## 2. Constraints\nDo not change the public API.';
    const res = putNormalized({ projectRoot: c.projectRoot, missionId: mid(c), sha: rec.textSha256, english: en, source: vi, model: 'm' });
    expect(res.ok).toBe(true);
    expect(res.record.mapping.length).toBeGreaterThan(0);
    expect(readPromptText(c.projectRoot, mid(c), rec)).toEqual({ text: vi, complete: true });
    expect(fs.readFileSync(path.join(dir, 'journal.jsonl'), 'utf8')).toBe(journalBefore);
    expect((await reqsOf(c)).map((r) => [r.id, r.text])).toEqual(reqsBefore);
    expect(getNormalized(c.projectRoot, mid(c), rec.textSha256)).toMatchObject({ sourceSha256: rec.textSha256, english: en });
  });

  // V5-01 #246
  it('changing only the terminal requirement yields a new content identity while the earlier requirements stay identical', async () => {
    const c = await setup();
    const head = `Add the CSV export to the reports page.\n${'Notes on the exporter and its users. '.repeat(1000)}\n`;
    const a = await recordPrompt({ ...ctx(c), missionId: c.missionId, text: `${head}The export must be covered by a unit test.` });
    const b = await recordPrompt({ ...ctx(c), missionId: c.missionId, text: `${head}The export must be covered by an e2e test.` });
    expect(a.prompt.text).toBe(b.prompt.text); // inline prefix identical: identity must come from the whole content
    expect(b.prompt.textSha256).not.toBe(a.prompt.textSha256);
    expect(b.prompt.fullSha256).not.toBe(a.prompt.fullSha256);
    expect(readPromptText(c.projectRoot, c.missionId, b.prompt).text.endsWith('an e2e test.')).toBe(true);
    expect(readPromptText(c.projectRoot, c.missionId, a.prompt).text.endsWith('a unit test.')).toBe(true);
  });

  // V5-01 #142
  it('persists the authoritative input and its requirement map before the first dispatch, which binds to it', async () => {
    const c = await setup();
    await cap(c, 'Add the audit log viewer to the admin page.\nThe viewer must paginate 50 rows.');
    const m = mid(c);
    // on disk before any dispatch: journal record + graph with the requirement map
    expect(listPrompts(c.projectRoot, m)).toHaveLength(1);
    const g = await loadGraph({ projectRoot: c.projectRoot, missionId: m });
    expect(Object.values(g.state.reqs).map((r) => [r.id, r.promptId])).toEqual([['R-1', 'P-1'], ['R-2', 'P-1']]);
    expect(goalStatus(c.projectRoot, m, c.sessionKey)?.dispatches || []).toEqual([]);
    await dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'd1', session_id: c.sessionKey, ukit_harness: 'codex', tool_input: { description: 'worker', prompt: 'implement the viewer', task_id: 'T-2' } } });
    expect(goalStatus(c.projectRoot, m, c.sessionKey).dispatches[0]).toMatchObject({ toolUseId: 'd1', taskId: 'T-2', taskRevision: 1 });
  });

  // V5-01 #146
  it('does not copy the full master into dispatch records, goal state or the restore context', async () => {
    const c = await setup();
    const marker = 'ZETA-UNIQUE-BACKGROUND-SENTENCE';
    const master = `Add the audit log viewer to the admin page.\n\`\`\`log\n${`${marker} legacy viewer trace line\n`.repeat(1500)}\`\`\`\nThe viewer must paginate 50 rows.`;
    await cap(c, master);
    const m = mid(c);
    await dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'd1', session_id: c.sessionKey, ukit_harness: 'codex', tool_input: { description: 'worker', prompt: 'implement the viewer per R-1' } } });
    const gs = goalStatus(c.projectRoot, m, c.sessionKey);
    expect(JSON.stringify(gs)).not.toContain(marker);
    const restore = await renderRestore({ projectRoot: c.projectRoot, missionId: m, sessionKey: c.sessionKey });
    expect(restore.text.length).toBeLessThanOrEqual(6000);
    // only the bounded objective excerpt (240 chars) can quote the body: a handful of the 1500 occurrences
    expect(restore.text.split(marker).length - 1).toBeLessThan(10);
    expect(restore.text.split('\n').find((l) => l.includes('objective P-1')).length).toBeLessThan(320);
    const rec = listPrompts(c.projectRoot, m)[0];
    expect(Buffer.byteLength(rec.text)).toBeLessThanOrEqual(32 * 1024); // journal record holds a bounded prefix + side-file pointer
    expect(rec.fullRef).toBe('prompts/P-1.txt');
    expect(master.length).toBeGreaterThan(40000);
  });

  // V5-01 #266
  it('diagnostics expose mission, prompt and requirement identifiers without dumping the master body', async () => {
    const c = await setup();
    const marker = 'OMEGA-UNIQUE-FILLER';
    await cap(c, `Add the audit log viewer to the admin page.\n\`\`\`log\n${`${marker} legacy trace line\n`.repeat(3000)}\`\`\`\nThe viewer must paginate 50 rows.`);
    const out = [];
    for (const sub of ['status', 'restore', 'close-check']) {
      const lines = [];
      await runMission({ projectRoot: c.projectRoot, argv: [sub], log: (l) => lines.push(l), sessionKey: c.sessionKey });
      out.push(lines.join('\n'));
    }
    const all = out.join('\n');
    expect(all).toContain(mid(c));
    expect(all).toMatch(/R-1/);
    expect(all.split(marker).length - 1).toBeLessThan(20); // only bounded excerpts, never the 3000-line body
    expect(all.length).toBeLessThan(20000);
  });
});
