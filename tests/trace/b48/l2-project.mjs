// A small but real workforce product (git repo, real vitest suite, real UKit index, real native binary) driven only
// through the shipped CLI. Nothing here classifies, selects or labels tests: that is what the product under test does.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { repoPrebuiltBin } from '../../../template_project/.claude/ukit/index/uve.mjs';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const IDX = path.join(REPO, 'template_project', '.claude', 'ukit', 'index');
export const CLI = path.join(IDX, 'test-batches.mjs');
export const REFRESH = path.join(IDX, 'refresh-index.mjs');
export const NATIVE = repoPrebuiltBin(REPO);

const t = (imports, name, body) => `import { it, expect } from 'vitest';\n${imports}\nit('${name}', async () => { ${body} });\n`;
export const PRODUCT = {
  'package.json': `${JSON.stringify({ name: 'workforce', version: '1.0.0', type: 'module', dependencies: { 'left-lib': '1.2.3' } }, null, 2)}\n`,
  'vitest.config.js': "export default { test: { include: ['tests/**/*.test.js'], cache: false } };\n",
  '.gitignore': 'node_modules\n.cache\n.ukit\n.home\n',
  // shared core
  'src/shared/round.js': 'export const round2 = (n) => Math.round(n * 100) / 100;\n',
  'src/config/defaults.js': 'export const HOURS_PER_DAY = 8;\nexport const FLAGS = { newPayroll: false };\n',
  // the changed calculation and the business workflows on top of it
  'src/domain/manday.js': "import { round2 } from '../shared/round.js';\nimport { HOURS_PER_DAY } from '../config/defaults.js';\nexport const manday = (hours) => round2(hours / HOURS_PER_DAY);\n",
  'src/domain/payroll.js': "import { manday } from './manday.js';\nexport const pay = (hours, rate) => manday(hours) * rate;\n",
  'src/domain/invoice.js': "import { manday } from './manday.js';\nexport const invoice = (rows) => rows.reduce((s, r) => s + manday(r.hours) * r.price, 0);\n",
  'src/domain/capacity.js': "import { manday } from './manday.js';\nexport const freeDays = (planned, hours) => planned - manday(hours);\n",
  'src/domain/overtime.js': 'export const isOvertime = (hours) => hours > 8;\n',
  'src/domain/person.js': "export const label = (p) => (p == null ? 'unknown' : p.name);\n",
  // boundaries
  'src/auth/permission.js': "export const canApprove = (u) => u.role === 'manager';\n",
  'src/auth/sanitize.js': "export const safeName = (s) => String(s).replace(/[<>]/g, '');\n",
  'src/api/contract.js': "export const RESPONSE_KEYS = ['id', 'mandays'];\n",
  'src/api/serialize.js': "import { RESPONSE_KEYS } from './contract.js';\nexport const toJson = (r) => JSON.stringify(Object.fromEntries(RESPONSE_KEYS.map((k) => [k, r[k]])));\n",
  'src/api/validate.js': "export const parseHours = (v) => { const n = Number(v); if (!Number.isFinite(n) || n < 0) throw new Error('bad hours'); return n; };\n",
  'src/db/mapper.js': 'export const fromRow = (row) => ({ id: row.emp_id, hours: row.worked_hours });\n',
  'src/async/counter.js': 'let chain = Promise.resolve();\nconst s = { n: 0 };\nexport const bump = () => (chain = chain.then(async () => { const v = s.n; await null; s.n = v + 1; }));\nexport const value = () => s.n;\n',
  'src/io/handles.js': 'export const open = new Set();\nexport const withHandle = (fn) => { const h = {}; open.add(h); try { return fn(h); } finally { open.delete(h); } };\n',
  'src/generated/routes.js': "export const routes = ['/mandays'];\n",
  // an isolated region nothing above touches
  'src/ui/colour.js': "export const colour = (n) => (n > 0 ? 'green' : 'red');\n",
  'src/ui/title.js': 'export const title = (s) => s.toUpperCase();\n',
  'tests/fixtures/employee.json': '{"emp_id":7,"worked_hours":16}\n',
  'tests/manday.test.js': t("import { manday } from '../src/domain/manday.js';", 'manday', 'expect(manday(12)).toBe(1.5);'),
  'tests/payroll.test.js': t("import { pay } from '../src/domain/payroll.js';", 'pay', 'expect(pay(16, 100)).toBe(200);'),
  'tests/invoice.test.js': t("import { invoice } from '../src/domain/invoice.js';", 'invoice', 'expect(invoice([{ hours: 8, price: 50 }])).toBe(50);'),
  'tests/capacity.test.js': t("import { freeDays } from '../src/domain/capacity.js';", 'capacity', 'expect(freeDays(5, 16)).toBe(3);'),
  'tests/overtime.test.js': t("import { isOvertime } from '../src/domain/overtime.js';", 'overtime', 'expect(isOvertime(9)).toBe(true); expect(isOvertime(8)).toBe(false);'),
  'tests/person.test.js': t("import { label } from '../src/domain/person.js';", 'null person', "expect(label(null)).toBe('unknown');"),
  'tests/permission.test.js': t("import { canApprove } from '../src/auth/permission.js';", 'permission', "expect(canApprove({ role: 'staff' })).toBe(false); expect(canApprove({ role: 'manager' })).toBe(true);"),
  'tests/sanitize.test.js': t("import { safeName } from '../src/auth/sanitize.js';", 'sanitize', "expect(safeName('<b>x')).toBe('bx');"),
  'tests/serialize.test.js': t("import { toJson } from '../src/api/serialize.js';", 'serialize', "expect(toJson({ id: 1, mandays: 2, salary: 9 })).toBe('{\"id\":1,\"mandays\":2}');"),
  'tests/validate.test.js': t("import { parseHours } from '../src/api/validate.js';", 'validate', "expect(() => parseHours('-1')).toThrow('bad hours');"),
  'tests/mapper.test.js': t("import row from './fixtures/employee.json';\nimport { fromRow } from '../src/db/mapper.js';", 'mapper', 'expect(fromRow(row)).toEqual({ id: 7, hours: 16 });'),
  'tests/counter.test.js': t("import { bump, value } from '../src/async/counter.js';", 'no lost update', 'await Promise.all([bump(), bump(), bump()]); expect(value()).toBe(3);'),
  'tests/handles.test.js': t("import { open, withHandle } from '../src/io/handles.js';", 'no leaked handle', "expect(() => withHandle(() => { throw new Error('x'); })).toThrow('x'); expect(open.size).toBe(0);"),
  'tests/routes.test.js': t("import { routes } from '../src/generated/routes.js';", 'routes', "expect(routes).toContain('/mandays');"),
  'tests/deps.test.js': t("import pkg from '../package.json';", 'pinned dependency', "expect(pkg.dependencies['left-lib']).toBe('1.2.3');"),
  'tests/round.test.js': t("import { round2 } from '../src/shared/round.js';", 'round', 'expect(round2(1.005 * 3)).toBe(3.01);'),
  'tests/colour.test.js': t("import { colour } from '../src/ui/colour.js';", 'colour', "expect(colour(1)).toBe('green');"),
  'tests/title.test.js': t("import { title } from '../src/ui/title.js';", 'title', "expect(title('a')).toBe('A');"),
};

const run = (cmd, args, opt) => new Promise((resolve) => {
  // a whole calibration runs the suite 20+ times: next to other tests it needs more than 4 minutes, and SIGTERM ends it with 130
  const c = execFile(cmd, args, { encoding: 'utf8', timeout: args.includes('shadow') ? 800_000 : 240_000, maxBuffer: 64 << 20, ...opt }, (e, stdout, stderr) => resolve({ status: e ? (typeof e.code === 'number' ? e.code : 1) : 0, stdout, stderr }));
  c.stdin?.on('error', () => {}); c.stdin?.end();
});

export async function makeRepo(files = PRODUCT, { native = true } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(process.env.UKIT_TEST_TMPDIR || os.tmpdir(), 'l2-uve-')));
  const abs = (rel) => path.join(root, rel);
  const write = (rel, text) => { fs.mkdirSync(path.dirname(abs(rel)), { recursive: true }); fs.writeFileSync(abs(rel), text); };
  for (const [rel, text] of Object.entries(files)) write(rel, text);
  fs.mkdirSync(abs('.home'), { recursive: true });
  const link = process.platform === 'win32' ? 'junction' : undefined;
  // One link per package inside a real directory: a case that installs a fake package must never write into the shared tree.
  fs.mkdirSync(abs('node_modules'));
  for (const n of fs.readdirSync(path.join(REPO, 'node_modules'))) if (!['.vite', '.cache', 'left-lib'].includes(n) && fs.statSync(path.join(REPO, 'node_modules', n)).isDirectory()) fs.symlinkSync(fs.realpathSync(path.join(REPO, 'node_modules', n)), abs(`node_modules/${n}`), link);
  const env = { ...process.env, HOME: abs('.home'), USERPROFILE: abs('.home'), CODEX_HOME: abs('.home/.codex'), UKIT_UVE_SLOTS: '0', ...(native && NATIVE ? { UKIT_NATIVE_BIN: NATIVE } : { UKIT_NATIVE_BIN: abs('.home/absent') }) };
  for (const k of ['UKIT_RELEASE_VERIFY', 'UKIT_VERIFY_PROGRESS_FILE', 'UKIT_TEST_FOCUS', 'VITEST', 'VITEST_WORKER_ID', 'VITEST_POOL_ID', 'NODE_ENV']) delete env[k];
  const git = (...a) => spawnSync('git', a, { cwd: root, encoding: 'utf8', env });
  git('init', '-q'); git('config', 'user.email', 'a@example.invalid'); git('config', 'user.name', 'x');
  git('add', '-A'); git('commit', '-qm', 'base');
  const node = (args, extra = {}) => run(process.execPath, args, { cwd: root, env: { ...env, ...extra } });
  const refresh = (rel) => node([REFRESH, '--root', root, ...(rel ? ['--changed', rel] : [])]);
  await refresh();
  const cli = async (args, extra = {}) => { const r = await node([CLI, args[0], '--framework', 'vitest', '--root', root, '--json', ...args.slice(1)], extra); let json = null; try { json = JSON.parse(r.stdout); } catch { /* caller asserts */ } return { ...r, json }; };
  const text = async (args, extra = {}) => node([CLI, ...args, '--framework', 'vitest', '--root', root], extra);
  return { root, abs, env, git, node, refresh, cli, text, write, files,
    read: (rel) => fs.readFileSync(abs(rel), 'utf8'),
    edit: async (rel, content) => { if (content === null) fs.rmSync(abs(rel)); else write(rel, content); await refresh(rel); },
    restore: async (rel) => { git('checkout', '--', rel); await refresh(rel); },
    cleanup: () => { // a child that was just stopped may write one more file while the folder is being emptied
      for (let left = 4; ; left -= 1) try { return fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); } catch (e) { if (!left || !['ENOTEMPTY', 'EBUSY', 'EPERM'].includes(e.code)) throw e; }
    } };
}
export const required = (plan) => Object.keys(plan.files).filter((f) => plan.files[f].status === 'required').sort();
export const failingFiles = (json) => [...new Set([...(json.failedIds ?? []).map((id) => String(id).split(' > ')[0]), ...(json.fileErrors ?? []).map((e) => e.file)])].sort();
