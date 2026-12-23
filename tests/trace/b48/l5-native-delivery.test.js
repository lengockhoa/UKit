// b48 lane 5: the integrated native delivery as a consumer gets it: the packed candidate through a real `npm install`,
// its installed `ukit` command, real cargo runs and the installed index on the shipped native binary (V5-16).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cargo, cargoSuite, closeCheck, DEFECTS, edit, events, PLAN, planFor, sh, TARGET } from './l5-cargo.js';
import { available, content, key, NAME, NATIVE } from './l5-installed-native.js';
import { commitAll, readJson, REPO, sha256, write } from './l5-installed.js';

const TASK = 'Fix the comma parser in crates/core/src/parser.rs so its dependents keep working.';
const NATIVE_TASK = 'Show that the native index in this project returns the same result as the JavaScript one.';
const PARITY = 'node tools/parity.mjs';
// builds the installed index twice and compares what was written; fails when native did not run or differs
const PARITY_JS = `import fs from 'node:fs';import { spawnSync } from 'node:child_process';
const build = (env) => { fs.rmSync('.cache/index', { recursive: true, force: true });
  const r = spawnSync(process.execPath, ['.claude/ukit/index/build-index.mjs'], { env: { ...process.env, UKIT_NATIVE: '', ...env }, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
  return ['symbols.json', 'imports.json', 'calls.json'].map((f) => fs.readFileSync('.cache/index/' + f, 'utf8').replace(/"[a-zA-Z]*At":\\s*"[^"]*"/g, '')).join(); };
const { resolveNativeBackend } = await import('../.claude/ukit/index/lib/native.mjs');
const backend = resolveNativeBackend(); const same = build({ UKIT_NATIVE: '0' }) === build({});
console.log(JSON.stringify({ native: backend.ok, reason: backend.reason ?? null, same })); process.exit(backend.ok && same ? 0 : 1);
`;
const git = (root, ...args) => { const r = spawnSync('git', ['-c', 'user.email=f@example.invalid', '-c', 'user.name=f', ...args], { cwd: root, encoding: 'utf8' }); expect(r.status, r.stderr).toBe(0); return r.stdout.trim(); };

describe.skipIf(!cargo || !available)('b48 l5: integrated native delivery', () => {
  let s;
  beforeAll(() => { s = cargoSuite('deliver'); }, 400_000);
  afterAll(() => { if (s) fs.rmSync(s.base, { recursive: true, force: true, maxRetries: 5 }); });
  const start = (task = TASK, over = {}) => {
    const root = s.fresh({ 'tools/parity.mjs': PARITY_JS, 'src/a.js': '/* a */ export const a = 1; // one\n', 'src/b.js': "import { a } from './a.js';\nexport const b = () => a;\n" });
    const m = (...args) => s.mission(root, args);
    m('capture', task);
    write(root, 'docs/plan.json', JSON.stringify({ objective: 'native delivery', milestones: [{ id: 'M1', title: 'Cargo runs' }, { id: 'M2', title: 'Publish' }], ...over }));
    expect(m('plan', 'set', 'docs/plan.json').code).toBe(0);
    m('plan', 'candidate', git(root, 'rev-parse', 'HEAD'), '1.0.0');
    return { root, m, plan: () => JSON.parse(m('plan', 'json').out), prove: (cmd, env) => s.mission(root, ['verify', 'all', 'test', cmd, '--run'], env), close: () => closeCheck(s, root), runs: () => events(root, 'verify.run').map((e) => e.data) };
  };
  const native = (root) => ({ bin: path.join(root, NATIVE, NAME), manifest: path.join(root, NATIVE, 'manifest.json') });

  it('V5-16:361 V5-16:377 V5-16:376 a real npm install of the packed candidate puts the matching prebuilt binary to work in the project', () => {
    const app = path.join(s.base, 'npm-consumer'); write(app, 'package.json', '{"name":"npm-consumer","private":true,"type":"module"}'); write(app, 'src/a.js', 'export const a = 1; // one\n');
    const npm = (args, cwd = app) => { const r = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', args, { cwd, env: s.prefix.env, encoding: 'utf8', timeout: 240_000, shell: process.platform === 'win32' }); expect(r.status, r.stderr).toBe(0); return r.stdout; };
    const yaml = npm(['pack', '--ignore-scripts', '--silent', '--pack-destination', s.base, fs.realpathSync(path.join(REPO, 'node_modules/yaml'))], s.base).trim().split('\n').pop();
    npm(['install', '--offline', '--no-audit', '--no-fund', s.prefix.tgz, path.join(s.base, yaml)]);
    const pkg = path.join(app, 'node_modules/@ngockhoale/ukit');
    expect(readJson(path.join(app, 'package-lock.json')).packages['node_modules/@ngockhoale/ukit'].resolved).toContain(path.basename(s.prefix.tgz));
    const r = spawnSync(process.execPath, [fs.realpathSync(path.join(app, 'node_modules/@ngockhoale/ukit', readJson(path.join(pkg, 'package.json')).bin.ukit)), 'install'], { cwd: app, env: s.prefix.env, encoding: 'utf8', timeout: 180_000 });
    expect(r.status, r.stderr).toBe(0);
    // requested (package index for this host), receipt (what the installer wrote down) and result (the file) agree
    const requested = readJson(path.join(pkg, 'prebuilds/manifest.json')).targets[key]; const at = native(app); const receipt = readJson(at.manifest);
    expect({ sha256: receipt.sha256, version: receipt.version ?? s.prefix.version }).toEqual({ sha256: requested.sha256, version: s.prefix.version });
    expect(sha256(at.bin)).toBe(requested.sha256);
    expect(fs.readdirSync(path.dirname(at.bin)).sort()).toEqual(['manifest.json', NAME].sort()); // only this host's
    write(app, 'tools/parity.mjs', PARITY_JS);
    expect(JSON.parse(spawnSync(process.execPath, ['tools/parity.mjs'], { cwd: app, encoding: 'utf8', timeout: 120_000, env: s.prefix.env }).stdout)).toEqual({ native: true, reason: null, same: true });
  }, 400_000);

  it('V5-16:170 V5-16:172 the installed command gives each platform its own binary, and a platform that changes afterwards gets JavaScript', () => {
    const root = s.bare({ 'src/a.js': 'export const a = 1;\n', 'tools/parity.mjs': PARITY_JS }); const at = native(root);
    const as = (platform, arch, libc) => ({ NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(`Object.defineProperty(process,'arch',{value:'${arch}'});Object.defineProperty(process,'platform',{value:'${platform}'});${libc ? `process.report.getReport=()=>({header:${libc === 'gnu' ? "{glibcVersionRuntime:'2.39'}" : '{}'}});` : ''}`)}` });
    const shipped = readJson(path.join(s.prefix.pkg, 'prebuilds/manifest.json')).targets;
    const cells = [['darwin', 'arm64'], ['darwin', 'x64'], ['linux', 'x64', 'gnu'], ['linux', 'x64', 'musl'], ['linux', 'arm64', 'gnu'], ['linux', 'arm64', 'musl']];
    for (const c of cells) {
      expect(s.ukit(root, ['install'], as(...c)).code, c.join('-')).toBe(0);
      expect([sha256(at.bin), readJson(at.manifest).platform], c.join('-')).toEqual([shipped[c.join('-')].sha256, `${c[0]}-${c[1]}`]);
    }
    // decided for this host, executed on another: the installed loader refuses the binary and the index is still built
    expect(s.ukit(root, ['install']).code).toBe(0);
    const use = (env = {}) => { const r = spawnSync(process.execPath, ['tools/parity.mjs'], { cwd: root, encoding: 'utf8', timeout: 120_000, env: { ...s.prefix.env, ...env } }); return JSON.parse(r.stdout); };
    expect(use()).toEqual({ native: true, reason: null, same: true });
    expect(use(as(process.platform, process.arch === 'arm64' ? 'x64' : 'arm64'))).toEqual({ native: false, reason: 'platform-mismatch', same: true });
  }, 400_000);

  it('V5-16:231 V5-16:232 V5-16:221 from the packed candidate to the crate that owns the change: installed command, installed planner, real cargo, journal', () => {
    const p = start();
    expect(s.ukit(p.root, ['--version']).out.trim()).toContain(s.prefix.version);
    const listed = spawnSync('tar', ['-tzf', s.prefix.tgz], { encoding: 'utf8', maxBuffer: 1 << 26 }).stdout;
    for (const rel of ['.claude/ukit/index/verify-context.mjs', '.claude/ukit/index/verification-plan.mjs', '.claude/ukit/runtime/mission/closure.mjs']) {
      expect(listed).toContain(`package/template_project/${rel}\n`);
      expect(sha256(path.join(p.root, rel)), rel).toBe(sha256(path.join(s.prefix.pkg, 'template_project', rel)));
    }
    const { commands } = planFor(p.root, TARGET); expect(commands).toEqual(Object.values(PLAN));
    // before: nothing proven. expected effect: each selected run is executed by cargo and only then accepted
    expect([p.runs(), p.close().verdict]).toEqual([[], 'not-closable']);
    for (const cmd of commands) expect(p.prove(cmd).code, cmd).toBe(0);
    expect(p.runs().map((r) => [r.command, r.observed.exitCode, /test result: ok\. [1-9]/.test(r.observed.output)])).toEqual(commands.map((c) => [c, 0, true]));
    expect(p.close().verdict).toBe('closable');
  }, 400_000);

  it('V5-16:228 V5-16:229 a moved candidate, a new requirement, another environment or a swapped binary each void the result until it is reconciled', () => {
    const p = start(NATIVE_TASK); const again = (why) => { expect(p.close().verdict, why).toBe('not-closable'); expect(p.prove(PARITY).code, why).toBe(0); expect(p.close().verdict, why).toBe('closable'); };
    again('first proof');
    fs.appendFileSync(path.join(p.root, 'src/a.js'), 'export const c = 2;\n'); again('candidate');
    p.m('capture', 'Also show that the native index in this project handles src/b.js the same way.'); again('requirement');
    const other = JSON.parse((() => { const o = s.mission(p.root, ['close-check', '--json'], { NODE_OPTIONS: "--import=data:text/javascript,Object.defineProperty(process,'arch',{value:'other'})" }).out; return o.slice(o.indexOf('{'), o.lastIndexOf('}') + 1); })());
    expect(other).toMatchObject({ verdict: 'not-closable', stale: [{ reason: 'environment-changed' }, { reason: 'environment-changed' }] });
    // the binary is not the one the package recorded: refused before use, reconciled by the installed command
    const at = native(p.root); fs.appendFileSync(at.bin, 'x');
    expect(p.prove(PARITY)).toMatchObject({ code: 1, out: expect.stringContaining('checksum-mismatch') });
    expect(p.close().verdict).toBe('not-closable');
    expect(s.ukit(p.root, ['install']).code).toBe(0);
    expect([p.prove(PARITY).code, p.close().verdict]).toEqual([0, 'closable']);
  }, 400_000);

  it('V5-16:338 V5-16:236 native parity stays open while it is only claimed, and each observation names who produced it', () => {
    const p = start(NATIVE_TASK); const at = native(p.root);
    p.m('verify', 'all', 'receipt', 'native parity: identical, 3x faster');
    expect(p.close()).toMatchObject({ verdict: 'not-closable', unverified: [{ id: 'R-1', reason: 'receipt-without-run-proof' }] });
    const kept = fs.readFileSync(at.manifest); fs.unlinkSync(at.manifest);
    expect(p.prove(PARITY, { UKIT_HOST: 'codex' }).code).toBe(1); // JavaScript alone is not the parity result
    expect(p.close().verdict).toBe('not-closable');
    fs.writeFileSync(at.manifest, kept);
    expect(p.prove(PARITY, { UKIT_HOST: 'omp' }).code).toBe(0);
    expect(p.close().verdict).toBe('closable');
    expect(p.runs().map((r) => [r.command, r.producer.engine, r.status, JSON.parse(r.observed.output.trim().split('\n').pop()).native])).toEqual([[PARITY, 'codex', 'failed', false], [PARITY, 'omp', 'passed', true]]);
  }, 400_000);

  it('V5-16:230 V5-16:237 V5-16:238 another session continues the delivery from its recorded state and is told exactly what is still missing', () => {
    const p = start(TASK, { releaseGates: ['release-verify', 'review'] }); const next = (...a) => p.m('--session', 'next', ...a);
    const missing = () => (/missing: ([^)]*)\)/.exec(next('guard', 'npm', 'publish').out) || [])[1] ?? null;
    expect(missing()).toBe('release-verify, review');
    expect(p.prove(PLAN.target).code).toBe(0);
    p.m('plan', 'milestone', 'M1', 'done'); p.m('plan', 'evidence', 'release-verify', 'run-1');
    p.m('plan', 'blocker', 'set', 'rev', 'no independent review yet', 'attach the review verdict for this candidate', '--milestone', 'M2');
    expect(next('restore').out).toContain('blocked: rev needs attach the review verdict for this candidate');
    expect([missing(), JSON.parse(next('plan', 'json').out).milestones.map((x) => x.status), p.close().requirements]).toEqual(['review', ['done', 'pending'], { total: 1, satisfied: 1 }]);
    next('plan', 'evidence', 'review', 'approved'); next('plan', 'blocker', 'clear', 'rev');
    expect(missing()).toBe(null); // ready: every named gate has its result on this candidate
    fs.appendFileSync(path.join(p.root, TARGET), '// moved\n'); commitAll(p.root); next('plan', 'candidate', git(p.root, 'rev-parse', 'HEAD'), '1.0.1');
    expect(missing()).toBe('release-verify, review'); // and not ready for a candidate it was not given for
  }, 400_000);

  it('V5-16:441 a Cargo change goes from the request to an accepted result through installed UKit and survives a broken backend, a wrong fix and a reinstall', () => {
    const p = start(); const at = native(p.root); const run = (...args) => spawnSync(process.execPath, args, { cwd: p.root, env: { ...s.prefix.env, UKIT_NATIVE: '' }, encoding: 'utf8', timeout: 120_000 });
    expect(run('.claude/ukit/index/route-task.mjs', TASK).stdout).toMatch(/^skills:.*\brust\b/m);
    const index = () => { fs.rmSync(path.join(p.root, '.cache/index'), { recursive: true, force: true }); const r = run('.claude/ukit/index/build-index.mjs'); expect(r.status, r.stderr).toBe(0); return content(p.root); };
    const before = index(); fs.writeFileSync(at.bin, 'broken'); expect(index()).toEqual(before); // JavaScript carries on
    const { commands } = planFor(p.root, TARGET);
    edit(p.root, TARGET, DEFECTS.dependent); // a fix that breaks the dependent
    expect(commands.map((c) => p.prove(c).code)).toEqual(commands.map((c) => Number(c === PLAN.dependent)));
    expect(p.close().verdict).toBe('not-closable');
    edit(p.root, TARGET, [...DEFECTS.dependent].reverse());
    write(p.root, 'PROJECT_IMPORTANT.md', 'Keep commas.\n');
    expect(s.ukit(p.root, ['install']).code).toBe(0); // recovery of the backend, owner's file kept
    expect([sha256(at.bin), fs.readFileSync(path.join(p.root, 'PROJECT_IMPORTANT.md'), 'utf8')]).toEqual([readJson(at.manifest).sha256, 'Keep commas.\n']);
    expect([...commands, PARITY].map((c) => p.prove(c).code)).toEqual([...commands, PARITY].map(() => 0));
    expect(p.m('--session', 'later', 'restore').out).toContain('P-1');
    expect([p.close().verdict, p.runs().filter((r) => r.status === 'failed').map((r) => r.command)]).toEqual(['closable', [PLAN.dependent]]);
    expect(sh(p.root, 'cargo test --workspace --locked').code).toBe(0);
  }, 500_000);
});
