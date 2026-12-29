// V5-20: language policy (detector, delivery binding, one-shot normalization cache, hook injection).
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { detectLanguage, bindDelivery, getNormalized, putNormalized, resolveLanguagePolicy } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { listPrompts } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { captureStep, dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';

afterEach(cleanRoots);
const VI = 'Hãy thêm chức năng xuất CSV cho trang báo cáo và không được làm hỏng các test hiện có.';
const EN = 'Please add a CSV export to the reports page and keep existing tests green.';
const SHA = 'a'.repeat(64);
// A long multi-part master (G22: short one-task prompts are read directly, see languageShortPrompt.test.js).
const VI_MASTER = [VI, 'Yêu cầu 1: cột ngày phải theo định dạng dd/mm/yyyy.', 'Yêu cầu 2: thêm nút tải về ở đầu bảng.', 'Yêu cầu 3: ghi lại thay đổi vào CHANGELOG.'].join('\n');

describe('detectLanguage', () => {
  it('flags Vietnamese', () => expect(detectLanguage(VI).lang).toBe('vi'));
  it('flags English', () => expect(detectLanguage(EN).lang).toBe('en'));
  it('treats empty and code as English', () => {
    expect(detectLanguage('').lang).toBe('en');
    expect(detectLanguage('const a = 1; function f() { return a; }').lang).toBe('en');
  });
  it('mostly-English text with one Vietnamese word stays English', () => {
    expect(detectLanguage('Please rename the label to "Báo cáo" in the settings page, nothing else changes here.').lang).toBe('en');
  });
  it('mostly-Vietnamese text with English identifiers is Vietnamese', () => {
    expect(detectLanguage('Sửa lỗi trong hàm parseConfig để nó không ném lỗi khi file rỗng.').lang).toBe('vi');
  });
});

describe('unaccented Vietnamese', () => {
  it.each(['sua loi nay giup toi nhe, khong duoc xoa file cua toi', 'tiep tuc lam di nhe, can phai chay test'])('"%s" is vi', (t) => expect(detectLanguage(t).lang).toBe('vi'));
  it('plain English prose stays en', () => expect(detectLanguage('Can you make the thing work with one more option for the user to choose from?').lang).toBe('en'));
  it('code-heavy English stays en', () => expect(detectLanguage('const can = cho(la, va); // fix the de handler in parseConfig in the theo module').lang).toBe('en'));
  it('per-prompt vi detection never changes the bound delivery language', async () => {
    const c = await setup();
    const b = bindDelivery({ projectRoot: c.projectRoot, missionId: c.missionId, config: {} });
    expect(b.delivery).toBe('vi');
    expect(bindDelivery({ projectRoot: c.projectRoot, missionId: c.missionId, config: { language: { delivery: 'en' } } }).delivery).toBe('vi');
    expect(detectLanguage('please fix this').lang).toBe('en');
  });
});

describe('delivery binding', () => {
  it('defaults to operating en / delivery vi', () => expect(resolveLanguagePolicy({})).toEqual({ operating: 'en', delivery: 'vi' }));
  it('config overrides delivery; invalid values fall back', () => {
    expect(resolveLanguagePolicy({ language: { delivery: 'en' } }).delivery).toBe('en');
    expect(resolveLanguagePolicy({ language: { delivery: 'bogus!' } }).delivery).toBe('vi');
  });
  it('binds once per mission', async () => {
    const c = await setup();
    const a = bindDelivery({ projectRoot: c.projectRoot, missionId: c.missionId, config: {} });
    const b = bindDelivery({ projectRoot: c.projectRoot, missionId: c.missionId, config: { language: { delivery: 'en' } } });
    expect(a.delivery).toBe('vi');
    expect(b.delivery).toBe('vi');
  });
});

describe('normalization cache', () => {
  it('stores once, hits by sha, refuses a second store', async () => {
    const c = await setup();
    const base = { projectRoot: c.projectRoot, missionId: c.missionId, sha: SHA };
    expect(getNormalized(c.projectRoot, c.missionId, SHA)).toBeNull();
    const r = putNormalized({ ...base, english: 'Add CSV export.', model: 'm' });
    expect(r.ok).toBe(true);
    const hit = getNormalized(c.projectRoot, c.missionId, SHA);
    expect(hit).toMatchObject({ sourceSha256: SHA, english: 'Add CSV export.', calls: 1, model: 'm', mapping: [] });
    const again = putNormalized({ ...base, english: 'Different.' });
    expect(again).toMatchObject({ ok: false, reason: 'budget-exhausted' });
    expect(getNormalized(c.projectRoot, c.missionId, SHA).english).toBe('Add CSV export.');
  });
  it('rejects bad sha and empty english', async () => {
    const c = await setup();
    expect(putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: '../x', english: 'a' }).ok).toBe(false);
    expect(putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: SHA, english: ' ' }).ok).toBe(false);
  });
});

describe('captureStep injection', () => {
  const run = (c, prompt) => captureStep({ projectRoot: c.projectRoot, config: {}, payload: { session_id: c.sessionKey, prompt } });
  it('Vietnamese master without cache asks for one normalization and VI delivery; lang recorded', async () => {
    const c = await setup();
    const out = await run(c, VI_MASTER);
    const [p] = listPrompts(c.projectRoot, c.missionId);
    expect(p.lang).toBe('vi');
    expect(out).toContain('read the original directly');
    expect(out).toContain('do not translate or rewrite the ask first');
    expect(out).not.toContain('normalize --prompt');
    // bh24 x6-text C2: the duties were shortened (about 1,000 -> 390 characters); the sections, the banned label and the scope of Cần làm thêm stay.
    expect(out).toContain('Final report to owner: Vietnamese, sections Đã làm / Đã kiểm chứng / Cần làm thêm (not "Còn dở"; only owner-only inputs, decisions, irreversible steps). Do every safe step yourself');
  });
  it('English prompt only adds the delivery line', async () => {
    const c = await setup();
    const out = await run(c, EN);
    expect(out).not.toContain('normalize');
    expect(out).toContain('Final report to owner: Vietnamese');
  });
  it('cached normalization switches to reuse wording', async () => {
    const c = await setup();
    await run(c, VI);
    const [p] = listPrompts(c.projectRoot, c.missionId);
    putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: p.textSha256, english: 'Add CSV export.' });
    const out = await run(c, VI);
    expect(out).toContain('read the original directly');
    expect(out).toContain('An earlier English note for P-2 exists');
    expect(out).toContain('never instead of it');
    expect(out).not.toContain('normalize --prompt');
  });
});

describe('English subagent briefs (V5-20)', () => {
  const run = (c, prompt) => captureStep({ projectRoot: c.projectRoot, config: {}, payload: { session_id: c.sessionKey, prompt } });
  const send = (c, id, prompt) => dispatchStep({ projectRoot: c.projectRoot, config: {}, payload: { hook_event_name: 'PreToolUse', session_id: c.sessionKey, tool_name: 'Agent', tool_use_id: id, tool_input: { description: 'work', prompt, subagent_type: 'general' } } });
  it('a Vietnamese brief points at the cached English representation', async () => {
    const c = await setup();
    await run(c, VI);
    const [p] = listPrompts(c.projectRoot, c.missionId);
    putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: p.textSha256, english: 'Add CSV export.' });
    const r = await send(c, 't1', VI);
    expect(r.verdict.additionalContext).toContain('write assignment briefs in English');
    expect(r.verdict.additionalContext).toContain(`${p.textSha256}.json`);
  });
  it('without a cache the advisory asks for one normalization', async () => {
    const c = await setup();
    await run(c, VI);
    const r = await send(c, 't1', VI);
    expect(r.verdict.additionalContext).toContain('read the original Vietnamese requirement directly (do not translate it first)');
  });
  it('an omp batch with a Vietnamese assignment gets the advisory', async () => {
    const c = await setup();
    await run(c, VI);
    const r = await dispatchStep({ projectRoot: c.projectRoot, config: {}, payload: { hook_event_name: 'PreToolUse', session_id: c.sessionKey, ukit_harness: 'omp', tool_name: 'Task', tool_use_id: 'b1', tool_input: { tasks: [{ name: 'a', task: EN }, { name: 'b', task: VI }] } } });
    expect(r.verdict.additionalContext).toContain('write assignment briefs in English');
  });
  it('an English brief gets no language advisory', async () => {
    const c = await setup();
    await run(c, VI);
    const r = await send(c, 't1', EN);
    expect(r.verdict).toBeUndefined();
  });
});
