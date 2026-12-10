// V5-20 wave 8: normalization failure recovery, owner-checked release, producer provenance and durable reuse.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from './_wp3-helpers.js';
import { captureStep, dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { getNormalized, languageState, putNormalized, releaseNormalizedIntent, renderLanguageLine, requestNormalized, reserveNormalized, languageInstruction } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { listPrompts } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const VI = [
  '001. Phải thêm nút xuất báo cáo CSV vào trang báo cáo và giữ nguyên `src/reports/export.js`.',
  '002. Không được đổi tên các cột hiện có trong bảng báo cáo của khách hàng khi xuất dữ liệu.',
  '003. Nếu tệp quá lớn thì chia nhỏ theo từng tháng trước khi xuất dữ liệu cho khách hàng.',
  '004. Báo cáo kết quả cuối cùng bằng tiếng Việt với các mục rõ ràng cho chủ dự án của chúng tôi.',
].join('\n');
const EN = [
  '001. Must add a CSV export button to the reports page and keep `src/reports/export.js`.',
  '002. Do not rename the existing columns in the customer report table when exporting data.',
  '003. If the file is too large then split it per month before exporting data for the customer.',
  '004. Report the final result in Vietnamese with clear sections for our project owner.',
].join('\n');
const ENP = 'Add a CSV export button to the reports page and keep src/reports/export.js.\nDo not rename existing columns.\nSplit large files per month.\nReport the result with clear sections for the owner.';
const send = (c, prompt, sid = c.sessionKey) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: sid, ukit_harness: 'codex' } });
const dispatch = (c, id, extra = {}, sid = c.sessionKey) => dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: sid, ukit_harness: 'codex', tool_input: { description: `worker ${id}`, prompt: `Implement ${id} for the bound task`, run_in_background: true, ...extra } } });
const normDir = (c) => path.join(missionDir(c.projectRoot, c.missionId), 'normalized');
const recs = (c) => (fs.existsSync(normDir(c)) ? fs.readdirSync(normDir(c)).filter((f) => /^[a-f0-9]{64}\.json$/.test(f)) : []);
const intents = (c) => (fs.existsSync(normDir(c)) ? fs.readdirSync(normDir(c)).filter((f) => f.endsWith('.intent.json')) : []);
async function viMission(sk = 's1') {
  const c = await setup(sk);
  await send(c, VI);
  const p = listPrompts(c.projectRoot, c.missionId)[0];
  return { ...c, p, sha: p.textSha256 };
}
const state = (c) => languageState({ projectRoot: c.projectRoot, missionId: c.missionId, prompts: listPrompts(c.projectRoot, c.missionId) });

describe('a failed translation keeps the budget and the truthful state', () => {
  // V5-20 #161 #361
  it('a produce that throws stores nothing, clears the reservation and propagates the exact error', async () => {
    const c = await viMission();
    await expect(requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.sha, source: VI, produce: async () => { throw new Error('provider 503 upstream'); } })).rejects.toThrow('provider 503 upstream');
    expect(recs(c)).toEqual([]);
    expect(intents(c)).toEqual([]);
    const st = state(c);
    expect(st.prompts[0]).toMatchObject({ promptId: 'P-1', lang: 'vi', path: 'required', calls: 0 });
    expect(st.calls).toBe(0);
  });

  // V5-20 #377 #380
  it('after a failure the retry runs exactly one more produce call and records one call in the state', async () => {
    const c = await viMission();
    let calls = 0;
    await expect(requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.sha, source: VI, produce: async () => { calls += 1; throw new Error('timeout'); } })).rejects.toThrow('timeout');
    const ok = await requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.sha, source: VI, produce: async () => { calls += 1; return EN; } });
    expect(ok).toMatchObject({ status: 'accepted', produced: true });
    const again = await requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.sha, source: VI, produce: async () => { calls += 1; return 'other'; } });
    expect(again).toMatchObject({ status: 'accepted', reused: true });
    expect(calls).toBe(2);
    expect(recs(c)).toHaveLength(1);
    expect(state(c)).toMatchObject({ calls: 1, pending: [] });
  });

  // V5-20 #179 #180
  it('an empty translation is refused with an exact reason and leaves the slot free for the next requester', async () => {
    const c = await viMission();
    const r = await requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.sha, source: VI, produce: async () => '   ' });
    expect(r).toEqual({ status: 'refused', reason: 'empty' });
    expect(recs(c)).toEqual([]);
    expect(reserveNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.sha, owner: 'next-1' })).toEqual({ status: 'reserved' });
  });

  // V5-20 #176 #177
  it('a live reservation shows the prompt as pending with the reserve command, so another session waits instead of translating', async () => {
    const c = await viMission();
    expect(reserveNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.sha, owner: 'codex-111' }).status).toBe('reserved');
    const st = state(c);
    expect(st.prompts[0].path).toBe('pending');
    expect(st.pending).toEqual(['P-1']);
    expect(renderLanguageLine(st)).toContain('P-1 vi pending; reuse or reserve before translating: ukit mission normalize --prompt P-1 --reserve');
    expect(reserveNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.sha, owner: 'omp-222' })).toMatchObject({ status: 'pending', owner: 'codex-111' });
  });
});

describe('owner-checked release of a reservation', () => {
  // V5-20 #163 #167
  it('the owner releases its own reservation and another requester is elected at once', async () => {
    const c = await viMission();
    reserveNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.sha, owner: 'codex-111' });
    expect(releaseNormalizedIntent({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.sha, ownerPrefix: 'codex-' })).toEqual({ released: true, owner: 'codex-111' });
    expect(intents(c)).toEqual([]);
    expect(reserveNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.sha, owner: 'omp-222' })).toEqual({ status: 'reserved' });
  });

  // V5-20 #168 #172
  it('a release by another session is refused and the reservation stays with its owner', async () => {
    const c = await viMission();
    reserveNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.sha, owner: 'codex-111' });
    expect(releaseNormalizedIntent({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.sha, ownerPrefix: 'omp-' })).toEqual({ released: false, owner: 'codex-111' });
    expect(intents(c)).toHaveLength(1);
    expect(reserveNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.sha, owner: 'omp-222' })).toMatchObject({ status: 'pending', owner: 'codex-111' });
  });

  // V5-20 #369 #373
  it('a release after the result is stored never touches the stored record', async () => {
    const c = await viMission();
    expect(putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.sha, english: EN, source: VI, producer: 'codex-1' }).ok).toBe(true);
    const before = fs.readFileSync(path.join(normDir(c), `${c.sha}.json`), 'utf8');
    expect(releaseNormalizedIntent({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.sha, ownerPrefix: 'codex-' })).toEqual({ released: false, owner: null });
    expect(releaseNormalizedIntent({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.sha })).toEqual({ released: false, owner: null });
    expect(fs.readFileSync(path.join(normDir(c), `${c.sha}.json`), 'utf8')).toBe(before);
    expect(getNormalized(c.projectRoot, c.missionId, c.sha).english).toBe(EN);
  });

  // V5-20 #378
  it('a release with a malformed digest is refused without touching any file', async () => {
    const c = await viMission();
    reserveNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.sha, owner: 'codex-111' });
    expect(releaseNormalizedIntent({ projectRoot: c.projectRoot, missionId: c.missionId, sha: '../x' })).toEqual({ released: false });
    expect(intents(c)).toHaveLength(1);
  });
});

describe('provenance and durable reuse of the English representation', () => {
  // V5-20 #69 #191
  it('the stored record names its producer, model, mission and source digest', async () => {
    const c = await viMission();
    const r = await requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.sha, source: VI, owner: 'omp-4242', model: 'unic-code', produce: async () => EN });
    expect(r.record).toMatchObject({ producer: 'omp-4242', model: 'unic-code', missionId: c.missionId, sourceSha256: c.sha, calls: 1 });
    expect(getNormalized(c.projectRoot, c.missionId, c.sha).producer).toBe('omp-4242');
  });

  // V5-20 #189 #395
  it('the record keeps a source line span per requirement label that maps to the English lines', async () => {
    const c = await viMission();
    const rec = putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.sha, english: EN, source: VI }).record;
    expect(rec.mapping.map((m) => [m.label, m.src, m.en])).toEqual([['001', [1, 1], [1, 1]], ['002', [2, 2], [2, 2]], ['003', [3, 3], [3, 3]], ['004', [4, 4], [4, 4]]]);
    expect(rec.coverage).toEqual({ sourceBlocks: 4, mapped: 4, unmapped: 0, missingLiterals: 0, forceLost: 0 });
  });

  // V5-20 #381 #400
  it('a second session and several workers reuse the one stored representation without a new record', async () => {
    const c = await viMission();
    putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.sha, english: EN, source: VI, producer: 'codex-1' });
    const f = path.join(normDir(c), `${c.sha}.json`);
    const mtime = fs.statSync(f).mtimeMs;
    const t = Object.values((await loadGraph(c)).state.tasks)[0];
    const ctxs = [];
    for (const id of ['w1', 'w2', 'w3']) ctxs.push((await dispatch(c, id, { task_id: t.id })).verdict.additionalContext);
    for (const ctx of ctxs) expect(ctx).toContain('English working representation');
    let produced = 0;
    const r = await requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.sha, owner: 's2-1', produce: async () => { produced += 1; return 'x'; } });
    expect(r).toMatchObject({ status: 'accepted', reused: true });
    expect(produced).toBe(0);
    expect(recs(c)).toHaveLength(1);
    expect(fs.statSync(f).mtimeMs).toBe(mtime);
    expect(state(c).calls).toBe(1);
  });

  // V5-20 #188 #392
  it('a replayed identical prompt reuses the record and counts the call once', async () => {
    const c = await viMission();
    putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.sha, english: EN, source: VI });
    await send(c, VI);
    const st = state(c);
    expect(st.prompts.map((x) => [x.promptId, x.path, x.calls])).toEqual([['P-1', 'normalized', 1], ['P-2', 'normalized', 0]]);
    expect(st.calls).toBe(1);
    expect(recs(c)).toHaveLength(1);
  });

  // V5-20 #198 #396
  it('a changed prompt text has a new digest and needs its own representation while the old one stays valid', async () => {
    const c = await viMission();
    putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.sha, english: EN, source: VI });
    await send(c, `${VI}\n005. Thêm kiểm thử cho nút xuất báo cáo mới trong trang báo cáo của khách hàng.`);
    const st = state(c);
    expect(st.prompts.map((x) => x.path)).toEqual(['normalized', 'required']);
    expect(st.prompts[1].sha).not.toBe(c.sha);
    expect(st.pending).toEqual(['P-2']);
    expect(getNormalized(c.projectRoot, c.missionId, c.sha).english).toBe(EN);
  });

  // V5-20 #192 #197
  it('a record whose mission id or digest does not match is never served and is replaced by a correct store', async () => {
    const c = await viMission();
    fs.mkdirSync(normDir(c), { recursive: true });
    fs.writeFileSync(path.join(normDir(c), `${c.sha}.json`), JSON.stringify({ sourceSha256: c.sha, english: 'foreign', missionId: 'M-other' }));
    expect(getNormalized(c.projectRoot, c.missionId, c.sha)).toBe(null);
    expect(state(c).prompts[0].path).toBe('required');
    expect(putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.sha, english: EN, source: VI }).ok).toBe(true);
    expect(getNormalized(c.projectRoot, c.missionId, c.sha).english).toBe(EN);
  });

  // V5-20 #200
  it('the capture instruction hands the next caller the cached path once a representation exists', async () => {
    const c = await viMission();
    putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.sha, english: EN, source: VI });
    const out = await send(c, VI);
    expect(out).toContain('Owner prompt P-2 is Vietnamese: use its cached English representation');
    expect(out).not.toContain('produce its English working representation once');
  });
});

describe('English fast path through the real capture and dispatch entry points', () => {
  // V5-20 #261 #280
  it('an English master and several dispatches make zero normalization calls and store nothing', async () => {
    const c = await setup();
    const cap = await send(c, ENP);
    expect(cap).not.toContain('normalize --prompt');
    const t = Object.values((await loadGraph(c)).state.tasks)[0];
    for (const id of ['w1', 'w2']) expect((await dispatch(c, id, { task_id: t.id })).verdict?.additionalContext || '').not.toContain('[language]');
    const st = state(c);
    expect(st.prompts[0]).toMatchObject({ lang: 'en', path: 'direct', calls: 0 });
    expect(st.calls).toBe(0);
    expect(recs(c)).toEqual([]);
    expect(intents(c)).toEqual([]);
  });

  // V5-20 #64 #79
  it('English work still goes through the goal and worker dispatch APIs with a recorded dispatch', async () => {
    const c = await setup();
    await send(c, ENP);
    const r = await dispatch(c, 'w1');
    expect(r.ok).toBe(true);
    const { goalStatus } = await import('../../template_project/.claude/ukit/runtime/mission/goal.mjs');
    const g = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(g.dispatches.map((d) => d.toolUseId)).toEqual(['w1']);
    expect(g.promptId).toBe('P-1');
  });

  // V5-20 #268 #274
  it('a later Vietnamese prompt in the same mission needs normalization while the English prompt stays direct', async () => {
    const c = await setup();
    await send(c, ENP);
    await send(c, VI);
    const st = state(c);
    expect(st.prompts.map((x) => [x.lang, x.path])).toEqual([['en', 'direct'], ['vi', 'required']]);
    expect(st.pending).toEqual(['P-2']);
  });

  // V5-20 #74
  it('a Vietnamese brief to an English mission gets the brief advisory without any normalization being created', async () => {
    const c = await setup();
    await send(c, ENP);
    const ctx = (await dispatch(c, 'w1', { prompt: 'Hãy sửa lỗi xuất báo cáo và chạy lại kiểm thử cho trang báo cáo của khách hàng.' })).verdict.additionalContext;
    expect(ctx).toContain('[language] This subagent brief is Vietnamese; write assignment briefs in English');
    expect(ctx).not.toContain('normalize --prompt');
    expect(recs(c)).toEqual([]);
  });

  // V5-20 #273
  it('a system-origin prompt is evidence only and never shows as a pending normalization', async () => {
    const c = await setup();
    const { recordPrompt } = await import('../../template_project/.claude/ukit/runtime/mission/journal.mjs');
    await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text: VI, origin: 'system' });
    const st = state(c);
    expect(listPrompts(c.projectRoot, c.missionId)).toHaveLength(1);
    expect(st.prompts).toEqual([]);
    expect(st.pending).toEqual([]);
    expect(renderLanguageLine(st)).toBe('');
  });

  // V5-20 #72
  it('the language instruction is identical for every harness because it depends only on prompt language and cache state', () => {
    const a = languageInstruction({ lang: 'vi', cached: false, promptId: 'P-3', delivery: 'vi' });
    expect(a).toContain('ukit mission normalize --prompt P-3 --file <english.md>');
    expect(languageInstruction({ lang: 'en', cached: false, promptId: 'P-3', delivery: 'en' })).toBe('');
    expect(languageInstruction({ lang: 'vi', cached: false, promptId: 'P-3', delivery: 'vi', short: true })).toContain('short Vietnamese task: read it directly');
  });
});
