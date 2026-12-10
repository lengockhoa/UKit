// @test-size medium
// V5-20 wave 9: semantic fidelity and literal checks of the English working view — the store-time mapping is the
// canonical evidence producer, its losses (exact literals, negation/mandatory/condition force, unmapped blocks) reach
// the CLI owner, the worker packet and the Sol packet, and the Vietnamese owner report is checked from current proof.
// Temp dirs only, no network.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { captureStep, dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { listPrompts } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { buildMapping, checkOwnerReport, forceOf, getNormalized, literalsOf } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

const adv = await import(pathToFileURL(path.join(path.resolve('template_project/.claude/ukit/runtime'), 'sol-advisor.mjs')).href);

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });

const VI = Array.from({ length: 5 }, (_, i) => `00${i + 1}. Không được đổi tên cột số ${i + 1} trong bảng báo cáo và giữ nguyên \`src/reports/export.js\`.`).join('\n');
const EN = Array.from({ length: 5 }, (_, i) => `00${i + 1}. Do not rename column ${i + 1} in the report table and keep \`src/reports/export.js\`.`).join('\n');
// block 002 drops the negation, block 004 drops the exact path literal; 001, 003 and 005 stay faithful
const LOSSY = EN.replace('002. Do not rename column 2', '002. Rename column 2').replace('004. Do not rename column 4 in the report table and keep `src/reports/export.js`.', '004. Do not rename column 4 in the report table and keep the export module.');

const cli = async (c, ...argv) => {
  const lines = []; process.exitCode = 0;
  await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey });
  const code = process.exitCode; process.exitCode = 0;
  return { out: lines.join('\n'), code };
};
async function vi(text = VI, sid = 's1') {
  const c = await setup(sid);
  await captureStep({ projectRoot: c.projectRoot, payload: { prompt: text, session_id: sid, ukit_harness: 'codex' } });
  const [p] = listPrompts(c.projectRoot, c.missionId);
  return { ...c, p };
}
const store = async (c, english) => { const f = path.join(c.projectRoot, 'en.md'); fs.writeFileSync(f, english); return cli(c, 'normalize', '--prompt', 'P-1', '--file', f, '--model', 'gpt-x'); };
const worker = (c, id, task) => dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, ukit_harness: 'codex', tool_input: { description: `worker ${id}`, prompt: 'Implement the bound task.', task_id: task } } });
const solSection = async (c) => ((await adv.buildAdvisorContext({ projectRoot: c.projectRoot, sessionId: c.sessionKey, stage: 'review', question: 'Is the plan right?', engine: 'codex' })).text.split('# ENGLISH WORKING REPRESENTATION')[1] || '').split('\n# ')[0];

describe('V5-20 store-time fidelity evidence for the English working view', () => {
  // V5-20 #101
  // V5-20 #110
  it('the stored record keeps per block source lines, source span, english lines, lost literals and lost force', async () => {
    const c = await vi();
    await store(c, LOSSY);
    const rec = getNormalized(c.projectRoot, c.missionId, c.p.textSha256);
    expect(rec.mapping).toHaveLength(5);
    expect(rec.mapping[1]).toMatchObject({ label: '002', src: [2, 2], en: [2, 2], missing: [], forceLost: ['negation'] });
    expect(rec.mapping[3]).toMatchObject({ label: '004', src: [4, 4], en: [4, 4], missing: ['`src/reports/export.js`'], forceLost: [] });
    const s = rec.mapping[2].srcSpan;
    expect(VI.slice(s.start, s.end)).toBe(VI.split('\n')[2]);
    expect(rec.coverage).toEqual({ sourceBlocks: 5, mapped: 5, unmapped: 0, missingLiterals: 1, forceLost: 1 });
  });

  // V5-20 #109
  // V5-20 #316
  it('the installed cli entry point prints the force and literal loss of each affected block to the owner', async () => {
    const c = await vi();
    const r = await store(c, LOSSY);
    expect(r.code).toBe(0);
    expect(r.out.split('\n')).toEqual([
      '[UKit] mission: English representation stored for P-1.',
      '[UKit] mission: mapping 5/5 source block(s) mapped, 1 literal(s) missing, 1 force marker(s) lost.',
      '[UKit]   - source lines 2-2 (002): force lost: negation',
      '[UKit]   - source lines 4-4 (004): missing `src/reports/export.js`',
    ]);
  });

  // V5-20 #114
  it('the cli diagnostic is derived from the stored record so its counts equal the persisted coverage', async () => {
    const c = await vi();
    const r = await store(c, LOSSY);
    const rec = getNormalized(c.projectRoot, c.missionId, c.p.textSha256);
    expect(rec.mappingMethod).toBe('deterministic-blocks-v1');
    const m = r.out.match(/mapping (\d+)\/(\d+) source block\(s\) mapped, (\d+) literal\(s\) missing, (\d+) force/);
    expect(m.slice(1).map(Number)).toEqual([rec.coverage.mapped, rec.coverage.sourceBlocks, rec.coverage.missingLiterals, rec.coverage.forceLost]);
  });

  // V5-20 #309
  it('the diagnostic list is capped at ten blocks while the coverage counts every lost literal', async () => {
    const src = Array.from({ length: 12 }, (_, i) => `${String(i + 1).padStart(3, '0')}. Giữ nguyên tệp \`lib/m${i + 1}.js\` trong gói.`).join('\n');
    const en = Array.from({ length: 12 }, (_, i) => `${String(i + 1).padStart(3, '0')}. Keep the module file in the package.`).join('\n');
    const c = await vi(src);
    const r = await store(c, en);
    expect(r.out).toContain('mapping 12/12 source block(s) mapped, 12 literal(s) missing.');
    expect(r.out.split('\n').filter((l) => l.startsWith('[UKit]   - source lines'))).toHaveLength(10);
    expect(getNormalized(c.projectRoot, c.missionId, c.p.textSha256).coverage.missingLiterals).toBe(12);
  });

  // V5-20 #116
  it('a faithful english view is ready with no loss lines and no fidelity warning in any role', async () => {
    const c = await vi();
    const r = await store(c, EN);
    expect(r.out).toBe('[UKit] mission: English representation stored for P-1.\n[UKit] mission: mapping 5/5 source block(s) mapped, 0 literal(s) missing.');
    expect((await worker(c, 'w1', 'T-2')).verdict.additionalContext).not.toContain('English view lost');
    expect(await solSection(c)).not.toContain('fidelity:');
  });

  // V5-20 #314
  it('reordered english blocks still pair by label and a dropped condition is reported as lost force', () => {
    const src = '001. Nếu bảng trống thì hiển thị `Không có dữ liệu`.\n002. Phải giữ nguyên cột `id`.';
    const en = '002. You must keep column `id` unchanged.\n001. Show `Không có dữ liệu` for the table.';
    const m = buildMapping(src, en);
    expect(m.mapping.map((x) => [x.label, x.en])).toEqual([['001', [2, 2]], ['002', [1, 1]]]);
    expect(m.mapping[0].forceLost).toEqual(['condition']);
    expect(m.mapping[1].forceLost).toEqual([]);
    expect(forceOf('Phải giữ nguyên nếu có thể, không đổi')).toEqual(['negation', 'mandatory', 'condition', 'optional']);
  });

  // V5-20 #119
  it('supported inputs keep their semantics: empty texts, a sentence final dot, a cut token and backticked force words', () => {
    expect(buildMapping('', '').coverage).toEqual({ sourceBlocks: 0, mapped: 0, unmapped: 0, missingLiterals: 0, forceLost: 0 });
    expect(buildMapping(null, undefined).mapping).toEqual([]);
    expect(literalsOf('Sửa tệp docs/guide.md.')).toEqual(['docs/guide.md']);
    expect(literalsOf(`dùng ${'a'.repeat(130)}.md`)).toEqual([]);
    expect(forceOf('chạy `--no-verify` rồi báo cáo')).toEqual([]);
  });

  // V5-20 #111
  it('a source block with no english partner is unmapped and its literals are checked against the whole english text', () => {
    const m = buildMapping('001. Giữ `a.js`.\n\n002. Giữ `b.js`.', '001. Keep `a.js` and `b.js`.');
    expect(m.mapping[1]).toMatchObject({ label: '002', en: null, missing: ['002'] });
    expect(buildMapping('001. Giữ `a.js`.\n\n002. Giữ `b.js`.', '001. Keep `a.js`.').mapping[1].missing).toEqual(['002', '`b.js`']);
    expect(m.coverage).toMatchObject({ sourceBlocks: 2, mapped: 1, unmapped: 1 });
  });
});

describe('V5-20 fidelity losses reach the worker and the reviewer', () => {
  it('a short vietnamese prompt is read directly by the advisor without a normalization prerequisite', async () => {
    const c = await vi('Sửa lỗi này.');
    const s = await solSection(c);
    expect(s).toContain('P-1: short Vietnamese prompt — read the original above directly; no normalization needed');
    expect(s).not.toContain('ukit mission normalize');
  });
  // V5-20 #108
  // V5-20 #317
  // V5-20 #307
  it('a worker on a block whose english lost force is warned and the original wins while a faithful block is served plain', async () => {
    const c = await vi();
    await store(c, LOSSY);
    const lossy = (await worker(c, 'w2', 'T-2')).verdict.additionalContext;
    expect(lossy).toContain('- R-2 (P-1 English): 002. Rename column 2 in the report table');
    expect(lossy).toContain('  ! R-2 English view lost force negation — the original excerpt above wins');
    expect(lossy).toMatch(/- R-2 \(P-1 \d+-\d+\): Không được đổi tên cột số 2/);
    const lit = (await worker(c, 'w4', 'T-4')).verdict.additionalContext;
    expect(lit).toContain('  ! R-4 English view lost literal(s) `src/reports/export.js` — the original excerpt above wins');
    const clean = (await worker(c, 'w3', 'T-3')).verdict.additionalContext;
    expect(clean).toContain('- R-3 (P-1 English): 003. Do not rename column 3');
    expect(clean).not.toContain('English view lost');
  });

  // V5-20 #115
  it('another session reviewing the mission sees the stored fidelity summary next to the english view', async () => {
    const c = await vi();
    await store(c, LOSSY);
    const s = await solSection({ ...c, sessionKey: 's1' });
    expect(s).toContain(`## P-1 English (normalized ${c.p.textSha256.slice(0, 12)}, model gpt-x; fidelity: 1 literal(s) missing, 1 force marker(s) lost, 0 block(s) unmapped — the original wins)`);
  });

  // V5-20 #117
  it('a record stored before coverage existed is still served with no fidelity claim either way', async () => {
    const c = await vi();
    const dir = path.join(missionDir(c.projectRoot, c.missionId), 'normalized');
    fs.mkdirSync(dir, { recursive: true });
    const old = buildMapping(VI, EN).mapping.map(({ forceLost, missing, ...rest }) => rest);
    fs.writeFileSync(path.join(dir, `${c.p.textSha256}.json`), JSON.stringify({ sourceSha256: c.p.textSha256, english: EN, mapping: old, model: 'old' }));
    const ctx = (await worker(c, 'w1', 'T-1')).verdict.additionalContext;
    expect(ctx).toContain('- R-1 (P-1 English): 001. Do not rename column 1');
    expect(ctx).not.toContain('English view lost');
    expect(await solSection(c)).toContain('## P-1 English (normalized ' + c.p.textSha256.slice(0, 12) + ', model old)\n');
  });
});

describe('V5-20 Vietnamese owner report checked from current proof', () => {
  const GOOD = 'Đã làm: thêm nút xuất `Xuất CSV`.\nĐã kiểm chứng: chạy `yarn vitest run tests/report.test.js`, 3/3 yêu cầu đạt.\nCần làm thêm: không có.';

  // V5-20 #213
  it('the reply check cli records its input, returns findings with exit one and writes no mission state', async () => {
    const c = await vi();
    const core = () => ['journal.jsonl', 'events.jsonl', 'graph.json', 'language.json'].map((n) => fs.readFileSync(path.join(missionDir(c.projectRoot, c.missionId), n), 'utf8'));
    const before = core();
    const f = path.join(c.projectRoot, 'report.md');
    fs.writeFileSync(f, 'Done: added the export button.');
    const r = await cli(c, 'reply-check', '--owner-report', '--literals', 'Xuất CSV', '--file', f);
    expect(r.code).toBe(1);
    expect(r.out).toContain('[UKit] mission reply-check: owner report wrong-language: report is en, delivery is vi');
    expect(r.out).toContain('[UKit] mission reply-check: owner report missing-section: Đã làm, Đã kiểm chứng, Cần làm thêm');
    expect(r.out).toContain('[UKit] mission reply-check: owner report literal-altered: Xuất CSV');
    expect(core()).toEqual(before);
  });

  // V5-20 #217
  it('a ledger the adapter has not verified yet stays visible as open and a report claiming nothing left is refused', async () => {
    const c = await setup('s-none');
    const r = await cli(c, 'reply-check', '--owner-report', 'Đã làm: sửa lỗi.\nĐã kiểm chứng: chạy kiểm thử.\nCần làm thêm: không có.');
    expect(r).toEqual({ out: '[UKit] mission reply-check: owner report open-items-hidden: ledger is unverified; 1 item(s) must stay under Cần làm thêm', code: 1 });
    const ok = await cli(c, 'reply-check', '--owner-report', 'Đã làm: sửa lỗi.\nĐã kiểm chứng: chạy kiểm thử.\nCần làm thêm: AC-1 chưa có bằng chứng kiểm chứng.');
    expect(ok.code).toBe(0);
  });

  // V5-20 #219
  it('the same report against the same evidence yields identical findings so unchanged results are reused', () => {
    const closure = { requirements: { satisfied: 2, total: 3 }, verdict: 'open', status: 'open', items: [{ id: 'R-3' }] };
    const a = checkOwnerReport({ reply: GOOD, requiredLiterals: ['Xuất CSV'], closure });
    const b = checkOwnerReport({ reply: GOOD, requiredLiterals: ['Xuất CSV'], closure });
    expect(a).toEqual(b);
    expect(a.findings.map((x) => x.code)).toEqual(['count-mismatch', 'open-items-hidden']);
  });

  // V5-20 #418
  it('a requirement count in the report must equal the closure ledger and open items must stay listed', () => {
    const closure = { requirements: { satisfied: 3, total: 3 }, verdict: 'closable', status: 'closable', items: [] };
    expect(checkOwnerReport({ reply: GOOD, requiredLiterals: ['Xuất CSV'], closure })).toEqual({ ok: true, findings: [] });
    const open = { requirements: { satisfied: 2, total: 3 }, verdict: 'open', status: 'open', items: [{ id: 'R-3' }] };
    const listed = GOOD.replace('3/3', '2/3').replace('Cần làm thêm: không có.', 'Cần làm thêm: R-3 cần chủ dự án chọn nhãn cuối.');
    expect(checkOwnerReport({ reply: listed, closure: open }).ok).toBe(true);
    expect(checkOwnerReport({ reply: GOOD, closure: open }).findings[0]).toEqual({ code: 'count-mismatch', detail: 'report 3/3, ledger 2/3' });
  });

  // V5-20 #407
  it('an npm release claim without a verified release record is flagged while a negated claim and a verified one pass', () => {
    const claim = `${GOOD}\nĐã publish lên npm bản @ngockhoale/ukit@5.2.40.`;
    expect(checkOwnerReport({ reply: claim, releases: [] }).findings.map((x) => x.code)).toEqual(['unobserved-release-claim']);
    expect(checkOwnerReport({ reply: claim, releases: [{ version: '5.2.40', verifiedRef: 'npm:5.2.40' }] }).ok).toBe(true);
    expect(checkOwnerReport({ reply: `${GOOD}\nChưa publish lên npm.`, releases: [] }).ok).toBe(true);
  });
});
