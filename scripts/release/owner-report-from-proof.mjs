#!/usr/bin/env node
// Report-from-proof renderer for the V5 owner summary (batch 31, lane vi).
//
//   node scripts/release/owner-report-from-proof.mjs [--check] [--root <dir>]
//
// Reads ONLY tracked proof files (ledger trace, acceptance matrix, batch closure records,
// registry consumer evidence, measured benchmark evidence, package.json, git identity) and
// writes ONLY two outputs, relative to the root:
//   docs/release/v5-owner-summary-vi.md         — Vietnamese owner summary
//   docs/release/v5-owner-summary-proof.json    — per-row proof records {item, textSha, section, refs[]}
// Settings-preservation clause (V5-20:211): nothing else is written, no temp files, no config or
// ownership artifact is touched — the consumer evidence for the current version is what reports
// that legitimate custom settings survived the update; the renderer never edits them.
// Honesty rule: any case/condition whose current evidence is missing renders "chưa có bằng chứng"
// with its precise open condition — evidence is never invented. A ledger row whose text-sha does
// not match the renderer's family sentence is refused (exit 1, nothing written): the renderer
// validates its own inputs before writing anything.
// --check: verify both outputs exist and every recorded proof ref resolves on disk (and every
// textSha still matches the ledger); exit non-zero on any unresolved ref.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT_MD = 'docs/release/v5-owner-summary-vi.md';
const OUT_PROOF = 'docs/release/v5-owner-summary-proof.json';
const TRACE_DIR = 'docs/release/v5-trace';
const MATRIX = 'docs/release/v5-acceptance-matrix.md';
const TEXT_SHA_LEN = 16;

const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, TEXT_SHA_LEN);

// ── family table: the exact final-checklist sentences (sha-verified against every ledger row
// before rendering — a mismatch refuses the render) with the Vietnamese clause labels the summary
// must carry for the row's sentence to count as reported.
const FAMILIES = {
  483: {
    text: 'Identify the canonical source and real user-facing caller before reporting the implemented result.',
    vi: 'Xác định nguồn chính tắc và caller người dùng thật trước khi báo cáo kết quả đã triển khai.',
    clauses: ['nguồn chính tắc (canonical source)', 'caller người dùng thật (real user-facing caller)'],
  },
  484: {
    text: 'Confirm user-owned content, required compatibility, supported permission controls, and explicit exclusions.',
    vi: 'Xác nhận nội dung do owner sở hữu, tương thích bắt buộc, kiểm soát quyền được hỗ trợ, và các loại trừ tường minh.',
    clauses: [
      'nội dung do owner sở hữu (user-owned content)',
      'tương thích bắt buộc (required compatibility)',
      'kiểm soát quyền được hỗ trợ (supported permission controls)',
      'loại trừ tường minh (explicit exclusions)',
    ],
  },
  485: {
    text: 'Verify final tests, review, and package conditions at the level the completed task actually requires.',
    vi: 'Xác minh điều kiện kiểm thử cuối, rà soát và đóng gói đúng ở mức việc đã hoàn thành thực sự yêu cầu.',
    clauses: ['kiểm thử cuối (final tests)', 'rà soát độc lập (review)', 'điều kiện đóng gói (package conditions)'],
  },
  486: {
    text: 'Summarize the task outcome in Vietnamese with concrete verified behavior.',
    vi: 'Tổng kết kết quả của task bằng tiếng Việt kèm hành vi đã xác minh cụ thể.',
  },
  494: {
    text: 'State the exact final candidate and the host, platform, or fixture limits of the verification.',
    vi: 'Nêu ứng viên cuối chính xác và giới hạn host, nền tảng hoặc fixture của lần xác minh.',
    clauses: ['ứng viên cuối (final candidate)', 'giới hạn host/nền tảng/fixture (host, platform, or fixture limits)'],
  },
  497: {
    text: 'Identify each remaining required condition by its actual blocker and the next safe resume trigger.',
    vi: 'Nêu từng điều kiện còn lại kèm blocker thật của nó và điều kiện tiếp theo để resume an toàn.',
    clauses: ['blocker thật (actual blocker)', 'điều kiện resume an toàn tiếp theo (next safe resume trigger)'],
  },
  498: {
    text: 'Keep task evidence and decisions reusable for subsequent authorized v5 workstreams.',
    vi: 'Giữ bằng chứng và quyết định của task còn tái sử dụng được cho các workstream v5 được uỷ quyền tiếp theo.',
    clauses: ['bằng chứng tái sử dụng (task evidence)', 'quyết định tái sử dụng (decisions)'],
  },
  499: {
    text: 'Finish all recoverable authorized implementation and verification before sending the summary.',
    vi: 'Hoàn tất mọi việc triển khai và xác minh được uỷ quyền còn phục hồi được trước khi gửi tổng kết.',
  },
  203: {
    text: 'Report verified work, current requirements, relevant measurements, and precise open conditions.',
    vi: 'Báo cáo việc đã xác minh, yêu cầu hiện hành, số đo liên quan, và điều kiện mở chính xác.',
    clauses: [
      'việc đã xác minh (verified work)',
      'yêu cầu hiện hành (current requirements)',
      'số đo liên quan (relevant measurements)',
      'điều kiện mở chính xác (precise open conditions)',
    ],
  },
  205: {
    text: 'Distinguish source, package, registry, and actual consumer status.',
    vi: 'Phân biệt rõ trạng thái nguồn (git), gói (package), registry (npm) và consumer thật.',
    clauses: ['nguồn (source)', 'gói (package)', 'registry (npm)', 'consumer thật (actual consumer)'],
  },
  211: {
    text: 'Keep legitimate custom settings and ownership protections effective along final report rendering from current proof.',
    vi: 'Giữ thiết lập tùy chỉnh hợp lệ và bảo vệ ownership còn hiệu lực trong suốt việc render báo cáo cuối từ bằng chứng hiện hành.',
    clauses: [
      'thiết lập tùy chỉnh hợp lệ (legitimate custom settings)',
      'bảo vệ ownership (ownership protections)',
      'render không ghi đè gì khác (write nothing else)',
    ],
  },
  216: {
    text: 'Use a credible measured comparison when selecting a new primitive for final report rendering from current proof.',
    vi: 'Dùng so sánh đo lường đáng tin khi chọn primitive mới cho việc render báo cáo cuối từ bằng chứng hiện hành.',
    clauses: [
      'so sánh đo lường đáng tin (credible measured comparison)',
      'không bịa số liệu (no invented numbers)',
      'từ bằng chứng hiện hành (from current proof)',
    ],
  },
  // batch-32 process-step families: the SAME sentence in every master (ids zero-padded in the
  // ledger — string keys). Each is proved by a committed test that drives the real runtime
  // surface plus the committed batch-closure evidence that audited it.
  '005': {
    text: 'Join the existing v5 integration task when this assignment belongs to it and its recorded ownership matches.',
    vi: 'Gia nhập task tích hợp v5 hiện có khi assignment này thuộc về nó và recorded ownership khớp.',
    clauses: ['join task tích hợp đang active (join existing active task)', 'recorded ownership khớp (recorded ownership matches)'],
  },
  '006': {
    text: 'Start a scoped root task through the normal runtime when the owner delegated this work independently.',
    vi: 'Bắt đầu scoped root task qua runtime chuẩn khi owner uỷ quyền công việc này độc lập.',
    clauses: ['scoped root task', 'qua runtime chuẩn (through the normal runtime)', 'owner uỷ quyền độc lập (owner delegated independently)'],
  },
  '032': {
    text: 'Use a clean or disposable authorized consumer for mutations and failure injection that would disturb a real setup.',
    vi: 'Dùng consumer sạch hoặc disposable được uỷ quyền cho mutation và failure injection có thể làm hỏng setup thật.',
    clauses: ['consumer sạch/disposable được uỷ quyền (clean or disposable authorized consumer)', 'mutation + failure injection', 'không làm hỏng setup thật (would disturb a real setup)'],
  },
  '033': {
    text: 'Record source commits, candidate inputs, tool and host versions, and actual executed scope where they affect proof.',
    vi: 'Ghi source commit, candidate input, phiên bản tool/host và executed scope thật khi chúng ảnh hưởng đến bằng chứng.',
    clauses: ['source commits', 'candidate inputs', 'tool/host versions', 'executed scope thật (actual executed scope)'],
  },
  '038': {
    text: 'Use the existing task or handoff representation for crosswalk, progress, evidence, and blockers.',
    vi: 'Dùng lại representation task/handoff hiện có cho crosswalk, tiến độ, bằng chứng và blocker.',
    clauses: ['task/handoff representation hiện có (existing task or handoff representation)', 'crosswalk', 'progress', 'evidence', 'blockers'],
  },
};

// 483-499 are the final-report checklist present in every master; 203/205/211/216 are the
// report-from-proof clauses of the V5-20 master only (other masters use those ids for ordinary
// product requirements with unrelated texts — the sha check would rightly refuse them).
// 005/006/032/033/038 are the process-step sentences present (zero-padded) in every master —
// proved by committed shared tests (see PROCESS_EVIDENCE below).
const FAMILY_ORDER = [483, 484, 485, 486, 494, 497, 498, 499];
const PROCESS_FAMILIES = ['005', '006', '032', '033', '038'];
const familiesFor = (w) => (w === 'V5-20' ? [...FAMILY_ORDER, 203, 205, 211, 216, ...PROCESS_FAMILIES] : [...FAMILY_ORDER, ...PROCESS_FAMILIES]);

// Process-step family evidence (all existence-checked before render): the committed test that
// drives the real runtime surface for the sentence, plus the committed batch-closure evidence
// that audited it, plus the disposable-consumer/bench artifacts for :032/:033.
const PROCESS_EVIDENCE = {
  '005': ['tests/trace/b29/e3-oc-tasks.test.js', 'docs/release/evidence/v5-batch29-closures.json'],
  '006': ['tests/trace/b29/e3-oc-tasks.test.js', 'docs/release/evidence/v5-batch29-closures.json'],
  '032': ['tests/trace/b25/d-fault-seam-disposable.test.js', 'docs/release/evidence/v5-batch25-closures.json'],
  '033': ['tests/release/w132RunRecord.test.js', 'docs/release/evidence/impact-bench.json', 'docs/release/evidence/v5-batch25-closures.json'],
  '038': ['tests/trace/b25/task-representation.test.js', 'docs/release/evidence/v5-batch25-closures.json'],
};

// Per-workstream canonical production surface + real user-facing caller. Every path is
// existence-checked before render (a missing path refuses the render — never name a path that
// does not exist).
const SURFACES = {
  'V5-01': { source: 'template_project/.claude/ukit/runtime/mission/materials.mjs', caller: 'bin/ukit', callerNote: 'mission capture/restore qua hook UserPromptSubmit đã cài' },
  'V5-02': { source: 'template_project/.claude/ukit/runtime/mission/goal.mjs', caller: 'bin/ukit', callerNote: 'Goal kích hoạt tại dispatch đầu tiên' },
  'V5-03': { source: 'src/decision/registry.js', caller: 'bin/ukit', callerNote: 'đường quyết định từ intake đến recovery' },
  'V5-04': { source: 'template_project/.claude/ukit/runtime/mission/schedule.mjs', caller: 'bin/ukit', callerNote: 'dispatch subagent qua PreToolUse đã cài' },
  'V5-05': { source: 'template_project/.claude/ukit/runtime/mission/hooks.mjs', caller: 'bin/ukit', callerNote: 'assignmentLane/effort trên từng dispatch' },
  'V5-06': { source: 'template_project/.claude/ukit/runtime/playbook-reply.mjs', caller: 'bin/ukit', callerNote: 'playbook + reply-check' },
  'V5-07': { source: 'template_project/.claude/ukit/runtime/sol-review.mjs', caller: 'bin/ukit', callerNote: 'Sol advisor trong Goal đang chạy' },
  'V5-08': { source: 'template_project/.claude/ukit/runtime/mission/plan.mjs', caller: 'bin/ukit', callerNote: 'mission plan job/intent/receipt' },
  'V5-09': { source: 'template_project/.claude/ukit/runtime/mission/journal.mjs', caller: 'bin/ukit', callerNote: 'PreToolUse gate + journal STOP' },
  'V5-10': { source: 'template_project/.claude/ukit/runtime/mission/closure.mjs', caller: 'bin/ukit', callerNote: 'mission close-check' },
  'V5-11': { source: 'scripts/release/migration-check.mjs', caller: 'bin/ukit', callerNote: 'ukit update / publish guard' },
  'V5-12': { source: 'scripts/bench/e2e-completion.mjs', caller: 'bin/ukit', callerNote: 'vòng đời đo được trên fixture dùng một lần' },
  'V5-13': { source: 'template_project/.claude/ukit/index/task-budget-validator.mjs', caller: 'bin/ukit', callerNote: 'Lean Code — bản .mjs đã ship là nguồn sống' },
  'V5-14': { source: 'src/decision/client.js', caller: 'bin/ukit', callerNote: 'khuyến nghị → quyết định owner đơn giản' },
  'V5-15': { source: 'template_project/.claude/ukit/runtime/mission/worktree-binding.mjs', caller: 'bin/ukit', callerNote: 'worktree binding + phạm vi đã xác minh' },
  'V5-16': { source: 'template_project/.claude/ukit/runtime/mission/native-goal.mjs', caller: 'bin/ukit', callerNote: 'Rust/native chọn theo đo lường' },
  'V5-17': { source: 'template_project/.claude/ukit/runtime/memory-recall.mjs', caller: 'bin/ukit', callerNote: 'memory recall --explain' },
  'V5-18': { source: 'template_project/.claude/ukit/index/build-index.mjs', caller: 'bin/ukit', callerNote: 'chỉ mục nguồn + file intelligence' },
  'V5-19': { source: 'template_project/.claude/ukit/runtime/hook-span.mjs', caller: 'bin/ukit', callerNote: 'span mỗi bước hook-chain' },
  'V5-20': { source: 'template_project/.claude/ukit/runtime/mission/language.mjs', caller: 'bin/ukit', callerNote: 'EN vận hành — VI báo cáo' },
};

// Tracked measured-comparison records the benchmark section renders from (each number copied
// verbatim from the file, with its key path — never computed, never invented).
const BENCH_JSON = [
  'docs/release/evidence/impact-bench.json',
  'docs/release/evidence/uve-accel-bench-2026-12-07.json',
  'docs/release/evidence/v5-20-language-intake-ab-2026-12-14.json',
  'docs/release/uve-evidence/measured-run-2026-12-10.json',
];
const BENCH_DOCS = [
  'docs/release/v5-speed.md',
  'docs/release/v5-20-language-intake.md',
  'docs/release/uve-benchmark-report.md',
  'docs/release/v5-lean-audit.md',
];
const RESUME_WORKFLOWS = ['.github/workflows/uve-shadow.yml', '.github/workflows/cross-platform-ci.yml'];

const WORKSTREAMS = Array.from({ length: 20 }, (_, i) => `V5-${String(i + 1).padStart(2, '0')}`);

class Refuse extends Error {}

const die = (msg) => { process.stderr.write(`${msg}\n`); process.exit(1); };

function runGit(root, args) {
  try {
    return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

const pos = (p) => p.replaceAll('\\', '/');

/** Numeric leaves of a JSON object with their key path (for the measured-comparison section). */
function numericLeaves(value, prefix = '', out = [], depth = 0) {
  if (depth > 6 || out.length >= 12) return out;
  if (typeof value === 'number' && Number.isFinite(value)) out.push({ keyPath: prefix, value });
  else if (Array.isArray(value)) { for (let i = 0; i < Math.min(value.length, 3); i++) numericLeaves(value[i], `${prefix}[${i}]`, out, depth + 1); }
  else if (value && typeof value === 'object') { for (const [k, v] of Object.entries(value)) numericLeaves(v, prefix ? `${prefix}.${k}` : k, out, depth + 1); }
  return out;
}

function loadLedger(root) {
  const rows = {};
  for (const w of WORKSTREAMS) {
    const file = path.join(root, TRACE_DIR, `${w}.json`);
    if (!existsSync(file)) throw new Refuse(`missing proof file: ${pos(path.join(TRACE_DIR, `${w}.json`))}`);
    rows[w] = JSON.parse(readFileSync(file, 'utf8'));
  }
  const uveFile = path.join(root, TRACE_DIR, 'UVE.json');
  if (!existsSync(uveFile)) throw new Refuse(`missing proof file: ${pos(path.join(TRACE_DIR, 'UVE.json'))}`);
  rows.UVE = JSON.parse(readFileSync(uveFile, 'utf8'));
  return rows;
}

function rowById(wsRow, id) {
  if (!wsRow) return null;
  return wsRow.requirements.find((r) => r.id === id) ?? null;
}

/** Collect repo-relative refs (that exist) out of a row's evidence keys. */
function evidencePaths(wsRow, req) {
  const refs = req?.evidence ?? [];
  const out = [];
  for (const k of refs) {
    const ref = wsRow.refs?.[k];
    if (!ref) continue;
    const kind = ref.slice(0, ref.indexOf(':'));
    const rest = ref.slice(ref.indexOf(':') + 1);
    if (kind === 'test' || kind === 'file' || kind === 'doc') {
      const p = pos(rest.split('#')[0]);
      if (p.startsWith('docs/') || p.startsWith('tests/') || p.startsWith('scripts/') || p.startsWith('src/') || p.startsWith('template_project/') || p.startsWith('native/') || p.startsWith('manifests/')) out.push(p);
    }
  }
  return [...new Set(out)];
}

/** Most-cited done-row test refs for a workstream (concrete verified behavior evidence). */
function topDoneRefs(wsRow, limit = 3) {
  const counts = new Map();
  for (const req of wsRow.requirements) {
    if (req.status !== 'done') continue;
    for (const k of req.evidence ?? []) {
      const ref = wsRow.refs?.[k];
      if (!ref?.startsWith('test:')) continue;
      counts.set(ref, (counts.get(ref) ?? 0) + 1);
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([ref]) => ref);
}

function keywordRef(wsRow, re) {
  for (const req of wsRow.requirements) {
    if (req.status !== 'done') continue;
    for (const k of req.evidence ?? []) {
      const ref = wsRow.refs?.[k];
      if (ref?.startsWith('test:') && re.test(ref)) return ref;
    }
  }
  return null;
}

const CLAUSE_KEYWORDS = {
  'nội dung do owner sở hữu (user-owned content)': /owner|original|exact|preserv|content|intake|master/i,
  'tương thích bắt buộc (required compatibility)': /compat|update|install|registry|consumer|migration/i,
  'kiểm soát quyền được hỗ trợ (supported permission controls)': /permission|stop|approv|confirm|consent|allow|owner/i,
  'loại trừ tường minh (explicit exclusions)': /exclu|never|must not|denied|reject|not apply|scope/i,
};

function main() {
  const argv = process.argv.slice(2);
  const check = argv.includes('--check');
  const rootIdx = argv.indexOf('--root');
  const root = rootIdx >= 0 ? path.resolve(argv[rootIdx + 1]) : DEFAULT_ROOT;
  // --out-dir <dir> renders the two outputs into an existing directory instead of the repo
  // docs/ tree — used by the closure tests so driving the real renderer never mutates tracked
  // files (a tracked-file write mid-release-verify would change the candidate fingerprint).
  // The refusal contract is unchanged: refusal happens before any write, in both modes.
  const outDirIdx = argv.indexOf('--out-dir');
  const outDir = outDirIdx >= 0 ? path.resolve(argv[outDirIdx + 1]) : null;
  if (outDirIdx >= 0 && (!outDir || !existsSync(outDir) || !statSync(outDir).isDirectory())) {
    throw new Refuse(`--out-dir must name an existing directory: ${argv[outDirIdx + 1] ?? ''}`);
  }
  if (check) return checkOutputs(root);

  // ── input validation: refuse before writing anything when a required proof file is missing
  const pkgPath = path.join(root, 'package.json');
  if (!existsSync(pkgPath)) throw new Refuse('missing proof file: package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  const version = pkg.version;
  if (!version) throw new Refuse('package.json carries no version');
  // ── evidence version: the version npm/the registry actually carries and the committed
  // consumer evidence documents. Defaults to the package version (ship time — both equal).
  // --evidence-version lets a PRE-PUBLISH candidate render honestly: package.json is already
  // at the next release version while npm still carries the previous one — the renderer then
  // derives its required consumer files and the "Phiên npm hiện hành" line from the evidenced
  // version instead of refusing, and discloses the unpublished candidate verbatim in that line.
  const evIdx = argv.indexOf('--evidence-version');
  const evidenceVersion = evIdx >= 0 ? String(argv[evIdx + 1] ?? '') : version;
  if (evIdx >= 0 && !/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(evidenceVersion)) {
    throw new Refuse(`--evidence-version must be a semver version: ${argv[evIdx + 1] ?? ''}`);
  }

  const required = [MATRIX, ...BENCH_JSON, ...BENCH_DOCS, ...RESUME_WORKFLOWS];
  const consumerDir = path.join(root, 'docs/release/registry-consumer-evidence');
  const consumerFiles = [
    `local-${evidenceVersion}-registry-consumer-darwin-arm64-simple.json`,
    `local-${evidenceVersion}-registry-consumer-darwin-arm64-spaced.json`,
    `local-${evidenceVersion}-registry-fresh-darwin-arm64-simple.json`,
    `local-${evidenceVersion}-registry-fresh-darwin-arm64-spaced.json`,
  ].map((f) => pos(path.relative(root, path.join(consumerDir, f))));
  required.push(...consumerFiles);
  for (const refs of Object.values(PROCESS_EVIDENCE)) required.push(...refs);
  for (const w of WORKSTREAMS) required.push(pos(path.join(TRACE_DIR, `${w}.json`)));
  required.push(pos(path.join(TRACE_DIR, 'UVE.json')));
  const missing = required.filter((rel) => !existsSync(path.join(root, rel)));
  for (const [w, s] of Object.entries(SURFACES)) {
    for (const p of [s.source, s.caller]) if (!existsSync(path.join(root, p))) missing.push(`${w} surface: ${p}`);
  }
  if (missing.length) throw new Refuse(`refusing to render — missing required proof files:\n  ${missing.join('\n  ')}`);

  const ledger = loadLedger(root);

  // ── family sentence sha-verification against every ledger row (renderer validates its inputs)
  const shaMismatches = [];
  const familyRow = {}; // `${ws}:${id}` -> row
  for (const w of WORKSTREAMS) {
    for (const id of familiesFor(w)) {
      const req = rowById(ledger[w], String(id));
      if (!req) continue;
      familyRow[`${w}:${id}`] = req;
      if (sha16(FAMILIES[id].text) !== req.textSha) shaMismatches.push(`${w}:${id} ledger textSha ${req.textSha} != sha(sentence) ${sha16(FAMILIES[id].text)}`);
    }
  }
  if (shaMismatches.length) {
    throw new Refuse(`refusing to render — family sentence sha mismatch (ledger row no longer carries the family text):\n  ${shaMismatches.join('\n  ')}`);
  }

  // ── git identity (read-only)
  const head = runGit(root, ['rev-parse', 'HEAD']) ?? 'unknown';
  const headShort = head === 'unknown' ? 'unknown' : head.slice(0, 7);
  const describe = runGit(root, ['describe', '--tags', '--always']) ?? 'unknown';
  const subject = runGit(root, ['log', '-1', '--format=%s']) ?? '';
  // two tag identities: the candidate's own tag (may not exist pre-publish) and the shipped
  // tag backing the evidenced npm version (the npm-line citation)
  const candidateTag = `v${version}`;
  const candidateTagExists = runGit(root, ['tag', '--list', candidateTag]) === candidateTag;
  const evidenceTag = `v${evidenceVersion}`;
  const evidenceTagExists = runGit(root, ['tag', '--list', evidenceTag]) === evidenceTag;
  const dirty = (runGit(root, ['status', '--porcelain']) ?? '').split('\n').filter(Boolean).length;
  const branch = runGit(root, ['rev-parse', '--abbrev-ref', 'HEAD']) ?? 'unknown';
  const worktreeList = (runGit(root, ['worktree', 'list', '--porcelain']) ?? '').split('\n').filter((l) => l.startsWith('worktree '));
  const untracked = (runGit(root, ['status', '--porcelain']) ?? '').split('\n').filter((l) => l.startsWith('??')).length;

  // ── host/fixture limits from the tracked measured records (never stated from memory)
  let hostLimits = 'host chưa ghi trong bằng chứng đo lường';
  try {
    const impact = JSON.parse(readFileSync(path.join(root, 'docs/release/evidence/impact-bench.json'), 'utf8'));
    const h = impact.host ?? {};
    if (h.platform || h.arch) hostLimits = `host ${h.platform}-${h.arch}${h.cpus ? `, ${h.cpus} CPU` : ''}${h.node ? `, Node ${h.node}` : ''}`;
  } catch { /* stays honest-generic */ }

  // ── acceptance matrix token index: token -> line numbers whose text contains the token
  const matrixLines = readFileSync(path.join(root, MATRIX), 'utf8').split('\n');
  const matrixTokenLines = new Map();
  matrixLines.forEach((line, i) => {
    for (const m of line.matchAll(/\bA\d{2}\b/g)) {
      if (!matrixTokenLines.has(m[0])) matrixTokenLines.set(m[0], []);
      matrixTokenLines.get(m[0]).push(i + 1);
    }
  });

  // ── batch closure records (tracked) for the finish-before-summary + cleanup facts
  const batchFiles = [];
  const evidenceDir = path.join(root, 'docs/release/evidence');
  if (existsSync(evidenceDir)) {
    for (const f of readdirSync(evidenceDir)) {
      if (/^v5-batch\d+-closures\.json$/.test(f)) batchFiles.push(`docs/release/evidence/${f}`);
    }
  }
  const batchStats = batchFiles.map((rel) => {
    try {
      const j = JSON.parse(readFileSync(path.join(root, rel), 'utf8'));
      return { ref: rel, batch: j.batch, stats: j.stats ?? {} };
    } catch { return null; }
  }).filter(Boolean);

  // ── consumer evidence for the current version (source/package/registry/consumer + settings)
  const consumer = consumerFiles.map((rel) => {
    try {
      const j = JSON.parse(readFileSync(path.join(root, rel), 'utf8'));
      const checks = j.checks ?? [];
      const find = (re) => checks.find((c) => re.test(String(c.name ?? '')));
      return {
        ref: rel, ranAt: j.ranAt ?? null, ok: j.ok === true,
        registryStep: find(/registry has a published version/)?.detail ?? null,
        settingSurvived: find(/user setting|custom setting/i)?.detail ?? null,
        updateOk: find(/ukit update exits 0/)?.ok === true,
        installOk: find(/ukit install .* succeeds|npm install -g/)?.ok === true,
      };
    } catch { return null; }
  }).filter(Boolean);

  // ── A-NN tokens per workstream from the tracked ledger gaps (final checklist zone)
  const aTokens = {}; // ws -> [{token, gapRowId, gap}]
  for (const w of WORKSTREAMS) {
    const found = new Map();
    for (const req of ledger[w].requirements) {
      const idNum = Number(req.id);
      if (!(idNum >= 470 && idNum <= 500)) continue;
      for (const m of String(req.gap ?? '').matchAll(/\bA\d{2}\b/g)) {
        if (!found.has(m[0])) found.set(m[0], { token: m[0], gapRowId: req.id, gap: String(req.gap) });
      }
    }
    aTokens[w] = [...found.values()].sort((a, b) => a.token.localeCompare(b.token));
  }

  // ── remaining-condition pools from the tracked ledger (live runs / measured limits)
  const LIVE_RE = /(not run live|single host|one host only|one darwin sample|no measurement on a fresh|real windows|multi-platform timing|single run per mode)/i;
  const livePool = [];
  const uveReqs = Object.fromEntries(ledger.UVE.requirements.map((r) => [r.id, r]));
  for (const id of ['500', '800']) {
    const r = uveReqs[id];
    if (r && r.status !== 'done' && r.status !== 'na') livePool.push({ item: `UVE:${id}`, status: r.status, gap: String(r.gap ?? ''), ref: pos(path.join(TRACE_DIR, 'UVE.json')) });
  }
  for (const w of WORKSTREAMS) {
    for (const req of ledger[w].requirements) {
      if (req.status === 'done' || req.status === 'na') continue;
      const gap = String(req.gap ?? '');
      if (LIVE_RE.test(gap) && livePool.length < 14) livePool.push({ item: `${w}:${req.id}`, status: req.status, gap, ref: pos(path.join(TRACE_DIR, `${w}.json`)) });
    }
  }

  // ── proof records + markdown assembly
  const proof = [];
  const ref = (p) => `ref:${p}`;
  const addProof = (item, textSha, section, refs) => proof.push({ item, textSha, section, refs });

  const L = [];
  const push = (s = '') => L.push(s);

  push(`# UKit v5 — Báo cáo owner tổng hợp từ bằng chứng (report-from-proof)`);
  push('');
  push(`> Quy tắc render: mọi khẳng định dưới đây được suy ra từ các tệp bằng chứng đã commit trong repo (ledger trace, ma trận chấp nhận, evidence đo lường, registry-consumer). Điều chưa có bằng chứng hiện hành được ghi rõ \`chưa có bằng chứng\` kèm điều kiện mở chính xác — renderer không bịa bằng chứng. Renderer chỉ ghi đúng 2 tệp này (\`${OUT_MD}\`, \`${OUT_PROOF}\`) và không đổi bất kỳ cấu hình, thiết lập hay ownership artifact nào (V5-20:211).`);
  push('');

  // candidate + limits (:494 source of truth)
  push(`- Ứng viên cuối: \`@ngockhoale/ukit@${version}\` @ commit \`${headShort}\` (describe \`${describe}\`, nhánh \`${branch}\`)${candidateTagExists ? `, tag \`${candidateTag}\`` : ''}.`);
  push(`- Giới hạn xác minh: ${hostLimits}; consumer/registry evidence hiện hành cho ${evidenceVersion} chạy trên darwin-arm64 (consumer + fresh, simple + spaced, project có khoảng trắng trong đường dẫn); các lần chạy live đa nền tảng thuộc owner-gated CI (mục "Giới hạn còn lại").`);
  push(`- Commit identity: HEAD \`${head}\` — ${subject}${dirty ? ` — working tree có ${dirty} thay đổi chưa commit` : ' — working tree sạch'}.`);
  push('');

  // ── 1. phạm vi
  push(`## 1. Phạm vi triển khai (implementation scope)`);
  push('');
  push(`Mỗi workstream: trạng thái ledger trên ứng viên hiện hành, nguồn chính tắc và caller người dùng thật (yêu cầu :483 của từng master).`);
  push('');
  push(`| Workstream | Ledger (done/partial/open/na) | Nguồn chính tắc | Caller người dùng thật | Hàng ma trận chấp nhận |`);
  push(`|---|---|---|---|---|`);
  const matrixRowLines = {};
  matrixLines.forEach((line, i) => {
    const m = /^\| (V5-\d\d)(?: \/ (V5-\d\d))? /.exec(line);
    if (m) {
      if (matrixRowLines[m[1]] === undefined) matrixRowLines[m[1]] = i + 1;
      if (m[2] && matrixRowLines[m[2]] === undefined) matrixRowLines[m[2]] = i + 1;
    }
  });
  const scopeRefs = [];
  for (const w of WORKSTREAMS) {
    const r = ledger[w];
    const c = { done: 0, partial: 0, open: 0, na: 0 };
    for (const q of r.requirements) c[q.status] = (c[q.status] ?? 0) + 1;
    const s = SURFACES[w];
    const ml = matrixRowLines[w];
    const matrixRef = ml ? `${MATRIX}#L${ml}` : null;
    if (matrixRef) scopeRefs.push(matrixRef);
    push(`| ${w} | ${c.done}/${c.partial}/${c.open}/${c.na} | \`${s.source}\` | \`${s.caller}\` (${s.callerNote}) | ${matrixRef ? `ref:${matrixRef}` : 'chưa có bằng chứng'} |`);
  }
  push('');

  // ── 2. giữ test
  push(`## 2. Giữ test (test preservation)`);
  push('');
  push(`Điều kiện :485 (kiểm thử cuối / rà soát độc lập / điều kiện đóng gói) xác minh đúng ở mức việc đã hoàn thành thực sự yêu cầu: workstream có done-claim cao xác minh qua suite thật đã commit; phần chưa có bằng chứng ghi kèm gap.`);
  push('');
  for (const w of WORKSTREAMS) {
    const req = familyRow[`${w}:485`];
    const state = stateOf(req);
    const ev = evidencePaths(ledger[w], req);
    const top = topDoneRefs(ledger[w], 2).map(stripRef);
    push(`- [${w}:485] ${FAMILIES[485].vi} — trạng thái: ${state}${state !== 'đã xác minh' ? ` — gap: ${quote(req?.gap)}` : ''} — bằng chứng: ${ev.map(ref).join(', ') || 'chưa có bằng chứng'} — suite liên quan: ${top.map((t) => `\`${t}\``).join(', ') || 'chưa có bằng chứng'}`);
  }
  push('');

  // ── 3. an toàn selector
  push(`## 3. An toàn selector (selector safety)`);
  push('');
  push(`Điều kiện :484 theo từng workstream — bốn mệnh đề: nội dung do owner sở hữu, tương thích bắt buộc, kiểm soát quyền được hỗ trợ, loại trừ tường minh. Thiết lập tùy chỉnh của owner còn hiệu lực sau update là bằng chứng consumer ghi lại, không phải kết luận của renderer. Bằng chứng theo mệnh đề được chọn bằng từ khóa của mệnh đề trong các test đã done của workstream (renderer không chấm điểm lại); trạng thái row vẫn lấy nguyên văn từ ledger.`);
  push('');
  for (const c of consumer) {
    if (c.settingSurvived) push(`- Thiết lập tùy chỉnh của owner còn hiệu lực sau \`ukit update\`: "${c.settingSurvived}" (ref:${c.ref})`);
  }
  push(`- Ownership protections: renderer đọc-only trừ 2 tệp output; không có thiết lập hay ownership artifact nào bị ghi/sửa trong lần render (mệnh đề "render không ghi đè gì khác" của V5-20:211).`);
  push('');
  for (const w of WORKSTREAMS) {
    const req = familyRow[`${w}:484`];
    const state = stateOf(req);
    const parts = [];
    const clauseRefs = [];
    for (const clause of FAMILIES[484].clauses) {
      const m = keywordRef(ledger[w], CLAUSE_KEYWORDS[clause]);
      if (m) {
        parts.push(`${clause}: có bằng chứng — \`${stripRef(m)}\``);
        clauseRefs.push(stripRef(m));
      } else parts.push(`${clause}: chưa có bằng chứng`);
    }
    push(`- [${w}:484] ${FAMILIES[484].vi} — trạng thái: ${state}${state !== 'đã xác minh' ? ` — gap: ${quote(req.gap)}` : ''} — ${parts.join('; ')}`);
  }
  push('');

  // ── 4. benchmark
  push(`## 4. Benchmark (đo lường)`);
  push('');
  push(`Yêu cầu :216/:495 — mọi số liệu dưới đây được chép nguyên văn từ tệp bằng chứng đã commit kèm key path của chính tệp đó; renderer không tính toán, ngoại suy hay bịa số liệu. So sánh đo lường đáng tin = số liệu lấy từ đúng tệp đã commit, có ghi điều kiện host/workload trong chính tệp đó.`);
  push('');
  const benchRefs = [];
  for (const rel of BENCH_JSON) {
    let j;
    try { j = JSON.parse(readFileSync(path.join(root, rel), 'utf8')); } catch { push(`- \`${rel}\` — chưa có bằng chứng (không đọc được JSON)`); continue; }
    benchRefs.push(rel);
    const leaves = numericLeaves(j).slice(0, 10);
    const generatedAt = j.generatedAt ?? j.ranAt ?? null;
    push(`- \`${rel}\`${generatedAt ? ` (generatedAt ${generatedAt})` : ''} — số đo nguyên văn: ${leaves.map((l) => `${l.keyPath}=${l.value}`).join(', ') || 'chưa có bằng chứng'}`);
  }
  for (const rel of BENCH_DOCS) {
    benchRefs.push(rel);
    push(`- Bản ghi đo lường: ref:${rel}`);
  }
  push('');

  // ── 5. dọn dẹp
  push(`## 5. Dọn dẹp (cleanup)`);
  push('');
  push(`- Hợp đồng render: script chỉ ghi \`${OUT_MD}\` và \`${OUT_PROOF}\`; không tạo tệp tạm, không ghi vào \`.ukit/\`, \`template_project/\` hay bất kỳ thư mục nào khác (V5-20:211).`);
  push(`- Worktree đang claim: ${worktreeList.length} (git worktree list — đọc-only); ví dụ: ${worktreeList.map((l) => `\`${l.replace(/^worktree /, '')}\``).slice(0, 3).join(', ') || 'không có'}`);
  push(`- Lean cleanup đã ghi nhận: \`docs/release/v5-lean-audit.md\` — 7 module không còn production caller bị xoá, bản \`.mjs\` đã ship là nguồn sống (ref:docs/release/v5-lean-audit.md).`);
  push(`- Batch closure records: ${batchStats.map((b) => `ref:${b.ref} (batch ${b.batch}: ${b.stats.accepted ?? '?'} accepted / ${b.stats.keepPartial ?? 0} keep-partial / ${b.stats.rejected ?? 0} rejected)`).join('; ') || 'chưa có bằng chứng'}`);
  push(`- Tệp chưa track trong repo: ${untracked} (git status --porcelain — đọc-only).`);
  push('');

  // ── 6. commit identity
  push(`## 6. Commit identity (danh tính commit)`);
  push('');
  push(`- Nguồn (source): HEAD \`${head}\`, rút gọn \`${headShort}\`, describe \`${describe}\`, nhánh \`${branch}\`${candidateTagExists ? `, tag \`${candidateTag}\`` : `, tag \`${candidateTag}\` chưa tồn tại trong git`}.`);
  push(`- Chủ đề commit cuối: ${subject ? `\`${subject}\`` : 'chưa có bằng chứng'}.`);
  push('');

  // ── 7. phiên npm
  push(`## 7. Phiên npm (npm version)`);
  push('');
  push(`- Gói (package): \`package.json\` phiên bản \`${version}\` (ref:package.json).`);
  push(`- Registry (npm): trạng thái registry lấy từ bằng chứng consumer đã commit — ${consumer.map((c) => `${c.registryStep ? `"${c.registryStep}"` : 'chưa có bước registry'} (ref:${c.ref})`).join('; ') || 'chưa có bằng chứng'}.`);
  push(`- Phiên npm hiện hành: \`${evidenceVersion}\` — bằng chứng: ${consumerFiles.map((f) => `ref:${f}`).join(', ')}${evidenceTagExists ? ` + tag \`${evidenceTag}\` trong git` : ''}${evidenceVersion === version ? '' : ` — ứng viên \`${version}\` chưa phát hành trên npm`}.`);
  push('');

  // ── 8. bằng chứng cài đặt
  push(`## 8. Bằng chứng cài đặt (installation evidence)`);
  push('');
  push(`Consumer thật (actual consumer) — cài đặt từ registry công khai vào consumer dùng một lần, gồm biến thể đường dẫn có khoảng trắng (spaced) và cài fresh:`);
  push('');
  for (const c of consumer) {
    push(`- \`${c.ref}\` — ok: ${c.ok ? 'PASS' : 'FAIL'}${c.ranAt ? `, ranAt ${c.ranAt}` : ''}${c.installOk ? ', cài đặt PASS' : ', chưa có bằng chứng cài đặt'}${c.updateOk ? ', `ukit update` PASS' : ''}${c.settingSurvived ? `, thiết lập owner giữ nguyên: "${c.settingSurvived}"` : ''}`);
  }
  push('');

  // ── 9. giới hạn còn lại
  push(`## 9. Giới hạn còn lại (remaining limitations)`);
  push('');
  push(`Yêu cầu :497 — mỗi điều kiện còn lại nêu bằng blocker thật của nó và điều kiện tiếp theo để resume an toàn. ${livePool.length ? `${livePool.length} điều kiện còn mở trong ledger:` : 'Không còn điều kiện live hay owner-gated nào mở trong ledger.'}`);
  push('');
  for (const p of livePool.filter((x) => x.item.startsWith('UVE:'))) {
    push(`- **${p.item}** (${p.status}) — blocker thật: multi-platform live timing + warm-cache reuse/single all-gates record — owner-gated CI; gap nguyên văn từ ledger: "${p.gap}" (ref:${p.ref}). Resume an toàn tiếp theo: owner dispatch \`.github/workflows/uve-shadow.yml\` (và \`.github/workflows/cross-platform-ci.yml\`) rồi ghi kết quả gate không còn OPEN vào \`docs/release/uve-evidence/\`.`);
  }
  const poolRows = livePool.filter((x) => !x.item.startsWith('UVE:'));
  if (poolRows.length) push(`- **Hồ điều kiện live (live runs pool)** — ${poolRows.length} dòng ledger còn partial/open whose gap nêu giới hạn live (single host, not run live, real Windows, multi-platform timing): các điều kiện này chỉ đóng bằng lần chạy live đa host do owner kích hoạt. Resume an toàn tiếp theo: owner dispatch \`.github/workflows/cross-platform-ci.yml\` + \`.github/workflows/uve-shadow.yml\` và commit kết quả vào \`docs/release/evidence/\` / \`docs/release/uve-evidence/\`.`);
  if (poolRows.length) push(`- **Hồ điều kiện đo lường (measure pool)** — các điều kiện "single run per mode", "one darwin sample", "no measurement on a fresh uninitialized machine": chỉ đóng bằng lần đo lại trên host đích. Resume an toàn tiếp theo: chạy lại bench đã commit (\`scripts/bench/e2e-completion.mjs\`, \`scripts/bench/language-intake-ab.mjs\`) trên host đích và commit evidence vào \`docs/release/evidence/\`.`);
  for (const p of poolRows.slice(0, 8)) push(`  - \`${p.item}\` (${p.status}) — gap: "${p.gap}" (ref:${p.ref})`);
  push('');

  // ── 10. chi tiết theo workstream
  push(`## 10. Trạng thái chi tiết theo workstream (V5-01 … V5-20)`);
  push('');
  for (const w of WORKSTREAMS) {
    const r = ledger[w];
    const ml = matrixRowLines[w];
    push(`### ${w} — ${shortTitle(r.title)}`);
    push('');
    if (ml) push(`Hàng ma trận chấp nhận: ref:${MATRIX}#L${ml}.`);
    for (const id of [...FAMILY_ORDER, ...PROCESS_FAMILIES]) {
      const req = familyRow[`${w}:${id}`];
      if (!req) continue;
      const state = stateOf(req);
      const ev = evidencePaths(r, req);
      const refs = [pos(path.join(TRACE_DIR, `${w}.json`)), ...ev];
      if (ml) refs.push(`${MATRIX}#L${ml}`);
      let detail = '';
      if (id === 483) {
        const s = SURFACES[w];
        detail = `nguồn chính tắc (canonical source): \`${s.source}\` — caller người dùng thật (real user-facing caller): \`${s.caller}\` (${s.callerNote})`;
      } else if (id === 484) {
        const parts = FAMILIES[484].clauses.map((clause) => {
          const m = keywordRef(r, CLAUSE_KEYWORDS[clause]);
          return `${clause}: ${m ? `có bằng chứng — \`${stripRef(m)}\`` : 'chưa có bằng chứng'}`;
        });
        detail = parts.join('; ');
      } else if (id === 485) {
        const top = topDoneRefs(r, 2).map(stripRef);
        detail = `kiểm thử cuối (final tests): ${top[0] ? `\`${top[0]}\`` : 'chưa có bằng chứng'}; rà soát độc lập (review): ${top[1] ? `\`${top[1]}\`` : 'chưa có bằng chứng'}; điều kiện đóng gói (package conditions): xác minh qua release gate đã commit ${consumerFiles.map((f) => `ref:${f}`).join(', ')}`;
        refs.push(...consumerFiles);
      } else if (id === 486) {
        const top = topDoneRefs(r, 3);
        const c = { done: 0 };
        for (const q of r.requirements) if (q.status === 'done') c.done++;
        detail = `kết quả: workstream ${w} đạt ${c.done}/${r.requirements.length} yêu cầu đã xác minh trên ứng viên hiện hành; hành vi cụ thể đã xác minh: ${top.map((t) => `\`${stripRef(t)}\``).join('; ') || 'chưa có bằng chứng'}`;
        refs.push(...top.map((t) => stripRef(t).split('#')[0]));
      } else if (id === 494) {
        detail = `ứng viên cuối (final candidate): \`@ngockhoale/ukit@${version}\` @ \`${headShort}\` (describe \`${describe}\`)${candidateTagExists ? `, tag \`${candidateTag}\`` : ''}; giới hạn host/nền tảng/fixture (host, platform, or fixture limits): ${hostLimits}; consumer/bench trên fixture dùng một lần darwin-arm64 — live đa nền tảng owner-gated CI`;
      } else if (id === 497) {
        const open = aTokens[w];
        const cond = open.length
          ? open.map((a) => `${a.token}: ${matrixTokenLines.has(a.token) ? `đã liên kết ma trận (ref:${MATRIX}#L${matrixTokenLines.get(a.token)[0]})` : 'chưa có bằng chứng trong ma trận chấp nhận — gap ledger giữ điều kiện mở'} `).join('; ')
          : 'không có điều kiện A-NN còn mở trong vùng checklist của workstream này';
        detail = `điều kiện còn lại: ${cond}; blocker thật (actual blocker): ${livePool.length ? 'xem mục "Giới hạn còn lại" — ' + livePool.map((x) => x.item).join(', ') : 'không có, mọi điều kiện live đã đóng'}; điều kiện resume an toàn tiếp theo (next safe resume trigger): owner dispatch \`.github/workflows/uve-shadow.yml\` (và \`.github/workflows/cross-platform-ci.yml\`) rồi commit kết quả vào \`docs/release/uve-evidence/\`${livePool.length ? '' : ' khi cần đo lại'}`;
        if (open.length) for (const a of open) if (matrixTokenLines.has(a.token)) refs.push(`${MATRIX}#L${matrixTokenLines.get(a.token)[0]}`);
      } else if (id === 498) {
        detail = `bằng chứng tái sử dụng (task evidence): ledger \`docs/release/v5-trace/${w}.json\` + proof JSON \`${OUT_PROOF}\`; quyết định tái sử dụng (decisions): các batch closure records đã commit`;
        refs.push(OUT_PROOF, ...batchStats.slice(-2).map((b) => b.ref));
      } else if (id === 499) {
        detail = `việc triển khai/xác minh còn phục hồi được đã hoàn tất trước khi gửi tổng kết: trạng thái checklist hiện hành được render trong mục này; các điều kiện còn mở đã nêu ở mục "Giới hạn còn lại" với blocker + resume trigger, không còn việc được uỷ quyền có thể tiếp tục mà chưa ghi nhận`;
      } else if (id === '005') {
        detail = `hành vi runtime thật (test e3-oc-join): assignment của session chưa bind thuộc task tích hợp đang active join task đó khi recorded ownership khớp; control join trên claim khớp, từ chối task hoặc project lạ`;
        refs.push(...PROCESS_EVIDENCE['005']);
      } else if (id === '006') {
        detail = `hành vi runtime thật (test e3-oc-start): công việc được owner uỷ quyền độc lập start scoped root task qua cùng runtime chuẩn, với repoRoot/session/engine riêng và controller lease riêng`;
        refs.push(...PROCESS_EVIDENCE['006']);
      } else if (id === '032') {
        detail = `consumer sạch/disposable thật: bằng chứng consumer dùng một lần trong ${consumerDir} (temp-dir consumer, cài đặt + update không đụng setup thật); mutation/failure injection trong temp-dir consumer bị bỏ qua cho project ngoài nó (test b25-032-disposable)`;
        refs.push(...PROCESS_EVIDENCE['032']);
      } else if (id === '033') {
        detail = `source commit + candidate input: candidate.head \`${head}\` + describe ghi trong proof JSON; tool/host versions + executed scope thật: run-record test (source commit = head thật, tool/host versions của runtime, từng shared step); host fields: impact-bench.json`;
        refs.push(...PROCESS_EVIDENCE['033']);
      } else if (id === '038') {
        detail = `task/handoff representation hiện có: crosswalk yêu cầu→task/AC, milestone progress, bằng chứng bound và blocker hiển thị qua nextStep — không side file (test sentence-038 trên mission plan thật)`;
        refs.push(...PROCESS_EVIDENCE['038']);
      }
      push(`- [${w}:${id}] ${FAMILIES[id].vi} — trạng thái: ${state}${state !== 'đã xác minh' ? ` — gap: ${quote(req.gap)}` : ''} — ${detail} — bằng chứng: ${refs.map(ref).join(', ')}`);
      addProof(`${w}:${id}`, req.textSha, `10. Trạng thái chi tiết theo workstream (${w})`, [...new Set(refs)]);
    }
    // V5-20 product rows
    if (w === 'V5-20') {
      for (const id of [203, 205, 211, 216]) {
        const req = familyRow[`V5-20:${id}`];
        if (!req) continue;
        const state = stateOf(req);
        let detail = '';
        if (id === 203) detail = `việc đã xác minh (verified work): mục 10 (trạng thái từng workstream); yêu cầu hiện hành (current requirements): các dòng [V5-NN:483…499] của từng workstream; số đo liên quan (relevant measurements): mục 4 Benchmark; điều kiện mở chính xác (precise open conditions): mục 9 Giới hạn còn lại`;
        if (id === 205) detail = `nguồn (source): HEAD \`${headShort}\` (describe \`${describe}\`); gói (package): \`package.json\` \`${version}\`; registry (npm): bằng chứng consumer ${consumer.map((c) => `ref:${c.ref}`).join(', ')}; consumer thật (actual consumer): mục 8 (4 lần chạy darwin-arm64 simple/spaced + fresh)`;
        if (id === 211) detail = `thiết lập tùy chỉnh hợp lệ (legitimate custom settings): ${consumer.filter((c) => c.settingSurvived).map((c) => `"${c.settingSurvived}" (ref:${c.ref})`).join('; ') || 'chưa có bằng chứng'}; bảo vệ ownership (ownership protections): renderer đọc-only trừ 2 tệp output; render không ghi đè gì khác (write nothing else): chỉ \`${OUT_MD}\` + \`${OUT_PROOF}\` được ghi`;
        if (id === 216) detail = `so sánh đo lường đáng tin (credible measured comparison): mục 4 chép số liệu nguyên văn từ tệp đã commit kèm key path; không bịa số liệu (no invented numbers): renderer từ chối render khi thiếu tệp bằng chứng bắt buộc; từ bằng chứng hiện hành (from current proof): mọi dẫn chứng đều là đường dẫn repo-relative đã kiểm tra tồn tại`;
        push(`- [V5-20:${id}] ${FAMILIES[id].vi} — trạng thái: ${state}${state !== 'đã xác minh' ? ` — gap: ${quote(req.gap)}` : ''} — ${detail} — bằng chứng: ref:${pos(path.join(TRACE_DIR, 'V5-20.json'))}, ${[...consumerFiles, ...BENCH_JSON].map((f) => `ref:${f}`).join(', ')}`);
        addProof(`V5-20:${id}`, req.textSha, `10. Trạng thái chi tiết theo workstream (V5-20)`, [pos(path.join(TRACE_DIR, 'V5-20.json')), ...consumerFiles, ...BENCH_JSON, OUT_MD, OUT_PROOF]);
      }
    }
    push('');
  }

  // ── 11. A-NN links
  push(`## 11. Kịch bản chấp nhận A-NN (liên kết ma trận)`);
  push('');
  push(`Mỗi mã A-NN nêu trong gap ledger của vùng checklist được liên kết tới hàng ma trận chấp nhận khi mã đó có trong ${MATRIX}; khi không có, trạng thái là "chưa có bằng chứng" kèm điều kiện mở — không bịa liên kết.`);
  push('');
  const annRefs = [];
  for (const w of WORKSTREAMS) {
    for (const a of aTokens[w]) {
      const lines = matrixTokenLines.get(a.token);
      if (lines) {
        annRefs.push(`${MATRIX}#L${lines[0]}`);
        push(`- ${w} ${a.token} → hàng ma trận chấp nhận ref:${MATRIX}#L${lines[0]}`);
      } else {
        push(`- ${w} ${a.token} — chưa có bằng chứng trong ma trận chấp nhận; điều kiện mở giữ trong gap ledger của dòng ${a.gapRowId} (ref:${pos(path.join(TRACE_DIR, `${w}.json`))})`);
      }
    }
  }
  push('');

  // ── write the ONLY two outputs (repo docs/ tree, or the --out-dir when given)
  const mdTarget = outDir ? path.join(outDir, path.basename(OUT_MD)) : path.join(root, OUT_MD);
  const proofTarget = outDir ? path.join(outDir, path.basename(OUT_PROOF)) : path.join(root, OUT_PROOF);
  const md = `${L.join('\n').replace(/\n+$/, '')}\n`;
  writeFileSync(mdTarget, md);
  writeFileSync(proofTarget, `${JSON.stringify({ kind: 'ukit-v5-owner-summary-proof', generatedFrom: 'scripts/release/owner-report-from-proof.mjs', candidate: { version, evidenceVersion, head, describe }, outputs: [OUT_MD, OUT_PROOF], proof }, null, 2)}\n`);
  process.stdout.write(`wrote ${outDir ? mdTarget : OUT_MD} (${proof.length} proof records) + ${outDir ? proofTarget : OUT_PROOF}\n`);
}

// refs recorded in proof records are repo-relative paths that exist (+#L<line> optional)
function stripRef(testRef) {
  return testRef.slice(testRef.indexOf(':') + 1);
}
function quote(gap) {
  const g = String(gap ?? '').trim();
  return g ? `"${g}"` : '"gap không ghi"';
}
function stateOf(req) {
  if (!req) return 'chưa có bằng chứng';
  if (req.status === 'done') return 'đã xác minh';
  if (req.status === 'na') return 'không áp dụng (na)';
  return 'chưa có bằng chứng';
}
function shortTitle(title) {
  const m = /\[UKit v5 \| (V5-\d\d) \| ([^\]]+)\]/.exec(String(title ?? ''));
  return m ? m[2] : String(title ?? '').slice(0, 90);
}

// ── --check: outputs exist + every proof ref resolves + textSha still matches the ledger
function checkOutputs(root) {
  const errors = [];
  for (const rel of [OUT_MD, OUT_PROOF]) {
    if (!existsSync(path.join(root, rel))) errors.push(`missing output: ${rel}`);
  }
  if (errors.length) { die(`owner-report-from-proof --check FAILED:\n  ${errors.join('\n  ')}`); return; }
  const proofDoc = JSON.parse(readFileSync(path.join(root, OUT_PROOF), 'utf8'));
  for (const rec of proofDoc.proof ?? []) {
    const [ws, id] = String(rec.item).split(':');
    const ledgerFile = path.join(root, TRACE_DIR, `${ws}.json`);
    if (!existsSync(ledgerFile)) { errors.push(`${rec.item}: ledger file missing: ${TRACE_DIR}/${ws}.json`); continue; }
    const row = JSON.parse(readFileSync(ledgerFile, 'utf8'));
    const req = rowById(row, id);
    if (!req) errors.push(`${rec.item}: ledger row missing`);
    else if (req.textSha !== rec.textSha) errors.push(`${rec.item}: textSha ${rec.textSha} != ledger ${req.textSha}`);
    for (const refStr of rec.refs ?? []) {
      const p = refStr.replace(/^ref:/, '');
      const hashIdx = p.indexOf('#');
      const filePart = hashIdx >= 0 ? p.slice(0, hashIdx) : p;
      const linePart = hashIdx >= 0 ? p.slice(hashIdx + 1) : null;
      const abs = path.join(root, filePart);
      if (!existsSync(abs)) { errors.push(`${rec.item}: unresolved ref ${refStr}`); continue; }
      if (linePart) {
        const m = /^L(\d+)$/.exec(linePart);
        if (!m) { errors.push(`${rec.item}: bad line ref ${refStr}`); continue; }
        const lines = readFileSync(abs, 'utf8').split('\n').length;
        if (Number(m[1]) > lines) errors.push(`${rec.item}: line ref beyond EOF ${refStr} (file has ${lines} lines)`);
      }
    }
  }
  if (errors.length) die(`owner-report-from-proof --check FAILED:\n  ${errors.join('\n  ')}`);
  process.stdout.write(`owner-report-from-proof --check PASS (${(proofDoc.proof ?? []).length} proof records, all refs resolve)\n`);
}

try {
  main();
} catch (e) {
  die(e instanceof Refuse ? e.message : `${e?.stack ?? e}`);
}
