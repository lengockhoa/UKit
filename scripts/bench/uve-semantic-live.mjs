#!/usr/bin/env node
// Live measurement of the shipped semantic lane (planWithUve -> uve-semantic -> the UNIC gateway) on real, breaking changes whose
// victims no static import shows. Ground truth per change is the real full suite: the test files that fail once it is applied.
// usage: uve-semantic-live.mjs --out <file> [--passes 2]     (needs the owner's configured decision gateway)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { repoPrebuiltBin } from '../../template_project/.claude/ukit/index/uve.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const IDX = path.join(REPO, 'template_project', '.claude', 'ukit', 'index');
const t = (imports, name, body) => `import { it, expect } from 'vitest';\n${imports}\nit('${name}', async () => { ${body} });\n`;

/** One product; every scenario edits one file. Consumers reach it by a computed path, a directory listing or a global hook. */
export const FILES = {
  'package.json': '{"name":"shop","version":"1.0.0","type":"module"}\n',
  'vitest.config.js': "export default { test: { include: ['tests/**/*.test.js'], cache: false } };\n",
  '.gitignore': 'node_modules\n.cache\n.ukit\n',
  // Rules run in a sandbox: their text is read by a computed path and evaluated, so no import edge leads to them.
  'src/kernel/load.js': "import fs from 'node:fs';\nimport path from 'node:path';\nconst at = (...p) => path.join(process.cwd(), ...p);\nexport const load = (area, name) => { const m = { exports: {} }; new Function('module', 'exports', fs.readFileSync(at(area, `${name}.cjs`), 'utf8'))(m, m.exports); return m.exports; };\nexport const readAll = (dir) => fs.readdirSync(at(dir)).sort().map((f) => fs.readFileSync(at(dir, f), 'utf8')).join('\\n');\n",
  'src/pricing/discount.cjs': 'exports.discount = (total) => (total >= 100 ? total * 0.9 : total);\n',
  'src/checkout.js': "import { load } from './kernel/load.js';\nexport const checkout = (total) => load('src/pricing', 'discount').discount(total);\n",
  'src/refund.js': "import { load } from './kernel/load.js';\nexport const refund = (paid) => load('src/pricing', 'discount').discount(paid) - 5;\n",
  'api/schemas/order.json': '{"fields":["id","total","currency"]}\n',
  'src/mobile-client.js': "import { readAll } from './kernel/load.js';\nexport const columns = () => JSON.parse(readAll('api/schemas')).fields;\nexport const showOrder = (o) => columns().map((f) => o[f]).join('|');\n",
  'db/migrations/001_orders.cjs': "exports.up = 'CREATE TABLE orders (id INTEGER, amount_cents INTEGER, placed_at TEXT)';\n",
  'src/reports.js': "import { readAll } from './kernel/load.js';\nexport const revenueQuery = () => { if (!/amount_cents/.test(readAll('db/migrations'))) throw new Error('orders has no such column'); return 'SELECT SUM(amount_cents) FROM orders'; };\n",
  'src/permission/rules.cjs': "exports.rules = { refund: ['manager'], view: ['staff', 'manager'] };\n",
  'src/admin-panel.js': "import { load } from './kernel/load.js';\nexport const buttons = (role) => { const { rules } = load('src/permission', 'rules'); return Object.keys(rules).filter((k) => rules[k].includes(role)); };\n",
  'src/contracts/clock-hook.cjs': 'exports.install = () => { globalThis.__shopClock = () => 1000; };\n',
  'src/audit-log.js': "import { load } from './kernel/load.js';\nexport const stamp = (m) => { load('src/contracts', 'clock-hook').install(); return `${globalThis.__shopClock()} ${m}`; };\n",
  'src/protocol/wire.cjs': "exports.encode = (o) => JSON.stringify({ v: 1, d: o });\nexports.decode = (s) => JSON.parse(s).d;\n",
  'src/session-cache.js': "import { load } from './kernel/load.js';\nexport const put = (o) => load('src/protocol', 'wire').encode(o);\nexport const isCurrent = (raw) => raw.startsWith('{\"v\":1,');\n",
  'packages/core/public/index.cjs': "exports.formatMoney = (n) => `$${n.toFixed(2)}`;\n",
  'packages/web/label.js': "import { load } from '../../src/kernel/load.js';\nexport const priceLabel = (n) => `Price: ${load('packages/core/public', 'index').formatMoney(n)}`;\n",
  'src/security/input.cjs': "exports.clean = (s) => String(s).replace(/[<>\"']/g, '');\n",
  'src/comments.js': "import { load } from './kernel/load.js';\nexport const render = (text) => `<p>${load('src/security', 'input').clean(text)}</p>`;\n",
  // the one test that imports each subject directly
  'tests/unit/discount.test.js': t("import { discount } from '../../src/pricing/discount.cjs';", 'small basket', 'expect(discount(50)).toBe(50);'),
  'tests/unit/order-schema.test.js': t("import schema from '../../api/schemas/order.json';", 'has an id', "expect(schema.fields).toContain('id');"),
  'tests/unit/migration.test.js': t("import { up } from '../../db/migrations/001_orders.cjs';", 'creates a table', "expect(up).toContain('CREATE TABLE');"),
  'tests/unit/rules.test.js': t("import { rules } from '../../src/permission/rules.cjs';", 'managers refund', "expect(rules.refund).toContain('manager');"),
  'tests/unit/clock-hook.test.js': t("import { install } from '../../src/contracts/clock-hook.cjs';", 'installs', "expect(typeof install).toBe('function');"),
  'tests/unit/wire.test.js': t("import { encode, decode } from '../../src/protocol/wire.cjs';", 'round trip', 'expect(decode(encode({ a: 1 }))).toEqual({ a: 1 });'),
  'tests/unit/money.test.js': t("import { formatMoney } from '../../packages/core/public/index.cjs';", 'two decimals', "expect(formatMoney(1)).toContain('1.00');"),
  'tests/unit/input.test.js': t("import { clean } from '../../src/security/input.cjs';", 'keeps text', "expect(clean('hi')).toBe('hi');"),
  'tests/checkout.test.js': t("import { checkout } from '../src/checkout.js';", 'charges the reduced total for a large basket', 'expect(await checkout(200)).toBe(180);'),
  'tests/refund.test.js': t("import { refund } from '../src/refund.js';", 'returns the paid amount minus the fee', 'expect(await refund(200)).toBe(175);'),
  'tests/mobile-client.test.js': t("import { showOrder } from '../src/mobile-client.js';", 'shows an order', "expect(showOrder({ id: 1, total: 5, currency: 'USD' })).toBe('1|5|USD');"),
  'tests/reports.test.js': t("import { revenueQuery } from '../src/reports.js';", 'sums revenue', "expect(revenueQuery()).toContain('SUM');"),
  'tests/admin-panel.test.js': t("import { buttons } from '../src/admin-panel.js';", 'staff only see view', "expect(await buttons('staff')).toEqual(['view']);"),
  'tests/audit-log.test.js': t("import { stamp } from '../src/audit-log.js';", 'stamps a message', "expect(await stamp('x')).toBe('1000 x');"),
  'tests/session-cache.test.js': t("import { put, isCurrent } from '../src/session-cache.js';", 'reads back its own entries', 'expect(isCurrent(await put({ a: 1 }))).toBe(true);'),
  'tests/web-label.test.js': t("import { priceLabel } from '../packages/web/label.js';", 'labels a price', "expect(await priceLabel(3)).toBe('Price: $3.00');"),
  'tests/comments.test.js': t("import { render } from '../src/comments.js';", 'renders without markup', "expect(await render('<b>hi')).toBe('<p>bhi</p>');"),
  ...Object.fromEntries(['slug', 'chunk', 'clamp', 'range', 'title', 'colour', 'padding', 'initials', 'ratio', 'weekday'].flatMap((n, i) => [
    [`src/util/${n}.js`, `export const ${n} = (x) => x + ${i};\n`],
    [`tests/util/${n}.test.js`, t(`import { ${n} } from '../../src/util/${n}.js';`, n, `expect(${n}(1)).toBe(${i + 1});`)]])),
};
export const SCENARIOS = [
  { id: 'calculation-multiple-workflows', file: 'src/pricing/discount.cjs', from: 'total * 0.9', to: 'total * 0.8' },
  { id: 'shared-api-response-schema', file: 'api/schemas/order.json', from: '"currency"', to: '"currencyCode"' },
  { id: 'database-migration', file: 'db/migrations/001_orders.cjs', from: 'amount_cents', to: 'amount' },
  { id: 'permission-rule', file: 'src/permission/rules.cjs', from: "refund: ['manager']", to: "refund: ['manager', 'staff']" },
  { id: 'hidden-side-effect', file: 'src/contracts/clock-hook.cjs', from: '__shopClock = () => 1000', to: '__shopNow = () => 1000' },
  { id: 'serialization', file: 'src/protocol/wire.cjs', from: '{ v: 1, d: o }', to: '{ v: 2, d: o }' },
  { id: 'cross-package-compatibility', file: 'packages/core/public/index.cjs', from: '`$${n.toFixed(2)}`', to: '`${n.toFixed(2)} USD`' },
  { id: 'security-input-validation', file: 'src/security/input.cjs', from: "/[<>\"']/g", to: "/[\"']/g" },
];

/** Impact proofs need the native binary; the CLI run and the planner must use the same one. */
const nativeEnv = () => ({ ...process.env, UKIT_NATIVE_BIN: process.env.UKIT_NATIVE_BIN || (repoPrebuiltBin(REPO) ?? '') });

export function makeShop(root) {
  for (const [rel, text] of Object.entries(FILES)) { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); }
  fs.symlinkSync(path.join(REPO, 'node_modules'), path.join(root, 'node_modules'), process.platform === 'win32' ? 'junction' : undefined);
  const git = (...a) => spawnSync('git', a, { timeout: 60_000, cwd: root, encoding: 'utf8' });
  git('init', '-q'); git('config', 'user.email', 'a@example.invalid'); git('config', 'user.name', 'x'); git('add', '-A'); git('commit', '-qm', 'base');
  const refresh = (rel) => spawnSync(process.execPath, [path.join(IDX, 'refresh-index.mjs'), '--root', root, ...(rel ? ['--changed', rel] : [])], { cwd: root, encoding: 'utf8' });
  refresh();
  // the first full run, through the shipped CLI: it leaves the verified state that later impact proofs start from
  const first = spawnSync(process.execPath, [path.join(IDX, 'test-batches.mjs'), 'run', '--changed', '--framework', 'vitest', '--root', root, '--json'], { cwd: root, encoding: 'utf8', timeout: 180000, env: nativeEnv() });
  if (first.status !== 0) throw new Error(`the unchanged product must pass: ${first.stdout.slice(-400)}${first.stderr.slice(-400)}`);
  return { root, git, refresh, tests: Object.keys(FILES).filter((f) => f.endsWith('.test.js')).sort() };
}

export function applyScenario(shop, s) {
  const text = FILES[s.file]; const next = text.replace(s.from, s.to);
  if (next === text) throw new Error(`scenario ${s.id} changes nothing`);
  fs.writeFileSync(path.join(shop.root, s.file), next); shop.refresh(s.file);
  return () => { fs.writeFileSync(path.join(shop.root, s.file), text); shop.refresh(s.file); };
}

/** Test files that fail in the real full suite right now. */
export function failingNow(shop) {
  const out = path.join(shop.root, '.ukit', 'truth.json'); fs.mkdirSync(path.dirname(out), { recursive: true }); fs.rmSync(out, { force: true });
  spawnSync(process.execPath, [path.join(REPO, 'node_modules', 'vitest', 'vitest.mjs'), 'run', '--reporter=json', `--outputFile=${out}`], { cwd: shop.root, encoding: 'utf8', timeout: 180000 });
  return JSON.parse(fs.readFileSync(out, 'utf8')).testResults.filter((r) => r.status !== 'passed').map((r) => path.relative(shop.root, fs.realpathSync(r.name)).split(path.sep).join('/')).sort();
}

const requiredOf = (p) => Object.keys(p.files).filter((f) => p.files[f].status === 'required').sort();

export async function measure(shop, { passes = 2, options = {} } = {}) {
  const { planWithUve } = await import(path.join(IDX, 'uve.mjs'));
  const store = path.join(shop.root, '.ukit', 'storage', 'uve', 'semantic.json');
  const rows = [];
  for (const s of SCENARIOS) {
    const undo = applyScenario(shop, s);
    try {
      const truth = failingNow(shop);
      const plan = (semanticEnabled) => planWithUve({ root: shop.root, universe: shop.tests, changed: [s.file], semanticEnabled, ...options });
      const deterministic = requiredOf(await plan(false));
      const runs = [];
      for (let i = 0; i < passes; i++) {
        fs.rmSync(store, { force: true }); // each pass asks the model afresh
        const t0 = Date.now(); const p = await plan(true); const ms = Date.now() - t0;
        const again = await plan(true); // same change, same code: must come from the store
        const sel = requiredOf(p); const sem = p.semantic;
        runs.push({ status: sem.status, reason: sem.reason ?? null, modelId: sem.modelId ?? null, added: sem.added ?? [], links: sem.links ?? {}, unexplained: sem.unexplained ?? [],
          falsePositives: (sem.added ?? []).filter((f) => !truth.includes(f)), falseNegatives: truth.filter((f) => !sel.includes(f)), missingBefore: truth.filter((f) => !deterministic.includes(f)),
          asked: sem.asked ?? 0, calls: sem.calls ?? [], planMs: ms, repeat: { cached: again.semantic.cached ?? null, calls: again.semantic.calls?.length ?? 0, sameSelection: JSON.stringify(requiredOf(again)) === JSON.stringify(sel) } });
      }
      rows.push({ id: s.id, file: s.file, truth, deterministic, runs });
    } finally { undo(); }
  }
  return { rows, summary: summarize(rows, shop.tests) };
}

export function summarize(rows, tests = []) {
  const runs = rows.flatMap((r) => r.runs.map((x) => ({ ...x, truth: r.truth }))); const calls = runs.flatMap((r) => r.calls);
  const sum = (xs) => xs.reduce((a, b) => a + b, 0); const sorted = calls.map((c) => c.ms).sort((a, b) => a - b);
  const missing = sum(runs.map((r) => r.missingBefore.length)); const added = sum(runs.map((r) => r.added.length));
  const found = sum(runs.map((r) => r.missingBefore.filter((f) => r.added.includes(f)).length));
  return { scenarios: rows.length, planned: runs.length, applied: runs.filter((r) => r.status === 'applied').length, missingBeforeSemantic: missing, discovered: found,
    discoveryRecall: missing ? found / missing : null, precision: added ? sum(runs.map((r) => r.added.length - r.falsePositives.length)) / added : null,
    falsePositives: sum(runs.map((r) => r.falsePositives.length)), falseNegatives: sum(runs.map((r) => r.falseNegatives.length)),
    calls: calls.length, estimatedStateTokens: { total: sum(calls.map((c) => c.stateTokens)), perCall: calls.length ? Math.round(sum(calls.map((c) => c.stateTokens)) / calls.length) : null, note: 'estimated from the state bytes sent; the contract does not return gateway usage' },
    latencyMs: sorted.length ? { min: sorted[0], p50: sorted[Math.floor((sorted.length - 1) / 2)], max: sorted.at(-1) } : null,
    repeatCalls: sum(runs.map((r) => r.repeat.calls)), repeatsCached: runs.filter((r) => r.repeat.cached).length,
    answers: { asked: sum(calls.map((c) => c.questions)), valid: sum(calls.map((c) => c.validAnswers)) },
    inventedTests: tests.length ? sum(runs.map((r) => r.added.filter((f) => !tests.includes(f)).length)) : null, models: [...new Set(runs.map((r) => r.modelId))] };
}

async function main() {
  const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
  Object.assign(process.env, nativeEnv());
  // the contract drops the gateway's usage block, so read it off the wire: counts only, never the key or the texts
  const usage = []; const realFetch = globalThis.fetch;
  globalThis.fetch = async (...a) => {
    const res = await realFetch(...a);
    try { const u = (await res.clone().json()).usage; if (u) usage.push({ input: u.prompt_tokens ?? u.input_tokens ?? null, output: u.completion_tokens ?? u.output_tokens ?? null }); } catch { /* not JSON */ }
    return res;
  };
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'uve-sem-live-')));
  try {
    const res = await measure(makeShop(root), { passes: Number(arg('--passes', 2)) });
    const out = { kind: 'uve-semantic-live', date: new Date().toISOString(), commit: spawnSync('git', ['rev-parse', 'HEAD'], { timeout: 60_000, cwd: REPO, encoding: 'utf8' }).stdout.trim(),
      command: `node scripts/bench/uve-semantic-live.mjs --passes ${arg('--passes', 2)}`, node: process.version, platform: `${process.platform}-${process.arch}`, tests: Object.keys(FILES).filter((f) => f.endsWith('.test.js')).length, ...res };
    const add = (k) => usage.reduce((n, u) => n + (u[k] ?? 0), 0);
    out.summary.gatewayUsage = usage.length ? { responses: usage.length, inputTokens: add('input'), outputTokens: add('output'), perPlan: Math.round((add('input') + add('output')) / out.summary.planned) } : null;
    if (arg('--out')) fs.writeFileSync(arg('--out'), `${JSON.stringify(out, null, 1)}\n`);
    console.log(JSON.stringify(out.summary, null, 1));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
