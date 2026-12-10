#!/usr/bin/env node
// Owner report: copies the combined master verbatim and annotates every numbered requirement with its trace status.
//   node scripts/release/trace-report.mjs --master <UKit-v5-ALL-PROMPTS.txt> --out <report.txt> [--trace docs/release/v5-trace] [--extra <notes.md>]
// Status comes only from the committed ledger (docs/release/v5-trace/*.json), matched by row + id AND text-sha, so a
// requirement whose wording differs from the ledger is reported "KHÔNG ĐỐI CHIẾU ĐƯỢC" instead of borrowing a status.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { textSha, readRows } from './trace-master.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1]]] : a), []));
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const master = readFileSync(args.master, 'utf8');
const rows = new Map(readRows(path.resolve(root, args.trace ?? 'docs/release/v5-trace')).map((r) => [r.row, r]));
const LABEL = { done: 'ĐÃ XONG', partial: 'MỘT PHẦN', open: 'CHƯA LÀM', unmatched: 'KHÔNG ĐỐI CHIẾU ĐƯỢC' };
const REQ = /^(\d{3})\.\s+(\S.*)$/;

const lines = master.split(/\r?\n/);
let row = null;
const tally = new Map();
const bump = (r, s) => { const t = tally.get(r) ?? { done: 0, partial: 0, open: 0, unmatched: 0 }; t[s] += 1; tally.set(r, t); };
const body = [];
for (const line of lines) {
  const b = /BEGIN (V5-\d\d)/.exec(line); if (b) row = b[1];
  if (/END V5-20/.test(line)) row = null;
  if (/Capability #21: Universal Intelligent Verification Engine/.test(line)) row = 'UVE';
  body.push(line);
  const m = row && REQ.exec(line);
  if (!m) continue;
  const led = rows.get(row);
  const id = row === 'UVE' || !led?.idScheme?.startsWith('line') ? m[1] : `L${m[1]}`;
  const q = led?.requirements.find((r) => r.id === id);
  if (!q || q.textSha !== textSha(m[2])) { bump(row, 'unmatched'); body.push(`     ↳ [${LABEL.unmatched}] văn bản không khớp ledger (${row}/${id})`); continue; }
  bump(row, q.status);
  const ev = (q.evidence ?? []).map((k) => led.refs[k]).filter(Boolean);
  body.push(`     ↳ [${LABEL[q.status]}]${ev.length ? ` Bằng chứng: ${ev.slice(0, 3).join(' ; ')}${ev.length > 3 ? ` (+${ev.length - 3})` : ''}` : ''}`);
  if (q.status !== 'done') body.push(`       Còn thiếu: ${q.gap}`);
}

const head = ['='.repeat(100), 'BÁO CÁO TRẠNG THÁI UKit v5 — đối chiếu từng yêu cầu của file này', `Sinh lúc ${new Date().toISOString()} bởi scripts/release/trace-report.mjs từ docs/release/v5-trace (ledger), commit ${args.commit ?? 'UNKNOWN'}.`,
  'Quy ước: [ĐÃ XONG] = có commit/test cụ thể chứng minh · [MỘT PHẦN] = có hành vi + bằng chứng theo chủ đề, còn thiếu ghi ở "Còn thiếu" · [CHƯA LÀM] = chưa có hành vi giao được.',
  'Văn bản gốc của từng yêu cầu được giữ nguyên; dòng "↳" bên dưới là phần báo cáo.', '', 'TỔNG HỢP', '| Nhóm | Tổng | Đã xong | Một phần | Chưa làm | Không đối chiếu |', '|---|---:|---:|---:|---:|---:|'];
const sum = { done: 0, partial: 0, open: 0, unmatched: 0 };
for (const [r, t] of tally) { for (const k of Object.keys(sum)) sum[k] += t[k]; head.push(`| ${r} | ${t.done + t.partial + t.open + t.unmatched} | ${t.done} | ${t.partial} | ${t.open} | ${t.unmatched} |`); }
head.push(`| **Tổng** | ${sum.done + sum.partial + sum.open + sum.unmatched} | ${sum.done} | ${sum.partial} | ${sum.open} | ${sum.unmatched} |`, '');
if (args.extra) head.push(readFileSync(args.extra, 'utf8').trimEnd(), '');
head.push('='.repeat(100), '');
writeFileSync(args.out, `${[...head, ...body].join('\n')}\n`);
console.log(JSON.stringify({ out: args.out, ...sum }));
