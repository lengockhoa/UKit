#!/usr/bin/env node
// Final V5 report. The record (docs/release/evidence/v5-final-report.json) holds one owner sentence per claim and the test
// refs that prove it; the Vietnamese report is rendered from it, so a number is always read from its evidence file.
//   render  write the report            run <dir>  store the result of the cited test files from a suite run on GitHub
//   check   compare record, ledger, report and stored run (exit 1 on findings)
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readParts } from '../../.github/ci/full-suite/suite.mjs';
import { makeResolver } from './trace-master.mjs';

export const RECORD = 'docs/release/evidence/v5-final-report.json';
export const REPORT = 'docs/release/evidence/v5-final-report.vi.md';
export const RUN = 'docs/release/evidence/v5-final-report-run.json';
const CASES = 'docs/release/evidence/v5-acceptance-map.json';
const LEVELS = { live: 'phiên AI thật', installed: 'bản cài đặt', registry: 'gói lấy từ npm', replay: 'tình huống phát lại' };
const NAMES = {
  '01': 'Tiếp nhận yêu cầu', '02': 'Goal và tự nối tiếp', '03': 'Tự quyết định trong lúc làm', '04': 'Điều phối nhiều agent', '05': 'Vai trò và model',
  '06': 'Skill và quy tắc', '07': 'Sol góp ý', '08': 'Giữ việc qua phiên và nén ngữ cảnh', '09': 'STOP và quyền', 10: 'Kiểm tra và báo cáo',
  11: 'Cập nhật và phát hành', 12: 'Hoàn tất có kiểm chứng nhanh hơn', 13: 'Gọn mã nguồn và bộ test', 14: 'Lựa chọn của chủ dự án', 15: 'Tốc độ và phạm vi', 16: 'Rust và native',
  17: 'Ghi nhớ', 18: 'Tìm và sửa mã nguồn', 19: 'Chẩn đoán', 20: 'Ngôn ngữ',
};
const CLAUSE = { owner: 'nội dung của chủ dự án', compat: 'tương thích', permission: 'quyền', exclusion: 'ngoài phạm vi' };
const settled = (r) => r?.status === 'done' || r?.status === 'na';
const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const json = (root, file) => JSON.parse(readFileSync(path.join(root, file), 'utf8'));
const pad = (n) => String(n).padStart(3, '0');

export function load(root) {
  const record = json(root, RECORD);
  const ledger = {};
  for (let i = 1; i <= 20; i += 1) {
    const ws = String(i).padStart(2, '0');
    const doc = json(root, `docs/release/v5-trace/V5-${ws}.json`);
    ledger[ws] = { refs: doc.refs ?? {}, rows: Object.fromEntries(doc.requirements.map((r) => [r.id, r])) };
  }
  return { record, ledger, cases: json(root, CASES).cases };
}

/** Rows a claim rests on: its Verify section, and for the combined row 493 the matching Implement section too. */
export const sectionOf = (claim) => {
  const from = Number(claim.proves);
  const rows = Array.from({ length: 20 }, (_, i) => pad(from + i));
  return claim.row === '493' ? [...rows, ...Array.from({ length: 20 }, (_, i) => pad(from - 200 + i))] : rows;
};
export const openRows = (ledger, claim) => sectionOf(claim).filter((id) => !settled(ledger[claim.ws].rows[id]));
const refsOf = (ledger, ws, id) => (ledger[ws].rows[id]?.evidence ?? []).map((k) => ledger[ws].refs[k] ?? k);
const testFile = (ref) => (/^test:([^#]+)#/.exec(ref) ?? [])[1];

const caseTests = (c) => c.clauses.flatMap((k) => k.tests);

export function citedRefs({ record, ledger, cases }) {
  return [...new Set([
    ...record.claims.flatMap((c) => c.refs),
    ...cases.flatMap((c) => caseTests(c).map((t) => `test:${t.file}#${t.title}`)),
    ...[...record.kept, ...record.noTiming].flatMap((k) => refsOf(ledger, ...k.row.replace('V5-', '').split(':'))),
  ])];
}
export const citedFiles = (state) => [...new Set(citedRefs(state).map(testFile).filter(Boolean))].sort();

const at = (doc, pointer) => pointer.split('/').slice(1).reduce((o, k) => o?.[k], doc);
/** One pointer gives its value; several (single runs) give the middle one and the range. */
export function readFigure(doc, pointers) {
  const values = [pointers].flat().map((p) => at(doc, p));
  if (!values.length || values.some((v) => typeof v !== 'number' || !Number.isFinite(v))) throw new Error(`no number at ${[pointers].flat().join(', ')}`);
  const sorted = [...values].sort((a, b) => a - b);
  return { value: sorted[Math.floor(sorted.length / 2)], range: values.length > 1 ? [sorted[0], sorted.at(-1)] : null };
}
const num = (n) => String(Number(n.toFixed(n < 1 ? 3 : n < 1000 ? 1 : 0))).replace('.', ',');
const figure = (f, unit) => `${num(f.value)} ${unit}${f.range ? ` (${num(f.range[0])} đến ${num(f.range[1])})` : ''}`;

/** Published only when the registry record of this very version says so. */
export function deliveryLine(root, record, version = json(root, 'package.json').version) {
  const d = json(root, record.delivery);
  const ok = d.registry.latest === d.version && d.registry.integrity === d.packed.integrity && d.source.onOrigin === d.source.commit && d.source.review.verdict === 'APPROVED';
  if (!ok) return `Trạng thái phát hành: chưa xác nhận được bản ${d.version}.`;
  return d.version === version ? `Trạng thái phát hành: bản ${version} đã có trên npm, khớp với mã nguồn đã kiểm tra và duyệt.` : `Trạng thái phát hành: bản ${version} chưa phát hành trên npm; bản gần nhất đã xác nhận trên npm là ${d.version}.`;
}

export function render(root, state = load(root)) {
  const { record, ledger, cases } = state;
  const all = Object.values(ledger).flatMap((w) => Object.values(w.rows));
  const by = (s) => all.filter((r) => r.status === s).length;
  const left = all.length - by('done') - by('na');
  const out = ['# UKit V5: báo cáo cuối cho 20 nhóm việc', '',
    'Mỗi câu dưới đây dẫn tới các ca test đã chứng minh nó; danh sách ca test nằm trong file dữ liệu đi kèm báo cáo.', '',
    '## Đã làm', '', `Trong ${all.length} điều kiện có ${by('done')} điều kiện đạt và ${by('na')} điều kiện không áp dụng, kèm lý do.`];
  const waiting = [];
  for (const ws of Object.keys(ledger).sort()) {
    const claims = record.claims.filter((c) => c.ws === ws);
    const ready = claims.filter((c) => !openRows(ledger, c).length);
    waiting.push(...claims.filter((c) => openRows(ledger, c).length));
    const source = record.sources.find((s) => s.ws === ws);
    const kept = record.kept.filter((k) => k.ws === ws);
    if (!ready.length && !source && !kept.length) continue;
    out.push('', `### V5-${ws} ${NAMES[ws]}`, '');
    for (const c of ready) out.push(`- ${c.vi}`);
    if (source) out.push(`- Mã nguồn \`${source.source}\`, được gọi từ \`${source.caller}\` qua ${source.command}.`);
    for (const k of kept) out.push(`- Giữ nguyên (${CLAUSE[k.clause]}): ${k.vi}`);
  }
  out.push('', '## Đã kiểm chứng', '');
  const run = existsSync(path.join(root, RUN)) ? json(root, RUN) : null;
  out.push(run ? `- ${run.files.length} file test được dẫn trong báo cáo đã chạy: ${run.passed} ca đạt, ${run.failed} ca hỏng, trên ${run.platform}.` : '- Chưa có lượt chạy chung cho các ca test được dẫn.');
  out.push('', 'Các tình huống nghiệm thu, với số ca test theo mức bằng chứng:', '', '| Tình huống | Bằng chứng | Giới hạn |', '|---|---|---|');
  for (const c of record.cases) {
    const levels = caseTests(cases.find((x) => x.id === c.id)).map((t) => t.level);
    out.push(`| ${c.id} ${c.vi} | ${Object.keys(LEVELS).filter((l) => levels.includes(l)).map((l) => `${levels.filter((x) => x === l).length} ${LEVELS[l]}`).join(', ')} | ${c.limit ?? ''} |`);
  }
  out.push('', deliveryLine(root, record));
  out.push('', 'Số đo trước và sau:', '', '| Nhóm | Đo gì | Trước | Sau |', '|---|---|---|---|');
  for (const m of record.measurements) {
    const doc = json(root, m.record);
    for (const r of m.rows) out.push(`| ${m.ws.map((w) => `V5-${w}`).join(', ')} | ${r.what} | ${r.beforeName}: ${figure(readFigure(doc, r.before), r.unit)} | ${r.afterName}: ${figure(readFigure(doc, r.after), r.unit)} |`);
  }
  out.push('', 'Điều kiện của từng phép đo:', '');
  for (const m of record.measurements) out.push(`- ${m.ws.map((w) => `V5-${w}`).join(', ')}: ${m.workload}; ${m.conditions}.`);
  out.push(`- ${record.noTiming.map((n) => `V5-${n.ws}`).join(', ')}: không tuyên bố nhanh hơn; phần so sánh với bản trước là so sánh hành vi.`);
  out.push('', 'Giới hạn và phần chưa đo:', '');
  for (const l of record.limits) out.push(`- V5-${l.ws} ${NAMES[l.ws]}: ${l.vi}`);
  out.push('', '## Cần làm thêm', '');
  for (const c of record.choices) out.push(`- Chờ chủ dự án chọn: ${c}`);
  if (left) out.push(`- Còn ${left} điều kiện chưa đủ bằng chứng.`);
  for (const c of waiting) out.push(`- V5-${c.ws}: chưa kết luận được câu "${c.vi}" vì còn điều kiện mở: ${openRows(ledger, c).join(', ')}.`);
  if (!left) out.push('- Mọi điều kiện của 20 nhóm đã đóng.');
  return `${out.join('\n')}\n`;
}

export function check(root, state = load(root)) {
  const { record, ledger, cases } = state;
  const bad = [];
  const resolve = makeResolver(root);
  for (const c of record.claims) {
    const name = `V5-${c.ws}:${c.row} (${c.proves})`;
    const section = new Set(sectionOf(c).flatMap((id) => refsOf(ledger, c.ws, id)));
    if (!c.refs.length) bad.push(`${name}: no evidence`);
    for (const ref of c.refs) {
      if (!resolve(ref).ok) bad.push(`${name}: evidence does not resolve: ${ref}`);
      else if (!section.has(ref)) bad.push(`${name}: evidence is not in the section it proves: ${ref}`);
    }
    if (settled(ledger[c.ws].rows[c.row]) && openRows(ledger, c).length) bad.push(`${name}: closed while ${openRows(ledger, c).join(' ')} is open`);
  }
  for (const c of cases) {
    const row = record.cases.find((x) => x.id === c.id);
    if (!row) bad.push(`${c.id}: not in the report`);
    else if (Boolean(row.limit) !== Boolean(c.open)) bad.push(`${c.id}: the limit in the map and in the report differ`);
    for (const t of caseTests(c)) if (!LEVELS[t.level] || !resolve(`test:${t.file}#${t.title}`).ok) bad.push(`${c.id}: evidence does not resolve: ${t.file} ${t.title}`);
  }
  for (const l of record.limits) if (!existsSync(path.join(root, l.record))) bad.push(`V5-${l.ws}: missing ${l.record}`);
  for (const s of record.sources) {
    const files = [s.source, s.caller].filter((f) => !existsSync(path.join(root, f)));
    if (files.length) bad.push(`V5-${s.ws}: missing ${files.join(', ')}`);
    else if (!readFileSync(path.join(root, s.caller), 'utf8').includes(path.basename(s.source))) bad.push(`V5-${s.ws}: ${s.caller} does not call ${s.source}`);
  }
  for (const k of [...record.kept, ...record.noTiming]) {
    const [ws, id] = k.row.replace('V5-', '').split(':');
    if (ledger[ws].rows[id]?.status !== 'done') bad.push(`${k.row}: cited but not done`);
  }
  for (const m of record.measurements) {
    try { const doc = json(root, m.record); for (const r of m.rows) { readFigure(doc, r.before); readFigure(doc, r.after); } } catch (e) { bad.push(`${m.record}: ${e.message}`); }
  }
  const report = existsSync(path.join(root, REPORT)) ? readFileSync(path.join(root, REPORT), 'utf8') : '';
  if (!bad.length && report !== render(root, state)) bad.push('the report is not the one the record renders to');
  bad.push(...checkRun(root, state));
  return bad;
}

/** The stored run must cover every cited file, unchanged since, with at least one case and no failure. */
export function checkRun(root, state = load(root)) {
  if (!existsSync(path.join(root, RUN))) return ['no stored run of the cited tests'];
  const run = json(root, RUN);
  const by = new Map(run.files.map((f) => [f.file, f]));
  return citedFiles(state).flatMap((file) => {
    const r = by.get(file);
    if (!r) return [`${file}: not in the stored run`];
    if (!r.passed || r.failed) return [`${file}: ${r.passed} passed, ${r.failed} failed`];
    return sha(path.join(root, file)) === r.sha256 ? [] : [`${file}: changed after the stored run`];
  });
}

/** Stores what a whole-suite run on GitHub (suite.mjs, its --out folder) says about the cited files. Nothing is tested here. */
export function storeRun(root, dir, state = load(root)) {
  const files = citedFiles(state);
  if (!files.length) throw new Error('the record cites no test file');
  const summary = JSON.parse(readFileSync(path.join(dir, 'summary.json'), 'utf8'));
  // A part the first run never gave a machine is read from the rescue run, the way suite.mjs reads it (runs.json).
  let runs = []; try { runs = JSON.parse(readFileSync(path.join(dir, 'runs.json'), 'utf8')); } catch { /* one run */ }
  const from = (name) => (runs[0]?.never?.includes(name) ? runs.slice(1).filter((r) => r.done?.includes(name)).map((r) => path.join(dir, String(r.dir))).at(-1) : null) ?? dir;
  const picked = readParts(dir, summary.parts);
  const parts = summary.parts.map((name, i) => ({ ...picked[i], machine: JSON.parse(readFileSync(path.join(from(name), name, 'machine.json'), 'utf8')) }));
  const other = parts.filter((p) => p.head !== summary.head || !p.report);
  if (other.length) throw new Error(`no result for ${summary.head} from ${other.map((p) => p.part).join(' ')}`);
  const results = parts.flatMap((p) => p.report.testResults);
  const rows = files.map((file) => {
    const own = results.filter((t) => t.name === file); const names = (status) => new Set(own.flatMap((t) => t.assertionResults.filter((a) => a.status === status).map((a) => a.fullName))).size;
    const at = execFileSync('git', ['show', `${summary.head}:${file}`], { cwd: root, timeout: 15000, maxBuffer: 1 << 26 });
    return { file, passed: names('passed'), failed: names('failed') + (own.some((t) => t.status === 'failed' && !t.assertionResults.length) ? 1 : 0), sha256: createHash('sha256').update(at).digest('hex') };
  });
  const times = results.flatMap((t) => [t.startTime, t.endTime]).filter(Number.isFinite); const total = (k) => rows.reduce((n, r) => n + r[k], 0);
  const machines = [...new Set(parts.map((p) => `${p.machine.platform} ${p.machine.arch}`))].sort().join(' và ');
  const run = { kind: 'ukit-v5-final-report-run', candidate: summary.head, githubRun: summary.run, startedAt: new Date(Math.min(...times)).toISOString(), endedAt: new Date(Math.max(...times)).toISOString(), platform: `GitHub Actions (${machines}, Node ${parts[0].machine.node})`, passed: total('passed'), failed: total('failed'), files: rows };
  writeFileSync(path.join(root, RUN), `${JSON.stringify(run, null, 1)}\n`);
  return run;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = process.cwd();
  const verb = process.argv[2];
  if (verb === 'render') { writeFileSync(path.join(root, REPORT), render(root)); console.log(REPORT); } else if (verb === 'files') console.log(citedFiles(load(root)).join('\n'));
  else if (verb === 'run' && process.argv[3]) {
    const r = storeRun(root, path.resolve(process.argv[3]));
    for (const f of r.files.filter((x) => x.failed || !x.passed)) console.log(`${f.file}: ${f.passed} passed, ${f.failed} failed`);
    console.log(`${r.files.length} files, ${r.passed} passed, ${r.failed} failed`);
    process.exitCode = r.failed ? 1 : 0;
  } else if (verb === 'check') {
    const bad = check(root);
    for (const b of bad) console.log(b);
    process.exitCode = bad.length ? 1 : 0;
  } else { console.log('Usage: final-report.mjs render|files|run <suite dir>|check'); process.exitCode = 2; }
}
