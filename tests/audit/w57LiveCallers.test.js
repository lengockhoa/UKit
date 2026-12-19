// V5-13 wave-5: live callers of the real packed + installed package compared with the static dead-module graph.
// One `npm pack` of this checkout (no publish, no network), installed into a disposable project through the
// packed installer; commands run from the packed bin under a module-load tracer.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import module from 'node:module';
import { spawnSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { analyze, staticReach } from '../../scripts/audit/dead-modules.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const canTrace = typeof module.registerHooks === 'function';
let work; let pkg; let project; let home; let tracer;

const TRACER = `import { registerHooks } from 'node:module';
import fs from 'node:fs';
const out = process.env.W57_TRACE;
registerHooks({ load(url, ctx, next) { if (url.startsWith('file:')) fs.appendFileSync(out, url + '\\n'); return next(url, ctx); } });
`;

async function install() {
  const { runInstallPipeline } = await import(pathToFileURL(path.join(pkg, 'src/core/runInstallPipeline.js')).href);
  await runInstallPipeline({
    packageVersion: '0.1.0-w57',
    pathConfig: {
      projectRoot: project, templatesRoot: path.join(pkg, 'template_project'),
      manifestPath: path.join(pkg, 'manifests/platform.full.yaml'), userManifestPath: path.join(pkg, 'manifests/platform.user.yaml'),
      installMetaPath: path.join(project, '.claude/ukit/.ukit/install.json'), backupRoot: path.join(project, '.claude/ukit/.ukit/backups'),
    },
    dryRun: false, homeDir: home,
  });
}

// Runs a packed entry under the tracer; returns stdout and the package-relative / absolute files it loaded.
function traced(entry, args, cwd = project) {
  const log = path.join(work, `trace-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`);
  const r = spawnSync(process.execPath, ['--import', pathToFileURL(tracer).href, path.join(pkg, entry), ...args], {
    cwd, encoding: 'utf8', timeout: 60_000, env: { ...process.env, W57_TRACE: log, HOME: home },
  });
  const loaded = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map((u) => fileURLToPath(u)) : [];
  const inPkg = loaded.filter((f) => f.startsWith(`${pkg}${path.sep}`) && !f.includes(`${path.sep}node_modules${path.sep}`))
    .map((f) => path.relative(pkg, f).split(path.sep).join('/'));
  return { r, loaded, inPkg };
}

// The exact command string the installed settings.json registers for a hook script, run as the host would.
function installedHookCommand(event, script) {
  const settings = JSON.parse(fs.readFileSync(path.join(project, '.claude/settings.json'), 'utf8'));
  return (settings.hooks[event] || []).flatMap((m) => m.hooks.map((h) => h.command)).filter((c) => c.includes(script));
}
const runCommand = (command, payload) => spawnSync('sh', ['-c', command], {
  cwd: project, input: JSON.stringify(payload), encoding: 'utf8', timeout: 30_000, env: { ...process.env, CLAUDE_PROJECT_DIR: project, HOME: home },
});
const setStop = (sid) => {
  const d = path.join(project, '.ukit/storage/cache/route-state');
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, `${sid}.json`), JSON.stringify({ sessionId: sid, ownerControl: { kind: 'stop' } }));
};

beforeAll(async () => {
  work = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w57-live-')));
  const r = spawnSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', work, ROOT], {
    cwd: work, encoding: 'utf8', timeout: 120_000, env: { ...process.env, npm_config_cache: path.join(work, 'cache') },
  });
  expect(r.status, r.stderr).toBe(0);
  fs.mkdirSync(path.join(work, 'x'));
  expect(spawnSync('tar', ['-xzf', path.join(work, JSON.parse(r.stdout)[0].filename), '-C', path.join(work, 'x')]).status).toBe(0);
  pkg = path.join(work, 'x', 'package');
  // the consumer resolves the package dependencies; reuse the checkout's installed ones (no network)
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(pkg, 'node_modules'));
  project = path.join(work, 'project');
  home = path.join(work, 'home');
  fs.mkdirSync(project, { recursive: true });
  fs.mkdirSync(home, { recursive: true });
  tracer = path.join(work, 'tracer.mjs');
  fs.writeFileSync(tracer, TRACER);
  await install();
}, 180_000);
afterAll(() => { if (work) fs.rmSync(work, { recursive: true, force: true }); });

describe('static call graph against an installed command trace', () => {
  // V5-13 #242 #43
  it.skipIf(!canTrace)('every package file the installed rescue command loads is in the static graph, which misses only the dynamic runtime load', () => {
    const t = traced('bin/ukit', ['rescue', 'status']);
    expect(t.r.status, t.r.stderr).toBe(0);
    expect(t.r.stdout).toContain('[UKit] rescue state: HEALTHY');
    const withStrings = new Set(staticReach(pkg, ['bin/ukit'], { withStrings: true }));
    expect(t.inPkg).toContain('src/cli/commands/rescue.js');
    expect(t.inPkg.filter((f) => !withStrings.has(f))).toEqual([]);
    // the command reached a runtime module the import-only graph cannot see: it was loaded by file name at run time
    const importsOnly = new Set(staticReach(pkg, ['bin/ukit']));
    expect([...importsOnly].some((f) => f.endsWith('recovery-state.mjs'))).toBe(false);
    expect(t.loaded.some((f) => f.endsWith(`${path.sep}recovery-state.mjs`))).toBe(true);
  });

  // V5-13 #366
  it.skipIf(!canTrace)('the ordinary rescue caller runs exactly one recovery implementation, the installed project copy', () => {
    const t = traced('bin/ukit', ['rescue', 'status']);
    const impls = t.loaded.filter((f) => f.endsWith(`${path.sep}recovery-state.mjs`));
    expect(impls).toEqual([path.join(project, '.claude/ukit/runtime/rescue/recovery-state.mjs')]);
    // the packaged template twin exists but is not what runs while the installed copy is present
    expect(fs.existsSync(path.join(pkg, 'template_project/.claude/ukit/runtime/rescue/recovery-state.mjs'))).toBe(true);
    // the installed copy is the live one: its breaker state is what the command reports
    const rescue = path.join(project, '.ukit/storage/rescue');
    fs.mkdirSync(rescue, { recursive: true });
    fs.writeFileSync(path.join(rescue, 'recovery.json'), JSON.stringify({ state: 'DEGRADED', breaker: { fp1: { attempts: 3, openUntil: Date.now() + 600_000 } } }));
    try {
      const again = traced('bin/ukit', ['rescue', 'status']);
      expect(again.r.stdout).toContain('rescue state: DEGRADED');
      expect(again.r.stdout).toContain('rescue breaker: OPEN (1 fingerprint(s))');
    } finally { fs.rmSync(path.join(rescue, 'recovery.json'), { force: true }); }
  });
});

describe('legitimate low-frequency and dynamic callers', () => {
  // V5-13 #243 #44
  it.skipIf(!canTrace)('the packed instruction-audit scorecard command loads the experiment scorecard by a computed path and decides a winner', () => {
    const res = path.join(work, 'results.json');
    fs.writeFileSync(res, JSON.stringify(['C', 'B', 'A'].flatMap((arm) => [1, 2].map((rep) => ({ task: 't1', arm, rep, valid: true, probesPass: true, score: 5 })))));
    const t = traced('scripts/audit/instruction-audit.mjs', ['scorecard', res], pkg);
    expect(t.r.status, t.r.stderr).toBe(0);
    expect(t.r.stdout).toContain('Verdict: decided; winner: C');
    expect(t.inPkg).toContain('src/core/experiments/scorecard.js');
    // the audit keeps that module as a string-referenced live caller, never as removable
    const audit = analyze(pkg);
    expect(audit.stringReferenced).toContain('src/core/experiments/scorecard.js');
    expect(audit.unreachable).not.toContain('src/core/experiments/scorecard.js');
    expect(staticReach(pkg, ['scripts/audit/instruction-audit.mjs'])).not.toContain('src/core/experiments/scorecard.js');
  });
});

describe('a file that looks unused yet is part of the supported installation', () => {
  // V5-13 #244
  it('owner-stop-gate.mjs has no code importer, but the installed settings command runs it and it denies under an owner STOP', () => {
    const tp = path.join(pkg, 'template_project');
    const importers = [];
    const scan = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) scan(p); else if (/\.(m?js|cjs)$/.test(e.name) && e.name !== 'owner-stop-gate.mjs' && /from\s+['"][^'"]*owner-stop-gate\.mjs['"]|import\(\s*['"][^'"]*owner-stop-gate/.test(fs.readFileSync(p, 'utf8'))) importers.push(p); } };
    scan(tp);
    scan(path.join(pkg, 'src'));
    expect(importers).toEqual([]);
    const ledger = JSON.parse(fs.readFileSync(path.join(project, '.claude/ukit/.ukit/install.json'), 'utf8'));
    expect(ledger.files.map((f) => f.p)).toContain('.claude/hooks/owner-stop-gate.mjs');
    const [cmd, ...rest] = installedHookCommand('PreToolUse', 'owner-stop-gate.mjs');
    expect(rest).toEqual([]);
    setStop('w57-stopped');
    const denied = runCommand(cmd, { hook_event_name: 'PreToolUse', session_id: 'w57-stopped', tool_name: 'Bash', tool_input: { command: 'ls' } });
    expect(denied.stdout).toContain('"permissionDecision":"deny"');
    expect(denied.stdout).toContain('Owner STOP is in effect');
    const free = runCommand(cmd, { hook_event_name: 'PreToolUse', session_id: 'w57-free', tool_name: 'Bash', tool_input: { command: 'ls' } });
    expect(free.status).toBe(0);
    expect(free.stdout).not.toContain('deny');
  });
});

describe('update keeps user entries working and one active managed runtime', () => {
  // V5-13 #307 #425
  it('after a second install the user hook and STOP state survive, the managed gate still denies, and each managed hook and runtime exists once', async () => {
    const settingsPath = path.join(project, '.claude/settings.json');
    const s = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    fs.writeFileSync(path.join(project, 'my-hook.mjs'), "process.stdout.write('USER-HOOK-RAN');\n");
    s.hooks.PreToolUse.push({ matcher: 'Bash', hooks: [{ type: 'command', command: 'node "$CLAUDE_PROJECT_DIR/my-hook.mjs"' }] });
    fs.writeFileSync(settingsPath, JSON.stringify(s, null, 2));
    setStop('w57-update');
    await install();
    const user = installedHookCommand('PreToolUse', 'my-hook.mjs');
    expect(user).toHaveLength(1);
    expect(runCommand(user[0], {}).stdout).toBe('USER-HOOK-RAN');
    const [gate, ...dup] = installedHookCommand('PreToolUse', 'owner-stop-gate.mjs');
    expect(dup).toEqual([]);
    expect(runCommand(gate, { hook_event_name: 'PreToolUse', session_id: 'w57-update', tool_name: 'Edit' }).stdout).toContain('"permissionDecision":"deny"');
    // no managed hook command is registered twice on the same event and matcher
    const after = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    const keys = Object.entries(after.hooks).flatMap(([ev, arr]) => arr.flatMap((m) => m.hooks.map((h) => `${ev}|${m.matcher}|${h.command}`)));
    expect(new Set(keys).size).toBe(keys.length);
    // one runtime copy per managed file: no leftover backups or renamed copies inside the active runtime tree
    const runtime = [];
    const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else runtime.push(path.relative(project, p)); } };
    walk(path.join(project, '.claude/ukit/runtime'));
    expect(runtime.filter((f) => /recovery-state/.test(f))).toEqual(['.claude/ukit/runtime/rescue/recovery-state.mjs']);
    expect(runtime.filter((f) => /\.(bak|orig|old|tmp)$/.test(f))).toEqual([]);
  });
});

describe('package inclusion rules on the packed artifact', () => {
  // V5-13 #183
  it('the packed tree honours the files exclusions and every shipped src module has a shipped caller', () => {
    const pj = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const excludedFiles = pj.files.filter((f) => f.startsWith('!') && !f.includes('*')).map((f) => f.slice(1));
    expect(excludedFiles).toContain('src/index/sensitivePath.js');
    for (const f of excludedFiles) expect(fs.existsSync(path.join(pkg, f)), f).toBe(false);
    expect(fs.existsSync(path.join(pkg, 'tests'))).toBe(false);
    const audit = analyze(pkg);
    expect(audit.srcModules).toBeGreaterThan(100);
    expect(audit.unreachable).toEqual([]);
    expect(audit.testOnly).toEqual([]);
    // the reinclusions behind a blanket exclusion are shipped: decision-runtime-metrics.mjs
    // (a shipped src module imports it) and speed-compare.mjs (batch-35 approved reinclusion —
    // the measured-comparison comparator ships in the packed artifact, see
    // tests/integration/packageArtifact.test.js APPROVED_PACK_REINCLUSIONS)
    expect(fs.existsSync(path.join(pkg, 'scripts/bench/decision-runtime-metrics.mjs'))).toBe(true);
    expect(fs.readdirSync(path.join(pkg, 'scripts/bench'))).toEqual(['decision-runtime-metrics.mjs', 'speed-compare.mjs']);
  });
});
