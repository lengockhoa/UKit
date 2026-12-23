#!/usr/bin/env node
// Final report of Capability 21 (the verification engine), sections A to R of UVE part 2, chapter 29. The record holds one
// owner sentence per claim and the ledger rows it rests on. A sentence is printed as verified only while every one of those
// rows is settled with evidence that resolves; otherwise it moves to section O. Numbers are always read from evidence files.
//   render  write the report        check  compare record, ledger and report (exit 1 on findings)
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NATIVE_TARGETS } from '../../src/native/prebuilds.js';
import { deliveryLine } from './final-report.mjs';
import { makeResolver } from './trace-master.mjs';

export const RECORD = 'docs/release/evidence/uve-final-report.json';
export const REPORT = 'docs/release/evidence/uve-final-report.vi.md';
export const LETTERS = 'ABCDEFGHIJKLMNOPQR'.split('');
const PARTS = ['UVE', 'UVE-P2'];
const KINDS = { estimate: 'Ước tính', limit: 'Giới hạn', future: 'Việc về sau' };
const json = (root, file) => JSON.parse(readFileSync(path.join(root, file), 'utf8'));
const settled = (r) => r?.status === 'done' || r?.status === 'na';
/** The rows this report itself closes: it cannot wait for them. */
const OWN = new Set(['L651', ...Array.from({ length: 19 }, (_, i) => `L${653 + i}`), 'L691']);

export function load(root) {
  const ledger = Object.fromEntries(PARTS.map((p) => {
    const doc = json(root, `docs/release/v5-trace/${p}.json`);
    return [p, { refs: doc.refs ?? {}, rows: new Map(doc.requirements.map((r) => [r.id, r])) }];
  }));
  return { record: json(root, RECORD), ledger };
}

/** "L021-L037 L564" means those rows of part 2; "UVE:" in front of an entry means part 1. */
export function rowsOf(ledger, text) {
  return text.split(/\s+/).filter(Boolean).flatMap((entry) => {
    const [part, span] = entry.startsWith('UVE:') ? ['UVE', entry.slice(4)] : ['UVE-P2', entry];
    const ids = [...ledger[part].rows.keys()];
    const [from, to = from] = span.split('-').map((id) => ids.indexOf(id));
    if (from < 0 || to < from) throw new Error(`no rows ${entry}`);
    return ids.slice(from, to + 1).map((id) => ({ part, id, row: ledger[part].rows.get(id) }));
  });
}
const refsOf = (ledger, { part, row }) => (row.evidence ?? []).map((k) => ledger[part].refs[k] ?? k);
export const waitingFor = (ledger, claim) => rowsOf(ledger, claim.rows).filter((r) => !settled(r.row)).map((r) => (r.part === 'UVE' ? `UVE:${r.id}` : r.id));

/** A pointer step such as [item=UVE-P2:L549] picks the list entry with that field. */
export const at = (doc, pointer) => pointer.split('/').slice(1).reduce((o, k) => {
  const [, field, want] = /^\[(\w+)=(.+)\]$/.exec(k) ?? [];
  return field ? o?.find?.((x) => String(x[field]) === want) : o?.[k];
}, doc);
export function readValue(root, f) {
  const v = at(json(root, f.record), f.at);
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`no number at ${f.record} ${f.at}`);
  return v * (f.times ?? 1) / (f.div ?? 1);
}
const num = (n) => {
  const [whole, part] = String(Number(n.toFixed(Math.abs(n) < 1 ? 3 : 1))).split('.');
  return whole.replace(/\B(?=(\d{3})+$)/g, '.') + (part ? `,${part}` : '');
};
export const fill = (root, c) => c.vi.replace(/\{(\w+)\}/g, (_, name) => num(readValue(root, c.figures?.[name] ?? {})));

export function verdict(root, state = load(root)) {
  const { record, ledger } = state;
  const open = PARTS.flatMap((p) => [...ledger[p].rows.values()].filter((r) => !settled(r) && !(p === 'UVE-P2' && OWN.has(r.id))).map((r) => `${p}:${r.id}`));
  const version = json(root, 'package.json').version;
  const published = json(root, record.delivery).version === version && deliveryLine(root, record, version).includes('đã có trên npm');
  return { pass: !open.length && published, open, published, version };
}

const tableOf = (root, t) => [`| ${t.columns.join(' | ')} |`, `|${t.columns.map(() => '---').join('|')}|`,
  ...t.lines.map((l) => `| ${l.map((c) => (typeof c === 'string' ? c : c.at ? `${num(readValue(root, c))} ${c.unit ?? ''}`.trim() : fill(root, c))).join(' | ')} |`)];

function computed(root, state, letter, waiting) {
  const { record, ledger } = state;
  const v = verdict(root, state);
  const d = json(root, record.delivery);
  if (letter === 'A') {
    return PARTS.map((p, i) => {
      const rows = [...ledger[p].rows.values()];
      const by = (s) => rows.filter((r) => r.status === s).length;
      return `- Phần ${i + 1}: ${num(rows.length)} điều kiện, ${num(by('done'))} đạt, ${num(by('na'))} không áp dụng (có lý do), ${num(rows.length - by('done') - by('na'))} còn mở.`;
    });
  }
  if (letter === 'C') return record.files.map((f) => `- \`${f.path}\`: ${f.vi}`);
  if (letter === 'F') {
    const { platforms } = json(root, record.platforms);
    return ['| Hệ máy | Trạng thái | Cách kiểm |', '|---|---|---|', ...NATIVE_TARGETS.map(({ key }) => `| ${key} | ${platforms[key]?.status === 'verified' ? 'đã chạy thật' : 'chưa kiểm chứng'} | ${platforms[key]?.vi ?? ''} |`)];
  }
  if (letter === 'O') return waiting.map((w) => `- Chưa kết luận được câu "${w.vi}" vì còn điều kiện mở: ${w.open.join(', ')}.`);
  if (letter === 'P') return [`- Bản mới nhất có hồ sơ phát hành: ${d.version}, tag \`${d.source.tag}\`, commit \`${d.source.commit}\`.`, `- Kiểm tra trước phát hành trên đúng commit đó: ${d.source.verified.phases} bước, kết quả ${d.source.verified.result}. Duyệt độc lập: ${d.source.review.verdict}.`];
  if (letter === 'Q') return [`- ${deliveryLine(root, record)}`, `- Trên npm: bản ${d.registry.version}, lúc ${d.registry.publishedAt}, mã toàn vẹn \`${d.registry.integrity}\`.`];
  if (letter === 'R') {
    return [v.pass ? `**PASS** cho bản ${v.version}.` : `**CHƯA PASS** cho bản ${v.version}: ${[v.open.length ? `còn ${v.open.length} điều kiện mở` : '', v.published ? '' : 'bản này chưa được xác nhận trên npm'].filter(Boolean).join('; ')}.`];
  }
  return [];
}

export function render(root, state = load(root)) {
  const { record, ledger } = state;
  const resolve = makeResolver(root);
  const proven = (c) => rowsOf(ledger, c.rows).some((r) => refsOf(ledger, r).some((ref) => ref.startsWith('test:') && resolve(ref).ok));
  const claims = record.sections.flatMap((s) => s.claims ?? []);
  const waiting = claims.filter((c) => waitingFor(ledger, c).length || !proven(c)).map((c) => ({ claim: c, vi: fill(root, c), open: waitingFor(ledger, c) }));
  const out = ['# UKit V5, Capability 21: báo cáo cuối của bộ máy kiểm tra', '',
    'Câu không có nhãn là kết quả đã kiểm chứng: mọi điều kiện đứng sau nó đã đóng bằng ca test chạy được. Ước tính, giới hạn và việc về sau luôn có nhãn riêng.'];
  for (const s of record.sections) {
    out.push('', `## ${s.id}. ${s.title}`, '', ...computed(root, state, s.id, waiting));
    for (const c of s.claims ?? []) if (!waiting.some((w) => w.claim === c)) out.push(`- ${fill(root, c)}`);
    for (const n of s.notes ?? []) out.push(`- ${KINDS[n.kind]}: ${fill(root, n)}`);
    for (const t of s.tables ?? []) out.push('', `${fill(root, t)}:`, '', ...tableOf(root, t));
  }
  return `${out.join('\n').replace(/\n{3,}/g, '\n\n')}\n`;
}

export function check(root, state = load(root)) {
  const { record, ledger } = state;
  const bad = [];
  const attempt = (name, fn) => { try { fn(); } catch (e) { bad.push(`${name}: ${e.message}`); } };
  if (record.sections.map((s) => s.id).join('') !== LETTERS.join('')) bad.push('the sections are not A to R in order');
  for (const s of record.sections) {
    for (const c of s.claims ?? []) attempt(`${s.id}: ${c.vi.slice(0, 50)}`, () => { rowsOf(ledger, c.rows); fill(root, c); });
    for (const n of s.notes ?? []) {
      attempt(`${s.id}: ${n.vi.slice(0, 50)}`, () => {
        fill(root, n);
        if (!KINDS[n.kind]) throw new Error(`unknown kind ${n.kind}`);
        if (!readFileSync(path.join(root, n.source), 'utf8').includes(n.quote)) throw new Error(`${n.source} does not say "${n.quote}"`);
      });
    }
    for (const t of s.tables ?? []) attempt(`${s.id}: ${t.vi}`, () => { fill(root, t); tableOf(root, t); });
  }
  for (const f of record.files) if (!existsSync(path.join(root, f.path))) bad.push(`missing ${f.path}`);
  if (bad.length) return bad;
  const report = existsSync(path.join(root, REPORT)) ? readFileSync(path.join(root, REPORT), 'utf8') : '';
  if (report !== render(root, state)) bad.push('the report is not the one the record renders to');
  return bad;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = process.cwd();
  if (process.argv[2] === 'render') { writeFileSync(path.join(root, REPORT), render(root)); console.log(REPORT); } else if (process.argv[2] === 'check') {
    const bad = check(root);
    for (const b of bad) console.log(b);
    process.exitCode = bad.length ? 1 : 0;
  } else { console.log('Usage: uve-final-report.mjs render|check'); process.exitCode = 2; }
}
