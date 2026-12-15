#!/usr/bin/env node
// Triage of the v5 trace ledger: every requirement that is not done / n/a gets ONE class saying what kind of
// evidence would close it, from its recorded gap. This is a planning
// aid, not proof: it never changes a status. Output: docs/release/v5-trace-classification.{json,md}.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readRows, DEFAULT_OUT } from './trace-master.mjs';

export const CLASSES = {
  owner: 'Chỉ owner quyết: câu quy trình/ứng xử của agent, tiêu đề, bước báo cáo — không có sản phẩm nào chứng minh được; owner chốt n/a có lý do, hoặc chỉ định bằng chứng chấp nhận',
  uve: 'UVE/UVE-P2 mới có bằng chứng theo chủ đề — cần test riêng cho từng dòng (kiểm chứng bằng test)',
  test: 'Kiểm chứng được bằng test trong repo — thiếu test khẳng định đúng câu đó',
  live: 'Cần chạy thật: dự án cài thật, registry npm, host Claude Code/Codex/omp, CI nhiều hệ điều hành, hoặc một chu kỳ release thật',
  report: 'Báo cáo / bản ghi bằng chứng: báo cáo cuối tiếng Việt, tiêu chí hoàn thành, hoặc bản ghi "chạy gì, ở đâu, kết quả gì" cho từng câu — sinh được từ ledger + mission journal, owner xác nhận mẫu',
  measure: 'Cần đo đạc: hiệu năng, độ trễ, benchmark, eval độc lập — chạy nhiều lần, ghi số thật',
  limit: 'Giới hạn kỹ thuật đã biết — cần làm thêm sản phẩm, hoặc owner chấp nhận giới hạn đó',
  unclassified: 'Chưa phân loại được từ gap đã ghi — cần đọc tay',
};
export const CLASS_ORDER = ['owner', 'report', 'uve', 'test', 'live', 'measure', 'limit', 'unclassified'];

// First matching rule wins. Each rule tests the recorded gap with quoted requirement text removed, so a word inside
// the quoted requirement ("…process…" or '…process…') never decides the class.
const RULES = [
  // A real release cycle (npm/Git/registry/installed consumer) closes these, as batch 13 did for the delivery block.
  ['live', (g) => /release cycle|release-state sentence|installed-consumer\/registry|\(npm\/Git\/registry\/consumer\)/i.test(g)],
  // Per-row Vietnamese final report / definition-of-done: one report generated from the ledger can serve many rows.
  ['report', (g) => /\b(final[- ]report|vietnamese (final )?(report|summary)|definition[- ]of[- ]done|DoD|owner summary|done-criteria)\b/i.test(g)],
  ['owner', (g) => /\b(process|conduct|intake|hand-?off sentence|heading|section heading|evidence-hygiene|agent action|agent conduct)\b/i.test(g) && !/\bmeasur/i.test(g)],
  ['owner', (g) => /\bbaseline\/(investigation|reproduction) step\b|baseline only in the Sol plan|owner publication grant removed by policy/i.test(g)],
  ['owner', (g) => /\bgeneric (owner-turn|engineering-practice|optimization-choice|test-suite feedback|native-path) (obligation|clause)|\bpolicy item\b|evidence-recording\/reporting sentence|section-level verification claim|identification of canonical source/i.test(g)
    && !/\b(live|installed|real|authentic|measur\w*)\b/i.test(g)],
  ['owner', (g) => /\bbaseline procedure for the agent\b|\bgeneric [\w-]+ obligation\b(?!.*\bno direct test\b)/i.test(g)],
  ['report', (g) => /\bmatched final Vietnamese reports\b/i.test(g)],
  ['uve', (g) => /Theme-level UVE coverage only/i.test(g)],
  // Known design limits stated with a measurement must not fall into "measure": the number is already recorded.
  ['limit', (g) => /\b(rejected by measurement|stays off by default|OPEN on all|not the execution controller|plan authority only|ML not adopted)\b/i.test(g)],
  ['measure', (g) => /\b(measur\w*|benchmark|latency|wall-?time|p50|p95|slowdown|live independent eval|mutation harness|tradeoffs?|optimization choice|repeatability|baseline-versus-candidate|proof parity|profile)\b/i.test(g)],
  ['live', (g) => /\b(live|installed|consumer|registry|real (host|release|stalled|run)|integrated|end-to-end|journey|on the exact candidate|exact integrated|post-integration|consolidated verification|non-darwin|only darwin|windows|linux|power-loss|restart|compaction\/reconnect|failure-injection run|cold rebuild|fault campaign)\b/i.test(g)],
  ['limit', (g) => /\b(not sub-linear|JS\/TS[- ]only|JS-side only|import graph JS\/TS only|no snapshot stress|no incremental|no declared network|stays off by default|only on the opt-in|rejected by measurement|plan authority only|not the execution controller|OPEN on all|not reproduced|production runner (invokes|does not)|code execution only|no production runner)\b/i.test(g)],
  ['limit', (g) => /\b(it\.todo|not implemented|does not (invoke|retain|reset|carry|request)|are not recorded|no rule forces|only via|only with explicit|tested only in isolation|in isolation, but|no schema\/migration trigger|not carried)\b/i.test(g)],
  // Evidence-record obligations: "record X / keep evidence / no artifact lists Y" — a per-row evidence record closes them.
  ['report', (g) => /\b(agent step|investigation step|no recorded evidence artifact|no diff-scope check|no record (of|keeps|ties|states|carries|identifying|verifying|separating)|no artifact (records|lists|shows|defines|proves|reports|establishing)|no review record|no task-record entry|no link of this proof|no statement of|no claim-to-evidence|no (VN-N )?outcome record|no visible missing-observation|no inapplicable-case record|no per-case (acceptance record|link)|recorded in acceptance matrix doc only|named in doc only|no named canonical evidence producer|no persisted continuation record|no captured candidate)\b/i.test(g)],
  ['live', (g) => /\b(fake codex|stub reviewer|real (invocation|plugin|runtime|predecessor|published|command|sol|external|caller|packet|durable|recovery|appendix)|fixtures? only|fixture-only|in fixtures only|hook boundary|supported update path|disposable (install|environment|supported)|synthetic launch|no native goal|real supported caller|authentic)\b/i.test(g)],
  ['owner', (g) => /\bworkstream header: aggregate outcome\b|\bnot applicable by design\b|\bcrosswalk instruction\b/i.test(g)],
  ['measure', (g) => /\bno recorded baseline\b|\bcomparison\b|\bsingle run per mode\b/i.test(g)],
  ['live', (g) => /\b(darwin-x\d+|musl|per-OS|real verified host path|host path|host-reported)\b/i.test(g)],
  ['test', (g) => /\bno [\w\s/-]{0,40}\btest\b/i.test(g)],
  ['test', (g) => /\b(not covered|not exercised|not (directly )?tested|no discriminating|no case for|no regression|no inventory|not shown|not enumerated|not guarded|not checked|no assertion|not specific|none (is )?specific|none targets|not applied|not resolved|not recorded|not in the pack|not counted|not separated|not identified|not inspected|not persist|not disambiguated|not mapped|not seeded|does not exist|not reached|not captured|not queued)\b|\bnot\b.*\b(tested|asserted)\b/i.test(g)],
  ['test', (g) => /\b(not (separately )?tested|not asserted|not demonstrated|never exercised|not proven|no proof|no check|no evidence|theme[- ]level|audit downgrade|not (inventoried|defined)|only shows?|shown (for|on) (a|one))\b/i.test(g)],
  ['test', (g) => /\b(no test|not pin|no (repo |dedicated |specific )?test|test of the named behaviour|does not cover|do not prove|no direct proof|not directly covered|as a distinct case|no line-specific|only theme-level|reviewer downgrade|tested in isolation|not tested|no inspection|no steering|matched-language|no lean pass|native adapter|gap not described|no per-requirement evidence|narrower path|fixture evidence only|not proven|not established)\b/i.test(g)],
];

export function classify(gap = '') {
  const g = `${gap}`.replace(/"[^"]*"/g, '"…"').replace(/'[^']{12,}'/g, "'…'");
  for (const [cls, test] of RULES) if (test(g)) return cls;
  return 'unclassified';
}

// Group key: the gap with quoted text, numbers and long tails normalised, so identical reasons cluster.
export const groupOf = (gap = '') => `${gap}`.replace(/"[^"]*"/g, '"…"').replace(/\d+/g, 'N').replace(/\s+/g, ' ').trim().slice(0, 140);

export function classifyRows(rows) {
  const items = [];
  for (const r of rows) {
    for (const q of r.requirements) {
      if (q.status === 'done' || q.status === 'na') continue;
      items.push({ row: r.row, id: q.id, status: q.status, class: classify(q.gap), group: groupOf(q.gap), hasEvidence: (q.evidence ?? []).length > 0 });
    }
  }
  return items;
}

export function renderClassification(items) {
  const rowsSeen = [...new Set(items.map((i) => i.row))].sort();
  const count = (f) => items.filter(f).length;
  const L = ['# v5 trace — phân loại các mục chưa xong', '',
    'Sinh bởi `node scripts/release/trace-classify.mjs` từ `docs/release/v5-trace/*.json`; không sửa tay.',
    'Đây là phân loại để lập kế hoạch, KHÔNG phải bằng chứng: không mục nào đổi trạng thái vì file này. Mỗi mục chưa xong được xếp vào đúng một nhóm theo "gap" đã ghi trong ledger.',
    'Độ chính xác: quy tắc đọc chữ trong gap, không đọc code. Kiểm tay 60 mục ngẫu nhiên lúc tạo (5.2.61): khoảng 8% xếp nhóm còn tranh cãi. Gap viết trước một bản sửa có thể đã cũ (ví dụ V5-02 "no native adapter" viết trước adapter của batch 15) — trước khi đóng mục nào phải kiểm lại trên code hiện tại.', '',
    `Tổng mục chưa xong: **${items.length}** (partial ${count((i) => i.status === 'partial')}, open ${count((i) => i.status === 'open')}).`, '',
    '## Nhóm', '', '| Nhóm | Số mục | Ý nghĩa |', '|---|---:|---|'];
  for (const c of CLASS_ORDER) L.push(`| ${c} | ${count((i) => i.class === c)} | ${CLASSES[c]} |`);
  L.push('', '## Theo dòng', '', `| Dòng | ${CLASS_ORDER.join(' | ')} | Tổng |`, `|---|${CLASS_ORDER.map(() => '---:').join('|')}|---:|`);
  for (const r of rowsSeen) {
    const mine = items.filter((i) => i.row === r);
    L.push(`| ${r} | ${CLASS_ORDER.map((c) => mine.filter((i) => i.class === c).length).join(' | ')} | ${mine.length} |`);
  }
  L.push('', '## Lý do lặp lại nhiều nhất trong từng nhóm', '',
    'Các mục cùng một lý do thường đóng được bằng CÙNG một lần chạy hoặc CÙNG một quyết định của owner.', '');
  for (const c of CLASS_ORDER) {
    const mine = items.filter((i) => i.class === c);
    if (!mine.length) continue;
    const groups = new Map();
    for (const i of mine) { const g = groups.get(i.group) ?? { n: 0, rows: new Set() }; g.n += 1; g.rows.add(i.row); groups.set(i.group, g); }
    const top = [...groups.entries()].sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0]));
    L.push(`### ${c} — ${mine.length} mục, ${groups.size} lý do khác nhau`, '');
    for (const [g, v] of top.slice(0, 15)) L.push(`- ${v.n} · ${[...v.rows].sort().join(', ')} · ${g.replace(/\|/g, '/')}`);
    if (top.length > 15) L.push(`- … ${top.length - 15} lý do khác, ${top.slice(15).reduce((n, [, v]) => n + v.n, 0)} mục`);
    L.push('');
  }
  return `${L.join('\n')}\n`;
}

export const JSON_FILE = 'docs/release/v5-trace-classification.json';
export const MD_FILE = 'docs/release/v5-trace-classification.md';

function arg(argv, k) { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : undefined; }

export function main(argv, cwd = process.cwd()) {
  const root = path.resolve(arg(argv, 'root') ?? cwd);
  const items = classifyRows(readRows(path.resolve(root, arg(argv, 'out') ?? DEFAULT_OUT)));
  const json = `${JSON.stringify({ version: 1, note: 'planning triage; never a status', items }, null, 0).replace(/\},\{/g, '},\n{')}\n`;
  const md = renderClassification(items);
  const jp = path.resolve(root, JSON_FILE); const mp = path.resolve(root, MD_FILE);
  if (argv.includes('--check')) {
    const ok = existsSync(jp) && existsSync(mp) && readFileSync(mp, 'utf8') === md;
    console.log(ok ? 'PASS classification up to date' : 'FAIL classification stale (run trace-classify.mjs)');
    return ok ? 0 : 1;
  }
  writeFileSync(jp, json); writeFileSync(mp, md);
  const by = Object.fromEntries(CLASS_ORDER.map((c) => [c, items.filter((i) => i.class === c).length]));
  console.log(JSON.stringify({ total: items.length, ...by }));
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = main(process.argv.slice(2));
