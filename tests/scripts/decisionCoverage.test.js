import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO_ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// TASK-004 (SPEC §5 FR-010): the decision-coverage guard audits the fixed scan
// set for consequential decision points; each must be covered by a
// DECISION_REGISTRY key or a committed allowlist entry. Uncovered points exit 1.

const SCRIPT = path.join(REPO_ROOT_DIR, 'scripts/audit/decision-coverage.mjs');
const ALLOWLIST = path.join(REPO_ROOT_DIR, 'docs/pstack/decision-coverage-allowlist.json');

let tmpDir;
beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-decision-coverage-'));
});
afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function runGuard(args = []) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8',
    timeout: 30_000,
  });
}

describe('decision-coverage guard', () => {
  it('exits 0 on the committed allowlist — every discovered point covered', () => {
    const result = runGuard();

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(result.stdout + result.stderr).toMatch(/covered|ok/i);
  });

  it('a seeded unregistered consequential decision exits 1 naming the key', () => {
    const seeded = path.join(tmpDir, 'seededDecision.js');
    fs.writeFileSync(
      seeded,
      [
        'const MODES = new Set(["fast", "slow"]);',
        'export function decideSeededMode(flag) {',
        '  return MODES.has(flag) ? flag : "fast";',
        '}',
        '',
      ].join('\n'),
      'utf8',
    );

    const result = runGuard(['--extra-scan', seeded]);

    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toContain('seededDecision.js:decideSeededMode');
  });

  it('a seeded @decision-point annotation with an unregistered key exits 1', () => {
    const seeded = path.join(tmpDir, 'annotated.js');
    fs.writeFileSync(
      seeded,
      [
        '// @decision-point fake.unregistered.v1',
        'function pickThing() { return "a"; }',
        '',
      ].join('\n'),
      'utf8',
    );

    const result = runGuard(['--extra-scan', seeded]);

    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toContain('fake.unregistered.v1');
  });

  it('a seeded @decision-point annotation with a registered key stays covered', () => {
    const seeded = path.join(tmpDir, 'annotatedCovered.js');
    fs.writeFileSync(
      seeded,
      [
        '// @decision-point route.intent-kind.v1',
        'function pickKind() { return "mutation"; }',
        '',
      ].join('\n'),
      'utf8',
    );

    const result = runGuard(['--extra-scan', seeded]);

    expect(result.status).toBe(0);
  });

  it('task ownership and tier-lane dispatch are annotated decision points: dropping their allowlist entry fails the guard', () => {
    const full = JSON.parse(fs.readFileSync(ALLOWLIST, 'utf8'));
    const keys = ['task.instance-id-ownership', 'orchestration.tier-lane-dispatch', 'tier-lane.mjs:resolveMainTier'];
    for (const key of keys) {
      expect(full.some((entry) => entry.key === key && entry.reason === 'deterministic'), key).toBe(true);
      const trimmed = path.join(tmpDir, `without-${key}.json`);
      fs.writeFileSync(trimmed, JSON.stringify(full.filter((entry) => entry.key !== key)), 'utf8');
      const result = runGuard(['--allowlist', trimmed]);
      expect(result.status, key).toBe(1);
      expect(result.stdout + result.stderr, key).toContain(`UNCOVERED ${key}`);
    }
  });

  it('an allowlist entry with an invalid reason exits 1', () => {
    const badAllowlist = path.join(tmpDir, 'bad-allowlist.json');
    fs.writeFileSync(
      badAllowlist,
      JSON.stringify([{ key: 'x:y', reason: 'because', owner: 'me' }]),
      'utf8',
    );

    const result = runGuard(['--allowlist', badAllowlist]);

    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toMatch(/reason/i);
  });

  // TASK-015 (SPEC §5 FR-022): scan-read crashes must surface as structured
  // `decision-coverage:` diagnostics + exit 1, never raw uncaught stacks.
  it('an --extra-scan directory exits 1 with a diagnostic naming the path', () => {
    const scanDir = path.join(tmpDir, 'scandir');
    fs.mkdirSync(scanDir);

    const result = runGuard(['--extra-scan', scanDir]);

    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toMatch(/decision-coverage:/);
    expect(result.stdout + result.stderr).toContain('scandir');
  });

  it('an unreadable --extra-scan file exits 1 with a cannot-read diagnostic', () => {
    if (typeof process.getuid === 'function' && process.getuid() === 0) {
      return; // root bypasses mode bits — EACCES cannot be simulated
    }
    const locked = path.join(tmpDir, 'locked.js');
    fs.writeFileSync(locked, 'export const X = 1;\n', 'utf8');
    fs.chmodSync(locked, 0o000);

    const result = runGuard(['--extra-scan', locked]);

    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toMatch(/decision-coverage: cannot read/);
  });

  it('scan read failures print a structured diagnostic, not an uncaught stack', () => {
    const scanDir = path.join(tmpDir, 'stackcheck');
    fs.mkdirSync(scanDir);

    const result = runGuard(['--extra-scan', scanDir]);

    expect(result.status).toBe(1);
    expect(result.stderr).not.toMatch(/\n\s+at\s/);
    expect(result.stdout + result.stderr).not.toMatch(/EISDIR/);
  });
});
