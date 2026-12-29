#!/usr/bin/env node
// Portable test-speed audit (testing-quality skill, references/improve-suite.md). READ-ONLY: scans a
// project's JS/TS and Python test files for slow-by-construction anti-patterns, optionally joins measured
// durations (vitest/jest --json, pytest junit xml, pytest --durations text) and prints a ranked plan.
//   node .claude/ukit/index/test-speed-audit.mjs [--root <dir>] [--tests <dir>]... [--timing <file|dir>]...
//        [--framework <name>] [--top N] [--json <out>] [--md <out>] [--summary]
// Plain node ESM, no dependencies; paths are normalised so it works on macOS, Linux and Windows.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Same per-file case budgets as test-batches.mjs (unit/integration/app-heavy/e2e).
export const BUDGETS = Object.freeze({ unit: 40, integration: 20, 'app-heavy': 10, e2e: 10 });
const SKIP_DIRS = new Set(['node_modules', '.git', 'venv', '.venv', 'env', 'dist', 'build', 'coverage', '__pycache__', 'site-packages', '.tox', '.nuxt', '.next', '.output', 'target']);
const JS_FILE = /\.(?:test|spec)\.(?:[cm]?[jt]s|[jt]sx)$/;
const PY_FILE = /^(?:test_.+|.+_test)\.py$/;
const posix = (p) => p.split(path.sep).join('/').replace(/\\/g, '/');

// id, per-language regexes (over comment-stripped source), saveFactor = typical share of a file's
// measured time a conversion removes (heuristic, not a promise), fix = one-line remedy.
export const PATTERNS = [
  { id: 'spawn', js: /\b(?:spawnSync|execFileSync|execSync|execFile|spawn|exec)\s*\(/g, py: /\bsubprocess\.(?:run|Popen|call|check_call|check_output)\s*\(|\bos\.(?:system|popen)\s*\(/g, saveFactor: 0.5, fix: 'call the entry function in-process; keep <=2 boundary e2e per command' },
  { id: 'sleep', js: /Atomics\.wait\s*\(|new Promise\s*\(\s*\(?\w*\)?\s*=>\s*setTimeout\(|\bsleep(?:Sync)?\s*\(|setTimeout\s*\(\s*r(?:es|esolve)?\s*,/g, py: /\btime\.sleep\s*\(|\basyncio\.sleep\s*\(|(?<![\w.])sleep\s*\(\s*[\d.]/g, saveFactor: 0.8, fix: 'fake timers / frozen clock, or wait on a condition with a deadline' },
  { id: 'polling', js: /\bwhile\s*\([^)]*(?:Date\.now|performance\.now|existsSync|deadline)[^)]*\)|waitFor\w*\s*\(\s*\(?\s*\)?\s*=>\s*[^)]*,\s*\{?\s*timeout\s*:\s*\d{4,}/g, py: /\bwhile\s+[^:\n]*(?:time\.time|monotonic|exists\(|deadline)[^:\n]*:/g, saveFactor: 0.6, fix: 'await the event/promise; poll a predicate at 5-10 ms with a hard deadline' },
  { id: 'install', js: /\b(?:npm|yarn|pnpm)\s+(?:install|ci)\b|['"`](?:npm|yarn|pnpm)['"`]\s*,\s*\[?\s*['"`](?:install|ci)['"`]|\binstallUkit\b|\brunInstallPipeline\b/g, py: /\bpip(?:3)?\s+install\b|['"]pip['"]\s*,\s*['"]install['"]|\bvirtualenv\b|\bvenv\.create\b|\bpoetry\s+install\b/g, saveFactor: 0.7, fix: 'build one shared snapshot (beforeAll / session fixture) and copy or reuse it' },
  { id: 'git-init', js: /['"`]git['"`]\s*,\s*\[?\s*['"`]init|\bgit init\b/g, py: /\bgit init\b|['"]git['"]\s*,\s*['"]init['"]|\bRepo\.init\s*\(/g, saveFactor: 0.5, fix: 'init one template repo once and copy it per test' },
  { id: 'template-copy', js: /\b(?:cpSync|copySync|fs\.cp)\s*\(/g, py: /\bshutil\.copytree\s*\(/g, saveFactor: 0.4, fix: 'copy a prebuilt snapshot once, or reuse it read-only' },
  { id: 'network', js: /\bfetch\s*\(\s*['"`]https?:|\baxios(?:\.\w+)?\s*\(|\bhttps?\.(?:get|request)\s*\(|new XMLHttpRequest|\$fetch\s*\(|\buseFetch\s*\(/g, py: /\brequests\.(?:get|post|put|delete|patch|request|head)\s*\(|\burllib\.request\.\w+\s*\(|\bhttpx\.(?:get|post|put|delete|patch|request|Client|AsyncClient)\b|\baiohttp\.ClientSession\b|\bsocket\.create_connection\b|\bhttp\.client\.HTTPS?Connection\b/g, saveFactor: 0.7, fix: 'stub the transport (msw / vi.stubGlobal fetch / responses / respx / requests_mock); no real network' },
  { id: 'real-db', js: /\b(?:new\s+(?:PrismaClient|Pool|MongoClient)|knex\s*\(|createConnection\s*\(|mongoose\.connect\s*\(|sqlite3?\.Database)\b/g, py: /\bsqlite3\.connect\s*\(|\bpsycopg2?\.connect\s*\(|\bcreate_engine\s*\(|\bpymysql\.connect\s*\(|\bMongoClient\s*\(|\bcreate_all\s*\(|\bdrop_all\s*\(/g, saveFactor: 0.5, fix: 'wrap each test in a rolled-back transaction on a session-scoped DB, or use :memory: / tmp_path' },
  { id: 'env-mutation', js: /process\.env(?:\.[A-Za-z_]\w*|\[[^\]]+\])\s*=(?!=)|delete\s+process\.env|process\.chdir\s*\(/g, py: /\bos\.environ(?:\[[^\]]+\]\s*=(?!=)|\.update\s*\(|\.setdefault\s*\()|\bos\.putenv\s*\(|\bos\.chdir\s*\(|\bsys\.path\.(?:insert|append)\s*\(/g, saveFactor: 0.1, fix: 'pass env/options explicitly; vi.stubEnv + unstubAllEnvs / monkeypatch.setenv / monkeypatch.chdir' },
  { id: 'unseeded-random', js: /\bMath\.random\s*\(|\brandomUUID\s*\(|\bfaker\.\w+/g, py: /\brandom\.(?:random|randint|choice|choices|shuffle|sample|uniform)\s*\(|\buuid\.uuid4\s*\(|\bfaker?\.\w+/gi, saveFactor: 0, fix: 'seed (random.seed / faker.seed_instance / vi.spyOn(Math,"random")) or inject the value' },
  { id: 'real-clock', js: /\bnew Date\s*\(\s*\)|\bDate\.now\s*\(/g, py: /\bdatetime\.(?:now|utcnow|today)\s*\(|\btime\.time\s*\(|\bdate\.today\s*\(/g, saveFactor: 0, fix: 'freeze time (vi.setSystemTime / freezegun / time-machine) or inject a clock' },
];

const RESTORE = { js: /vi\.stubEnv|unstubAllEnvs|jest\.replaceProperty|(?:afterEach|afterAll)\s*\([^]*?(?:process\.env|process\.chdir)/, py: /monkeypatch\.(?:setenv|delenv|chdir|syspath_prepend)|mock\.patch\.dict|patch\.dict\s*\(\s*['"]?os\.environ/ };
const FAKE_TIME = { js: /useFakeTimers|setSystemTime|advanceTimersBy|runAllTimers/, py: /freezegun|freeze_time|time_machine|time-machine|monkeypatch\.setattr\s*\(\s*(?:time|asyncio)\b|mock\.patch\s*\(\s*['"](?:time|asyncio)\.sleep/ };
const NET_MOCK = { js: /\bmsw\b|setupServer|nock\b|vi\.stubGlobal\s*\(\s*['"]fetch|vi\.mock\s*\(|jest\.mock\s*\(|jest\.spyOn\s*\(\s*(?:global|window)\s*,\s*['"]fetch|global\.fetch\s*=|fetchMock|axios-mock-adapter|mockResolvedValue|MockAdapter/, py: /\bresponses\b|requests_mock|respx|httpretty|vcr\b|pytest_httpserver|aioresponses|monkeypatch\.setattr|mock\.patch|\bpatch\s*\(|MagicMock|socket\.socket\s*=/ };
const DB_ISOLATION = { js: /\brollback\b|transaction|:memory:|tmpdir|mkdtemp|testcontainers|vi\.mock\s*\(|jest\.mock\s*\(/i, py: /\brollback\b|begin_nested|\btransaction\b|:memory:|tmp_path|tmpdir|TestCase\b|pytest_django|db\s*\)|django_db|testing\.postgresql|testcontainers|mock\.patch/i };
const SEED = { js: /vi\.spyOn\s*\(\s*Math\s*,\s*['"]random|jest\.spyOn\s*\(\s*Math\s*,\s*['"]random|seed/i, py: /random\.seed|\.seed\s*\(|seed_instance|PYTHONHASHSEED|freezegun|monkeypatch\.setattr\s*\(\s*random/ };
const HEAVY_SETUP = /\b(?:create_all|drop_all|copytree|cpSync|copySync|git init|pip install|npm install|yarn install|runInstallPipeline|installUkit|subprocess\.\w+|spawnSync|execFileSync|execSync|TestClient|create_app|createApp|mkdtemp)\b/;

export function stripComments(src, lang) {
  if (lang === 'py') return src.replace(/^\s*(?:"""|''')[\s\S]*?(?:"""|''')/gm, '').replace(/(^|\s)#[^\n]*/g, '$1');
  // Strings are matched too and kept: '/*' in a glob would otherwise remove every case up to the next '*/'.
  return src.replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`|(?<![\\:])(\/\*[\s\S]*?\*\/|\/\/[^\n]*)/g, (m, comment) => (comment ? '' : m));
}

export function countCases(src, lang) {
  const s = stripComments(src, lang);
  if (lang === 'py') {
    const declared = (s.match(/^\s*(?:async\s+)?def\s+test_\w*\s*\(/gm) || []).length;
    const eachBlocks = (s.match(/@pytest\.mark\.parametrize|@parameterized|@ddt/g) || []).length;
    return { declared, eachBlocks };
  }
  const plain = (s.match(/\b(?:it|test)(?:\.(?:only|skip|concurrent|fails|skipIf|runIf))?\s*\(/g) || []).length;
  const eachBlocks = (s.match(/\b(?:it|test|describe)\.each\b/g) || []).length;
  return { declared: plain + eachBlocks, eachBlocks };
}

export function categorize(rel, s, lang) {
  if (/(^|\/)(?:e2e|end_to_end|cypress|playwright)(\/|$)/i.test(rel)) return 'e2e';
  if (/(^|\/)integration(\/|$)/i.test(rel)) return 'integration';
  if (lang === 'py' ? /\bTestClient\b|\bsubprocess\.|\bclient\s*\(|django\.test\.Client|\bcreate_app\b/.test(s) : /supertest|createApp|spawnSync|execFileSync|@playwright|cypress|\bmount\s*\(\s*App\b/.test(s)) return 'app-heavy';
  return 'unit';
}

// Block-level check: a fixture / setUp that runs for EVERY test and does heavy work.
function perTestHeavySetup(s, lang) {
  if (lang === 'js') {
    return /\bbeforeEach\s*\(\s*(?:async\s*)?(?:\([^)]*\)|\w*)\s*=>?\s*\{?([\s\S]*?)\n\s*\}\s*\)/.exec(s)?.[1]?.match(HEAVY_SETUP) != null
      || /\b(?:it|test)\.each\b[\s\S]{0,400}?(?:spawnSync|execFileSync|execSync|runInstallPipeline|cpSync)/.test(s);
  }
  const blocks = [];
  const lines = s.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const dec = /^\s*@pytest\.fixture\b(?!.*scope\s*=\s*['"](?:module|session|class|package)['"])/.test(lines[i]);
    const m = /^(\s*)def\s+(setUp|setup_method)\b/.exec(lines[i]);
    if (!dec && !m) continue;
    const start = dec ? i + 1 : i;
    const indent = (/^(\s*)/.exec(lines[start] || '')[1] || '').length;
    let j = start + 1; const body = [];
    while (j < lines.length && (lines[j].trim() === '' || (/^(\s*)/.exec(lines[j])[1].length > indent))) body.push(lines[j++]);
    blocks.push(body.join('\n'));
  }
  return blocks.some((b) => HEAVY_SETUP.test(b));
}

// Declared size: header comment `// @test-size small|medium|large` (py: `# @test-size ...`) in the first 20 lines.
const SIZE_RE = /^\s*(?:\/\/|#|\/\*+|\*)\s*@test-size\s+(small|medium|large)\b/;
export function declaredSize(src) {
  for (const line of src.split('\n', 20)) { const m = SIZE_RE.exec(line); if (m) return m[1]; }
  return null;
}

// Resources used beyond what a declared size allows (small: no spawn/sleep/network/install; medium: no spawn in a loop, no install).
export function sizeViolations(size, counts, flags) {
  const out = [];
  if (size === 'small') for (const id of ['spawn', 'sleep', 'network', 'install']) if (counts[id]) out.push(id);
  if (size === 'medium') { if (flags.includes('spawn-loop')) out.push('spawn-loop'); if (counts.install) out.push('install'); }
  return out;
}

export function scanSource(rel, src, lang) {
  const s = stripComments(src, lang);
  const counts = {}; const flags = [];
  for (const p of PATTERNS) { counts[p.id] = (s.match(p[lang]) || []).length; if (counts[p.id]) flags.push(p.id); }
  const drop = (id) => { const i = flags.indexOf(id); if (i >= 0) flags.splice(i, 1); };
  if (counts['env-mutation'] && !RESTORE[lang].test(s)) flags.push('env-no-restore');
  if (counts.sleep && !FAKE_TIME[lang].test(s)) flags.push('no-fake-timers');
  if (counts.network && !NET_MOCK[lang].test(s)) flags.push('network-unmocked');
  if (counts['real-db'] && !DB_ISOLATION[lang].test(s)) flags.push('db-no-rollback');
  if (counts['unseeded-random'] && !SEED[lang].test(s)) flags.push('nondeterministic'); else drop('unseeded-random');
  if (counts['real-clock'] && !FAKE_TIME[lang].test(s) ) flags.push('real-clock-unfrozen');
  drop('real-clock');
  if (perTestHeavySetup(s, lang)) flags.push('per-test-setup');
  if (counts.spawn > 3 && /(?:\bfor\b|\.each\b|beforeEach|parametrize)/.test(s)) flags.push('spawn-loop');
  if (lang === 'js' && /@vue\/test-utils/.test(s)) {
    const full = (s.match(/(?<![\w.])mount\s*\(/g) || []).length; const shallow = (s.match(/shallowMount\s*\(/g) || []).length;
    if (full > 12 && !shallow && !/stubs\s*:/.test(s)) flags.push('vue-full-mount');
  }
  const size = declaredSize(src);
  const violations = sizeViolations(size, counts, flags);
  if (violations.length) flags.push('size-violation');
  const { declared, eachBlocks } = countCases(src, lang);
  const category = size ? ({ small: 'unit', medium: 'integration', large: categorize(rel, s, lang) === 'e2e' ? 'e2e' : 'app-heavy' })[size] : categorize(rel, s, lang); const budget = BUDGETS[category]; // declared size wins (same map as test-batches.mjs SIZE_CATEGORY)
  if (declared > budget) flags.push('oversized');
  if (declared === 0) flags.push('no-cases'); // script-style file: runs at import/collection, asserts nothing the runner counts
  return { lang, category, budget, size, sizeViolations: violations, cases: declared, eachBlocks, lines: src.split('\n').length, counts, flags };
}

const FLAG_FACTOR = { 'per-test-setup': 0.6, 'spawn-loop': 0.4, 'network-unmocked': 0.3, 'db-no-rollback': 0.2, 'no-fake-timers': 0.2, 'nondeterministic': 0, 'real-clock-unfrozen': 0, 'env-no-restore': 0, 'vue-full-mount': 0.15, oversized: 0, 'no-cases': 0, 'size-violation': 0 };
const STATIC_W = { spawn: 5, sleep: 6, polling: 3, install: 8, 'git-init': 4, 'template-copy': 2, network: 6, 'real-db': 4, 'env-mutation': 1, 'per-test-setup': 8, 'spawn-loop': 6, 'network-unmocked': 4, 'db-no-rollback': 3, 'no-fake-timers': 2, 'env-no-restore': 2, nondeterministic: 1, 'real-clock-unfrozen': 1, 'vue-full-mount': 1, oversized: 1, 'no-cases': 3, 'size-violation': 4 };

function factorFor(flags) {
  const f = [...PATTERNS.filter((p) => flags.includes(p.id)).map((p) => p.saveFactor), ...flags.map((x) => FLAG_FACTOR[x] || 0)];
  return Math.min(0.9, 1 - f.reduce((a, x) => a * (1 - x), 1));
}

export function detectFramework(root, files) {
  const out = new Set();
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8').replace(/^\uFEFF/, ''));
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    for (const k of ['vitest', 'jest', 'mocha', '@playwright/test', 'cypress', 'ava']) if (deps[k]) out.add(k);
    if (deps['@vue/test-utils']) out.add('@vue/test-utils');
    if (!out.size && files.some((f) => f.lang === 'js')) out.add('js-unknown');
  } catch { if (files.some((f) => f.lang === 'js')) out.add('js-unknown'); }
  const read = (n) => { try { return fs.readFileSync(path.join(root, n), 'utf8'); } catch { return ''; } };
  const pyCfg = ['pytest.ini', 'pyproject.toml', 'setup.cfg', 'tox.ini', 'requirements.txt', 'requirements-test.txt', 'requirements-dev.txt'].map(read).join('\n');
  if (/pytest/i.test(pyCfg) || fs.existsSync(path.join(root, 'conftest.py')) || files.some((f) => f.lang === 'py' && /^\s*import pytest|^\s*from pytest/m.test(f.src || ''))) out.add('pytest');
  else if (files.some((f) => f.lang === 'py')) out.add('unittest');
  if (/pytest-xdist|xdist/.test(pyCfg)) out.add('xdist');
  return [...out];
}

export function discoverTests(root, testDirs = []) {
  const bases = testDirs.length ? testDirs.map((d) => path.resolve(root, d)) : [root];
  const found = new Map();
  const walk = (dir, inTests) => {
    let entries; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (SKIP_DIRS.has(e.name) || (e.name.startsWith('.') && e.name !== '.')) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { walk(p, inTests || /^(?:tests?|__tests__|spec)$/.test(e.name)); continue; }
      const lang = JS_FILE.test(e.name) ? 'js' : PY_FILE.test(e.name) ? 'py' : null;
      if (!lang) continue;
      const rel = posix(path.relative(root, p));
      if (!found.has(rel)) found.set(rel, { abs: p, rel, lang });
    }
  };
  for (const b of bases) { try { if (fs.statSync(b).isDirectory()) walk(b, false); } catch { /* missing dir */ } }
  return [...found.values()].sort((a, b) => a.rel.localeCompare(b.rel));
}

// ---- timing ingestion -------------------------------------------------------------------------
function collectTimingFiles(src, out, depth = 0) {
  let st; try { st = fs.statSync(src); } catch { return; }
  if (st.isFile()) { out.push(src); return; }
  if (depth > 3) return;
  for (const e of fs.readdirSync(src, { withFileTypes: true })) if (!SKIP_DIRS.has(e.name)) {
    const p = path.join(src, e.name);
    if (e.isDirectory()) collectTimingFiles(p, out, depth + 1); else if (/\.(?:json|xml|txt|log)$/.test(e.name)) out.push(p);
  }
}
const attr = (tag, name) => { const m = new RegExp(`\\b${name}="([^"]*)"`).exec(tag); return m ? m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>') : null; };

// Returns raw entries { name, ms, tests, slowest } where name is whatever the report calls the file.
export function parseTimingText(text) {
  const out = [];
  const t = text.trimStart();
  if (t.startsWith('{')) {
    let j; try { j = JSON.parse(text); } catch { return out; }
    for (const r of j.testResults || []) {
      const a = r.assertionResults || [];
      const sum = a.reduce((x, y) => x + (y.duration || 0), 0);
      const wall = r.perfStats?.runtime ?? ((r.endTime || 0) - (r.startTime || 0));
      out.push({ name: String(r.name || r.testFilePath || ''), ms: Math.max(0, wall > 0 ? wall : sum), tests: a.length, slowest: Math.max(0, ...a.map((x) => x.duration || 0)) });
    }
    return out;
  }
  if (t.startsWith('<')) {
    const per = new Map();
    for (const m of text.matchAll(/<testcase\b[^>]*>/g)) {
      const tag = m[0];
      const file = attr(tag, 'file') || (attr(tag, 'classname') || '').split('.').filter(Boolean).join('/');
      const ms = Math.round((parseFloat(attr(tag, 'time')) || 0) * 1000);
      const cur = per.get(file) || { name: file, ms: 0, tests: 0, slowest: 0, dotted: !attr(tag, 'file') };
      cur.ms += ms; cur.tests++; cur.slowest = Math.max(cur.slowest, ms); per.set(file, cur);
    }
    return [...per.values()];
  }
  const per = new Map(); // pytest --durations lines: "0.52s call  tests/test_x.py::test_a"
  for (const m of text.matchAll(/^\s*(\d+(?:\.\d+)?)s\s+(?:call|setup|teardown)\s+(\S+?)(?:::|\s|$)/gm)) {
    const cur = per.get(m[2]) || { name: m[2], ms: 0, tests: 0, slowest: 0 };
    const ms = Math.round(parseFloat(m[1]) * 1000); cur.ms += ms; cur.tests++; cur.slowest = Math.max(cur.slowest, ms); per.set(m[2], cur);
  }
  return [...per.values()];
}

export function loadTiming(sources, relFiles) {
  const files = []; for (const s of sources) collectTimingFiles(s, files);
  const map = new Map(); let unmatched = 0;
  for (const f of files) {
    let txt; try { txt = fs.readFileSync(f, 'utf8'); } catch { continue; }
    // One report may name a file in several entries (junit groups by class): those add up. Two reports of a file do not.
    const own = new Map();
    for (const r of parseTimingText(txt)) {
      const name = r.name.replace(/\\/g, '/');
      // dotted classname (junit without file attr): tests/test_a.py <- tests.test_a.TestX; try shrinking prefixes
      const cands = [name];
      if (r.dotted) { const seg = name.split('/'); for (let k = seg.length; k > 0; k--) cands.push(`${seg.slice(0, k).join('/')}.py`); }
      const rel = relFiles.filter((x) => cands.some((c) => c === x || c.endsWith(`/${x}`))).sort((a, b) => b.length - a.length)[0];
      if (!rel) { unmatched++; continue; }
      const cur = own.get(rel) || { ms: 0, tests: 0, slowest: 0 };
      own.set(rel, { ms: cur.ms + r.ms, tests: cur.tests + r.tests, slowest: Math.max(cur.slowest, r.slowest) });
    }
    for (const [rel, r] of own) if (!map.has(rel) || r.ms > map.get(rel).ms) map.set(rel, r);
  }
  map.unmatched = unmatched;
  return map;
}

export function buildInventory({ root, testDirs = [], timing = null, timingSources = [] }) {
  const found = discoverTests(root, testDirs);
  const scanned = found.map((f) => { const src = fs.readFileSync(f.abs, 'utf8'); return { ...f, src }; });
  const frameworks = detectFramework(root, scanned);
  const tm = timing || loadTiming(timingSources, scanned.map((f) => f.rel));
  const rows = scanned.map((f) => {
    const info = scanSource(f.rel, f.src, f.lang);
    const t = tm.get(f.rel) || null;
    const ms = t ? t.ms : null;
    const saveableMs = ms ? Math.round(ms * factorFor(info.flags)) : 0;
    const score = info.flags.reduce((a, x) => a + (STATIC_W[x] || 0), 0) + Math.min(info.counts.spawn + info.counts.sleep + info.counts.network, 20);
    return { file: f.rel, ...info, ms, measuredTests: t ? t.tests : null, slowestTestMs: t ? t.slowest : null, saveableMs, score };
  });
  rows.sort((a, b) => (b.saveableMs - a.saveableMs) || (b.score - a.score) || ((b.ms || 0) - (a.ms || 0)) || a.file.localeCompare(b.file));
  const totals = { files: rows.length, jsFiles: rows.filter((r) => r.lang === 'js').length, pyFiles: rows.filter((r) => r.lang === 'py').length,
    cases: rows.reduce((a, r) => a + r.cases, 0), measuredFiles: rows.filter((r) => r.ms != null).length, unmatchedTiming: tm.unmatched || 0,
    totalMs: rows.reduce((a, r) => a + (r.ms || 0), 0), saveableMs: rows.reduce((a, r) => a + r.saveableMs, 0), flagCounts: {}, flagMs: {} };
  for (const r of rows) for (const fl of r.flags) { totals.flagCounts[fl] = (totals.flagCounts[fl] || 0) + 1; totals.flagMs[fl] = (totals.flagMs[fl] || 0) + (r.ms || 0); }
  return { frameworks, totals, rows };
}

export function renderMarkdown(inv, top = 30) {
  const s = (ms) => (ms == null ? '-' : (ms / 1000).toFixed(1));
  const t = inv.totals;
  const L = ['# Test speed audit', '',
    `Frameworks: ${inv.frameworks.join(', ') || 'none detected'} - files ${t.files} (js ${t.jsFiles}, py ${t.pyFiles}) - declared cases ${t.cases} - timed ${t.measuredFiles} (unmatched timing rows ${t.unmatchedTiming}) - measured ${s(t.totalMs)} s - est. saveable ${s(t.saveableMs)} s`, '',
    '`saveable` is a heuristic (per-pattern factors), not a promise; without timing the plan is ranked by a static score. Next: references/improve-suite.md (convert in waves, prove equivalence, lock budgets).', ''];
  if (!t.files) { L.push('No test files found.', ''); return L.join('\n'); }
  L.push('## Anti-pattern counts', '', '| flag | files | measured s in flagged files |', '|---|---:|---:|');
  for (const k of Object.keys(t.flagCounts).sort((a, b) => (t.flagMs[b] - t.flagMs[a]) || (t.flagCounts[b] - t.flagCounts[a]))) L.push(`| ${k} | ${t.flagCounts[k]} | ${s(t.flagMs[k])} |`);
  L.push('', `## Ranked plan (top ${top})`, '', '| # | file | time s | saveable s | score | cases | cat/budget | flags |', '|---:|---|---:|---:|---:|---:|---|---|');
  inv.rows.filter((r) => r.flags.length).slice(0, top).forEach((r, i) => L.push(`| ${i + 1} | ${r.file} | ${s(r.ms)} | ${s(r.saveableMs)} | ${r.score} | ${r.cases} | ${r.category}/${r.budget} | ${r.flags.join(', ')} |`));
  const fixes = [...new Set(inv.rows.flatMap((r) => r.flags))].map((id) => PATTERNS.find((p) => p.id === id)).filter(Boolean);
  if (fixes.length) { L.push('', '## Remedies', ''); for (const p of fixes) L.push(`- ${p.id}: ${p.fix}`); }
  const sv = inv.rows.filter((r) => r.sizeViolations?.length);
  if (sv.length) { L.push('', '## Size violations (declared @test-size vs detected resources)', ''); for (const r of sv.slice(0, top)) L.push(`- ${r.file}: declared ${r.size}, uses ${r.sizeViolations.join(', ')} - lower the resource use or declare a larger size`); }
  return L.join('\n') + '\n';
}

export function renderSummary(inv) {
  const t = inv.totals;
  const top = Object.entries(t.flagCounts).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}=${v}`).join(' ');
  return `frameworks=${inv.frameworks.join('+') || 'none'} files=${t.files} (js ${t.jsFiles}, py ${t.pyFiles}) cases=${t.cases} timed=${t.measuredFiles} flags: ${top || 'none'}`;
}

function main(argv) {
  const opt = { root: process.cwd(), tests: [], timing: [], top: 30 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root') opt.root = path.resolve(argv[++i] || '.');
    else if (a === '--tests') opt.tests.push(argv[++i]);
    else if (a === '--timing') opt.timing.push(argv[++i]);
    else if (a === '--json') opt.json = argv[++i];
    else if (a === '--md') opt.md = argv[++i];
    else if (a === '--top') opt.top = Number(argv[++i]) || 30;
    else if (a === '--summary') opt.summary = true;
    else if (a === '--framework') opt.framework = argv[++i];
    else { console.error(`unknown flag ${a}`); process.exit(2); }
  }
  const inv = buildInventory({ root: opt.root, testDirs: opt.tests, timingSources: opt.timing });
  if (opt.framework) inv.frameworks = [opt.framework];
  if (opt.json) fs.writeFileSync(opt.json, JSON.stringify(inv, null, 2) + '\n');
  if (opt.md) fs.writeFileSync(opt.md, renderMarkdown(inv, opt.top));
  if (opt.summary) process.stdout.write(renderSummary(inv) + '\n');
  else if (!opt.json && !opt.md) process.stdout.write(renderMarkdown(inv, opt.top));
}

// realpath on both sides: through a linked folder argv[1] keeps the link, and the audit would print nothing and exit 0.
// Loaded by another program (`node -e … <argument>`), argv[1] need not be a file at all.
const isCli = (() => { try { return Boolean(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isCli) main(process.argv.slice(2));
