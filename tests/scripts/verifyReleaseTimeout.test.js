// @test-size medium (spawns the real verify-release.mjs with fake yarn/npm/ps binaries)
// @test-serial compares real wall times: the release suite runs it alone (scripts/release/core-plan.mjs)
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import { EARLY_STEPS, failedStep } from '../helpers/releaseStepName.mjs';
const REPO_ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// TASK-067 — BUG-C22-20: verify-release.mjs spawned children with no timeout —
// a wedged npm child (network partition / hung credential helper) hung the
// verifier forever. Both spawn sites now carry timeout + killSignal SIGKILL.

const SCRIPT = path.join(REPO_ROOT_DIR, 'scripts/release/verify-release.mjs');

const tmpDirs = [];
function fakeBin(name, body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ukit-c22-fakebin-${name}-`));
  tmpDirs.push(dir);
  const file = path.join(dir, name);
  fs.writeFileSync(file, body);
  fs.chmodSync(file, 0o755);
  return dir;
}
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('BUG-C22-20 verify-release.mjs child timeouts', () => {
  it('fails an expired phase even when native exit0 arrives during the diagnostic snapshot', () => {
    const dir = fakeBin('yarn', '#!/bin/sh\nif [ -f native-finished ]; then exit 0; fi\nwhile [ ! -f snapshot-started ]; do sleep 0.01; done\nprintf done > native-finished\nexit 0\n');
    fs.writeFileSync(path.join(dir, 'npm'), '#!/bin/sh\nexit 0\n');
    fs.chmodSync(path.join(dir, 'npm'), 0o755);
    fs.writeFileSync(path.join(dir, 'ps'), '#!/bin/sh\nprintf started > snapshot-started\nwhile [ ! -f native-finished ]; do sleep 0.01; done\nsleep 0.05\n');
    fs.chmodSync(path.join(dir, 'ps'), 0o755);
    expect(spawnSync('git', ['init', '-q', dir]).status).toBe(0);
    fs.writeFileSync(path.join(dir, '.gitignore'), 'snapshot-started\nnative-finished\n');
    // 1500 ms deadline: under release-suite load a 100 ms deadline can fire before the fake yarn reaches its wait loop, so it is
    // SIGKILLed before the snapshot instead of exiting 0 during it (the race this test is about). The product path is unchanged.
    const result = spawnSync(process.execPath, [SCRIPT], {
      cwd: dir, env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, UKIT_VERIFY_STEP_TIMEOUT_MS: '1500' },
      encoding: 'utf8', timeout: 10000,
    });
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(1);
    expect(result.stdout).not.toContain('All release checks passed');
    const evidence = result.stdout.match(/run evidence ([^\n]+)/)[1].trim();
    const metadata = JSON.parse(fs.readFileSync(path.join(evidence, 'result.json')));
    expect(metadata).toMatchObject({ result: 'failed', exitCode: 1, phaseResult: {
      nativeExitCode: 0, signal: null, terminationReason: 'phase-deadline',
    } });
  });

  it('a wedged yarn step fails in bounded time with a timeout message', () => {
    const binDir = fakeBin('yarn', '#!/bin/sh\nsleep 120\n');
    const started = Date.now();
    const result = spawnSync(process.execPath, [SCRIPT], {
      cwd: REPO_ROOT_DIR,
      env: {
        ...process.env,
        PATH: `${binDir}:${process.env.PATH}`,
        UKIT_VERIFY_STEP_TIMEOUT_MS: '500',
      },
      encoding: 'utf8',
      timeout: 30_000, // test-side guard — fix must make the script finish far sooner
    });
    const elapsed = Date.now() - started;

    expect(result.error).toBeUndefined();
    expect(result.status).not.toBe(0);
    expect(elapsed).toBeLessThan(15_000);
    expect(`${result.stdout}${result.stderr}`).toMatch(/timed out|FAILED at step/);
    const evidenceDir = result.stdout.match(/run evidence ([^\n]+)/)?.[1]?.trim();
    expect(evidenceDir).toBeTruthy();
    const metadata = JSON.parse(fs.readFileSync(path.join(evidenceDir, 'result.json'), 'utf8'));
    expect(metadata).toMatchObject({ result: 'failed', exitCode: 1, phaseResult: {
      nativeExitCode: null, signal: 'SIGKILL', terminationReason: 'phase-deadline',
    } });
    expect(metadata.phaseResult.elapsedMs).toBeGreaterThanOrEqual(500);
    expect(fs.existsSync(path.join(evidenceDir, 'deadline-processes.txt'))).toBe(true);
  });

  it('a wedged npm registry check resolves <unavailable> in bounded time', () => {
    const binDir = fakeBin('npm', '#!/bin/sh\nsleep 120\n');
    const started = Date.now();
    const result = spawnSync(process.execPath, [SCRIPT, '--post-publish'], {
      cwd: REPO_ROOT_DIR,
      env: {
        ...process.env,
        PATH: `${binDir}:${process.env.PATH}`,
        UKIT_VERIFY_REGISTRY_TIMEOUT_MS: '500',
      },
      encoding: 'utf8',
      timeout: 30_000,
    });
    const elapsed = Date.now() - started;

    expect(result.error).toBeUndefined();
    expect(elapsed).toBeLessThan(15_000);
    expect(result.stdout + result.stderr).toContain('<unavailable>');
  });
});

// A second concurrent full verification only slows both runs (and made a trivial task look
// like a 15-minute one). The script refuses to start while another live run owns the repo.
describe('verify-release.mjs single-instance guard', () => {
  it('refuses a second concurrent run (exit 3, names the live pid) and starts normally past a stale lock', () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-verify-lock-'));
    tmpDirs.push(cwd);
    const initialized = spawnSync('git', ['init', '-q', cwd], { encoding: 'utf8' });
    expect(initialized.status).toBe(0);

    const lock = path.join(os.tmpdir(), `ukit-release-verify-${crypto.createHash('sha1').update(fs.realpathSync(cwd)).digest('hex').slice(0, 10)}.lock`);
    const env = { ...process.env, VITEST: '', UKIT_RELEASE_VERIFY_ACTIVE: '', UKIT_VERIFY_NO_LOCK: '' };

    fs.writeFileSync(lock, String(process.pid)); // a live pid: this test process
    const blocked = spawnSync(process.execPath, [SCRIPT], { cwd, env, encoding: 'utf8', timeout: 20_000 });
    expect(blocked.status).toBe(3);
    expect(blocked.stderr).toMatch(new RegExp(`already running.*pid ${process.pid}`));

    fs.writeFileSync(lock, '99999999'); // stale pid → lock is taken over, not obeyed
    const binDir = fakeBin('yarn', '#!/bin/sh\nexit 1\n');
    const stale = spawnSync(process.execPath, [SCRIPT], {
      cwd, env: { ...env, PATH: `${binDir}:${process.env.PATH}` }, encoding: 'utf8', timeout: 20_000,
    });
    expect(stale.status).toBe(1); // reached the (failing) first step instead of exit 3
    // The DAG starts several independent phases at once; whichever fails first is reported.
    expect(EARLY_STEPS).toContain(failedStep(`${stale.stdout}${stale.stderr}`));
    expect(fs.existsSync(lock)).toBe(false); // released on exit
  });
});
