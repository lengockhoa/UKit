// @test-size medium
// V5-20 wave 9: normalization failure, uncertain delivery and durable reuse — a stored English view survives sessions,
// restore and fan-out; a crashed or abandoned producer is reconciled from disk state, never by a second translation;
// the restore hand-off commands (raw/normalize) work through the CLI. Temp dirs only, no network.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { captureStep, dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { listPrompts, PROMPT_TEXT_CAP } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { getNormalized, languageState, putNormalized, requestNormalized, reserveNormalized } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });

const VI = Array.from({ length: 5 }, (_, i) => `00${i + 1}. Không được đổi tên cột số ${i + 1} trong bảng báo cáo và giữ nguyên \`src/reports/export.js\`.`).join('\n');
const EN = Array.from({ length: 5 }, (_, i) => `00${i + 1}. Do not rename column ${i + 1} in the report table and keep \`src/reports/export.js\`.`).join('\n');

const cli = async (c, sk, ...argv) => {
  const lines = []; process.exitCode = 0;
  await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: sk });
  const code = process.exitCode; process.exitCode = 0;
  return { out: lines.join('\n'), code };
};
async function vi(text = VI) {
  const c = await setup('s1');
  await captureStep({ projectRoot: c.projectRoot, payload: { prompt: text, session_id: 's1', ukit_harness: 'codex' } });
  const [p] = listPrompts(c.projectRoot, c.missionId);
  return { ...c, p, dir: path.join(missionDir(c.projectRoot, c.missionId), 'normalized') };
}
const state = (c) => languageState({ projectRoot: c.projectRoot, missionId: c.missionId, prompts: listPrompts(c.projectRoot, c.missionId) });
const englishFile = (c, text = EN) => { const f = path.join(c.projectRoot, 'en.md'); fs.writeFileSync(f, text); return f; };
const restoreLang = async (c, sk) => (await cli(c, sk, 'restore')).out.split('\n').find((l) => l.startsWith('LANGUAGE:'));
const agent = (c, id, sk, task) => dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: sk, ukit_harness: 'codex', tool_input: { description: `worker ${id}`, prompt: 'Implement the bound task.', task_id: task } } });

describe('V5-20 normalization failure, uncertain delivery and safe continuation', () => {
  // V5-20 #163
  // V5-20 #452
  it('a producer that stored its result but crashed before clearing its reservation is reconciled from the stored record without a new translation', async () => {
    const c = await vi();
    expect(reserveNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.p.textSha256, owner: 's1-111' }).status).toBe('reserved');
    expect(putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.p.textSha256, english: EN, source: VI, model: 'gpt-x', producer: 's1-111' }).ok).toBe(true);
    expect(fs.readdirSync(c.dir).sort()).toEqual([`${c.p.textSha256}.intent.json`, `${c.p.textSha256}.json`]);
    const r = await cli(c, 's2', 'normalize', '--prompt', 'P-1', '--reserve');
    expect(r).toEqual({ out: '[UKit] mission: normalization for P-1 already stored; reuse it (no new translation).', code: 0 });
    expect(fs.readdirSync(c.dir)).toEqual([`${c.p.textSha256}.json`]);
    expect(state(c)).toMatchObject({ calls: 1, pending: [] });
  });

  // V5-20 #172
  it('a result that lands between the requester decision and its produce step is reused and produce is never called', async () => {
    const c = await vi();
    let produced = 0;
    expect(reserveNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.p.textSha256, owner: 'other-1' }).status).toBe('reserved');
    const waiting = requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.p.textSha256, source: VI, owner: 's2-1', waitMs: 2000, pollMs: 5, produce: async () => { produced += 1; return EN; } });
    putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.p.textSha256, english: EN, source: VI, producer: 'other-1' });
    const r = await waiting;
    expect(r).toMatchObject({ status: 'accepted', reused: true });
    expect(r.record.producer).toBe('other-1');
    expect(produced).toBe(0);
  });

  // V5-20 #57
  // V5-20 #118
  it('a corrupt stored record is not served, is replaced by the next valid store and only then counts as one call', async () => {
    const c = await vi();
    fs.mkdirSync(c.dir, { recursive: true });
    fs.writeFileSync(path.join(c.dir, `${c.p.textSha256}.json`), '{"sourceSha256": "trunc');
    expect(getNormalized(c.projectRoot, c.missionId, c.p.textSha256)).toBeNull();
    expect(state(c).prompts[0]).toMatchObject({ path: 'required', calls: 0 });
    const r = await cli(c, 's1', 'normalize', '--prompt', 'P-1', '--file', englishFile(c), '--model', 'gpt-x');
    expect(r.code).toBe(0);
    expect(getNormalized(c.projectRoot, c.missionId, c.p.textSha256)).toMatchObject({ english: EN, model: 'gpt-x', calls: 1 });
  });

  // V5-20 #88
  // V5-20 #58
  it('normalize keeps its distinct input failures: missing prompt flag, unknown prompt, empty file and unreadable file', async () => {
    const c = await vi();
    expect(await cli(c, 's1', 'normalize')).toEqual({ out: '[UKit] mission: normalize needs an active mission and --prompt P-n: ukit mission normalize --prompt P-n [--file english.md]', code: 1 });
    expect(await cli(c, 's1', 'normalize', '--prompt', 'P-7')).toEqual({ out: '[UKit] mission: prompt P-7 not found.', code: 1 });
    expect(await cli(c, 's1', 'normalize', '--prompt', 'P-1', '--file', englishFile(c, ' \n'))).toEqual({ out: '[UKit] mission: normalize refused: empty', code: 1 });
    const unreadable = await cli(c, 's1', 'normalize', '--prompt', 'P-1', '--file', path.join(c.projectRoot, 'missing.md'));
    expect(unreadable.code).toBe(1);
    expect(unreadable.out).toMatch(/^\[UKit\] mission: failed open: ENOENT/);
    expect(fs.existsSync(path.join(c.dir, `${c.p.textSha256}.json`))).toBe(false);
  });

  // V5-20 #90
  // V5-20 #60
  it('the reservation and the stored record stay attributed to the session and process that made them', async () => {
    const c = await vi();
    await cli(c, 'sess-a', 'normalize', '--prompt', 'P-1', '--reserve');
    const intent = JSON.parse(fs.readFileSync(path.join(c.dir, `${c.p.textSha256}.intent.json`), 'utf8'));
    expect(intent).toMatchObject({ owner: `sess-a-${process.pid}`, missionId: c.missionId, sha: c.p.textSha256 });
    expect((await cli(c, 'sess-b', 'normalize', '--prompt', 'P-1', '--release'))).toEqual({ out: `[UKit] mission: normalize release refused: reservation of P-1 is held by sess-a-${process.pid}.`, code: 1 });
    await cli(c, 'sess-a', 'normalize', '--prompt', 'P-1', '--file', englishFile(c));
    expect(getNormalized(c.projectRoot, c.missionId, c.p.textSha256).producer).toBe(`sess-a-${process.pid}`);
  });

  // V5-20 #91
  it('a store records its trigger input digest, return value and side effects: one record file, intent cleared, mapping coverage', async () => {
    const c = await vi();
    await cli(c, 's1', 'normalize', '--prompt', 'P-1', '--reserve');
    const r = await cli(c, 's1', 'normalize', '--prompt', 'P-1', '--file', englishFile(c), '--model', 'gpt-x');
    expect(r.out).toBe('[UKit] mission: English representation stored for P-1.\n[UKit] mission: mapping 5/5 source block(s) mapped, 0 literal(s) missing.');
    expect(fs.readdirSync(c.dir)).toEqual([`${c.p.textSha256}.json`]);
    const rec = getNormalized(c.projectRoot, c.missionId, c.p.textSha256);
    expect(rec).toMatchObject({ sourceSha256: c.p.textSha256, calls: 1, model: 'gpt-x', mappingMethod: 'deterministic-blocks-v1', coverage: { sourceBlocks: 5, mapped: 5, unmapped: 0, missingLiterals: 0, forceLost: 0 } });
  });

  // V5-20 #96
  it('literal validation runs at store time and is printed before any worker uses the english view', async () => {
    const c = await vi();
    const lossy = EN.replace('`src/reports/export.js`.', 'the export module.');
    const r = await cli(c, 's1', 'normalize', '--prompt', 'P-1', '--file', englishFile(c, lossy));
    expect(r.out).toContain('mapping 5/5 source block(s) mapped, 1 literal(s) missing.');
    expect(r.out).toContain('[UKit]   - source lines 1-1 (001): missing `src/reports/export.js`');
    expect(getNormalized(c.projectRoot, c.missionId, c.p.textSha256).coverage.missingLiterals).toBe(1);
  });

  // V5-20 #167
  it('while one worker holds the reservation other tasks of the mission can still be dispatched', async () => {
    const c = await vi();
    await cli(c, 's2', 'normalize', '--prompt', 'P-1', '--reserve');
    const d = await agent(c, 'w-t2', 's1', 'T-2');
    expect(d.ok).toBe(true);
    expect(d.verdict.additionalContext).toContain('- R-2 (P-1');
    expect(state(c).prompts[0].path).toBe('pending');
  });

  // V5-20 #178
  it('a record written before mapping existed is still served and reused without a new translation', async () => {
    const c = await vi();
    fs.mkdirSync(c.dir, { recursive: true });
    fs.writeFileSync(path.join(c.dir, `${c.p.textSha256}.json`), JSON.stringify({ sourceSha256: c.p.textSha256, english: EN, mapping: [] }));
    expect(state(c).prompts[0]).toMatchObject({ path: 'normalized', calls: 1 });
    expect((await cli(c, 's9', 'normalize', '--prompt', 'P-1', '--reserve')).out).toContain('already stored; reuse it (no new translation)');
  });
});

describe('V5-20 durable reuse of the stored representation across sessions, restore and fan-out', () => {
  // V5-20 #181
  // V5-20 #195
  it('restore in a new session after compaction reads the same normalized reference from disk', async () => {
    const c = await vi();
    expect(await restoreLang(c, 's1')).toBe('LANGUAGE: operating en / delivery vi (bound); normalization calls 0; P-1 vi required; reuse or reserve before translating: ukit mission normalize --prompt P-1 --reserve');
    await cli(c, 's1', 'normalize', '--prompt', 'P-1', '--file', englishFile(c));
    const ref = `normalized/${c.p.textSha256}.json`;
    for (const sk of ['s1', 's-after-compact', 's-other']) {
      expect(await restoreLang(c, sk)).toBe(`LANGUAGE: operating en / delivery vi (bound); normalization calls 1; P-1 vi normalized (1 call, ${ref})`);
    }
  });

  // V5-20 #192
  // V5-20 #139
  it('the raw command named by the restore recall line prints the exact original for the next session', async () => {
    const c = await vi();
    const restore = (await cli(c, 's2', 'restore')).out;
    expect(restore).toContain('raw <P- id> (earliest prompt P-1 stays recoverable)');
    expect(await cli(c, 's2', 'raw', 'P-1')).toEqual({ out: VI, code: 0 });
    expect(await cli(c, 's2', 'raw', 'P-4')).toEqual({ out: '[UKit] mission: prompt P-4 not found.', code: 1 });
  });

  // V5-20 #54
  it('a long master over the inline cap is recovered whole by raw from its side file', async () => {
    const tail = '999. Báo cáo cuối cùng bằng tiếng Việt và giữ nguyên `docs/report.md`.';
    const long = `${VI}\n${'Ghi chú bối cảnh cho người làm tiếp theo trong nhiệm vụ này.\n'.repeat(Math.ceil(PROMPT_TEXT_CAP / 50))}${tail}`;
    const c = await vi(long);
    expect(c.p.truncated).toBe(true);
    const r = await cli(c, 's-new', 'raw', 'P-1');
    expect(r.code).toBe(0);
    expect(r.out).toBe(long);
    expect(r.out.endsWith(tail)).toBe(true);
  });

  // V5-20 #197
  it('fan-out workers of several sessions read one stored view and the call count stays one', async () => {
    const c = await vi();
    await cli(c, 's1', 'normalize', '--prompt', 'P-1', '--file', englishFile(c));
    const outs = await Promise.all([['w1', 's1', 'T-1'], ['w2', 's2', 'T-3'], ['w3', 's3', 'T-5']].map(([id, sk, t]) => agent(c, id, sk, t)));
    expect(outs[0].verdict.additionalContext).toContain('- R-1 (P-1 English): 001. Do not rename column 1');
    expect(outs[1].verdict.additionalContext).toContain('- R-3 (P-1 English): 003. Do not rename column 3');
    expect(outs[2].verdict.additionalContext).toContain('- R-5 (P-1 English): 005. Do not rename column 5');
    expect(fs.readdirSync(c.dir)).toEqual([`${c.p.textSha256}.json`]);
    expect(state(c).calls).toBe(1);
  });

  // V5-20 #199
  it('a stored view whose digest no longer matches the journaled prompt is reported as required again in restore', async () => {
    const c = await vi();
    await cli(c, 's1', 'normalize', '--prompt', 'P-1', '--file', englishFile(c));
    const f = path.join(c.dir, `${c.p.textSha256}.json`);
    fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), sourceSha256: '0'.repeat(64) }));
    expect(await restoreLang(c, 's2')).toBe('LANGUAGE: operating en / delivery vi (bound); normalization calls 0; P-1 vi required; reuse or reserve before translating: ukit mission normalize --prompt P-1 --reserve');
  });

  // V5-20 #196
  it('the short vietnamese lane that existing callers rely on stays outside the cache and needs no stored view', async () => {
    const c = await vi('Sửa lỗi chính tả trong tiêu đề trang báo cáo giúp tôi nhé.');
    expect(state(c)).toMatchObject({ calls: 0, pending: [], prompts: [{ lang: 'vi', path: 'short' }] });
    expect(fs.existsSync(c.dir)).toBe(false);
  });

  // V5-20 #194
  it('a stored view is reused identically whichever engine captured the steering prompt', async () => {
    const c = await vi();
    await cli(c, 's1', 'normalize', '--prompt', 'P-1', '--file', englishFile(c));
    for (const h of ['omp', null]) {
      await captureStep({ projectRoot: c.projectRoot, payload: { prompt: VI, session_id: `s-${h || 'claude'}`, ...(h ? { ukit_harness: h } : {}) } });
    }
    const s = state(c);
    expect(s.prompts.map((p) => [p.path, p.calls])).toEqual([['normalized', 1], ['normalized', 0], ['normalized', 0]]);
    expect(s.calls).toBe(1);
  });
});
