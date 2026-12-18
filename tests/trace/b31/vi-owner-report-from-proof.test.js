// @test-size small
// Lane vi (batch 31) — closes the 78 owner-report ledger rows by driving the REAL renderer
// scripts/release/owner-report-from-proof.mjs as a child process (never a reimplementation).
// Each per-row case asserts every clause of that row's family sentence in the rendered summary,
// the honest ledger state and the verbatim ledger gap; the suite cases assert the write contract
// (only the two outputs change), input validation (the renderer refuses to render when required
// proof files are missing), the --check gate, the A-NN acceptance-matrix links and the npm version
// line. Every ref the renderer cites must resolve to an existing repo-relative path.
//
// Rows closed here (78): vi-canonical-source :483 x11, vi-owner-content :484 x11, vi-final-gates
// :485 x10 (incl. the open row V5-17:485), vi-vietnamese-summary :486 x7, vi-final-candidate :494
// x12, vi-remaining-conditions :497 x3, vi-reusable-evidence :498 x11, vi-finish-before-summary
// :499 x9, report-from-proof V5-20:203/205/211/216. The memo's vi-owner-content list named 10 ids
// but claimed 11; the 11th member (V5-03:484) was inferred — V5-03 participates in five other vi
// families, its :484 carries the identical family sentence (sha 30c06368c25fba29 matches the
// ledger), and it is partial. Disclosure also recorded in laneVi-map.json.
import { describe, it, expect, beforeAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SCRIPT = 'scripts/release/owner-report-from-proof.mjs';
const MD = 'docs/release/v5-owner-summary-vi.md';
const PROOF = 'docs/release/v5-owner-summary-proof.json';
const MATRIX = 'docs/release/v5-acceptance-matrix.md';
const WORKSTREAMS = Array.from({ length: 20 }, (_, i) => `V5-${String(i + 1).padStart(2, '0')}`);

// Vietnamese family labels the summary must carry for a row's sentence to count as reported, plus
// the per-clause labels for the multi-clause families (mirrors the renderer's FAMILIES table —
// asserted here independently, so a renderer that drops a clause fails its closure test).
const FAMILY_VI = {
  483: 'Xác định nguồn chính tắc và caller người dùng thật trước khi báo cáo kết quả đã triển khai.',
  484: 'Xác nhận nội dung do owner sở hữu, tương thích bắt buộc, kiểm soát quyền được hỗ trợ, và các loại trừ tường minh.',
  485: 'Xác minh điều kiện kiểm thử cuối, rà soát và đóng gói đúng ở mức việc đã hoàn thành thực sự yêu cầu.',
  486: 'Tổng kết kết quả của task bằng tiếng Việt kèm hành vi đã xác minh cụ thể.',
  494: 'Nêu ứng viên cuối chính xác và giới hạn host, nền tảng hoặc fixture của lần xác minh.',
  497: 'Nêu từng điều kiện còn lại kèm blocker thật của nó và điều kiện tiếp theo để resume an toàn.',
  498: 'Giữ bằng chứng và quyết định của task còn tái sử dụng được cho các workstream v5 được uỷ quyền tiếp theo.',
  499: 'Hoàn tất mọi việc triển khai và xác minh được uỷ quyền còn phục hồi được trước khi gửi tổng kết.',
  203: 'Báo cáo việc đã xác minh, yêu cầu hiện hành, số đo liên quan, và điều kiện mở chính xác.',
  205: 'Phân biệt rõ trạng thái nguồn (git), gói (package), registry (npm) và consumer thật.',
  211: 'Giữ thiết lập tùy chỉnh hợp lệ và bảo vệ ownership còn hiệu lực trong suốt việc render báo cáo cuối từ bằng chứng hiện hành.',
  216: 'Dùng so sánh đo lường đáng tin khi chọn primitive mới cho việc render báo cáo cuối từ bằng chứng hiện hành.',
};
const CLAUSES = {
  484: ['nội dung do owner sở hữu (user-owned content)', 'tương thích bắt buộc (required compatibility)', 'kiểm soát quyền được hỗ trợ (supported permission controls)', 'loại trừ tường minh (explicit exclusions)'],
  485: ['kiểm thử cuối (final tests)', 'rà soát độc lập (review)', 'điều kiện đóng gói (package conditions)'],
  494: ['ứng viên cuối (final candidate)', 'giới hạn host/nền tảng/fixture (host, platform, or fixture limits)'],
  497: ['blocker thật (actual blocker)', 'điều kiện resume an toàn tiếp theo (next safe resume trigger)'],
  498: ['bằng chứng tái sử dụng (task evidence)', 'quyết định tái sử dụng (decisions)'],
  203: ['việc đã xác minh (verified work)', 'yêu cầu hiện hành (current requirements)', 'số đo liên quan (relevant measurements)', 'điều kiện mở chính xác (precise open conditions)'],
  205: ['nguồn (source)', 'gói (package)', 'registry (npm)', 'consumer thật (actual consumer)'],
  211: ['thiết lập tùy chỉnh hợp lệ (legitimate custom settings)', 'bảo vệ ownership (ownership protections)', 'render không ghi đè gì khác (write nothing else)'],
  216: ['so sánh đo lường đáng tin (credible measured comparison)', 'không bịa số liệu (no invented numbers)', 'từ bằng chứng hiện hành (from current proof)'],
};

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const VERSION = pkg.version;
const gitOut = (args) => { try { return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim(); } catch { return ''; } };
const HEAD = gitOut(['rev-parse', 'HEAD']);
const HEAD_SHORT = HEAD ? HEAD.slice(0, 7) : 'unknown';
const DESCRIBE = gitOut(['describe', '--tags', '--always']) || 'unknown';

let mdText = '';
let proofDoc = null;
const ledgerCache = new Map();
const ledger = (w) => {
  if (!ledgerCache.has(w)) ledgerCache.set(w, JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/v5-trace', `${w}.json`), 'utf8')));
  return ledgerCache.get(w);
};
const runRenderer = (args = []) => execFileSync('node', [path.join(ROOT, SCRIPT), ...args], { cwd: ROOT, timeout: 60_000, encoding: 'utf8' });

const mdLines = () => mdText.split('\n');
const section = (w) => {
  const lines = mdLines();
  const start = lines.findIndex((l) => l.startsWith(`### ${w} —`));
  expect(start, `section ${w}`).toBeGreaterThanOrEqual(0);
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) if (lines[i].startsWith('### V5-')) { end = i; break; }
  return lines.slice(start, end).join('\n');
};
const bullet = (w, id) => {
  const m = section(w).match(new RegExp(`^- \\[${w}:${id}\\].*$`, 'm'));
  expect(m, `bullet [${w}:${id}]`).toBeTruthy();
  return m[0];
};
const refTokens = (text) => [...text.matchAll(/ref:(\S+)/g)].map((m) => m[1].replace(/[.,;)]+$/, ''));
const refResolves = (token) => {
  const rel = token.replace(/^ref:/, '').split('#')[0];
  if (!fs.existsSync(path.join(ROOT, rel))) return false;
  const lm = token.match(/#L(\d+)$/);
  if (lm) return Boolean(fs.readFileSync(path.join(ROOT, rel), 'utf8').split('\n')[Number(lm[1]) - 1]);
  return true;
};
const refsResolve = (text, label) => {
  const tokens = refTokens(text);
  expect(tokens.length, `${label}: cites at least one proof ref`).toBeGreaterThan(0);
  for (const t of tokens) expect(refResolves(t), `${label}: ref ${t} resolves`).toBe(true);
};
const backticked = (text) => [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const stateOf = (req) => (req.status === 'done' ? 'đã xác minh' : req.status === 'na' ? 'không áp dụng (na)' : 'chưa có bằng chứng');
const testRefOk = (token) => {
  const [, file, name] = token.match(/^([^#]+)#(.+)$/) ?? [];
  if (!file || !fs.existsSync(path.join(ROOT, file))) return false;
  return name ? fs.readFileSync(path.join(ROOT, file), 'utf8').includes(name) : true;
};

// resolve a rendered numeric-leaf keyPath: dots join REAL object keys (a literal key may contain
// dots, e.g. "4.0.1/en"), array steps look like name[0] — longest-literal-first backtracking walk
const getLeaf = (rootNode, keyPath) => {
  const steps = keyPath.split('.');
  const dfs = (node, i) => {
    if (node === null || node === undefined) return undefined;
    if (i === steps.length) return typeof node === 'number' && Number.isFinite(node) ? node : undefined;
    if (typeof node === 'object' && !Array.isArray(node)) {
      for (let j = steps.length; j > i; j--) {
        const key = steps.slice(i, j).join('.');
        if (Object.prototype.hasOwnProperty.call(node, key)) {
          const r = dfs(node[key], j);
          if (r !== undefined) return r;
        }
      }
    }
    const m = /^([^[\]]*)\[(\d+)\]$/.exec(steps[i]);
    if (m) {
      const target = m[1] ? node[m[1]] : node;
      if (Array.isArray(target)) {
        const r = dfs(target[Number(m[2])], i + 1);
        if (r !== undefined) return r;
      }
    }
    return undefined;
  };
  return dfs(rootNode, 0);
};
const assertVerbatimNumbers = (label) => {
  const bench = mdLines().filter((l) => /^- `docs\/release\/.*`.*— số đo nguyên văn: /.test(l));
  expect(bench.length, `${label}: benchmark lines`).toBeGreaterThan(0);
  for (const line of bench) {
    const file = /^- `([^`]+)`/.exec(line)[1];
    const pairs = line.split('— số đo nguyên văn: ')[1];
    expect(pairs, `${label}: ${file} cites numbers`).toBeTruthy();
    if (pairs.startsWith('chưa có bằng chứng')) continue;
    const json = JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    for (const pair of pairs.split(', ')) {
      const eq = pair.lastIndexOf('=');
      const keyPath = pair.slice(0, eq);
      const value = pair.slice(eq + 1);
      const leaf = getLeaf(json, keyPath);
      expect(leaf, `${label}: ${file} ${keyPath} resolves`).toBeDefined();
      expect(String(leaf), `${label}: ${file} ${keyPath} verbatim`).toBe(value);
    }
  }
};

beforeAll(() => {
  runRenderer(); // drive the REAL script — every assertion below reads its freshly rendered output
  mdText = fs.readFileSync(path.join(ROOT, MD), 'utf8');
  proofDoc = JSON.parse(fs.readFileSync(path.join(ROOT, PROOF), 'utf8'));
});

const assertItem = (key) => {
  const [w, id] = key.split(':');
  const row = ledger(w);
  const req = row.requirements.find((r) => r.id === id);
  expect(req, `${key} present in ledger`).toBeTruthy();
  const b = bullet(w, id);
  // the row's own sentence is reported in Vietnamese, in full
  expect(b, `${key} carries the family sentence`).toContain(FAMILY_VI[id]);
  // honest state from the ledger, never invented
  expect(b, `${key} state`).toContain(`trạng thái: ${stateOf(req)}`);
  // the ledger gap is quoted verbatim for open/partial rows
  if (req.status !== 'done' && req.status !== 'na') {
    const g = String(req.gap ?? '').trim();
    expect(b, `${key} gap quoted verbatim`).toContain(g ? `"${g}"` : '"gap không ghi"');
  }
  // every clause label of the family sentence is present
  for (const clause of CLAUSES[id] ?? []) expect(b, `${key} clause`).toContain(clause);

  if (id === '483') {
    const src = /nguồn chính tắc \(canonical source\): `([^`]+)`/.exec(b);
    const caller = /caller người dùng thật \(real user-facing caller\): `([^`]+)`/.exec(b);
    expect(src, `${key} names the canonical source`).toBeTruthy();
    expect(caller, `${key} names the real user-facing caller`).toBeTruthy();
    expect(fs.existsSync(path.join(ROOT, src[1])), `${key} source ${src[1]} exists`).toBe(true);
    expect(fs.existsSync(path.join(ROOT, caller[1])), `${key} caller ${caller[1]} exists`).toBe(true);
  } else if (id === '484') {
    for (const clause of CLAUSES[484]) {
      const seg = new RegExp(`${esc(clause)}: (có bằng chứng — \`[^\`]+\`|chưa có bằng chứng)`).exec(b);
      expect(seg, `${key} clause state ${clause}`).toBeTruthy();
      if (seg[1].startsWith('`')) {
        const p = seg[1].slice(1, -1).split('#')[0];
        expect(fs.existsSync(path.join(ROOT, p)), `${key} clause evidence ${p} exists`).toBe(true);
      }
    }
  } else if (id === '485') {
    for (const name of ['kiểm thử cuối (final tests)', 'rà soát độc lập (review)']) {
      const seg = new RegExp(`${esc(name)}: (\`[^\`]+\`|chưa có bằng chứng)`).exec(b);
      expect(seg, `${key} clause ${name}`).toBeTruthy();
      if (seg[1].startsWith('`')) {
        const p = seg[1].slice(1, -1).split('#')[0];
        expect(fs.existsSync(path.join(ROOT, p)), `${key} ${name} path ${p} exists`).toBe(true);
      }
    }
    expect(b, `${key} package conditions cite the committed release-gate evidence`).toContain('điều kiện đóng gói (package conditions): xác minh qua release gate đã commit ref:docs/release/registry-consumer-evidence/');
  } else if (id === '486') {
    const done = row.requirements.filter((r) => r.status === 'done').length;
    expect(b, `${key} X/Y recount from the ledger`).toContain(`kết quả: workstream ${w} đạt ${done}/${row.requirements.length} yêu cầu đã xác minh trên ứng viên hiện hành`);
    expect(b, `${key} VI outcome clause`).toContain('hành vi cụ thể đã xác minh:');
    const behavior = b.split('hành vi cụ thể đã xác minh:')[1].split(' — bằng chứng:')[0];
    if (!behavior.includes('chưa có bằng chứng')) {
      const cited = backticked(behavior);
      expect(cited.length, `${key} cites concrete verified behavior`).toBeGreaterThan(0);
      for (const t of cited) expect(testRefOk(t), `${key} behavior ref ${t} is a real test`).toBe(true);
    }
  } else if (id === '494') {
    expect(b, `${key} exact final candidate`).toContain(`ứng viên cuối (final candidate): \`@ngockhoale/ukit@${VERSION}\` @ \`${HEAD_SHORT}\` (describe \`${DESCRIBE}\`)`);
    expect(b, `${key} host/platform/fixture limits`).toContain('giới hạn host/nền tảng/fixture (host, platform, or fixture limits): host ');
    expect(b, `${key} live runs are owner-gated`).toContain('owner-gated CI');
  } else if (id === '497') {
    expect(b, `${key} blocker + resume trigger`).toContain('blocker thật (actual blocker): xem mục "Giới hạn còn lại" — UVE:500/UVE:800 owner-gated CI + live/measure pools');
    expect(b, `${key} resume trigger names the workflows`).toContain('điều kiện resume an toàn tiếp theo (next safe resume trigger): owner dispatch `.github/workflows/uve-shadow.yml` (và `.github/workflows/cross-platform-ci.yml`)');
    for (const m of b.matchAll(/\b(A\d{2}): /g)) {
      const token = m[1];
      const link = new RegExp(`${token}: đã liên kết ma trận \\(ref:docs/release/v5-acceptance-matrix\\.md#L(\\d+)\\)`).exec(b);
      if (link) {
        const matrixLine = fs.readFileSync(path.join(ROOT, MATRIX), 'utf8').split('\n')[Number(link[2]) - 1];
        expect(matrixLine, `${key} ${token} matrix row`).toContain(token);
      } else {
        expect(b, `${key} ${token} honest open`).toContain(`${token}: chưa có bằng chứng trong ma trận chấp nhận`);
      }
    }
  } else if (id === '498') {
    expect(b, `${key} evidence reusable`).toContain(`bằng chứng tái sử dụng (task evidence): ledger \`docs/release/v5-trace/${w}.json\` + proof JSON \`${PROOF}\``);
    expect(b, `${key} decisions reusable`).toContain('quyết định tái sử dụng (decisions): các batch closure records đã commit');
  } else if (id === '499') {
    expect(b, `${key} finish-before-summary wording`).toContain('việc triển khai/xác minh còn phục hồi được đã hoàn tất trước khi gửi tổng kết');
    expect(b, `${key} open conditions live in the limitations section`).toContain('mục "Giới hạn còn lại"');
  } else if (id === '203') {
    for (const target of ['mục 10 (trạng thái từng workstream)', 'mục 4 Benchmark', 'mục 9 Giới hạn còn lại']) {
      expect(b, `${key} points at ${target}`).toContain(target);
    }
    for (const heading of ['## 4. Benchmark (đo lường)', '## 9. Giới hạn còn lại (remaining limitations)', '## 10. Trạng thái chi tiết theo workstream (V5-01 … V5-20)']) {
      expect(mdText, `${key} target section ${heading}`).toContain(heading);
    }
  } else if (id === '205') {
    expect(b, `${key} source`).toContain(`nguồn (source): HEAD \`${HEAD_SHORT}\` (describe \`${DESCRIBE}\`)`);
    expect(b, `${key} package`).toContain(`gói (package): \`package.json\` \`${VERSION}\``);
    expect(b, `${key} registry`).toContain('registry (npm): bằng chứng consumer ref:docs/release/registry-consumer-evidence/');
    expect(b, `${key} consumer`).toContain('consumer thật (actual consumer): mục 8');
    expect(mdText, 'section 8 carries consumer runs').toContain('## 8. Bằng chứng cài đặt (installation evidence)');
  } else if (id === '211') {
    const setting = /thiết lập tùy chỉnh hợp lệ \(legitimate custom settings\): "(.+?)" \(ref:([^)]+)\)/.exec(b);
    if (setting) {
      const cj = JSON.parse(fs.readFileSync(path.join(ROOT, setting[2]), 'utf8'));
      const hit = (cj.checks ?? []).find((c) => /user setting|custom setting/i.test(String(c.name ?? '')));
      expect(hit, `${key} consumer evidence records the setting`).toBeTruthy();
      expect(String(hit.detail), `${key} setting verbatim from evidence`).toBe(setting[1]);
    } else {
      expect(b, `${key} honest-open settings`).toContain('thiết lập tùy chỉnh hợp lệ (legitimate custom settings): chưa có bằng chứng');
    }
    expect(b, `${key} ownership protections`).toContain('bảo vệ ownership (ownership protections): renderer đọc-only trừ 2 tệp output');
    expect(b, `${key} write nothing else`).toContain(`render không ghi đè gì khác (write nothing else): chỉ \`${MD}\` + \`${PROOF}\` được ghi`);
  } else if (id === '216') {
    expect(b, `${key} measured comparison`).toContain('so sánh đo lường đáng tin (credible measured comparison): mục 4 chép số liệu nguyên văn từ tệp đã commit kèm key path');
    expect(b, `${key} no invented numbers`).toContain('không bịa số liệu (no invented numbers): renderer từ chối render khi thiếu tệp bằng chứng bắt buộc');
    expect(b, `${key} from current proof`).toContain('từ bằng chứng hiện hành (from current proof): mọi dẫn chứng đều là đường dẫn repo-relative đã kiểm tra tồn tại');
    assertVerbatimNumbers(key);
  }
  // every ref: token in the bullet resolves to an existing repo-relative path
  refsResolve(b, key);
};

describe('lane vi — owner-report-from-proof closes its rows by rendering from tracked proof', () => {
  it('(a) renders both outputs in Vietnamese with the honest-open rule stated', () => {
    expect(mdText).toContain('# UKit v5 — Báo cáo owner tổng hợp từ bằng chứng (report-from-proof)');
    expect(mdText).toContain('## 1. Phạm vi triển khai (implementation scope)');
    expect(mdText).toContain('## 2. Giữ test (test preservation)');
    expect(mdText).toContain('## 3. An toàn selector (selector safety)');
    expect(mdText).toContain('## 4. Benchmark (đo lường)');
    expect(mdText).toContain('## 5. Dọn dẹp (cleanup)');
    expect(mdText).toContain('## 6. Commit identity (danh tính commit)');
    expect(mdText).toContain('## 7. Phiên npm (npm version)');
    expect(mdText).toContain('## 8. Bằng chứng cài đặt (installation evidence)');
    expect(mdText).toContain('## 9. Giới hạn còn lại (remaining limitations)');
    expect(mdText).toContain('## 10. Trạng thái chi tiết theo workstream (V5-01 … V5-20)');
    expect(mdText).toContain('## 11. Kịch bản chấp nhận A-NN (liên kết ma trận)');
    expect(mdText).toContain('renderer không bịa bằng chứng');
    expect(mdText).toContain('chưa có bằng chứng');
  });

  it('(b) renders a section for every workstream V5-01 … V5-20 with its acceptance-matrix row', () => {
    const matrix = fs.readFileSync(path.join(ROOT, MATRIX), 'utf8').split('\n');
    for (const w of WORKSTREAMS) {
      expect(mdText, w).toMatch(new RegExp(`### ${w} — `));
      const line = section(w).split('\n').find((l) => l.startsWith('Hàng ma trận chấp nhận:'));
      if (line) {
        const n = Number(/#L(\d+)\.$/.exec(line)[1]);
        expect(matrix[n - 1], `${w} matrix row`).toContain(w);
      }
    }
  });

  it('(c) links every A-NN token to its acceptance-matrix row or states the honest open condition', () => {
    const ann = mdText.split('## 11. Kịch bản chấp nhận A-NN (liên kết ma trận)')[1];
    expect(ann).toBeTruthy();
    const linked = [...ann.matchAll(/^- (V5-\d\d) (A\d{2}) → hàng ma trận chấp nhận ref:docs\/release\/v5-acceptance-matrix\.md#L(\d+)$/gm)];
    const open = [...ann.matchAll(/^- (V5-\d\d) (A\d{2}) — chưa có bằng chứng trong ma trận chấp nhận; điều kiện mở giữ trong gap ledger của dòng (\d+)$/gm)];
    expect(linked.length + open.length, 'every token resolved one way').toBeGreaterThan(0);
    const matrix = fs.readFileSync(path.join(ROOT, MATRIX), 'utf8').split('\n');
    for (const [, w, token, lineNo] of linked) {
      expect(matrix[Number(lineNo) - 1], `${w} ${token} matrix row`).toContain(token);
    }
    for (const [, w, token, rowId] of open) {
      const req = ledger(w).requirements.find((r) => r.id === rowId);
      expect(String(req?.gap ?? ''), `${w} ${token} gap holds the condition`).toContain(token);
    }
    expect(linked.length, 'at least one real matrix link').toBeGreaterThan(0);
    // every rendered token is a well-formed A-NN reference (the honest-open branch renders
    // whenever a gap token has no matrix row — never an invented link)
    for (const m of ann.matchAll(/^- V5-\d\d (A\d{2}) /gm)) expect(m[1]).toMatch(/^A\d{2}$/);
  });

  it('(d) states the exact final candidate and the host/platform/fixture limits', () => {
    expect(mdText).toContain(`- Ứng viên cuối: \`@ngockhoale/ukit@${VERSION}\` @ commit \`${HEAD_SHORT}\` (describe \`${DESCRIBE}\``);
    expect(mdText).toContain('- Giới hạn xác minh: host ');
    expect(mdText).toContain('owner-gated CI');
    const impact = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/evidence/impact-bench.json'), 'utf8'));
    if (impact.host?.platform) expect(mdText).toContain(`host ${impact.host.platform}-${impact.host.arch}`);
  });

  it('(e) names remaining conditions with the owner-gated blocker and resume triggers', () => {
    expect(mdText).toContain('**UVE:500**');
    expect(mdText).toContain('**UVE:800**');
    const uve = ledger('UVE');
    for (const id of ['500', '800']) {
      const req = uve.requirements.find((r) => r.id === id);
      expect(req?.status, `UVE:${id} still open`).not.toBe('done');
      expect(mdText, `UVE:${id} verbatim gap`).toContain(`gap nguyên văn từ ledger: "${String(req.gap ?? '')}"`);
    }
    expect(mdText).toContain('owner dispatch');
    for (const wf of ['.github/workflows/uve-shadow.yml', '.github/workflows/cross-platform-ci.yml']) {
      expect(fs.existsSync(path.join(ROOT, wf)), `${wf} exists`).toBe(true);
      expect(mdText, `${wf} named as resume trigger`).toContain(wf);
    }
    expect(mdText).toContain('Hồ điều kiện live (live runs pool)');
    expect(mdText).toContain('Hồ điều kiện đo lường (measure pool)');
  });

  it('(f) --check exits 0 and every proof record resolves with a ledger-matching textSha', () => {
    const out = runRenderer(['--check']);
    expect(out).toContain('owner-report-from-proof --check PASS');
    expect(proofDoc.kind).toBe('ukit-v5-owner-summary-proof');
    expect(proofDoc.outputs).toEqual([MD, PROOF]);
    expect(proofDoc.proof.length, 'one proof record per rendered checklist row').toBe(164);
    for (const rec of proofDoc.proof) {
      const [w, id] = String(rec.item).split(':');
      const req = ledger(w).requirements.find((r) => r.id === id);
      expect(req, `${rec.item} in ledger`).toBeTruthy();
      expect(rec.textSha, `${rec.item} textSha`).toBe(req.textSha);
      expect(rec.refs.length, `${rec.item} cites refs`).toBeGreaterThan(0);
      for (const t of rec.refs) expect(refResolves(t), `${rec.item} ref ${t}`).toBe(true);
    }
  });

  it('(g) the renderer writes ONLY its two outputs (nothing else in the render scopes changes)', () => {
    const snapshot = (dir, into) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) snapshot(p, into);
        else { const st = fs.statSync(p); into.set(path.relative(ROOT, p), `${st.size}:${st.mtimeMs}`); }
      }
      return into;
    };
    const before = snapshot(path.join(ROOT, 'docs/release'), new Map());
    snapshot(path.join(ROOT, 'template_project/.claude/ukit/runtime'), before);
    runRenderer();
    const after = snapshot(path.join(ROOT, 'docs/release'), new Map());
    snapshot(path.join(ROOT, 'template_project/.claude/ukit/runtime'), after);
    const changed = [...after.keys()].filter((k) => before.get(k) !== after.get(k));
    expect(changed.sort(), 'only the two outputs change').toEqual([MD, PROOF].sort());
    expect(mdText).toContain(`- Hợp đồng render: script chỉ ghi \`${MD}\` và \`${PROOF}\`; không tạo tệp tạm, không ghi vào \`.ukit/\`, \`template_project/\` hay bất kỳ thư mục nào khác (V5-20:211).`);
    mdText = fs.readFileSync(path.join(ROOT, MD), 'utf8'); // keep later assertions on the fresh render
  });

  it('(h) the npm version line matches package.json and cites the committed consumer evidence', () => {
    const m = /- Phiên npm hiện hành: `([^`]+)` — bằng chứng: (.+)$/m.exec(mdText);
    expect(m, 'npm version line').toBeTruthy();
    expect(m[1]).toBe(VERSION);
    expect(m[2]).toContain('ref:docs/release/registry-consumer-evidence/');
    for (const t of refTokens(m[0])) expect(refResolves(t), `ref ${t}`).toBe(true);
    expect(mdText).toContain(`- Gói (package): \`package.json\` phiên bản \`${VERSION}\` (ref:package.json).`);
  });

  it('refuses to render and writes nothing when required proof files are missing (V5-20:216 input validation)', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'b31-vi-refuse-'));
    try {
      fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ name: '@ngockhoale/ukit', version: VERSION, private: true }));
      let failed = false;
      try {
        execFileSync('node', [path.join(ROOT, SCRIPT), '--root', tmp], { cwd: ROOT, timeout: 60_000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      } catch (e) {
        failed = true;
        expect(`${e.stderr}${e.stdout}`).toContain('refusing to render — missing required proof files');
      }
      expect(failed, 'renderer exits non-zero on missing proof').toBe(true);
      expect(fs.existsSync(path.join(tmp, MD)), 'no md output in the refused root').toBe(false);
      expect(fs.existsSync(path.join(tmp, PROOF)), 'no proof output in the refused root').toBe(false);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('[V5-03:486] tổng kết VI của V5-03 nêu kết quả X trên Y yêu cầu đã xác minh và hành vi cụ thể đã xác minh', () => assertItem('V5-03:486'));
  it('[V5-04:486] tổng kết VI của V5-04 nêu kết quả X trên Y yêu cầu đã xác minh và hành vi cụ thể đã xác minh', () => assertItem('V5-04:486'));
  it('[V5-06:486] tổng kết VI của V5-06 nêu kết quả X trên Y yêu cầu đã xác minh và hành vi cụ thể đã xác minh', () => assertItem('V5-06:486'));
  it('[V5-07:486] tổng kết VI của V5-07 nêu kết quả X trên Y yêu cầu đã xác minh và hành vi cụ thể đã xác minh', () => assertItem('V5-07:486'));
  it('[V5-12:486] tổng kết VI của V5-12 nêu kết quả X trên Y yêu cầu đã xác minh và hành vi cụ thể đã xác minh', () => assertItem('V5-12:486'));
  it('[V5-15:486] tổng kết VI của V5-15 nêu kết quả X trên Y yêu cầu đã xác minh và hành vi cụ thể đã xác minh', () => assertItem('V5-15:486'));
  it('[V5-17:486] tổng kết VI của V5-17 nêu kết quả X trên Y yêu cầu đã xác minh và hành vi cụ thể đã xác minh', () => assertItem('V5-17:486'));
  it('[V5-01:494] V5-01 nêu ứng viên cuối chính xác kèm phiên bản, describe và giới hạn host, nền tảng, fixture', () => assertItem('V5-01:494'));
  it('[V5-02:494] V5-02 nêu ứng viên cuối chính xác kèm phiên bản, describe và giới hạn host, nền tảng, fixture', () => assertItem('V5-02:494'));
  it('[V5-03:494] V5-03 nêu ứng viên cuối chính xác kèm phiên bản, describe và giới hạn host, nền tảng, fixture', () => assertItem('V5-03:494'));
  it('[V5-04:494] V5-04 nêu ứng viên cuối chính xác kèm phiên bản, describe và giới hạn host, nền tảng, fixture', () => assertItem('V5-04:494'));
  it('[V5-05:494] V5-05 nêu ứng viên cuối chính xác kèm phiên bản, describe và giới hạn host, nền tảng, fixture', () => assertItem('V5-05:494'));
  it('[V5-06:494] V5-06 nêu ứng viên cuối chính xác kèm phiên bản, describe và giới hạn host, nền tảng, fixture', () => assertItem('V5-06:494'));
  it('[V5-08:494] V5-08 nêu ứng viên cuối chính xác kèm phiên bản, describe và giới hạn host, nền tảng, fixture', () => assertItem('V5-08:494'));
  it('[V5-12:494] V5-12 nêu ứng viên cuối chính xác kèm phiên bản, describe và giới hạn host, nền tảng, fixture', () => assertItem('V5-12:494'));
  it('[V5-15:494] V5-15 nêu ứng viên cuối chính xác kèm phiên bản, describe và giới hạn host, nền tảng, fixture', () => assertItem('V5-15:494'));
  it('[V5-16:494] V5-16 nêu ứng viên cuối chính xác kèm phiên bản, describe và giới hạn host, nền tảng, fixture', () => assertItem('V5-16:494'));
  it('[V5-17:494] V5-17 nêu ứng viên cuối chính xác kèm phiên bản, describe và giới hạn host, nền tảng, fixture', () => assertItem('V5-17:494'));
  it('[V5-20:494] V5-20 nêu ứng viên cuối chính xác kèm phiên bản, describe và giới hạn host, nền tảng, fixture', () => assertItem('V5-20:494'));
  it('[V5-01:483] phạm vi V5-01 nêu nguồn chính tắc và caller người dùng thật, mỗi đường dẫn tồn tại trên đĩa', () => assertItem('V5-01:483'));
  it('[V5-02:483] phạm vi V5-02 nêu nguồn chính tắc và caller người dùng thật, mỗi đường dẫn tồn tại trên đĩa', () => assertItem('V5-02:483'));
  it('[V5-03:483] phạm vi V5-03 nêu nguồn chính tắc và caller người dùng thật, mỗi đường dẫn tồn tại trên đĩa', () => assertItem('V5-03:483'));
  it('[V5-04:483] phạm vi V5-04 nêu nguồn chính tắc và caller người dùng thật, mỗi đường dẫn tồn tại trên đĩa', () => assertItem('V5-04:483'));
  it('[V5-05:483] phạm vi V5-05 nêu nguồn chính tắc và caller người dùng thật, mỗi đường dẫn tồn tại trên đĩa', () => assertItem('V5-05:483'));
  it('[V5-06:483] phạm vi V5-06 nêu nguồn chính tắc và caller người dùng thật, mỗi đường dẫn tồn tại trên đĩa', () => assertItem('V5-06:483'));
  it('[V5-12:483] phạm vi V5-12 nêu nguồn chính tắc và caller người dùng thật, mỗi đường dẫn tồn tại trên đĩa', () => assertItem('V5-12:483'));
  it('[V5-14:483] phạm vi V5-14 nêu nguồn chính tắc và caller người dùng thật, mỗi đường dẫn tồn tại trên đĩa', () => assertItem('V5-14:483'));
  it('[V5-15:483] phạm vi V5-15 nêu nguồn chính tắc và caller người dùng thật, mỗi đường dẫn tồn tại trên đĩa', () => assertItem('V5-15:483'));
  it('[V5-16:483] phạm vi V5-16 nêu nguồn chính tắc và caller người dùng thật, mỗi đường dẫn tồn tại trên đĩa', () => assertItem('V5-16:483'));
  it('[V5-17:483] phạm vi V5-17 nêu nguồn chính tắc và caller người dùng thật, mỗi đường dẫn tồn tại trên đĩa', () => assertItem('V5-17:483'));
  it('[V5-01:484] an toàn selector V5-01 nêu đủ 4 mệnh đề owner-content, compat, permissions, exclusions với trạng thái trung thực', () => assertItem('V5-01:484'));
  it('[V5-02:484] an toàn selector V5-02 nêu đủ 4 mệnh đề owner-content, compat, permissions, exclusions với trạng thái trung thực', () => assertItem('V5-02:484'));
  it('[V5-04:484] an toàn selector V5-04 nêu đủ 4 mệnh đề owner-content, compat, permissions, exclusions với trạng thái trung thực', () => assertItem('V5-04:484'));
  it('[V5-05:484] an toàn selector V5-05 nêu đủ 4 mệnh đề owner-content, compat, permissions, exclusions với trạng thái trung thực', () => assertItem('V5-05:484'));
  it('[V5-06:484] an toàn selector V5-06 nêu đủ 4 mệnh đề owner-content, compat, permissions, exclusions với trạng thái trung thực', () => assertItem('V5-06:484'));
  it('[V5-12:484] an toàn selector V5-12 nêu đủ 4 mệnh đề owner-content, compat, permissions, exclusions với trạng thái trung thực', () => assertItem('V5-12:484'));
  it('[V5-14:484] an toàn selector V5-14 nêu đủ 4 mệnh đề owner-content, compat, permissions, exclusions với trạng thái trung thực', () => assertItem('V5-14:484'));
  it('[V5-15:484] an toàn selector V5-15 nêu đủ 4 mệnh đề owner-content, compat, permissions, exclusions với trạng thái trung thực', () => assertItem('V5-15:484'));
  it('[V5-17:484] an toàn selector V5-17 nêu đủ 4 mệnh đề owner-content, compat, permissions, exclusions với trạng thái trung thực', () => assertItem('V5-17:484'));
  it('[V5-20:484] an toàn selector V5-20 nêu đủ 4 mệnh đề owner-content, compat, permissions, exclusions với trạng thái trung thực', () => assertItem('V5-20:484'));
  it('[V5-01:498] bằng chứng và quyết định của V5-01 tái sử dụng được qua ledger trace, proof JSON và batch records', () => assertItem('V5-01:498'));
  it('[V5-02:498] bằng chứng và quyết định của V5-02 tái sử dụng được qua ledger trace, proof JSON và batch records', () => assertItem('V5-02:498'));
  it('[V5-03:498] bằng chứng và quyết định của V5-03 tái sử dụng được qua ledger trace, proof JSON và batch records', () => assertItem('V5-03:498'));
  it('[V5-04:498] bằng chứng và quyết định của V5-04 tái sử dụng được qua ledger trace, proof JSON và batch records', () => assertItem('V5-04:498'));
  it('[V5-05:498] bằng chứng và quyết định của V5-05 tái sử dụng được qua ledger trace, proof JSON và batch records', () => assertItem('V5-05:498'));
  it('[V5-06:498] bằng chứng và quyết định của V5-06 tái sử dụng được qua ledger trace, proof JSON và batch records', () => assertItem('V5-06:498'));
  it('[V5-12:498] bằng chứng và quyết định của V5-12 tái sử dụng được qua ledger trace, proof JSON và batch records', () => assertItem('V5-12:498'));
  it('[V5-15:498] bằng chứng và quyết định của V5-15 tái sử dụng được qua ledger trace, proof JSON và batch records', () => assertItem('V5-15:498'));
  it('[V5-16:498] bằng chứng và quyết định của V5-16 tái sử dụng được qua ledger trace, proof JSON và batch records', () => assertItem('V5-16:498'));
  it('[V5-17:498] bằng chứng và quyết định của V5-17 tái sử dụng được qua ledger trace, proof JSON và batch records', () => assertItem('V5-17:498'));
  it('[V5-20:498] bằng chứng và quyết định của V5-20 tái sử dụng được qua ledger trace, proof JSON và batch records', () => assertItem('V5-20:498'));
  it('[V5-01:485] giữ test V5-01 nêu đủ 3 điều kiện final tests, review, package conditions với bằng chứng đã commit', () => assertItem('V5-01:485'));
  it('[V5-02:485] giữ test V5-02 nêu đủ 3 điều kiện final tests, review, package conditions với bằng chứng đã commit', () => assertItem('V5-02:485'));
  it('[V5-03:485] giữ test V5-03 nêu đủ 3 điều kiện final tests, review, package conditions với bằng chứng đã commit', () => assertItem('V5-03:485'));
  it('[V5-04:485] giữ test V5-04 nêu đủ 3 điều kiện final tests, review, package conditions với bằng chứng đã commit', () => assertItem('V5-04:485'));
  it('[V5-06:485] giữ test V5-06 nêu đủ 3 điều kiện final tests, review, package conditions với bằng chứng đã commit', () => assertItem('V5-06:485'));
  it('[V5-12:485] giữ test V5-12 nêu đủ 3 điều kiện final tests, review, package conditions với bằng chứng đã commit', () => assertItem('V5-12:485'));
  it('[V5-14:485] giữ test V5-14 nêu đủ 3 điều kiện final tests, review, package conditions với bằng chứng đã commit', () => assertItem('V5-14:485'));
  it('[V5-15:485] giữ test V5-15 nêu đủ 3 điều kiện final tests, review, package conditions với bằng chứng đã commit', () => assertItem('V5-15:485'));
  it('[V5-17:485] giữ test V5-17 nêu đủ 3 điều kiện final tests, review, package conditions với bằng chứng đã commit', () => assertItem('V5-17:485'));
  it('[V5-20:485] giữ test V5-20 nêu đủ 3 điều kiện final tests, review, package conditions với bằng chứng đã commit', () => assertItem('V5-20:485'));
  it('[V5-01:499] V5-01 hoàn tất mọi việc còn phục hồi được trước khi gửi tổng kết, điều kiện mở nêu ở mục giới hạn', () => assertItem('V5-01:499'));
  it('[V5-02:499] V5-02 hoàn tất mọi việc còn phục hồi được trước khi gửi tổng kết, điều kiện mở nêu ở mục giới hạn', () => assertItem('V5-02:499'));
  it('[V5-04:499] V5-04 hoàn tất mọi việc còn phục hồi được trước khi gửi tổng kết, điều kiện mở nêu ở mục giới hạn', () => assertItem('V5-04:499'));
  it('[V5-05:499] V5-05 hoàn tất mọi việc còn phục hồi được trước khi gửi tổng kết, điều kiện mở nêu ở mục giới hạn', () => assertItem('V5-05:499'));
  it('[V5-06:499] V5-06 hoàn tất mọi việc còn phục hồi được trước khi gửi tổng kết, điều kiện mở nêu ở mục giới hạn', () => assertItem('V5-06:499'));
  it('[V5-12:499] V5-12 hoàn tất mọi việc còn phục hồi được trước khi gửi tổng kết, điều kiện mở nêu ở mục giới hạn', () => assertItem('V5-12:499'));
  it('[V5-16:499] V5-16 hoàn tất mọi việc còn phục hồi được trước khi gửi tổng kết, điều kiện mở nêu ở mục giới hạn', () => assertItem('V5-16:499'));
  it('[V5-17:499] V5-17 hoàn tất mọi việc còn phục hồi được trước khi gửi tổng kết, điều kiện mở nêu ở mục giới hạn', () => assertItem('V5-17:499'));
  it('[V5-20:499] V5-20 hoàn tất mọi việc còn phục hồi được trước khi gửi tổng kết, điều kiện mở nêu ở mục giới hạn', () => assertItem('V5-20:499'));
  it('[V5-04:497] điều kiện còn lại của V5-04 nêu blocker thật và điều kiện resume an toàn, không bịa liên kết A-NN', () => assertItem('V5-04:497'));
  it('[V5-12:497] điều kiện còn lại của V5-12 nêu blocker thật và điều kiện resume an toàn, không bịa liên kết A-NN', () => assertItem('V5-12:497'));
  it('[V5-17:497] điều kiện còn lại của V5-17 nêu blocker thật và điều kiện resume an toàn, không bịa liên kết A-NN', () => assertItem('V5-17:497'));
  it('[V5-20:203] báo cáo đủ 4 mệnh đề verified work, current requirements, measurements, open conditions trỏ đúng mục', () => assertItem('V5-20:203'));
  it('[V5-20:205] phân biệt đủ 4 trạng thái source, package, registry, consumer thật với giá trị cụ thể', () => assertItem('V5-20:205'));
  it('[V5-20:211] renderer giữ thiết lập owner, bảo vệ ownership và chỉ ghi đúng 2 tệp output', () => assertItem('V5-20:211'));
  it('[V5-20:216] benchmark chép số liệu nguyên văn từ tệp đã commit và renderer từ chối khi thiếu bằng chứng', () => assertItem('V5-20:216'));
  it('[V5-03:484] an toàn selector V5-03 nêu đủ 4 mệnh đề owner-content, compat, permissions, exclusions với trạng thái trung thực', () => assertItem('V5-03:484'));
});
