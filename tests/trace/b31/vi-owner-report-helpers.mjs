// Shared infrastructure for the lane vi (batch 31) owner-report-from-proof tests.
// Moved verbatim from vi-owner-report-from-proof.test.js so the split files
// (vi-owner-report-contract / vi-owner-report-rows-a / vi-owner-report-rows-b) each run the
// same beforeAll render in their own describe and every assertion stays byte-identical.
//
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
import { expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const SCRIPT = 'scripts/release/owner-report-from-proof.mjs';
export const MD = 'docs/release/v5-owner-summary-vi.md';
export const PROOF = 'docs/release/v5-owner-summary-proof.json';
export const MATRIX = 'docs/release/v5-acceptance-matrix.md';
export const WORKSTREAMS = Array.from({ length: 20 }, (_, i) => `V5-${String(i + 1).padStart(2, '0')}`);

// Vietnamese family labels the summary must carry for a row's sentence to count as reported, plus
// the per-clause labels for the multi-clause families (mirrors the renderer's FAMILIES table —
// asserted here independently, so a renderer that drops a clause fails its closure test).
export const FAMILY_VI = {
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
export const CLAUSES = {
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
export const VERSION = pkg.version;
// The evidenced npm version: the highest version with committed consumer evidence — what npm
// actually carries right now. On a bumped-but-unpublished candidate package.json is already at
// the next version, so the tests render with --evidence-version <this> and pin the npm line to
// it; the candidate line keeps pinning package.json's VERSION. Both agree outside a release bump.
const evDir = path.join(ROOT, 'docs/release/registry-consumer-evidence');
const evVersions = fs.readdirSync(evDir)
  .map((f) => /^local-(\d+\.\d+\.\d+)-registry-consumer-darwin-arm64-simple\.json$/.exec(f)?.[1])
  .filter(Boolean);
if (evVersions.length === 0) throw new Error('no tracked consumer evidence — cannot derive the evidenced npm version');
export const EVIDENCE_VERSION = evVersions.sort((a, b) => {
  const [a1, a2, a3] = a.split('.').map(Number);
  const [b1, b2, b3] = b.split('.').map(Number);
  return (b1 - a1) || (b2 - a2) || (b3 - a3);
})[0];
const gitOut = (args) => { try { return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim(); } catch { return ''; } };
const HEAD = gitOut(['rev-parse', 'HEAD']);
export const HEAD_SHORT = HEAD ? HEAD.slice(0, 7) : 'unknown';
export const DESCRIBE = gitOut(['describe', '--tags', '--always']) || 'unknown';

// Rendered outputs of the real renderer drive, refreshed by render() in each file's beforeAll.
export const state = { mdText: '', proofDoc: null };
const ledgerCache = new Map();
const ledger = (w) => {
  if (!ledgerCache.has(w)) ledgerCache.set(w, JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/v5-trace', `${w}.json`), 'utf8')));
  return ledgerCache.get(w);
};
export { ledger };
const runRenderer = (args = []) => execFileSync('node', [path.join(ROOT, SCRIPT), ...args], { cwd: ROOT, timeout: 60_000, encoding: 'utf8' });
export { runRenderer };

const mdLines = () => state.mdText.split('\n');
const section = (w) => {
  const lines = mdLines();
  const start = lines.findIndex((l) => l.startsWith(`### ${w} —`));
  expect(start, `section ${w}`).toBeGreaterThanOrEqual(0);
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) if (lines[i].startsWith('### V5-')) { end = i; break; }
  return lines.slice(start, end).join('\n');
};
export { section };
const bullet = (w, id) => {
  const m = section(w).match(new RegExp(`^- \\[${w}:${id}\\].*$`, 'm'));
  expect(m, `bullet [${w}:${id}]`).toBeTruthy();
  return m[0];
};
export { bullet };
const refTokens = (text) => [...text.matchAll(/ref:(\S+)/g)].map((m) => m[1].replace(/[.,;)]+$/, ''));
export { refTokens };
const refResolves = (token) => {
  const rel = token.replace(/^ref:/, '').split('#')[0];
  if (!fs.existsSync(path.join(ROOT, rel))) return false;
  const lm = token.match(/#L(\d+)$/);
  if (lm) return Boolean(fs.readFileSync(path.join(ROOT, rel), 'utf8').split('\n')[Number(lm[1]) - 1]);
  return true;
};
export { refResolves };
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

// Renders into a run-scoped temp dir via --out-dir: driving the REAL renderer must never write
// the tracked docs/ tree — a tracked-file mutation mid-release-verify would change the candidate
// fingerprint and invalidate the whole verify run ("candidate changed during verification").
// Every assertion reads the freshly rendered output from the temp dir; the committed docs/
// outputs are only refreshed by the maintainer at ship time (node scripts/release/owner-report-from-proof.mjs).
export const render = () => {
  state.outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'b31-vi-render-'));
  runRenderer(['--out-dir', state.outDir, '--evidence-version', EVIDENCE_VERSION]);
  state.mdText = fs.readFileSync(path.join(state.outDir, path.basename(MD)), 'utf8');
  state.proofDoc = JSON.parse(fs.readFileSync(path.join(state.outDir, path.basename(PROOF)), 'utf8'));
};
export const cleanupRender = () => {
  if (state.outDir) { try { fs.rmSync(state.outDir, { recursive: true, force: true }); } catch { /* temp dir */ } state.outDir = null; }
};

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
    expect(b, `${key} blocker + resume trigger`).toContain(`blocker thật (actual blocker): ${ledger('UVE').requirements.some((r) => ['500', '800'].includes(r.id) && !['done', 'na'].includes(r.status)) ? 'xem mục "Giới hạn còn lại" — UVE:' : 'không có, mọi điều kiện live đã đóng'}`);
    expect(b, `${key} resume trigger names the workflows`).toContain('điều kiện resume an toàn tiếp theo (next safe resume trigger): owner dispatch `.github/workflows/uve-shadow.yml` (và `.github/workflows/cross-platform-ci.yml`)');
    for (const m of b.matchAll(/\b(A\d{2}): /g)) {
      const token = m[1];
      const link = new RegExp(`${token}: đã liên kết ma trận \\(ref:docs/release/v5-acceptance-matrix\\.md#L(\\d+)\\)`).exec(b);
      if (link) {
        const matrixLine = fs.readFileSync(path.join(ROOT, MATRIX), 'utf8').split('\n')[Number(link[1]) - 1];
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
      expect(state.mdText, `${key} target section ${heading}`).toContain(heading);
    }
  } else if (id === '205') {
    expect(b, `${key} source`).toContain(`nguồn (source): HEAD \`${HEAD_SHORT}\` (describe \`${DESCRIBE}\`)`);
    expect(b, `${key} package`).toContain(`gói (package): \`package.json\` \`${VERSION}\``);
    expect(b, `${key} registry`).toContain('registry (npm): bằng chứng consumer ref:docs/release/registry-consumer-evidence/');
    expect(b, `${key} consumer`).toContain('consumer thật (actual consumer): mục 8');
    expect(state.mdText, 'section 8 carries consumer runs').toContain('## 8. Bằng chứng cài đặt (installation evidence)');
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
export { assertItem };
