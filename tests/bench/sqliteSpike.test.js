// TASK-005 — sqlite-spike probe-matrix tests (SPEC §5 FR-009/FR-010).
// Covers: happy-path report schema, injected import failure → all-unsupported,
// bad --wal-dir → failed cells without crash, repo isolation, concurrent
// writers, and the markdown sibling.
import { describe, it, expect } from 'vitest';
import { execSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SPIKE = path.join(REPO_ROOT, 'scripts/bench/sqlite-spike.mjs');

const ALL_CELLS = [
  'node-sqlite-availability',
  'open-create',
  'wal-mode',
  'busy-timeout',
  'concurrent-writers',
  'backup',
  'migration-roundtrip',
  'footprint',
  'license',
];

function tmpDir(prefix = 'ukit-spike-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function runSpike(args, { env = {}, timeoutMs = 120_000 } = {}) {
  return spawnSync(process.execPath, [SPIKE, ...args], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    timeout: timeoutMs,
    env: { ...process.env, ...env },
  });
}

describe('sqlite-spike probe matrix', () => {
  it('case 1 (happy): report.json parses; every FR-009 cell present with verdict; env block', () => {
    const dir = tmpDir();
    const out = path.join(dir, 'spike.json');
    const result = runSpike(['--out', out]);
    expect(result.status).toBe(0);
    const report = JSON.parse(fs.readFileSync(out, 'utf8'));
    expect(report.env).toBeDefined();
    expect(report.env.node).toBe(process.version);
    expect(report.env.os).toBe(process.platform);
    expect(report.summary).toBeDefined();
    expect(report.summary.total).toBe(ALL_CELLS.length);
    for (const name of ALL_CELLS) {
      expect(report.cells[name], `cell ${name}`).toBeDefined();
      expect(['tested', 'unsupported', 'failed']).toContain(report.cells[name].verdict);
      expect(typeof report.cells[name].detail).toBe('string');
      expect(report.cells[name].detail.length).toBeGreaterThan(0);
    }
    // On Node >=22.5 availability must be tested (unflagged).
    const [major, minor] = process.versions.node.split('.').map(Number);
    if (major > 22 || (major === 22 && minor >= 5)) {
      expect(report.cells['node-sqlite-availability'].verdict).toBe('tested');
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('case 2 (unsupported): injected import failure → all cells unsupported, exit 0, report written', () => {
    const dir = tmpDir();
    const out = path.join(dir, 'spike.json');
    const result = runSpike(['--out', out], { env: { UKIT_SPIKE_SQLITE_IMPORT: 'fail' } });
    expect(result.status).toBe(0);
    const report = JSON.parse(fs.readFileSync(out, 'utf8'));
    for (const name of ALL_CELLS) {
      expect(report.cells[name].verdict, `cell ${name}`).toBe('unsupported');
    }
    expect(report.summary.unsupported).toBe(ALL_CELLS.length);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('case 3 (wal-dir): unwritable/unsupported --wal-dir → wal-mode/busy-timeout failed, no crash', () => {
    const dir = tmpDir();
    const out = path.join(dir, 'spike.json');
    // A path that cannot be created/used as a directory.
    const badDir = path.join(dir, 'no-such-parent', 'no-such-child');
    const result = runSpike(['--out', out, '--wal-dir', badDir]);
    expect(result.status).toBe(0);
    const report = JSON.parse(fs.readFileSync(out, 'utf8'));
    if (report.cells['node-sqlite-availability'].verdict === 'tested') {
      expect(report.cells['wal-mode'].verdict).toBe('failed');
      expect(report.cells['busy-timeout'].verdict).toBe('failed');
      expect(report.cells['wal-mode'].detail.length).toBeGreaterThan(0);
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('case 4 (isolation): repo tree + package.json untouched by a run', () => {
    const dir = tmpDir();
    const out = path.join(dir, 'spike.json');
    const pkgBefore = fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8');
    const statusBefore = execSync('git status --porcelain', { cwd: REPO_ROOT, encoding: 'utf8' });
    const result = runSpike(['--out', out]);
    expect(result.status).toBe(0);
    expect(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')).toBe(pkgBefore);
    const statusAfter = execSync('git status --porcelain', { cwd: REPO_ROOT, encoding: 'utf8' });
    expect(statusAfter).toBe(statusBefore);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('case 5 (concurrent): concurrent-writers cell persists expected rows or records failure as data', () => {
    const dir = tmpDir();
    const out = path.join(dir, 'spike.json');
    const result = runSpike(['--out', out]);
    expect(result.status).toBe(0);
    const report = JSON.parse(fs.readFileSync(out, 'utf8'));
    const cell = report.cells['concurrent-writers'];
    if (report.cells['node-sqlite-availability'].verdict === 'tested') {
      expect(['tested', 'failed']).toContain(cell.verdict);
      if (cell.verdict === 'tested') {
        expect(cell.detail).toMatch(/persisted=50\/50/);
        expect(cell.detail).toMatch(/lost=0/);
      } else {
        expect(cell.detail.length).toBeGreaterThan(0);
      }
    } else {
      expect(cell.verdict).toBe('unsupported');
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('case 6 (schema): report.md sibling has markdown cell table + summary line', () => {
    const dir = tmpDir();
    const out = path.join(dir, 'spike.json');
    const result = runSpike(['--out', out]);
    expect(result.status).toBe(0);
    const mdPath = out.replace(/\.json$/i, '') + '.md';
    expect(fs.existsSync(mdPath)).toBe(true);
    const md = fs.readFileSync(mdPath, 'utf8');
    expect(md).toMatch(/\| cell \| verdict \| detail \|/);
    for (const name of ALL_CELLS) {
      expect(md).toContain(`| ${name} |`);
    }
    expect(md).toMatch(/Summary: \d+ tested · \d+ unsupported · \d+ failed/);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
