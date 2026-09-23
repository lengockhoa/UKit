import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// TASK-004 (SPEC §5 FR-010): the decision-coverage guard audits the fixed scan
// set for consequential decision points; each must be covered by a
// DECISION_REGISTRY key or a committed allowlist entry. Uncovered points exit 1.

const SCRIPT = path.resolve('scripts/audit/decision-coverage.mjs');
const ALLOWLIST = path.resolve('docs/pstack/decision-coverage-allowlist.json');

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
});
