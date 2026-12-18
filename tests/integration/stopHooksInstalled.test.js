// UKit v4: installed-project proof that no UKit-managed hook can block Stop / SubagentStop, and that
// `ukit install|update` removes the legacy UKit Stop registration while keeping user + third-party hooks.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawnSync } from 'node:child_process';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cloneTree } from '../helpers/fastFixture.js';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';

const ROOT = path.resolve(import.meta.dirname, '../..');
const STOP_FAMILY = ['Stop', 'SubagentStop', 'TaskCompleted', 'TeammateIdle'];
const LEGACY = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/v3-settings/settings-v3.10.4.json'), 'utf8')).hooks.Stop[0];
const THIRD_PARTY = { hooks: [{ type: 'command', command: 'node "$HOME/.vendor/stop-notify.js"' }] };
const USER_HOOK = { hooks: [{ type: 'command', command: 'afplay /System/Library/Sounds/Glass.aiff' }] };

let project;
let home;
beforeEach(() => {
  project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-stop-inst-')));
  home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-stop-home-')));
});
afterEach(() => {
  fs.rmSync(project, { recursive: true, force: true });
  fs.rmSync(home, { recursive: true, force: true });
});

const pathConfig = () => ({
  projectRoot: project,
  templatesRoot: path.join(ROOT, 'template_project'),
  manifestPath: path.join(ROOT, 'manifests', 'platform.full.yaml'),
  installMetaPath: path.join(project, '.claude', 'ukit', '.ukit', 'install.json'),
  backupRoot: path.join(project, '.claude', 'ukit', '.ukit', 'backups'),
});
const install = () => runInstallPipeline({ packageVersion: '0.0.0-test', pathConfig: pathConfig(), dryRun: false, homeDir: home });
const readSettings = (name = 'settings.json') => JSON.parse(fs.readFileSync(path.join(project, '.claude', name), 'utf8'));
const commands = (hooks, ev) => (hooks?.[ev] || []).flatMap((g) => (g.hooks || []).map((h) => h.command));
const runAsync = (cmd, args, opts, input) => new Promise((resolve) => {
  const child = execFile(cmd, args, { ...opts, encoding: 'utf8', timeout: 30000, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
    resolve({ status: err ? (typeof err.code === 'number' ? err.code : null) : 0, stdout: stdout || '', stderr: stderr || '' });
  });
  child.stdin.on('error', () => {});
  child.stdin.end(input);
});
const blocks = (r) => r.status === 2 || /"decision"\s*:\s*"block"|"continue"\s*:\s*false/.test(r.stdout || '');

describe('installed project: legacy UKit Stop registration is migrated away', { timeout: 120_000 }, () => {
  it('removes the legacy UKit Stop entry from settings.json and settings.local.json; keeps third-party and user hooks', async () => {
    fs.mkdirSync(path.join(project, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(project, '.claude/settings.json'), JSON.stringify({ model: 'haiku', hooks: { Stop: [LEGACY, THIRD_PARTY], SubagentStop: [LEGACY] } }, null, 2));
    fs.writeFileSync(path.join(project, '.claude/settings.local.json'), JSON.stringify({ hooks: { Stop: [LEGACY, USER_HOOK] } }, null, 2));

    await install();

    const s = readSettings();
    expect(s.model).toBe('haiku');
    expect(commands(s.hooks, 'Stop').filter((c) => /completion-gate/.test(c))).toHaveLength(1); // restored gate, registered once
    expect(s.hooks.Stop).toContainEqual(THIRD_PARTY);
    expect(s.hooks.SubagentStop).toBeUndefined();
    expect(readSettings('settings.local.json').hooks.Stop).toContainEqual(USER_HOOK); // user hook kept
    for (const ev of STOP_FAMILY.filter((e) => e !== 'Stop')) expect(commands(s.hooks, ev).join('\n')).not.toMatch(/completion-gate|hook-chain-runner/);
  });

  it('a second install is a no-op for the migrated settings', async () => {
    fs.mkdirSync(path.join(project, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(project, '.claude/settings.json'), JSON.stringify({ hooks: { Stop: [LEGACY, THIRD_PARTY] } }));
    await install();
    const once = fs.readFileSync(path.join(project, '.claude/settings.json'), 'utf8');
    await install();
    expect(fs.readFileSync(path.join(project, '.claude/settings.json'), 'utf8')).toBe(once);
  });
});

describe('installed project: nothing UKit-managed blocks Stop', { timeout: 300_000 }, () => {
  // One real install per describe; the read-only Stop-family case uses it directly, case E works on a clone.
  let golden;
  let goldenHome;
  beforeAll(async () => {
    golden = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-stop-gold-')));
    goldenHome = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-stop-goldhome-')));
    const cfg = pathConfig();
    const swap = (v) => v.replace(project, golden);
    await runInstallPipeline({ packageVersion: '0.0.0-test', pathConfig: { ...cfg, projectRoot: golden, installMetaPath: swap(cfg.installMetaPath), backupRoot: swap(cfg.backupRoot) }, dryRun: false, homeDir: goldenHome });
  }, 120_000);
  afterAll(() => {
    fs.rmSync(golden, { recursive: true, force: true });
    fs.rmSync(goldenHome, { recursive: true, force: true });
  });
  it('every command registered on a Stop-family event after install exits non-blocking, and retired entry points settle neutrally', async () => {
    const hooks = JSON.parse(fs.readFileSync(path.join(golden, '.claude', 'settings.json'), 'utf8')).hooks;
    const env = { ...process.env, CLAUDE_PROJECT_DIR: golden, HOME: goldenHome };
    for (const ev of STOP_FAMILY) {
      for (const command of commands(hooks, ev)) {
        const r = spawnSync('sh', ['-c', command], { cwd: golden, env, encoding: 'utf8', timeout: 30000,
          input: JSON.stringify({ hook_event_name: ev, session_id: 's-stop', stop_hook_active: false, transcript_path: '/nonexistent' }) });
        expect(blocks(r), `${ev}: ${command}`).toBe(false);
      }
    }
    for (const hook of ['completion-gate.sh', 'task-watchdog.sh']) {
      for (const ev of ['Stop', 'SubagentStop']) {
        const r = spawnSync('bash', [path.join(golden, '.claude/hooks', hook)], { cwd: golden, env, encoding: 'utf8', timeout: 30000,
          input: JSON.stringify({ hook_event_name: ev, session_id: 's-stop', stop_hook_active: false }) });
        expect(r.status, `${hook}/${ev}`).toBe(0);
        expect(r.stdout, `${hook}/${ev}`).toBe('');
      }
    }
  });

  it('(E) every installed hook script fed a Stop/SubagentStop payload with pending mission + unverified work never blocks except the Stop gate', async () => {
    cloneTree(golden, project);
    const state = path.join(project, '.ukit/storage/cache/route-state');
    fs.mkdirSync(state, { recursive: true });
    fs.writeFileSync(path.join(state, 's-stop.json'), JSON.stringify({ sessionId: 's-stop', taskInstanceId: 't1', routeSummary: { executionMode: 'local-build', executionContract: { taskKind: 'implement', completionRule: 'verified-write' } } }));
    const env = { ...process.env, CLAUDE_PROJECT_DIR: project, HOME: home };
    const dir = path.join(project, '.claude/hooks');
    const scripts = fs.readdirSync(dir).filter((f) => /\.(sh|mjs)$/.test(f));
    expect(scripts.length).toBeGreaterThan(20);
    const jobs = [];
    for (const f of scripts) for (const ev of ['Stop', 'SubagentStop']) {
      const input = JSON.stringify({ hook_event_name: ev, session_id: 's-stop', stop_hook_active: false, transcript_path: '/nonexistent', cwd: project });
      jobs.push([f, ev, input]);
    }
    const results = [];
    for (let i = 0; i < jobs.length; i += 8) {
      results.push(...await Promise.all(jobs.slice(i, i + 8).map(async ([f, ev, input]) => {
        const opts = { cwd: project, env };
        const [direct, chained] = await Promise.all([
          runAsync(f.endsWith('.sh') ? 'bash' : 'node', [path.join(dir, f)], opts, input),
          runAsync('node', [path.join(project, '.claude/ukit/runtime/hook-chain-runner.mjs'), '--emit-verdict', '-', `${path.join(dir, f)}:16`], opts, input),
        ]);
        return { f, ev, direct, chained };
      })));
    }
    for (const { f, ev, direct, chained } of results) {
      // v3.9 gate: only the Stop gate delegates (completion-gate.sh / task-watchdog.sh -> stop-coordinator) may block, and never on SubagentStop.
      const gate = ev === 'Stop' && /^(completion-gate|task-watchdog)\.sh$/.test(f);
      if (!gate) {
        expect(blocks(direct), `${f}/${ev} direct (status ${direct.status})`).toBe(false);
        expect(blocks(chained), `${f}/${ev} chained (status ${chained.status})`).toBe(false);
      }
    }
  });
});
