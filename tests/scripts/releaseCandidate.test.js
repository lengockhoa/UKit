import { describe, it, expect, afterEach, vi } from 'vitest';
import * as childProcess from 'node:child_process';
vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, execFileSync: vi.fn(actual.execFileSync) };
});
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';

const REPO_ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const verifier = path.join(REPO_ROOT_DIR, 'scripts/release/verify-release.mjs');
function verifyFixture(root, body) {
  const bin = path.join(root, 'fake-bin');
  fs.mkdirSync(bin);
  for (const name of ['yarn', 'npm']) {
    fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`);
    fs.chmodSync(path.join(bin, name), 0o755);
  }
  return spawnSync(process.execPath, [verifier], {
    cwd: root, encoding: 'utf8', timeout: 10000,
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
  });
}
import { fakeCoreLaneShell } from '../helpers/fakeCoreLanes.mjs';
import { EARLY_STEPS, failedStep } from '../helpers/releaseStepName.mjs';
import { candidateFingerprint } from '../../scripts/release/candidate-state.mjs';

const roots = [];
const fixture = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-candidate-'));
  roots.push(root);
  execFileSync('git', ['init', '-q', root]);
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src/a.js'), 'original\n');
  execFileSync('git', ['-C', root, 'add', 'src/a.js']);
  return root;
};
afterEach(() => { for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

describe('release candidate bytes, not checkpoint narration', () => {
  it('bounds Git enumeration and propagates timeout instead of hashing an empty candidate', () => {
    const timeout = Object.assign(new Error('spawnSync git ETIMEDOUT'), { code: 'ETIMEDOUT' });
    const git = vi.spyOn(childProcess, 'execFileSync').mockImplementation(() => { throw timeout; });
    try {
      expect(() => candidateFingerprint('/unused')).toThrow(timeout);
      expect(git).toHaveBeenCalledWith('git', expect.any(Array), expect.objectContaining({ timeout: 30_000 }));
    } finally {
      git.mockRestore();
    }
  });
  it('refuses PASS when a successful phase mutates source bytes', () => {
    const root = fixture();
    const result = verifyFixture(root, 'printf changed >> src/a.js\nexit 0');
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toContain('candidate changed');
    expect(result.stdout).not.toContain('All release checks passed');
    const evidence = result.stdout.match(/run evidence ([^\n]+)/)[1];
    roots.push(evidence);
    const run = JSON.parse(fs.readFileSync(path.join(evidence, 'result.json'), 'utf8'));
    expect(run.result).toBe('failed');
    expect(run.exitCode).toBe(1);
    expect(EARLY_STEPS).toContain(run.phase); // DAG: whichever concurrent cheap phase observed the drift first
  });
  it('stops on a failed docs preflight without starting expensive phases', () => {
    const result = verifyFixture(fixture(), 'case "$*" in *liveStateDocs*) exit 7;; esac\nexit 0');
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(7);
    expect(result.stderr).toContain('FAILED at step: Live documentation preflight');
    expect(result.stdout).not.toContain('Core test suite');
    const evidence = result.stdout.match(/run evidence ([^\n]+)/)[1];
    roots.push(evidence);
    const run = JSON.parse(fs.readFileSync(path.join(evidence, 'result.json'), 'utf8'));
    expect(run.result).toBe('failed');
    expect(run.exitCode).toBe(7);
  });
  it('allows a stable candidate through every existing mandatory phase', () => {
    const result = verifyFixture(fixture(), `${fakeCoreLaneShell()}\nexit 0`);
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    const preflight = result.stdout.indexOf('Live documentation preflight');
    expect(preflight).toBeGreaterThan(-1);
    expect(preflight).toBeLessThan(result.stdout.indexOf('Consistency suite'));
    const evidence = result.stdout.match(/run evidence ([^\n]+)/)[1];
    roots.push(evidence);
    const run = JSON.parse(fs.readFileSync(path.join(evidence, 'result.json'), 'utf8'));
    expect(run.result).toBe('passed');
    expect(run.exitCode).toBe(0);
    expect(run.pid).toBeGreaterThan(0);
    expect(run.candidate).toMatch(/^[a-f0-9]{64}$/);
    expect(result.stdout).toContain('Core test suite');
    expect(result.stdout).toContain('All release checks passed');
  });
  it('detects tracked changes, deletions and mode changes', () => {
    const root = fixture(), before = candidateFingerprint(root);
    fs.writeFileSync(path.join(root, 'src/a.js'), 'changed\n');
    expect(candidateFingerprint(root)).not.toBe(before);
    fs.writeFileSync(path.join(root, 'src/a.js'), 'original\n');
    expect(candidateFingerprint(root)).toBe(before);
    fs.chmodSync(path.join(root, 'src/a.js'), 0o755);
    expect(candidateFingerprint(root)).not.toBe(before);
    fs.unlinkSync(path.join(root, 'src/a.js'));
    expect(candidateFingerprint(root)).not.toBe(before);
  });
  it('detects untracked source and docs checkpoint additions', () => {
    const root = fixture(), before = candidateFingerprint(root);
    fs.mkdirSync(path.join(root, 'docs'));
    fs.writeFileSync(path.join(root, 'docs/STATUS.md'), '# checkpoint\n');
    expect(candidateFingerprint(root)).not.toBe(before);
    fs.unlinkSync(path.join(root, 'docs/STATUS.md'));
    fs.writeFileSync(path.join(root, 'src/new.js'), 'new\n');
    expect(candidateFingerprint(root)).not.toBe(before);
  });
  it('ignores hook-derived docs/memory/topics notes (not shipped content)', () => {
    const root = fixture();
    fs.mkdirSync(path.join(root, 'docs/memory/topics'), { recursive: true });
    fs.writeFileSync(path.join(root, 'docs/memory/topics/t.md'), 'v1');
    execFileSync('git', ['-C', root, 'add', 'docs/memory/topics/t.md']);
    const before = candidateFingerprint(root);
    fs.writeFileSync(path.join(root, 'docs/memory/topics/t.md'), 'v2 rewritten by hook');
    fs.writeFileSync(path.join(root, 'docs/memory/topics/new.md'), 'new');
    expect(candidateFingerprint(root)).toBe(before);
    fs.writeFileSync(path.join(root, 'docs/memory/other.md'), 'x');
    expect(candidateFingerprint(root)).not.toBe(before);
  });
  it('ignores mutable runtime and external logs, but includes canonical templates', () => {
    const root = fixture(), before = candidateFingerprint(root);
    fs.mkdirSync(path.join(root, '.ukit/storage'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit/storage/job.json'), '{}');
    expect(candidateFingerprint(root)).toBe(before);
    fs.mkdirSync(path.join(root, 'template_project/.claude'), { recursive: true });
    fs.writeFileSync(path.join(root, 'template_project/.claude/new.md'), 'canonical');
    expect(candidateFingerprint(root)).not.toBe(before);
  });
  it('binds symlink target bytes without following owner content', () => {
    const root = fixture();
    fs.symlinkSync('a.js', path.join(root, 'src/link.js'));
    const before = candidateFingerprint(root);
    fs.unlinkSync(path.join(root, 'src/link.js'));
    fs.symlinkSync('other.js', path.join(root, 'src/link.js'));
    expect(candidateFingerprint(root)).not.toBe(before);
  });
});
