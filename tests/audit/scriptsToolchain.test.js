import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fakeCoreLaneShell } from '../helpers/fakeCoreLanes.mjs';
import { EARLY_STEPS, failedStep } from '../helpers/releaseStepName.mjs';

// TASK-010 — scripts toolchain audit.
// Case 1: verify-release step list is bounded and reports pass/fail per step.
// Case 2: no script in scope spawns a child without an explicit bound.
// Case 3: build-index/refresh-index log unreadable files — never a silent
//         partial index.
// Case 4: sync-installed-mirror --check reports drift accurately (create /
//         update / mirror-only) and apply converges to a clean check.
// Case 5: per-defect regressions for the arg-parsing and hang fixes.

const SCRIPTS_DIR = path.resolve('scripts');
const VERIFY_RELEASE = path.join(SCRIPTS_DIR, 'release', 'verify-release.mjs');
const BUILD_INDEX = path.join(SCRIPTS_DIR, 'index', 'build-index.mjs');
const REFRESH_INDEX = path.join(SCRIPTS_DIR, 'index', 'refresh-index.mjs');
const QUERY_INDEX = path.join(SCRIPTS_DIR, 'index', 'query-index.mjs');
const TRIAGE = path.join(SCRIPTS_DIR, 'bug', 'triage.mjs');
const SKILL_AUDIT = path.join(SCRIPTS_DIR, 'skill', 'audit-skill.mjs');
const SYNC_MIRROR = path.join(SCRIPTS_DIR, 'install', 'sync-installed-mirror.mjs');
const RUN_GOLD = path.join(SCRIPTS_DIR, 'bench', 'runGold.mjs');
const PARALLEL_AGENTS = path.join(SCRIPTS_DIR, 'bench', 'parallel-agents.mjs');
const V3_CEREMONY = path.join(SCRIPTS_DIR, 'bench', 'v3-ceremony.mjs');
const OUTLINE_SAVINGS = path.join(SCRIPTS_DIR, 'bench', 'outline-savings.mjs');
const DECISION_COVERAGE = path.join(SCRIPTS_DIR, 'audit', 'decision-coverage.mjs');
const AUDIT_PERF = path.join(SCRIPTS_DIR, 'perf', 'audit-perf.mjs');
const MEMORY_CANARY = path.join(SCRIPTS_DIR, 'bench', 'memory-canary.mjs');
const tmpDirs = [];
function mkTmp(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) {
    // Restore any chmod-000 fixture files so rmSync can remove them.
    try {
      fs.chmodSync(dir, 0o755);
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isFile()) fs.chmodSync(path.join(dir, entry.name), 0o644);
      }
    } catch { /* best effort */ }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function run(script, args = [], opts = {}) {
  return spawnSync(process.execPath, [script, ...args], {
    encoding: 'utf8',
    timeout: 60_000,
    ...opts,
  });
}

function fakeBin(dir, name, body) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, body);
  fs.chmodSync(file, 0o755);
}

// --- Case 1: verify-release bounded step list -------------------------------

// The verifier fingerprints its cwd before/after every phase (git ls-files + hash of every file); the
// step list, exit handling and reporting do not depend on the repo size, so run it in a tiny git repo.
function smallRepo() {
  const dir = mkTmp('ukit-t010-repo-');
  fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"x","version":"0.0.0"}\n');
  spawnSync('git', ['init', '-q'], { cwd: dir });
  spawnSync('git', ['add', '.'], { cwd: dir });
  return dir;
}

describe('verify-release step list (case 1)', () => {
  it('runs every step and reports pass when all children succeed', () => {
    const binDir = mkTmp('ukit-t010-bin-ok-');
    fakeBin(binDir, 'yarn', `#!/bin/sh\n${fakeCoreLaneShell()}\nexit 0\n`);
    fakeBin(binDir, 'npm', '#!/bin/sh\nexit 0\n');

    const result = run(VERIFY_RELEASE, [], {
      cwd: smallRepo(),
      env: {
        ...process.env,
        PATH: `${binDir}:${process.env.PATH}`,
        UKIT_VERIFY_STEP_TIMEOUT_MS: '5000',
      },
    });

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Rendered instructions up to date');
    expect(result.stdout).toContain('Consistency suite');
    expect(result.stdout).toContain('Artifact smoke');
    expect(result.stdout).toContain('Doc contracts');
    expect(result.stdout).toContain('Core test suite');
    expect(result.stdout).toContain('Local package dry-run');
    expect(result.stdout).toContain('All release checks passed');
  });

  it('a failing step exits non-zero and names the step', () => {
    const binDir = mkTmp('ukit-t010-bin-fail-');
    fakeBin(binDir, 'yarn', '#!/bin/sh\nexit 3\n');
    fakeBin(binDir, 'npm', '#!/bin/sh\nexit 0\n');

    const result = run(VERIFY_RELEASE, [], {
      cwd: smallRepo(),
      env: {
        ...process.env,
        PATH: `${binDir}:${process.env.PATH}`,
        UKIT_VERIFY_STEP_TIMEOUT_MS: '5000',
      },
    });

    expect(result.error).toBeUndefined();
    expect(result.status).not.toBe(0);
    expect(EARLY_STEPS).toContain(failedStep(`${result.stdout}${result.stderr}`)); // cheap gates run first and concurrently; which one is reported first is scheduling-dependent
  });
});

// --- Case 2: no unbounded child spawn in scripts/ ----------------------------

describe('bounded child processes (case 2)', () => {
  it('every spawn/execFile call site in scripts/ carries an explicit timeout or watchdog', () => {
    const files = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith('.mjs')) files.push(full);
      }
    };
    walk(SCRIPTS_DIR);

    const CALL_RE = /(?<![.\w$])(spawn|spawnSync|execFile|execFileSync|exec|execSync)\s*\(/g;
    const violations = [];
    for (const file of files) {
      const source = fs.readFileSync(file, 'utf8');
      // Only files that pull child_process can spawn at all — this also keeps
      // regexp `.exec(` calls (decision-coverage) out of the check.
      if (!/from\s+['"]node:child_process['"]/.test(source)) continue;
      let match;
      while ((match = CALL_RE.exec(source)) !== null) {
        // The bounded pattern: the call's options object carries `timeout:`,
        // or the file arms its own watchdog deadline around the child
        // (verify-release spawnBounded, parallel-agents runLevel deadline).
        const window = source.slice(match.index, match.index + 600);
        // setTimeout counts too: memory-baseline/memory-bench/sqlite-spike arm
        // setTimeout(...kill('SIGKILL')) watchdogs around their children.
        const bounded = /timeout\s*:/.test(window)
          || (/spawn\s*\(/.test(match[0]) && /watchdog|deadline|setTimeout|LEVEL_TIMEOUT|STEP_TIMEOUT/.test(source));
        if (!bounded) {
          const line = source.slice(0, match.index).split('\n').length;
          violations.push(`${path.relative(SCRIPTS_DIR, file)}:${line} ${match[1]}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });
});

// --- Case 3: unreadable files are logged, never silently skipped -------------

describe('index build with unreadable file (case 3)', () => {
  it('build-index logs the unreadable file and still completes', () => {
    const root = mkTmp('ukit-t010-idx-');
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'ok.js'), 'export function ok() { return 1; }\n');
    const bad = path.join(root, 'src', 'bad.js');
    fs.writeFileSync(bad, 'export function bad() { return 2; }\n');
    fs.chmodSync(bad, 0o000);

    const result = run(BUILD_INDEX, ['--root', root]);
    fs.chmodSync(bad, 0o644);

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(`${result.stdout}${result.stderr}`).toMatch(/unreadable|skipped/i);
    expect(`${result.stdout}${result.stderr}`).toContain('bad.js');
  });

  it('refresh-index --force logs the unreadable file and still completes', () => {
    const root = mkTmp('ukit-t010-refresh-');
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'ok.js'), 'export function ok() { return 1; }\n');
    const bad = path.join(root, 'src', 'bad.js');
    fs.writeFileSync(bad, 'export function bad() { return 2; }\n');
    fs.chmodSync(bad, 0o000);

    const result = run(REFRESH_INDEX, ['--root', root, '--force']);
    fs.chmodSync(bad, 0o644);

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(`${result.stdout}${result.stderr}`).toMatch(/unreadable|skipped/i);
    expect(`${result.stdout}${result.stderr}`).toContain('bad.js');
  });
});

// --- Case 4: sync-installed-mirror drift accuracy ----------------------------

describe('sync-installed-mirror drift report (case 4)', () => {
  it('--check reports create/update/mirror-only accurately; apply converges to clean', () => {
    const project = mkTmp('ukit-t010-mirror-');
    // update drift: a plan target with wrong content.
    const drifted = path.join(project, '.claude', 'ukit', 'index', 'route-task.mjs');
    fs.mkdirSync(path.dirname(drifted), { recursive: true });
    fs.writeFileSync(drifted, '// tampered content\n');
    // mirror-only: a file inside a managed directory that no template ships.
    const stray = path.join(project, '.claude', 'skills', 'canvas-design', 'stray-file.txt');
    fs.mkdirSync(path.dirname(stray), { recursive: true });
    fs.writeFileSync(stray, 'not shipped by any template\n');

    const check = run(SYNC_MIRROR, ['--check'], { cwd: project });

    expect(check.error).toBeUndefined();
    expect(check.status).toBe(1);
    expect(check.stdout).toContain('DRIFT .claude/ukit/index/route-task.mjs (update)');
    expect(check.stdout).toContain('DRIFT .claude/settings.json (create)');
    expect(check.stdout).toContain('MIRROR-ONLY .claude/skills/canvas-design/stray-file.txt');

    // Apply, then re-check: everything the tool manages must converge.
    const apply = run(SYNC_MIRROR, [], { cwd: project });
    expect(apply.error).toBeUndefined();
    expect(apply.status).toBe(0);

    const recheck = run(SYNC_MIRROR, ['--check'], { cwd: project });
    expect(recheck.status).toBe(1); // mirror-only stays — reported, never removed
    expect(recheck.stdout).not.toContain('DRIFT ');
    expect(recheck.stdout).toContain('MIRROR-ONLY .claude/skills/canvas-design/stray-file.txt');
  });
});

// --- Case 5: per-defect regressions ------------------------------------------

describe('arg-parsing regressions (case 5)', () => {
  it('triage: --root value is not swallowed into the signature', () => {
    const root = mkTmp('ukit-t010-triage-');
    const result = run(TRIAGE, ['--root', root, 'TypeError boom']);

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('signature: TypeError boom');
    expect(result.stdout).not.toContain(`signature: ${root}`);
  });

  it('build-index: --root without a value exits non-zero instead of indexing cwd', () => {
    const result = run(BUILD_INDEX, ['--root']);

    expect(result.error).toBeUndefined();
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}${result.stderr}`).toMatch(/--root/);
  });

  it('refresh-index: --root without a value exits non-zero', () => {
    const result = run(REFRESH_INDEX, ['--root']);

    expect(result.error).toBeUndefined();
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}${result.stderr}`).toMatch(/--root/);
  });

  it('query-index: unknown flag exits non-zero with an error, not a stack trace', () => {
    const result = run(QUERY_INDEX, ['--bogus', 'needle']);

    expect(result.error).toBeUndefined();
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}${result.stderr}`).toMatch(/Unknown option|unknown/i);
    expect(`${result.stdout}${result.stderr}`).not.toContain('UnhandledPromiseRejection');
  });

  it('runGold: unknown flag exits non-zero instead of being silently ignored', () => {
    const result = run(RUN_GOLD, ['--bogus']);

    expect(result.error).toBeUndefined();
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}${result.stderr}`).toMatch(/--bogus|unknown|usage/i);
  });

  it('parallel-agents: unknown flag exits non-zero instead of running defaults', () => {
    const result = run(PARALLEL_AGENTS, ['--bogus', 'x']);

    expect(result.error).toBeUndefined();
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}${result.stderr}`).toMatch(/--bogus|unknown|usage/i);
  });

  it('v3-ceremony: unknown flag exits non-zero instead of silently ignoring it', () => {
    const result = run(V3_CEREMONY, ['--bogus']);

    expect(result.error).toBeUndefined();
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}${result.stderr}`).toMatch(/--bogus|unknown|usage/i);
  });

  it('decision-coverage: --root without a value exits 2, not a TypeError crash', () => {
    const result = run(DECISION_COVERAGE, ['--root']);

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(2);
    expect(`${result.stdout}${result.stderr}`).not.toContain('TypeError');
  });

  it('outline-savings: --limit without a value exits non-zero, not a silent default', () => {
    const result = run(OUTLINE_SAVINGS, ['--limit']);

    expect(result.error).toBeUndefined();
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}${result.stderr}`).toMatch(/--limit/);
  });

  it('skill:audit record: malformed JSON on stdin exits non-zero with a clean error', () => {
    const result = spawnSync(process.execPath, [SKILL_AUDIT, 'record', 'some-skill'], {
      input: '{not json',
      encoding: 'utf8',
      timeout: 30_000,
    });

    expect(result.error).toBeUndefined();
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}${result.stderr}`).not.toContain('UnhandledPromiseRejection');
  });
});

describe('audit-perf bounded spawns (case 5)', () => {
  it('a wedged hook script is killed by the spawn timeout instead of hanging the audit', () => {
    const root = mkTmp('ukit-t010-perf-');
    const hooksDir = path.join(root, 'template_project', '.claude', 'hooks');
    fs.mkdirSync(hooksDir, { recursive: true });
    fs.writeFileSync(path.join(hooksDir, 'wedge.sh'), '#!/bin/sh\nsleep 120\n');
    fs.chmodSync(path.join(hooksDir, 'wedge.sh'), 0o755);
    fs.writeFileSync(
      path.join(root, 'template_project', '.claude', 'settings.json'),
      JSON.stringify({
        hooks: {
          PreToolUse: [
            { matcher: 'Bash', hooks: [{ type: 'command', command: 'bash .claude/hooks/wedge.sh', timeout: 8 }] },
          ],
        },
      }),
    );

    const started = Date.now();
    const result = run(AUDIT_PERF, [
      '--root', root,
      '--telemetry-dir', path.join(root, 'no-telemetry'),
      '--out', path.join(root, 'out.json'),
      '--bench-iterations', '1',
    ], {
      env: { ...process.env, UKIT_PERF_SPAWN_TIMEOUT_MS: '500' },
      timeout: 60_000,
    });
    const elapsed = Date.now() - started;

    expect(result.error).toBeUndefined();
    expect(elapsed).toBeLessThan(45_000);
    expect(result.status).toBe(0);
    expect(fs.existsSync(path.join(root, 'out.json'))).toBe(true);
  });
});

describe('memory-canary bounded corpus spawn (case 5)', () => {
  it('a hung corpus generator is killed by the spawn timeout instead of parking the canary', () => {
    // The canary resolves its corpus generator as <repo>/scripts/bench/
    // memory-corpus.mjs where <repo> is two dirs up from the script, so a
    // canary copied to <root>/scripts/bench picks up the wedge sibling — the
    // real memory-corpus.mjs stays untouched.
    const root = mkTmp('ukit-t016-canary-');
    const benchDir = path.join(root, 'scripts', 'bench');
    fs.mkdirSync(benchDir, { recursive: true });
    const canaryCopy = path.join(benchDir, 'memory-canary.mjs');
    fs.copyFileSync(MEMORY_CANARY, canaryCopy);
    fs.writeFileSync(
      path.join(benchDir, 'memory-corpus.mjs'),
      'setInterval(() => {}, 60_000);\n',
    );
    const started = Date.now();
    const result = spawnSync(process.execPath, [
      canaryCopy,
      '--tier', 'small',
      '--out', path.join(root, 'out.json'),
    ], {
      encoding: 'utf8',
      env: { ...process.env, UKIT_CANARY_CORPUS_TIMEOUT_MS: '500' },
      timeout: 15_000,
    });
    const elapsed = Date.now() - started;

    // RED posture: with no bound the child parks the canary and the 15s test
    // harness timeout fires (result.error). Post-fix the child is SIGKILLed at
    // the corpus timeout and the canary surfaces a crash failure (exit 2).
    expect(result.error).toBeUndefined();
    expect(elapsed).toBeLessThan(15_000);
    expect(result.status).toBe(2);
    expect(`${result.stdout}${result.stderr}`).toMatch(/corpus generation failed/);
    expect(fs.existsSync(path.join(root, 'out.json'))).toBe(false);
  });
});
