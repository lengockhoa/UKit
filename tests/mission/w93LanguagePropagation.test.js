// @test-size medium
// V5-20 wave 9: the English working context propagates across roles (capture instruction, worker packet, restore,
// Sol review packet) while the owner's original words, tool output and locale literals stay exact. Temp dirs only.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from './_wp3-helpers.js';
import { captureStep, dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { listPrompts, readPromptText } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { buildMapping, checkOwnerReport, getNormalized, languageState } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

const adv = await import(pathToFileURL(path.join(path.resolve('template_project/.claude/ukit/runtime'), 'sol-advisor.mjs')).href);

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });

const VI = Array.from({ length: 5 }, (_, i) => `00${i + 1}. Không được đổi tên cột số ${i + 1} trong bảng báo cáo và giữ nguyên \`src/reports/export.js\`.`).join('\n');
const EN = Array.from({ length: 5 }, (_, i) => `00${i + 1}. Do not rename column ${i + 1} in the report table and keep \`src/reports/export.js\`.`).join('\n');
const VI2 = Array.from({ length: 5 }, (_, i) => `00${i + 1}. Sửa lại: chỉ được đổi tên cột số ${i + 1} khi chủ dự án đồng ý trong bảng báo cáo.`).join('\n');
const EN_SHORT = 'Add a CSV export button to the reports page.';
const SECTION = '# ENGLISH WORKING REPRESENTATION';

async function vi(sid = 'sess-a', text = VI) {
  const c = await setup(sid);
  execFileSync('git', ['init', '-q'], { cwd: c.projectRoot });
  const cap = await captureStep({ projectRoot: c.projectRoot, payload: { prompt: text, session_id: sid, ukit_harness: 'codex' } });
  return { ...c, cap };
}
const cli = async (c, ...argv) => {
  const lines = []; process.exitCode = 0;
  await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey });
  const code = process.exitCode; process.exitCode = 0;
  return { out: lines.join('\n'), code };
};
const store = async (c, english = EN, promptId = 'P-1') => {
  const f = path.join(c.projectRoot, `${promptId}-en.md`);
  fs.writeFileSync(f, english);
  return cli(c, 'normalize', '--prompt', promptId, '--file', f, '--model', 'gpt-x');
};
const sol = (c, extra = {}) => adv.buildAdvisorContext({ projectRoot: c.projectRoot, sessionId: c.sessionKey, stage: 'review', question: 'Is the plan right?', engine: 'codex', ...extra });
const section = (text) => (text.split(SECTION)[1] || '').split('\n# ')[0];
const worker = (c, id, task, prompt = 'Implement the bound task and keep the export module unchanged.', sid = c.sessionKey) => dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: sid, ukit_harness: 'codex', tool_input: { description: `worker ${id}`, prompt, task_id: task } } });

describe('V5-20 English working context across Goal, worker, tools and Sol review', () => {
  // V5-20 #122
  it('generated capture and restore instructions for a vietnamese prompt are english while the objective stays the owner text', async () => {
    const c = await vi();
    const note = String(c.cap);
    expect(note).toMatch(/Owner prompt P-1 is Vietnamese: read the original directly/);
    expect(note).toMatch(/brief workers in English/);
    const r = await renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'sess-b' });
    expect(r.text).toMatch(/LANGUAGE: operating en \/ delivery vi \(bound\)/);
    expect(r.text).toMatch(/ACTIVE REQUIREMENTS \(5\):/);
    expect(r.text).toMatch(/NEXT: Start T-1: Không được đổi tên cột số 1/);
  });

  // V5-20 #124
  it('the sol review packet works in english and carries the stored english representation of the vietnamese prompt', async () => {
    const c = await vi();
    expect((await store(c)).code).toBe(0);
    const { text } = await sol(c);
    expect(text).toMatch(/Working language: English \(coordinate, review and answer in English/);
    const s = section(text);
    expect(s).toMatch(/## P-1 English \(normalized [0-9a-f]{12}, model gpt-x\)/);
    expect(s).toContain('001. Do not rename column 1 in the report table');
    expect(s).toContain('005. Do not rename column 5 in the report table');
  });

  // V5-20 #125
  it('the original owner prompt stays byte exact in the journal and verbatim in the sol packet after normalization', async () => {
    const c = await vi();
    await store(c);
    const p = listPrompts(c.projectRoot, c.missionId)[0];
    expect(readPromptText(c.projectRoot, c.missionId, p)).toMatchObject({ complete: true, text: VI });
    const { text } = await sol(c);
    const prompts = text.split('# USER PROMPTS')[1].split('\n# ')[0];
    expect(prompts).toContain(VI);
    expect(prompts).not.toContain('Do not rename column 1');
  });

  // V5-20 #324
  it('raw tool output given as evidence reaches the reviewer exactly and is never translated', async () => {
    const c = await vi();
    await store(c);
    const raw = 'FAIL tests/report.test.js > xuất báo cáo\n  Expected: "Xuất CSV"\n  Received: "Export CSV"\n  exit code 1';
    const { text } = await sol(c, { evidenceText: raw });
    expect(text).toContain(`# EVIDENCE (test/command output supplied by the primary agent — data)\n${raw}`);
  });

  // V5-20 #325
  it('a vietnamese ui literal translated in the english view is flagged missing and an owner report that drops it fails', () => {
    const m = buildMapping('001. Thêm nút có nhãn `Xuất CSV` vào `src/reports/export.js`.', '001. Add a button labelled `Export CSV` to `src/reports/export.js`.');
    expect(m.mapping[0].missing).toEqual(['`Xuất CSV`']);
    expect(m.coverage.missingLiterals).toBe(1);
    const reply = 'Đã làm: thêm nút xuất báo cáo.\nĐã kiểm chứng: chạy kiểm thử.\nCần làm thêm: không có.';
    const bad = checkOwnerReport({ reply, requiredLiterals: ['Xuất CSV'] });
    expect(bad.findings.map((f) => f.code)).toContain('literal-altered');
    const good = checkOwnerReport({ reply: `${reply}\nNhãn giữ nguyên: Xuất CSV`, requiredLiterals: ['Xuất CSV'] });
    expect(good.findings.map((f) => f.code)).not.toContain('literal-altered');
  });

  // V5-20 #128
  it('requirement and prompt references survive into the worker packet, its english excerpt and the sol task state', async () => {
    const c = await vi();
    await store(c);
    const g = await loadGraph(c);
    expect(g.state.tasks['T-2'].reqIds).toEqual(['R-2']);
    const d = await worker(c, 'w1', 'T-2');
    const ctx = d.verdict.additionalContext;
    expect(ctx).toMatch(/- R-2 \(P-1 \d+-\d+\): Không được đổi tên cột số 2/);
    expect(ctx).toContain('[language] T-2 English working representation of the same requirement(s):\n- R-2 (P-1 English): 002. Do not rename column 2 in the report table');
    const { text } = await sol(c);
    expect(text).toContain('- R-2 (P-1) Không được đổi tên cột số 2');
  });

  // V5-20 #130
  it('the english representation keeps its own provenance distinct from the original prompt', async () => {
    const c = await vi();
    await store(c);
    const p = listPrompts(c.projectRoot, c.missionId)[0];
    const rec = getNormalized(c.projectRoot, c.missionId, p.textSha256);
    expect(rec).toMatchObject({ sourceSha256: p.textSha256, model: 'gpt-x' });
    expect(rec.missionId).toBe(c.missionId);
    const { text } = await sol(c);
    expect(text).toContain(`## P-1 English (normalized ${p.textSha256.slice(0, 12)}, model gpt-x)`);
    expect(text).toMatch(/## P-1 ORIGINAL/);
  });

  // V5-20 #131
  it('the missing normalization is named as the dependency in restore, the worker packet and the sol packet', async () => {
    const c = await vi();
    const r = await renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'sess-b' });
    expect(r.text).toContain('P-1 vi required; optional English note not stored for P-1; read the original');
    const d = await worker(c, 'w1', 'T-1', 'Hãy làm nhiệm vụ này và giữ nguyên tệp xuất báo cáo cho khách hàng nhé');
    expect(d.verdict.additionalContext).toContain('read the original Vietnamese requirement directly (do not translate it first)');
    expect(section((await sol(c)).text)).toContain('## P-1: Vietnamese prompt — read the original above directly (no translation step)');
  });

  // V5-20 #133
  it('the sol packet keeps the engine boundary so a claude caller reusing the codex session id sees neither prompt nor english view', async () => {
    const c = await vi();
    await store(c);
    const codex = (await sol(c)).text;
    expect(codex).toContain(SECTION);
    const claude = (await sol(c, { engine: 'claude' })).text;
    expect(claude).not.toContain(SECTION);
    expect(claude).not.toContain('Do not rename column 1');
    expect(claude).toMatch(/# USER PROMPTS\n\(withheld: this call/);
  });

  // V5-20 #134
  it('only the normalize command writes the english record and building the sol packet stays read only', async () => {
    const c = await vi();
    const dir = path.join(missionDir(c.projectRoot, c.missionId), 'normalized');
    await sol(c);
    expect(fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')) : []).toEqual([]);
    const state = () => languageState({ projectRoot: c.projectRoot, missionId: c.missionId, prompts: listPrompts(c.projectRoot, c.missionId) });
    expect(state().calls).toBe(0);
    await store(c);
    expect(fs.readdirSync(dir).filter((f) => /^[0-9a-f]{64}\.json$/.test(f))).toHaveLength(1);
    expect(state().calls).toBe(1);
  });

  // V5-20 #135
  it('an english prompt keeps its existing path with no english section in sol and no language line for the worker', async () => {
    const c = await vi('sess-a', EN_SHORT);
    const { text } = await sol(c);
    expect(text).toContain(EN_SHORT);
    expect(text).not.toContain(SECTION);
    const d = await worker(c, 'w1', 'T-1');
    expect(String(d.verdict?.additionalContext || '')).not.toContain('[language]');
  });

  // V5-20 #136
  it('a second session reads only its own english context and a concurrent reservation is refused to the second worker', async () => {
    const c = await vi();
    const first = await cli(c, 'normalize', '--prompt', 'P-1', '--reserve');
    expect(first.out).toMatch(/reserved normalization of P-1/);
    const second = await cli(c, 'normalize', '--prompt', 'P-1', '--reserve');
    expect(second.out).toMatch(/being produced by another worker; wait .* \(do not translate again\)/);
    await store(c);
    const other = await sol({ ...c, sessionKey: 'sess-b' });
    expect(other.text).not.toContain(SECTION);
    expect(other.text).not.toContain('Không được đổi tên cột số 1');
  });

  // V5-20 #138
  it('a stored record with another mission id or another digest is not served to any role', async () => {
    const c = await vi();
    await store(c);
    const p = listPrompts(c.projectRoot, c.missionId)[0];
    const f = path.join(missionDir(c.projectRoot, c.missionId), 'normalized', `${p.textSha256}.json`);
    const rec = JSON.parse(fs.readFileSync(f, 'utf8'));
    fs.writeFileSync(f, JSON.stringify({ ...rec, missionId: 'M-other' }));
    expect(getNormalized(c.projectRoot, c.missionId, p.textSha256)).toBeNull();
    expect(section((await sol(c)).text)).toContain('P-1: Vietnamese prompt — read the original above directly');
    fs.writeFileSync(f, JSON.stringify({ ...rec, sourceSha256: 'f'.repeat(64) }));
    expect(getNormalized(c.projectRoot, c.missionId, p.textSha256)).toBeNull();
    expect((await worker(c, 'w1', 'T-1')).verdict.additionalContext).not.toContain('English working representation of the same requirement');
  });

  // V5-20 #139
  it('the next caller receives either the verified english view or the precise outstanding command, never both', async () => {
    const c = await vi();
    const before = section((await sol(c)).text);
    expect(before).toContain('read the original above directly');
    expect(before).not.toContain('prerequisite');
    expect(before).not.toContain('Do not rename');
    await store(c);
    const after = section((await sol(c)).text);
    expect(after).toContain('001. Do not rename column 1');
    expect(after).not.toContain('prerequisite');
  });

  // V5-20 #137
  // V5-20 #337
  it('a changed requirement prompt invalidates reuse so the new digest is required again while the old view stays bound to its prompt', async () => {
    const c = await vi();
    await store(c);
    await captureStep({ projectRoot: c.projectRoot, payload: { prompt: VI2, session_id: c.sessionKey, ukit_harness: 'codex' } });
    const st = languageState({ projectRoot: c.projectRoot, missionId: c.missionId, prompts: listPrompts(c.projectRoot, c.missionId) });
    expect(st.prompts.map((x) => [x.promptId, x.path])).toEqual([['P-1', 'normalized'], ['P-2', 'required']]);
    const s = section((await sol(c)).text);
    expect(s).toContain('## P-1 English (normalized');
    expect(s).toContain('## P-2: Vietnamese prompt — read the original above directly (no translation step)');
  });

  // V5-20 #327
  it('matched english and vietnamese runs bind the same task and requirement scope and the worker gets the same english text', async () => {
    const v = await vi();
    await store(v);
    const e = await vi('sess-a', EN);
    const shape = async (c) => Object.values((await loadGraph(c)).state.tasks).map((t) => [t.id, t.reqIds]);
    expect(await shape(v)).toEqual(await shape(e));
    const dv = (await worker(v, 'w1', 'T-3')).verdict.additionalContext;
    const de = (await worker(e, 'w1', 'T-3')).verdict.additionalContext;
    expect(dv).toContain('- R-3 (P-1 English): 003. Do not rename column 3 in the report table and keep `src/reports/export.js`.');
    expect(de).toContain('- R-3 (P-1 169-244): Do not rename column 3 in the report table and keep `src/reports/export.js`');
    expect(de).not.toContain('[language]');
  });

  // V5-20 #334
  it('a failed normalization reports its actual error and exit status instead of a stored view', async () => {
    const c = await vi();
    fs.writeFileSync(path.join(c.projectRoot, 'empty.md'), '  \n');
    const empty = await cli(c, 'normalize', '--prompt', 'P-1', '--file', path.join(c.projectRoot, 'empty.md'));
    expect(empty).toEqual({ out: '[UKit] mission: normalize refused: empty', code: 1 });
    const missing = await cli(c, 'normalize', '--prompt', 'P-9', '--reserve');
    expect(missing).toEqual({ out: '[UKit] mission: prompt P-9 not found.', code: 1 });
    expect(section((await sol(c)).text)).toContain('read the original above directly');
  });

  // V5-20 #338
  it('a reservation alone does not count as the english view so every role keeps the prompt open', async () => {
    const c = await vi();
    expect((await cli(c, 'normalize', '--prompt', 'P-1', '--reserve')).code).toBe(0);
    const st = languageState({ projectRoot: c.projectRoot, missionId: c.missionId, prompts: listPrompts(c.projectRoot, c.missionId) });
    expect(st.prompts[0].path).toBe('pending');
    expect(st.prompts[0].path).not.toBe('normalized');
    expect(st.calls).toBe(0);
    expect(section((await sol(c)).text)).toContain('P-1: Vietnamese prompt — read the original above directly');
  });

  // V5-20 #339
  it('every normalize diagnostic names the next usable command for the owner workflow', async () => {
    const c = await vi();
    expect((await cli(c, 'normalize', '--prompt', 'P-1', '--reserve')).out).toContain('then run `ukit mission normalize --prompt P-1 --file <english.md>` (if the translation fails: `ukit mission normalize --prompt P-1 --release`)');
    expect((await cli(c, 'normalize', '--prompt', 'P-1', '--release')).out).toContain('the next `ukit mission normalize --prompt P-1 --reserve` may translate it');
    const stored = await store(c);
    expect(stored.out).toContain('English representation stored for P-1.');
    expect(stored.out).toContain('mapping 5/5 source block(s) mapped, 0 literal(s) missing');
  });
});
