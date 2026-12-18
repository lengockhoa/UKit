// b21 lane 6 — V5-20 new owner steering (Vietnamese steering during active work) through the real capture/dispatch hooks.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from '../../mission/_wp3-helpers.js';
import { captureStep, dispatchStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { goalStatus, staleDispatches } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { mutateGraph } from '../../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { listPrompts, readPromptText } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { getNormalized, languageState, putNormalized, releaseNormalizedIntent, renderLanguageLine, requestNormalized, reserveNormalized } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { evidenceStale } from '../../../template_project/.claude/ukit/runtime/mission/evidence.mjs';
import { missionDir, readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const VI = 'Thêm nút xuất báo cáo CSV vào trang báo cáo.\nThêm trình xem nhật ký kiểm toán vào trang quản trị.';
const EN_OF_VI = 'Add a CSV export button to the reports page.\nAdd an audit log viewer to the admin page.';
const STEER_VI = 'Cập nhật nút xuất báo cáo CSV trên trang báo cáo để dùng dấu chấm phẩy.';
const STEER_EN = 'Update the CSV export button on the reports page to use semicolons.';
// a long (non-short) steering: > 3 non-empty lines, so it is not on the short direct-read lane
const LONG_STEER_VI = [
  'Cập nhật nút xuất báo cáo CSV trên trang báo cáo để dùng dấu chấm phẩy.',
  'Giữ nguyên tên các cột hiện có của khách hàng khi xuất dữ liệu.',
  'Nếu tệp quá lớn thì chia nhỏ theo từng tháng trước khi xuất.',
  'Báo cáo kết quả bằng tiếng Việt cho chủ dự án của chúng tôi.',
].join('\n');
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const send = (c, prompt, extra = {}, config) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey, ukit_harness: 'codex', ...extra }, ...(config ? { config } : {}) });
const dispatch = (c, id, extra = {}) => dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, ukit_harness: 'codex', tool_input: { description: `worker ${id}`, prompt: `work ${id}`, run_in_background: true, ...extra } } });
const gs = (c) => goalStatus(c.projectRoot, c.missionId, c.sessionKey);
const revises = (c) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'task.revise');
const lang = (c) => languageState({ projectRoot: c.projectRoot, missionId: c.missionId, prompts: listPrompts(c.projectRoot, c.missionId) });
const normFile = (c, s) => path.join(missionDir(c.projectRoot, c.missionId), 'normalized', `${s}.json`);

async function activeMission(master = VI) {
  const c = await setup();
  await send(c, master);
  await dispatch(c, 'd1', { task_id: 'T-1' });
  await dispatch(c, 'd2', { task_id: 'T-2' });
  return c;
}

describe('V5-20 new owner steering: scope and exact material', () => {
  it('[V5-20:142] steering is accepted only from an owner (user-origin) prompt: the identical text arriving as a system prompt revises nothing, the owner prompt revises the task', async () => {
    const c = await activeMission();
    // the same steering words arriving as a system prompt (task notification / tool output) are journaled but never steer
    await send(c, STEER_VI, { ukit_prompt_origin: 'system' });
    let g = await loadGraph(c);
    expect(g.state.tasks['T-1'].revision ?? 1).toBe(1);
    expect(revises(c)).toEqual([]);
    expect(listPrompts(c.projectRoot, c.missionId).map((p) => [p.promptId, p.origin])).toEqual([['P-1', 'user'], ['P-2', 'system']]);
    // the owner prompt in this session is the one that steers
    await send(c, STEER_VI);
    g = await loadGraph(c);
    expect(g.state.tasks['T-1'].revision).toBe(2);
    expect(revises(c).map((e) => e.data.promptId)).toEqual(["P-3"]);
  });

  it('[V5-20:143] [V5-20:159] the steering keeps its exact Vietnamese bytes, its source span and its links to the predecessor revision and parent requirement', async () => {
    const c = await activeMission();
    await send(c, STEER_VI);
    const steer = listPrompts(c.projectRoot, c.missionId)[1];
    expect(steer.textSha256).toBe(sha(STEER_VI));
    expect(readPromptText(c.projectRoot, c.missionId, steer)).toEqual({ text: STEER_VI, complete: true });
    const g = await loadGraph(c);
    const r3 = g.state.reqs['R-3'];
    expect(r3).toMatchObject({ promptId: 'P-2', parent: 'R-1', text: STEER_VI.replace(/\.$/, '') });
    expect(STEER_VI.slice(r3.span.start, r3.span.end)).toBe(r3.text);
    expect(g.state.tasks['T-1'].revisionLog).toEqual([{ revision: 2, predecessor: 1, promptId: 'P-2', reqIds: ['R-3'] }]);
    // the original master stays byte-identical and keeps its own requirement references
    expect(readPromptText(c.projectRoot, c.missionId, 'P-1')).toEqual({ text: VI, complete: true });
    expect(g.state.reqs['R-1']).toMatchObject({ promptId: 'P-1', text: 'Thêm nút xuất báo cáo CSV vào trang báo cáo' });
    expect(g.state.tasks['T-1'].reqIds).toEqual(['R-1']);
  });

  it('[V5-20:146] the steering applies to the current revision of the affected task only: a new worker launches at r2 with the steering excerpt, the old one is flagged stale, the unaffected task is untouched', async () => {
    const c = await activeMission();
    await send(c, STEER_VI);
    const g = await loadGraph(c);
    expect(g.state.tasks['T-1'].revision).toBe(2);
    expect(g.state.tasks['T-2'].revision ?? 1).toBe(1);
    expect(staleDispatches(g, gs(c).dispatches)).toEqual([{ toolUseId: 'd1', taskId: 'T-1', launchedRevision: 1, currentRevision: 2 }]);
    const r = await dispatch(c, 'd3', { task_id: 'T-1' });
    expect(r.verdict.additionalContext).toContain('T-1 r2 applicable requirement excerpts');
    expect(r.verdict.additionalContext).toContain(`R-3 (P-2 0-70): ${STEER_VI.replace(/\.$/, '')}`);
    const d3 = gs(c).dispatches.find((d) => d.toolUseId === 'd3');
    expect(d3).toMatchObject({ taskId: 'T-1', taskRevision: 2 });
  });

  it('[V5-20:147] [V5-20:158] unchanged evidence of the unaffected task stays verified and the root goal identity stays the same after the steering', async () => {
    const c = await activeMission();
    await mutateGraph(c, (g) => g.recordEvidence('AC-2', { kind: 'test', ref: 'audit viewer test r1' }));
    const before = (await loadGraph(c)).state.acs['AC-2'];
    const goalBefore = gs(c);
    await send(c, STEER_VI);
    const g = await loadGraph(c);
    expect(g.state.acs['AC-2']).toEqual(before);
    expect(g.state.acs['AC-2'].status).toBe('verified');
    expect(g.state.tasks['T-2'].status).toBe('verified');
    const goalAfter = gs(c);
    expect(goalAfter.goalId).toBe(goalBefore.goalId);
    expect(goalAfter.promptId).toBe('P-1');
    expect(readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'goal.activate')).toHaveLength(1);
  });

  it('[V5-20:151] in-flight workers keep their original goal, operation id and launch revision after the steering (not re-attributed to the steering)', async () => {
    const c = await activeMission();
    const before = gs(c).dispatches.map((d) => [d.toolUseId, d.goalId, d.taskId, d.taskRevision, d.status]);
    await send(c, STEER_VI);
    const after = gs(c).dispatches.map((d) => [d.toolUseId, d.goalId, d.taskId, d.taskRevision, d.status]);
    expect(after).toEqual(before);
    expect(after.map((x) => x[0])).toEqual(['d1', 'd2']);
    expect(after.every((x) => x[1] === gs(c).goalId && x[4] === 'running')).toBe(true);
  });

  it('[V5-20:152] the steering records its trigger (prompt id + digest), its input representation (language, origin, engine), the hook return value and the side effects (revise event, new requirement and task)', async () => {
    const c = await activeMission();
    const ret = await send(c, STEER_VI);
    const steer = listPrompts(c.projectRoot, c.missionId)[1];
    expect(steer).toMatchObject({ promptId: 'P-2', origin: 'user', engine: 'codex', lang: 'vi', textSha256: sha(STEER_VI), truncated: false });
    const promptEv = readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'prompt' && e.ref?.promptId === 'P-2');
    expect(promptEv.map((e) => e.data)).toEqual([{ origin: 'user', textSha256: sha(STEER_VI) }]);
    expect(ret).toContain('Owner prompt P-2 is Vietnamese: read the original directly');
    const rev = revises(c);
    expect(rev).toHaveLength(1);
    expect(rev[0].data).toMatchObject({ id: 'T-1', promptId: 'P-2', reqIds: ['R-3'] });
    const g = await loadGraph(c);
    expect(Object.keys(g.state.reqs)).toEqual(['R-1', 'R-2', 'R-3']);
    expect(g.state.tasks['T-3']).toMatchObject({ reqIds: ['R-3'] });
  });

  it('[V5-20:154] proof for the steered work is bound to task, revision, requirement and candidate: r1 proof goes stale, new proof carries r2 and the candidate, and a changed candidate invalidates it', async () => {
    const c = await activeMission();
    await mutateGraph(c, (g) => g.recordEvidence('AC-1', { kind: 'test', ref: 'csv test r1' }));
    expect((await loadGraph(c)).state.acs['AC-1'].status).toBe('verified');
    await send(c, STEER_VI);
    let g = await loadGraph(c);
    expect(g.state.acs['AC-1'].status).toBe('stale');
    expect(g.state.acs['AC-1'].reqId).toBe('R-1');
    await mutateGraph(c, (gr) => gr.recordEvidence('AC-1', { kind: 'test', ref: 'csv test r2 semicolons' }));
    g = await loadGraph(c);
    const ev = g.state.acs['AC-1'].evidence.at(-1);
    expect(ev).toMatchObject({ taskId: 'T-1', taskRevision: 2, missionId: c.missionId });
    expect(ev.candidate).toHaveProperty('head');
    expect(ev.candidate).toHaveProperty('dirtySha');
    expect(g.state.acs['AC-1'].status).toBe('verified');
    // same candidate -> valid; another candidate -> stale
    expect(evidenceStale(c.projectRoot, ev, { head: ev.candidate.head, dirtySha: ev.candidate.dirtySha })).toBeNull();
    expect(evidenceStale(c.projectRoot, { ...ev, candidate: { head: 'a'.repeat(40), dirtySha: 'abc123abc123' } }, { head: 'b'.repeat(40), dirtySha: null })).toEqual({ reason: 'candidate-changed', files: [] });
  });

  it('[V5-20:356] Vietnamese steering behaves exactly like the English steering baseline (same revisions, log shape, new requirement/task ids and stale worker)', async () => {
    const shape = async (master, steer) => {
      const c = await activeMission(master);
      await send(c, steer);
      const g = await loadGraph(c);
      return {
        revisions: Object.fromEntries(Object.values(g.state.tasks).map((t) => [t.id, t.revision ?? 1])),
        log: g.state.tasks['T-1'].revisionLog,
        reqs: Object.values(g.state.reqs).map((r) => [r.id, r.promptId, r.parent || null]),
        stale: staleDispatches(g, gs(c).dispatches),
        revises: revises(c).length,
      };
    };
    const en = await shape(EN_OF_VI, STEER_EN);
    const vi = await shape(VI, STEER_VI);
    expect(vi).toEqual(en);
    expect(vi.revises).toBe(1);
  });
});

describe('V5-20 new owner steering: normalization handled once, failure status and recovery', () => {
  it('[V5-20:153] [V5-20:341] the new steering content is normalized exactly once while the master\'s stored English record is reused unchanged', async () => {
    const c = await activeMission();
    const p1 = listPrompts(c.projectRoot, c.missionId)[0];
    expect(putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: p1.textSha256, english: EN_OF_VI, source: VI }).ok).toBe(true);
    const masterBytes = fs.readFileSync(normFile(c, p1.textSha256), 'utf8');
    await send(c, LONG_STEER_VI);
    const steer = listPrompts(c.projectRoot, c.missionId)[1];
    let calls = 0;
    const produce = async () => { calls += 1; return STEER_EN; };
    const first = await requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: steer.textSha256, source: LONG_STEER_VI, produce });
    expect(first).toMatchObject({ status: 'accepted', produced: true });
    const again = await requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: steer.textSha256, source: LONG_STEER_VI, produce });
    expect(again).toMatchObject({ status: 'accepted', reused: true });
    const masterAgain = await requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: p1.textSha256, source: VI, produce });
    expect(masterAgain).toMatchObject({ status: 'accepted', reused: true });
    expect(calls).toBe(1);
    expect(fs.readFileSync(normFile(c, p1.textSha256), 'utf8')).toBe(masterBytes);
    const st = lang(c);
    expect(st.prompts.map((r) => [r.promptId, r.path, r.calls])).toEqual([['P-1', 'normalized', 1], ['P-2', 'normalized', 1]]);
    expect(st.calls).toBe(2);
    // the original steering text stays the source of truth next to its English note
    expect(readPromptText(c.projectRoot, c.missionId, steer).text).toBe(LONG_STEER_VI);
  });

  it('[V5-20:357] a steering that cannot reach an accepted normalization reports the exact error, the wait owner, and recovers after the stale horizon', async () => {
    const c = await activeMission();
    await send(c, LONG_STEER_VI);
    const s = listPrompts(c.projectRoot, c.missionId)[1].textSha256;
    // error: the exact provider error propagates and nothing is stored
    await expect(requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: s, source: LONG_STEER_VI, produce: async () => { throw new Error('provider 429 quota'); } })).rejects.toThrow('provider 429 quota');
    expect(getNormalized(c.projectRoot, c.missionId, s)).toBeNull();
    // wait: another session holds the reservation -> pending with its owner, no produce call
    expect(reserveNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: s, owner: 'omp-777' })).toEqual({ status: 'reserved' });
    let calls = 0;
    const waiting = await requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: s, source: LONG_STEER_VI, produce: async () => { calls += 1; return STEER_EN; } });
    expect(waiting).toMatchObject({ status: 'pending', owner: 'omp-777' });
    expect(calls).toBe(0);
    expect(lang(c).prompts[1]).toMatchObject({ promptId: 'P-2', path: 'pending' });
    // recovery: once the reservation is past the stale horizon it is taken over and produced once
    const rec = await requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: s, source: LONG_STEER_VI, staleMs: -1, produce: async () => { calls += 1; return STEER_EN; } });
    expect(rec).toMatchObject({ status: 'accepted', produced: true });
    expect(calls).toBe(1);
  });

  it('[V5-20:148] the fallback when steering normalization fails is exact: the prompt stays "required" and the restore line tells the agent to read the original', async () => {
    const c = await activeMission();
    await send(c, LONG_STEER_VI);
    const s = listPrompts(c.projectRoot, c.missionId)[1].textSha256;
    await expect(requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: s, source: LONG_STEER_VI, produce: async () => { throw new Error('timeout'); } })).rejects.toThrow('timeout');
    const st = lang(c);
    expect(st.prompts[1]).toMatchObject({ promptId: 'P-2', lang: 'vi', path: 'required', calls: 0 });
    expect(st.pending).toContain('P-2');
    expect(renderLanguageLine(st)).toContain('optional English note not stored for P-2; read the original');
    // a later capture of the same steering still tells the agent to read the original directly
    expect(await send(c, LONG_STEER_VI)).toContain('read the original directly');
  });

  it('[V5-20:150] a custom delivery setting bound at mission start survives a later config change and steering, and a worker cannot release another owner\'s normalization reservation', async () => {
    const c = await setup();
    await send(c, VI, {}, { language: { operating: 'en', delivery: 'en' } });
    // owner later changes the global config; the mission keeps its bound custom delivery
    const out = await send(c, STEER_VI, {}, { language: { operating: 'en', delivery: 'vi' } });
    expect(out).toContain('Owner prompt P-2 is Vietnamese');
    expect(out).not.toContain('Final report to owner: Vietnamese');
    expect(JSON.parse(fs.readFileSync(path.join(missionDir(c.projectRoot, c.missionId), 'language.json'), 'utf8'))).toMatchObject({ operating: 'en', delivery: 'en' });
    // ownership protection on the reservation
    const s = listPrompts(c.projectRoot, c.missionId)[1].textSha256;
    reserveNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: s, owner: 'codex-owner-1' });
    expect(releaseNormalizedIntent({ projectRoot: c.projectRoot, missionId: c.missionId, sha: s, ownerPrefix: 'claude-' })).toEqual({ released: false, owner: 'codex-owner-1' });
    expect(reserveNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: s, owner: 'claude-2' })).toMatchObject({ status: 'pending', owner: 'codex-owner-1' });
    expect(releaseNormalizedIntent({ projectRoot: c.projectRoot, missionId: c.missionId, sha: s, ownerPrefix: 'codex-' })).toEqual({ released: true, owner: 'codex-owner-1' });
  });
});

describe('V5-20 owner entry point and language decision', () => {
  it('[V5-20:247] each owner prompt records the entry point it arrived through (claude / codex / omp hook) and the correct language decision', async () => {
    const cases = [[undefined, 'claude', VI, 'vi'], ['codex', 'codex', EN_OF_VI, 'en'], ['omp', 'omp', STEER_VI, 'vi']];
    for (const [harness, engine, text, lg] of cases) {
      const c = await setup();
      await captureStep({ projectRoot: c.projectRoot, payload: { prompt: text, session_id: c.sessionKey, ...(harness ? { ukit_harness: harness } : {}) } });
      const [p] = listPrompts(c.projectRoot, c.missionId);
      expect(p).toMatchObject({ engine, lang: lg, origin: 'user', sessionKey: c.sessionKey });
      expect(lang(c).prompts[0]).toMatchObject({ promptId: 'P-1', lang: lg });
    }
    // an unknown harness value never masquerades as codex/omp
    const c = await setup();
    await captureStep({ projectRoot: c.projectRoot, payload: { prompt: VI, session_id: c.sessionKey, ukit_harness: 'evil' } });
    expect(listPrompts(c.projectRoot, c.missionId)[0].engine).toBe('claude');
  });
});
