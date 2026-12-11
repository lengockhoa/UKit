// @test-size medium
// Wave 13 (N=3) V5-12: every parallel-agents bench run records its own identity (commit, installed package, host,
// versions, config), machine conditions (CPU, RAM, storage, provider, quota, allowed compute) and exact workload.
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { benchEnvironment, benchWorkload } from '../../scripts/bench/parallel-agents.mjs';

const REPO = path.resolve(import.meta.dirname, '..', '..');
const SCRIPT = path.join(REPO, 'scripts/bench/parallel-agents.mjs');
const dirs = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'w133-bench-')); dirs.push(d); return d; };
afterAll(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });

function run(args) {
  const out = path.join(tmp(), 'bench.json');
  const r = spawnSync(process.execPath, [SCRIPT, '--out', out, ...args], { cwd: REPO, encoding: 'utf8', timeout: 30000 });
  return { r, json: fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : null };
}
const gitHead = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
let first;
const get = () => (first ??= run(['--levels', '1,2', '--cmd', 'node -e 0', '--test-scope', 'noop probe', '--input-fixture', 'none']));

describe('V5-12 bench run record', () => {
  // V5-12 #43
  it('records commit, installed package, host, OS, versions and active configuration in every run output', () => {
    const { r, json } = get();
    expect(r.status).toBe(0);
    expect(json.environment.commit).toBe(gitHead);
    expect(json.environment.installedPackage).toBe(`${pkg.name}@${pkg.version}`);
    expect(json.environment.host).toEqual({ platform: os.platform(), release: os.release(), arch: os.arch(), node: process.version });
    expect(json.environment.activeConfig).toEqual({ levels: [1, 2], cmd: 'node -e 0' });
  });

  // V5-12 #44
  it('records CPU, RAM, storage, provider, quota and allowed compute conditions, with unobservable ones marked UNKNOWN', () => {
    const e = get().json.environment;
    expect(e.cpu.count).toBe(os.cpus().length);
    expect(e.cpu.loadavg).toHaveLength(3);
    expect(e.ram.totalMb).toBe(Math.round(os.totalmem() / 2 ** 20));
    expect(e.ram.freeMb).toBeGreaterThan(0);
    expect(typeof e.storageFreeGb).toBe('number');
    expect(e.provider).toBe('UNKNOWN');
    expect(e.quota).toBe('UNKNOWN');
    const declared = run(['--levels', '1', '--cmd', 'node -e 0', '--provider', 'anthropic', '--quota', '5h-window']).json.environment;
    expect(declared).toMatchObject({ provider: 'anthropic', quota: '5h-window' });
    expect(e.allowedCompute).toMatchObject({ maxConcurrentAgents: 2, levelTimeoutMs: 1800000, slowdownLimit: 2 });
  });

  // V5-12 #45
  it('defines exact workload, test scope, input fixture and output obligations, taken from the invocation', () => {
    expect(get().json.workload).toEqual({
      command: 'node -e 0', testScope: 'noop probe', inputFixture: 'none',
      outputObligations: ['every agent exits 0 without a signal or deadline kill'],
    });
    expect(run(['--levels', '1', '--cmd', 'node -e 0']).json.workload).toMatchObject({ testScope: 'UNKNOWN', inputFixture: 'UNKNOWN', undeclared: ['test-scope', 'input-fixture'] });
    expect(get().json.workload.undeclared).toBeUndefined();
  });

  // V5-12 #45
  it('refuses a run whose workload scope is empty before any agent is spawned', () => {
    const { r, json } = run(['--levels', '1', '--cmd', 'node -e 0', '--test-scope', ' ']);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/workload test scope required/);
    expect(json).toBeNull();
    expect(() => benchWorkload({ cmd: 'x', 'test-scope': 's', 'input-fixture': '' })).toThrow(/input fixture required/);
  });

  // V5-12 #43 #44
  it('a fact that cannot be observed is UNKNOWN, never guessed: no git head and no package.json', () => {
    const e = benchEnvironment({ cmd: 'x' }, [1], { root: tmp() });
    expect(e.commit).toBe('UNKNOWN');
    expect(e.installedPackage).toBe('UNKNOWN');
    expect(e.provider).toBe('UNKNOWN');
  });
});
