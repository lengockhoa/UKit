#!/usr/bin/env node
// Static test-speed inventory: scans test files for slow-by-construction anti-patterns and joins
// measured time from vitest JSON reports. Read-only; never edits tests.
//   node scripts/audit/test-speed-inventory.mjs [--root <dir>] [--tests tests] [--timing <dir-or-json>]...
//        [--json <out.json>] [--md <out.md>] [--top N]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const BUDGETS = { unit: 40, integration: 20, 'app-heavy': 10, e2e: 10 };

// Each pattern: id, regex over comment-stripped source, count = matches. `saveFactor` is the share of
// the file's measured time a conversion typically removes (research estimate, not a promise).
export const PATTERNS = [
  { id: 'spawn', re: /\b(?:spawnSync|execFileSync|execSync|execFile|spawn|exec)\s*\(/g, saveFactor: 0.5, fix: 'call the hook/CLI entry in-process; keep <=N boundary e2e' },
  { id: 'install', re: /\b(?:runInstallPipeline|installUkit|ukit\s+install|['"`]install['"`])\b/g, saveFactor: 0.7, fix: 'build one shared snapshot fixture (beforeAll) and cp per test' },
  { id: 'template-copy', re: /\b(?:cpSync|fs\.cp|copySync)\s*\([^)]*template/g, saveFactor: 0.5, fix: 'copy a prebuilt snapshot once, reuse read-only' },
  { id: 'sleep', re: /Atomics\.wait\s*\(|new Promise\s*\(\s*\(?\w*\)?\s*=>\s*setTimeout\(|\bsleep(?:Sync)?\s*\(|setTimeout\s*\(\s*r(?:es|esolve)?\s*,/g, saveFactor: 0.8, fix: 'vi.useFakeTimers() or wait on a condition/event' },
  { id: 'polling', re: /\bwhile\s*\([^)]*(?:Date\.now|performance\.now|existsSync|deadline)[^)]*\)|waitFor\w*\s*\(|pollUntil\w*\s*\(/g, saveFactor: 0.6, fix: 'await the event/promise; condition wait with tiny interval' },
  { id: 'git-init', re: /['"`]git['"`]\s*,\s*\[?\s*['"`]init|git init\b/g, saveFactor: 0.5, fix: 'init one repo template in beforeAll and cp' },
  { id: 'env-mutation', re: /process\.env(?:\.[A-Za-z_]\w*|\[[^\]]+\])\s*=(?!=)|delete\s+process\.env/g, saveFactor: 0.1, fix: 'pass env/options explicitly or use vi.stubEnv + unstubAllEnvs' },
];

const STRIP = /\/\*[\s\S]*?\*\/|(^|[^:'"`\\])\/\/[^\n]*/g;
const stripComments = (s) => s.replace(STRIP, '$1');

export function categorize(rel, src) {
  if (/(^|\/)e2e(\/|$)/.test(rel)) return 'e2e';
  if (/(^|\/)integration(\/|$)/.test(rel)) return 'integration';
  if (/runInstallPipeline|supertest|createApp|spawnSync|execFileSync/.test(src)) return 'app-heavy';
  return 'unit';
}

export function countCases(src) {
  const s = stripComments(src);
  const plain = (s.match(/\b(?:it|test)(?:\.(?:only|skip|concurrent|fails|skipIf|runIf))?\s*\(/g) || []).length;
  const each = (s.match(/\b(?:it|test)\.each\b/g) || []).length;
  return { declared: plain + each, eachBlocks: each };
}

export function hasEnvRestore(src) {
  return /vi\.stubEnv|unstubAllEnvs|(?:afterEach|afterAll)\s*\([^]*?process\.env|\{\s*\.\.\.process\.env\s*\}\s*;?[^]*?process\.env\s*=/.test(src);
}

export function scanSource(rel, src) {
  const s = stripComments(src);
  const counts = {};
  for (const p of PATTERNS) counts[p.id] = (s.match(p.re) || []).length;
  const { declared, eachBlocks } = countCases(src);
  const category = categorize(rel, s);
  const budget = BUDGETS[category];
  const flags = [];
  for (const p of PATTERNS) {
    if (!counts[p.id]) continue;
    flags.push(p.id);
    if (p.id === 'env-mutation' && !hasEnvRestore(s)) flags.push('env-no-restore');
  }
  // per-test / loop placement for install, copy, git-init, spawn
  const hot = /(?:beforeEach|\bit\s*\(|\btest\s*\(|\bfor\s*\(|\.each\b)/.test(s);
  if (hot && (counts.install || counts['template-copy'] || counts['git-init']) && !flags.includes('per-test-setup')) flags.push('per-test-setup');
  if (hot && counts.spawn > 3 && !flags.includes('spawn-loop')) flags.push('spawn-loop');
  if (declared > budget) flags.push('oversized');
  return { category, budget, cases: declared, eachBlocks, lines: src.split('\n').length, counts, flags };
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.test\.(?:js|mjs|ts|cjs)$/.test(e.name)) out.push(p);
  }
  return out;
}

export function loadTiming(sources) {
  const map = new Map(); // rel path -> { ms, tests, slowest }
  const files = [];
  for (const src of sources) {
    if (!fs.existsSync(src)) continue;
    if (fs.statSync(src).isDirectory()) {
      for (const d of fs.readdirSync(src)) {
        const f = path.join(src, d, 'report.json');
        if (fs.existsSync(f)) files.push(f);
      }
      if (fs.existsSync(path.join(src, 'report.json'))) files.push(path.join(src, 'report.json'));
    } else files.push(src);
  }
  for (const f of files) {
    let j; try { j = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { continue; }
    for (const r of j.testResults || []) {
      const m = /(?:^|\/)(tests\/.+)$/.exec(String(r.name).replace(/\\/g, '/'));
      if (!m) continue;
      const ms = Math.max(0, (r.endTime || 0) - (r.startTime || 0));
      const slowest = Math.max(0, ...(r.assertionResults || []).map((a) => a.duration || 0));
      const prev = map.get(m[1]);
      if (!prev || ms > prev.ms) map.set(m[1], { ms, tests: (r.assertionResults || []).length, slowest });
    }
  }
  return map;
}

export function buildInventory({ root, testsDir = 'tests', timing = new Map() }) {
  const base = path.join(root, testsDir);
  const rows = [];
  for (const abs of walk(base).sort()) {
    const rel = path.relative(root, abs).split(path.sep).join('/');
    const info = scanSource(rel, fs.readFileSync(abs, 'utf8'));
    const t = timing.get(rel) || null;
    const ms = t ? t.ms : null;
    let saveMs = 0;
    if (ms) {
      const f = PATTERNS.filter((p) => info.flags.includes(p.id)).map((p) => p.saveFactor);
      // combine independent factors but cap: a file cannot save more than 90%
      saveMs = Math.round(ms * Math.min(0.9, 1 - f.reduce((a, x) => a * (1 - x), 1)));
    }
    rows.push({ file: rel, ...info, ms, measuredTests: t ? t.tests : null, slowestTestMs: t ? t.slowest : null, saveableMs: saveMs });
  }
  rows.sort((a, b) => (b.saveableMs - a.saveableMs) || ((b.ms || 0) - (a.ms || 0)) || a.file.localeCompare(b.file));
  const totals = { files: rows.length, cases: rows.reduce((a, r) => a + r.cases, 0), measuredFiles: rows.filter((r) => r.ms != null).length,
    totalMs: rows.reduce((a, r) => a + (r.ms || 0), 0), saveableMs: rows.reduce((a, r) => a + r.saveableMs, 0), flagCounts: {}, flagMs: {} };
  for (const r of rows) for (const fl of r.flags) {
    totals.flagCounts[fl] = (totals.flagCounts[fl] || 0) + 1;
    totals.flagMs[fl] = (totals.flagMs[fl] || 0) + (r.ms || 0);
  }
  return { totals, rows };
}

export function renderMarkdown(inv, top = 100) {
  const s = (ms) => (ms == null ? '-' : (ms / 1000).toFixed(1));
  const t = inv.totals;
  const L = ['# Test speed inventory', '',
    'Generated by `node scripts/audit/test-speed-inventory.mjs`. Static anti-pattern scan joined with measured per-file time; `saveable` is a heuristic estimate (per-pattern factors in the script), not a promise. Plan: `docs/plans/TEST-SUITE-REVIEW-PLAN.md`.', '',
    `Files ${t.files} (timed ${t.measuredFiles}) - declared cases ${t.cases} - measured ${s(t.totalMs)} s - est. saveable ${s(t.saveableMs)} s`, '',
    '## Anti-pattern counts', '', '| flag | files | measured s in flagged files |', '|---|---:|---:|'];
  for (const k of Object.keys(t.flagCounts).sort((a, b) => t.flagMs[b] - t.flagMs[a])) L.push(`| ${k} | ${t.flagCounts[k]} | ${s(t.flagMs[k])} |`);
  L.push('', `## Top ${top} by estimated saveable time`, '', '| # | file | time s | saveable s | cases | cat/budget | flags |', '|---:|---|---:|---:|---:|---|---|');
  inv.rows.slice(0, top).forEach((r, i) => L.push(`| ${i + 1} | ${r.file} | ${s(r.ms)} | ${s(r.saveableMs)} | ${r.cases} | ${r.category}/${r.budget} | ${r.flags.join(', ')} |`));
  const over = inv.rows.filter((r) => r.flags.includes('oversized'));
  L.push('', `## Oversized files (${over.length})`, '', over.slice(0, 40).map((r) => `- ${r.file}: ${r.cases} cases > ${r.category} budget ${r.budget}`).join('\n'), '');
  return L.join('\n');
}

function main(argv) {
  const opt = { root: process.cwd(), tests: 'tests', timing: [], top: 100 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root') opt.root = path.resolve(argv[++i]);
    else if (a === '--tests') opt.tests = argv[++i];
    else if (a === '--timing') opt.timing.push(argv[++i]);
    else if (a === '--json') opt.json = argv[++i];
    else if (a === '--md') opt.md = argv[++i];
    else if (a === '--top') opt.top = Number(argv[++i]) || 100;
    else { console.error(`unknown flag ${a}`); process.exit(2); }
  }
  const inv = buildInventory({ root: opt.root, testsDir: opt.tests, timing: loadTiming(opt.timing) });
  if (opt.json) fs.writeFileSync(opt.json, JSON.stringify(inv, null, 2) + '\n');
  const md = renderMarkdown(inv, opt.top);
  if (opt.md) fs.writeFileSync(opt.md, md + '\n'); else if (!opt.json) process.stdout.write(md + '\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
