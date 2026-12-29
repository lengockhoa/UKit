// V5-01 wave 8: English representation boundary (normalization reuse, counts, reservation, CLI diagnostics) and the
// immutable journal intake (exact originals, side files, provenance, partial intake). Temp dirs only, no network.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from './_wp3-helpers.js';
import { captureStep, readMasterFile } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { recordPrompt, listPrompts, readPromptText, getPrompt, PROMPT_TEXT_CAP } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import {
  bindDelivery, buildMapping, checkOwnerReport, getNormalized, languageInstruction, languageState, putNormalized,
  renderLanguageLine, requestNormalized, reserveNormalized, resolveLanguagePolicy,
} from '../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { claimPromptId, missionDir, readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });

const VI = [
  '001. Phải thêm nút xuất báo cáo CSV vào trang báo cáo và giữ nguyên `src/reports/export.js`.',
  '002. Không được đổi tên các cột hiện có trong bảng báo cáo của khách hàng khi xuất dữ liệu.',
  '003. Nếu tệp quá lớn thì chia nhỏ theo từng tháng trước khi xuất, trừ khi chủ dự án yêu cầu khác.',
  '004. Báo cáo kết quả cuối cùng bằng tiếng Việt với các mục rõ ràng cho chủ dự án.',
].join('\n');
const EN = [
  '001. Must add a CSV export button to the reports page and keep `src/reports/export.js`.',
  '002. Do not rename the existing columns in the customer report table when exporting data.',
  '003. If the file is too large then split it per month before export, unless the owner asks otherwise.',
  '004. Report the final result in Vietnamese with clear sections for the owner.',
].join('\n');
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const rec = async (c, text, extra = {}) => (await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text, ...extra })).prompt;
const state = (c) => languageState({ projectRoot: c.projectRoot, missionId: c.missionId, prompts: listPrompts(c.projectRoot, c.missionId) });
const counter = (value = EN, delay = 0) => { const f = async () => { f.calls += 1; if (delay) await new Promise((r) => setTimeout(r, delay)); return value; }; f.calls = 0; return f; };
const cli = async (c, ...argv) => {
  const lines = []; process.exitCode = 0;
  await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey });
  const code = process.exitCode; process.exitCode = 0;
  return { out: lines.join('\n'), code };
};
const longText = (tail) => `${Array.from({ length: 900 }, (_, i) => `Line ${i} of the legacy importer notes kept for context.`).join('\n')}\n${tail}`;

describe('V5-01 English representation boundary and reuse', () => {
  // V5-01 #121
  it('a long vietnamese master starts on the required path and moves to normalized with one recorded call after storing', async () => {
    const c = await setup(); const p = await rec(c, VI);
    expect(state(c).prompts).toEqual([{ promptId: p.promptId, lang: 'vi', sha: p.textSha256, path: 'required', calls: 0 }]);
    expect(putNormalized({ ...c, sha: p.textSha256, english: EN, source: VI }).ok).toBe(true);
    const s = state(c);
    expect(s.calls).toBe(1);
    expect(s.prompts[0]).toMatchObject({ path: 'normalized', calls: 1, ref: path.join('normalized', `${p.textSha256}.json`) });
  });

  // V5-01 #128
  it('the deterministic mapping keeps each numbered requirement label and its source lines when the english view is stored', async () => {
    const c = await setup(); const p = await rec(c, VI);
    const r = putNormalized({ ...c, sha: p.textSha256, english: EN, source: VI });
    expect(r.record.mapping.map((m) => [m.label, m.src, m.en])).toEqual([['001', [1, 1], [1, 1]], ['002', [2, 2], [2, 2]], ['003', [3, 3], [3, 3]], ['004', [4, 4], [4, 4]]]);
    expect(r.record.coverage).toMatchObject({ sourceBlocks: 4, mapped: 4, unmapped: 0, missingLiterals: 0 });
  });

  // V5-01 #130
  it('a stored english view carries its source digest, mission, producing model and mapping method as separate provenance', async () => {
    const c = await setup(); const p = await rec(c, VI);
    const r = putNormalized({ ...c, sha: p.textSha256, english: EN, source: VI, model: 'model-x' });
    expect(r.record).toMatchObject({ sourceSha256: p.textSha256, missionId: c.missionId, model: 'model-x', mappingMethod: 'deterministic-blocks-v1', calls: 1 });
    expect(getNormalized(c.projectRoot, c.missionId, p.textSha256).model).toBe('model-x');
  });

  // V5-01 #131
  it('storing refuses a malformed digest and an empty english view before any file is written', async () => {
    const c = await setup();
    expect(putNormalized({ ...c, sha: 'abc', english: EN })).toEqual({ ok: false, reason: 'bad-sha' });
    expect(putNormalized({ ...c, sha: sha(VI), english: '   ' })).toEqual({ ok: false, reason: 'empty' });
    expect(reserveNormalized({ ...c, sha: 'nope' })).toEqual({ status: 'refused', reason: 'bad-sha' });
    expect(fs.existsSync(path.join(missionDir(c.projectRoot, c.missionId), 'normalized'))).toBe(false);
  });

  // V5-01 #134
  it('the normalized record lives under its own mission and another mission reading the same digest gets nothing', async () => {
    const a = await setup('sa'); const p = await rec(a, VI);
    putNormalized({ ...a, sha: p.textSha256, english: EN });
    const file = path.join(missionDir(a.projectRoot, a.missionId), 'normalized', `${p.textSha256}.json`);
    expect(fs.existsSync(file)).toBe(true);
    expect(getNormalized(a.projectRoot, 'M-other', p.textSha256)).toBeNull();
    fs.mkdirSync(path.join(missionDir(a.projectRoot, 'M-other'), 'normalized'), { recursive: true });
    fs.copyFileSync(file, path.join(missionDir(a.projectRoot, 'M-other'), 'normalized', `${p.textSha256}.json`));
    expect(getNormalized(a.projectRoot, 'M-other', p.textSha256)).toBeNull();
  });

  // V5-01 #135
  it('a second store for the same digest is refused and hands back the first english view unchanged', async () => {
    const c = await setup(); const p = await rec(c, VI);
    putNormalized({ ...c, sha: p.textSha256, english: EN });
    const again = putNormalized({ ...c, sha: p.textSha256, english: 'A different translation.' });
    expect(again.ok).toBe(false);
    expect(again.reason).toBe('budget-exhausted');
    expect(again.existing.english).toBe(EN);
    expect(getNormalized(c.projectRoot, c.missionId, p.textSha256).english).toBe(EN);
  });

  // V5-01 #136
  it('two concurrent requests for one digest elect a single producer and both receive the same accepted record', async () => {
    const c = await setup(); const p = await rec(c, VI);
    const produce = counter(EN, 60);
    const [x, y] = await Promise.all([
      requestNormalized({ ...c, sha: p.textSha256, produce, source: VI, owner: 'w1', waitMs: 3000, pollMs: 10 }),
      requestNormalized({ ...c, sha: p.textSha256, produce, source: VI, owner: 'w2', waitMs: 3000, pollMs: 10 }),
    ]);
    expect(produce.calls).toBe(1);
    expect([x.status, y.status]).toEqual(['accepted', 'accepted']);
    expect(x.record.english).toBe(EN);
    expect(y.record.english).toBe(EN);
    expect([x.produced, y.produced].filter(Boolean)).toHaveLength(1);
  });

  // V5-01 #139
  it('the restore line names the exact reserve command while a prompt is outstanding and the stored ref once it is done', async () => {
    const c = await setup(); const p = await rec(c, VI);
    expect(renderLanguageLine(state(c))).toContain(`optional English note not stored for ${p.promptId}; read the original`);
    putNormalized({ ...c, sha: p.textSha256, english: EN });
    const line = renderLanguageLine(state(c));
    expect(line).toContain(`${p.promptId} vi normalized (1 call, ${path.join('normalized', `${p.textSha256}.json`)})`);
    expect(line).not.toContain('--reserve');
  });

  // V5-01 #338
  it('a reserved but unstored normalization stays pending and outstanding rather than counted as normalized', async () => {
    const c = await setup(); const p = await rec(c, VI);
    expect(reserveNormalized({ ...c, sha: p.textSha256, owner: 'w1' })).toEqual({ status: 'reserved' });
    const s = state(c);
    expect(s.prompts[0].path).toBe('pending');
    expect(s.pending).toEqual([p.promptId]);
    expect(s.calls).toBe(0);
  });

  // V5-01 #334
  it('a failed producer releases its reservation so the next requester can reserve, and a live one reports pending with its owner', async () => {
    const c = await setup(); const p = await rec(c, VI);
    await expect(requestNormalized({ ...c, sha: p.textSha256, produce: async () => { throw new Error('provider down'); }, owner: 'w1' })).rejects.toThrow('provider down');
    expect(reserveNormalized({ ...c, sha: p.textSha256, owner: 'w2' })).toEqual({ status: 'reserved' });
    const r = await requestNormalized({ ...c, sha: p.textSha256, produce: counter(), owner: 'w3', waitMs: 0 });
    expect(r).toMatchObject({ status: 'pending', owner: 'w2' });
    expect(Number.isFinite(r.ts)).toBe(true);
  });

  // V5-01 #321
  it('paired vietnamese and english inputs keep their exact originals and count one call for vietnamese and zero for english', async () => {
    const c = await setup();
    const vi = await rec(c, VI); const en = await rec(c, EN);
    putNormalized({ ...c, sha: vi.textSha256, english: EN });
    expect(readPromptText(c.projectRoot, c.missionId, vi.promptId)).toEqual({ text: VI, complete: true });
    expect(readPromptText(c.projectRoot, c.missionId, en.promptId)).toEqual({ text: EN, complete: true });
    const s = state(c);
    expect(s.prompts.map((r) => [r.lang, r.path, r.calls])).toEqual([['vi', 'normalized', 1], ['en', 'direct', 0]]);
    expect(s.calls).toBe(1);
  });

  // V5-01 #331
  it('a replayed vietnamese prompt with the same digest reuses one record and the total stays one call', async () => {
    const c = await setup();
    const a = await rec(c, VI); const b = await rec(c, VI);
    expect(a.textSha256).toBe(b.textSha256);
    putNormalized({ ...c, sha: a.textSha256, english: EN });
    const s = state(c);
    expect(s.prompts.map((r) => [r.promptId, r.calls, r.ref])).toEqual([[a.promptId, 1, path.join('normalized', `${a.textSha256}.json`)], [b.promptId, 0, path.join('normalized', `${a.textSha256}.json`)]]);
    expect(s.calls).toBe(1);
  });

  // V5-01 #332
  it('system prompts are excluded from the language selection and a short vietnamese task takes the short path', async () => {
    const c = await setup();
    await rec(c, '<system-reminder> Phải làm lại toàn bộ không được bỏ sót </system-reminder>', { origin: 'system' });
    const short = await rec(c, 'Sửa lỗi nút xuất báo cáo không chạy được nhé');
    const s = state(c);
    expect(s.prompts).toHaveLength(1);
    expect(s.prompts[0]).toMatchObject({ promptId: short.promptId, lang: 'vi', path: 'short' });
    expect(s.pending).toEqual([]);
  });

  // V5-01 #337
  it('a changed vietnamese source gets its own digest and is required again instead of reusing the earlier english view', async () => {
    const c = await setup();
    const a = await rec(c, VI);
    putNormalized({ ...c, sha: a.textSha256, english: EN });
    const b = await rec(c, VI.replace('CSV', 'Excel'));
    expect(b.textSha256).not.toBe(a.textSha256);
    expect(getNormalized(c.projectRoot, c.missionId, b.textSha256)).toBeNull();
    expect(state(c).prompts.map((r) => r.path)).toEqual(['normalized', 'required']);
  });

  // V5-01 #16
  it('the default operating language is english and a vietnamese prompt is told to work from its english representation', () => {
    expect(resolveLanguagePolicy({})).toEqual({ operating: 'en', delivery: 'vi' });
    expect(languageInstruction({ lang: 'vi', cached: false, promptId: 'P-1', delivery: 'en' })).toBe('Owner prompt P-1 is Vietnamese: read the original directly — it is the source of truth for every requirement, term and name (do not translate or rewrite the ask first); think, plan, code and brief workers in English; code comments and test names are English too, unless the owner asks for another language or the file already uses one; complete it this turn.');
    expect(languageInstruction({ lang: 'vi', cached: true, promptId: 'P-2', delivery: 'en' })).toContain('use it only next to the original, never instead of it');
  });

  // V5-01 #340
  it('the delivery binding is fixed at the first bind of a mission and a later config change does not alter it', async () => {
    const c = await setup();
    expect(bindDelivery({ ...c, config: { language: { delivery: 'en' } } })).toMatchObject({ operating: 'en', delivery: 'en' });
    expect(bindDelivery({ ...c, config: { language: { delivery: 'vi' } } })).toMatchObject({ delivery: 'en' });
    expect(languageState({ ...c, prompts: [], config: { language: { delivery: 'vi' } } }).binding).toEqual({ operating: 'en', delivery: 'en', bound: true });
  });

  // V5-01 #100
  it('each mapped block records a character span that slices exactly its own text out of the original source', () => {
    const src = '## V5-01\n001. Phải sửa `src/a.js`.\n\n002. Có thể thêm log.';
    const m = buildMapping(src, '## V5-01\n001. Fix `src/a.js`.\n\n002. Add a log.').mapping;
    expect(m.map((b) => src.slice(b.srcSpan.start, b.srcSpan.end))).toEqual(['## V5-01', '001. Phải sửa `src/a.js`.', '002. Có thể thêm log.']);
  });
});

describe('V5-01 normalization through the CLI entry point', () => {
  // V5-01 #140
  it('the mission CLI reserves, stores and then refuses a second english view for the same captured prompt', async () => {
    const c = await setup();
    await cli(c, 'capture', VI);
    const pid = listPrompts(c.projectRoot, c.missionId).at(-1).promptId;
    expect((await cli(c, 'normalize', '--prompt', pid, '--reserve')).out).toBe(`[UKit] mission: reserved normalization of ${pid}; translate it, then run \`ukit mission normalize --prompt ${pid} --file <english.md>\` (if the translation fails: \`ukit mission normalize --prompt ${pid} --release\`).`);
    fs.writeFileSync(path.join(c.projectRoot, 'en.md'), EN);
    expect((await cli(c, 'normalize', '--prompt', pid, '--file', 'en.md')).out).toContain(`English representation stored for ${pid}.`);
    const second = await cli(c, 'normalize', '--prompt', pid, '--file', 'en.md');
    expect(second.code).toBe(1);
    expect(second.out).toBe(`[UKit] mission: normalization for ${pid} already stored (budget 1); reuse it.`);
    expect((await cli(c, 'normalize', '--prompt', pid, '--reserve')).out).toContain('already stored; reuse it (no new translation)');
  });

  // V5-01 #339
  it('storing an english view that drops a literal and a mandatory marker prints the exact block diagnostic', async () => {
    const c = await setup();
    await cli(c, 'capture', '001. Phải sửa `src/a.js` cho V5-01.\n\n002. Có thể thêm log.');
    const pid = listPrompts(c.projectRoot, c.missionId).at(-1).promptId;
    fs.writeFileSync(path.join(c.projectRoot, 'en.md'), '001. Fix it for V5-01.\n\n002. Add a log.');
    const { out } = await cli(c, 'normalize', '--prompt', pid, '--file', 'en.md');
    expect(out).toContain('mapping 2/2 source block(s) mapped, 1 literal(s) missing, 2 force marker(s) lost.');
    expect(out).toContain('source lines 1-1 (001): missing `src/a.js`; force lost: mandatory');
    expect(out).toContain('source lines 3-3 (002): force lost: optional');
  });

  // V5-01 #311
  it('a master file outside the project is refused by capture with the exact reason and nothing is journaled', async () => {
    const c = await setup();
    const outside = path.join(path.dirname(c.projectRoot), `${path.basename(c.projectRoot)}-out.md`);
    fs.writeFileSync(outside, VI);
    try {
      const r = await cli(c, 'capture', '--master', outside);
      expect(r.code).toBe(1);
      expect(r.out).toBe('[UKit] mission: cannot read master file: outside-project-root');
      expect(listPrompts(c.projectRoot, c.missionId)).toEqual([]);
    } finally { fs.rmSync(outside, { force: true }); }
  });

  // V5-01 #271
  it('a master captured from a file through the CLI is journaled with the digest of the exact file bytes', async () => {
    const c = await setup();
    const body = `﻿${longText('900. Add an audit log viewer to the admin page.')}\r\n`;
    fs.writeFileSync(path.join(c.projectRoot, 'master.md'), body);
    expect((await cli(c, 'capture', '--master', 'master.md')).out).toContain('prompt captured');
    const p = listPrompts(c.projectRoot, c.missionId).at(-1);
    expect(p.textSha256).toBe(sha(body));
    expect(readPromptText(c.projectRoot, c.missionId, p)).toEqual({ text: body, complete: true });
  });
});

describe('V5-01 report language and Vietnamese summary', () => {
  // V5-01 #486
  it('an english final report fails the vietnamese delivery check while a vietnamese one with the three sections passes', () => {
    expect(checkOwnerReport({ reply: 'Done: added the export button. Verified: tests pass. Next: nothing.' }).findings.map((f) => f.code)).toEqual(['wrong-language', 'missing-section']);
    expect(checkOwnerReport({ reply: 'Đã làm: thêm nút xuất báo cáo CSV.\nĐã kiểm chứng: chạy kiểm thử của trang báo cáo và đều đạt.\nCần làm thêm: không có.' })).toEqual({ ok: true, findings: [] });
  });

  // V5-01 #491
  it('a vietnamese report that rewrites a required command literal is flagged with that exact literal', () => {
    const r = checkOwnerReport({ reply: 'Đã làm: lưu bản tiếng Anh một lần.\nĐã kiểm chứng: chạy ukit mission normalize cho P-1.\nCần làm thêm: không có.', requiredLiterals: ['ukit mission normalize --prompt P-1'] });
    expect(r.findings).toEqual([{ code: 'literal-altered', detail: 'ukit mission normalize --prompt P-1' }]);
  });
});

describe('V5-01 immutable journal intake', () => {
  // V5-01 #91
  it('recording a prompt returns the record, appends a journal line and a prompt event keyed by the prompt id', async () => {
    const c = await setup();
    const r = await recordPrompt({ ...c, sessionKey: c.sessionKey, text: 'Add a CSV export to the reports page.', engine: 'codex' });
    expect(r).toMatchObject({ ok: true, missionId: c.missionId, eventOk: true });
    expect(r.prompt).toMatchObject({ promptId: 'P-1', seq: 1, origin: 'user', engine: 'codex', truncated: false, lang: 'en' });
    const lines = fs.readFileSync(path.join(missionDir(c.projectRoot, c.missionId), 'journal.jsonl'), 'utf8').trim().split('\n');
    expect(JSON.parse(lines[0])).toEqual(r.prompt);
    const ev = readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'prompt');
    expect(ev.map((e) => [e.ref.promptId, e.data.textSha256])).toEqual([['P-1', r.prompt.textSha256]]);
  });

  // V5-01 #88
  it('intake keeps its input and failure semantics: non string text records empty, no mission refuses, blank capture records nothing', async () => {
    const c = await setup();
    const r = await recordPrompt({ ...c, text: 42 });
    expect(r.ok).toBe(true);
    expect(r.prompt.text).toBe('');
    const file = path.join(c.projectRoot, 'plain-file'); fs.writeFileSync(file, 'x');
    expect(await recordPrompt({ projectRoot: file, text: 'hi' })).toEqual({ ok: false, reason: 'no-mission' });
    expect(await captureStep({ projectRoot: c.projectRoot, payload: { prompt: '   \n ', session_id: c.sessionKey } })).toBe('');
    expect(listPrompts(c.projectRoot, c.missionId)).toHaveLength(1);
  });

  // V5-01 #288
  it('a capture with no prompt text through the CLI fails with the exact usage reason', async () => {
    const c = await setup();
    const r = await cli(c, 'capture');
    expect(r.code).toBe(1);
    expect(r.out).toBe('[UKit] mission: capture needs a prompt: ukit mission capture "<prompt>" | --master <file>');
  });

  // V5-01 #119
  it('the master file reader refuses an escaping path, a directory and an empty file with distinct reasons', async () => {
    const c = await setup();
    fs.mkdirSync(path.join(c.projectRoot, 'docs'));
    fs.writeFileSync(path.join(c.projectRoot, 'empty.md'), ' \n');
    expect(readMasterFile(c.projectRoot, '../x.md').reason).toMatch(/^(outside-project-root|ENOENT)$/);
    expect(readMasterFile(c.projectRoot, 'docs')).toEqual({ ok: false, reason: 'not-a-file' });
    expect(readMasterFile(c.projectRoot, 'empty.md')).toEqual({ ok: false, reason: 'empty' });
    expect(readMasterFile(c.projectRoot, 'missing.md')).toEqual({ ok: false, reason: 'ENOENT' });
  });

  // V5-01 #292
  it('a system prompt is journaled as evidence but never classified into requirements', async () => {
    const c = await setup();
    await captureStep({ projectRoot: c.projectRoot, payload: { prompt: '<task-notification> Add an audit log viewer to the admin page. </task-notification>', session_id: c.sessionKey } });
    const p = listPrompts(c.projectRoot, c.missionId);
    expect(p.map((x) => x.origin)).toEqual(['system']);
    expect(Object.keys((await loadGraph(c)).state.reqs)).toEqual([]);
  });

  // V5-01 #69
  it('the record keeps the engine and origin apart and stores only a hash of the host session id', async () => {
    const c = await setup();
    const p = await rec(c, 'Add a CSV export.', { engine: 'omp', sessionId: 'host-session-123' });
    expect(p.engine).toBe('omp');
    expect(p.origin).toBe('user');
    expect(p.sessionIdHash).toBe(sha('host-session-123'));
    expect(JSON.stringify(p)).not.toContain('host-session-123');
  });

  // V5-01 #72
  it('captures from claude, codex and omp hosts are journaled with their own engine name', async () => {
    const c = await setup();
    for (const h of [undefined, 'codex', 'omp']) await captureStep({ projectRoot: c.projectRoot, payload: { prompt: `Add feature ${h || 'claude'} to the admin page.`, session_id: c.sessionKey, ...(h ? { ukit_harness: h } : {}) } });
    expect(listPrompts(c.projectRoot, c.missionId).map((p) => p.engine)).toEqual(['claude', 'codex', 'omp']);
  });

  // V5-01 #73
  it('the journal line of an admitted prompt is never rewritten when later prompts and graph updates follow', async () => {
    const c = await setup();
    await captureStep({ projectRoot: c.projectRoot, payload: { prompt: 'Add a CSV export to the reports page.', session_id: c.sessionKey } });
    const file = path.join(missionDir(c.projectRoot, c.missionId), 'journal.jsonl');
    const first = fs.readFileSync(file, 'utf8');
    await captureStep({ projectRoot: c.projectRoot, payload: { prompt: 'Update the CSV export to use semicolons.', session_id: c.sessionKey } });
    const after = fs.readFileSync(file, 'utf8');
    expect(after.startsWith(first)).toBe(true);
    expect(after.trim().split('\n')).toHaveLength(2);
  });

  // V5-01 #74
  it('lookup by id, ordered listing and origin filtering all return the same stored record', async () => {
    const c = await setup();
    const a = await rec(c, 'Add a CSV export.');
    await rec(c, '<system-reminder> note </system-reminder>', { origin: 'system' });
    const b = await rec(c, 'Add an audit log.');
    expect(getPrompt(c.projectRoot, c.missionId, a.promptId)).toEqual(a);
    expect(listPrompts(c.projectRoot, c.missionId).map((p) => p.promptId)).toEqual(['P-1', 'P-2', 'P-3']);
    expect(listPrompts(c.projectRoot, c.missionId, { origin: 'user' })).toEqual([a, b]);
    expect(listPrompts(c.projectRoot, c.missionId, { from: 'P-2', to: 'P-3' }).map((p) => p.promptId)).toEqual(['P-2', 'P-3']);
  });

  // V5-01 #269
  it('a torn journal tail is cut before the next append so only fully written records count as admitted', async () => {
    const c = await setup();
    await rec(c, 'Add a CSV export.');
    const file = path.join(missionDir(c.projectRoot, c.missionId), 'journal.jsonl');
    fs.appendFileSync(file, '{"promptId":"P-9","text":"half wri');
    await rec(c, 'Add an audit log.');
    const ids = listPrompts(c.projectRoot, c.missionId).map((p) => p.promptId);
    expect(ids).toEqual(['P-1', 'P-2']);
    // "Cut" means cut off from the next record: the torn piece stays alone on its line. Removing it without the lock could cut a record another session is writing.
    const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[1]).toBe('{"promptId":"P-9","text":"half wri');
    expect([lines[0], lines[2]].map((l) => JSON.parse(l).promptId)).toEqual(['P-1', 'P-2']);
  });

  // V5-01 #277
  it('the record digest is of the original text before redaction and the side file digest is of the stored redacted bytes', async () => {
    const c = await setup();
    const original = longText('Use token sk-ant-abcdefghijklmnopqrstuvwxyz0123 for the staging call.');
    const p = await rec(c, original);
    expect(p.textSha256).toBe(sha(original));
    expect(p.truncated).toBe(true);
    const side = fs.readFileSync(path.join(missionDir(c.projectRoot, c.missionId), p.fullRef));
    expect(p.fullSha256).toBe(sha(side));
    expect(side.toString('utf8')).toContain('[REDACTED:OpenAI/Anthropic-style API key]');
    expect(side.toString('utf8')).not.toContain('sk-ant-abcdefghijklmnopqrstuvwxyz0123');
    expect(p.redactions).toEqual([{ label: 'OpenAI/Anthropic-style API key', count: 1 }]);
  });

  // V5-01 #272
  it('an orphan side file left by a crash before the journal append is adopted by the retry under the same prompt id', async () => {
    const c = await setup();
    const text = longText('900. Add an audit log viewer to the admin page.');
    const pid = claimPromptId(c.projectRoot, c.missionId);
    const dir = path.join(missionDir(c.projectRoot, c.missionId), 'prompts');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${pid}.txt`), text);
    const p = await rec(c, text);
    expect(p.promptId).toBe(pid);
    expect(listPrompts(c.projectRoot, c.missionId).map((x) => x.promptId)).toEqual([pid]);
    expect(fs.readdirSync(dir)).toEqual([`${pid}.txt`]);
  });

  // V5-01 #309
  it('a truncated record looked up by id whose side file is gone reads back the capped prefix and is marked incomplete', async () => {
    const c = await setup();
    const text = longText('900. Add an audit log viewer to the admin page.');
    const p = await rec(c, text);
    fs.rmSync(path.join(missionDir(c.projectRoot, c.missionId), p.fullRef));
    const r = readPromptText(c.projectRoot, c.missionId, p.promptId);
    expect(r.complete).toBe(false);
    expect(r.text).toBe(p.text);
    expect(Buffer.byteLength(r.text)).toBeLessThanOrEqual(PROMPT_TEXT_CAP);
    expect(r.text).not.toContain('900. Add an audit log viewer');
  });

  // V5-01 #315
  it('a side file whose bytes changed after admission is not served as the full original', async () => {
    const c = await setup();
    const text = longText('900. Add an audit log viewer to the admin page.');
    const p = await rec(c, text);
    fs.appendFileSync(path.join(missionDir(c.projectRoot, c.missionId), p.fullRef), '\n901. Delete the admin page.');
    const r = readPromptText(c.projectRoot, c.missionId, p);
    expect(r).toEqual({ text: p.text, complete: false });
    expect(r.text).not.toContain('901.');
  });

  // V5-01 #275
  it('a second session bound to the same mission reads the full original of a master admitted earlier', async () => {
    const c = await setup('first');
    const text = longText('900. Add an audit log viewer to the admin page.');
    const p = await rec(c, text);
    const later = await recordPrompt({ projectRoot: c.projectRoot, sessionKey: 'second', text: 'Continue.' });
    expect(later.missionId).toBe(c.missionId);
    expect(readPromptText(c.projectRoot, later.missionId, p.promptId)).toEqual({ text, complete: true });
  });
});
