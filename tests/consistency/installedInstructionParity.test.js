import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { renderInstructionsFromDisk } from '../../src/render/instructionRenderer.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const targets = ['CLAUDE.md', 'AGENTS.md'];
const cli = path.join(root, 'scripts/docs/render-instructions.mjs');

function findDrift(projectRoot, rendered) {
  return [...rendered].filter(([target, content]) => {
    if (!targets.includes(target)) return false;
    const file = path.join(projectRoot, target);
    return !fs.existsSync(file) || !fs.readFileSync(file).equals(Buffer.from(content));
  }).map(([target]) => target);
}

function withFixture(rendered, test) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'instruction-parity-'));
  try {
    for (const target of targets) fs.writeFileSync(path.join(dir, target), rendered.get(target));
    test(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe('installed instruction parity', () => {
  it('matches root files and the CLI reports clean parity', async () => {
    const rendered = await renderInstructionsFromDisk({ repoRoot: root, write: false });
    expect(findDrift(root, rendered)).toEqual([]);
    const result = spawnSync(process.execPath, [cli, '--parity'], { cwd: root, encoding: 'utf8' });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('PARITY OK 2 files');
  });

  it('reports seeded byte drift with the exact path', async () => {
    const rendered = await renderInstructionsFromDisk({ repoRoot: root, write: false });
    withFixture(rendered, (dir) => {
      const file = path.join(dir, 'CLAUDE.md');
      const bytes = fs.readFileSync(file);
      bytes[0] ^= 1;
      fs.writeFileSync(file, bytes);
      expect(findDrift(dir, rendered)).toEqual(['CLAUDE.md']);
    });
  });
  it('CLI reports seeded drift and missing targets', async () => {
    const rendered = await renderInstructionsFromDisk({ repoRoot: root, write: false });
    withFixture(rendered, (dir) => {
      const file = path.join(dir, 'CLAUDE.md');
      const bytes = fs.readFileSync(file);
      bytes[0] ^= 1;
      fs.writeFileSync(file, bytes);
      const drift = spawnSync(process.execPath, [cli, '--parity', '--parity-root', dir], { cwd: root, encoding: 'utf8' });
      expect(drift.status).toBe(1);
      expect(drift.stdout.trim().split('\n')).toContain('DRIFT CLAUDE.md');
      fs.rmSync(path.join(dir, 'AGENTS.md'));
      const missing = spawnSync(process.execPath, [cli, '--parity', '--parity-root', dir], { cwd: root, encoding: 'utf8' });
      expect(missing.status).toBe(1);
      expect(missing.stdout.trim().split('\n')).toEqual(['DRIFT CLAUDE.md', 'DRIFT AGENTS.md']);
    });
  });
  it('rejects parity-root unless parity mode is enabled', () => {
    const result = spawnSync(process.execPath, [cli, '--parity-root', root], { cwd: root, encoding: 'utf8' });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('requires --parity');
  });

  it('reports a missing root target as drift', async () => {
    const rendered = await renderInstructionsFromDisk({ repoRoot: root, write: false });
    withFixture(rendered, (dir) => {
      fs.rmSync(path.join(dir, 'AGENTS.md'));
      expect(findDrift(dir, rendered)).toEqual(['AGENTS.md']);
    });
  });

  it('detects BOM and CRLF byte drift without normalization', async () => {
    const rendered = await renderInstructionsFromDisk({ repoRoot: root, write: false });
    withFixture(rendered, (dir) => {
      const file = path.join(dir, 'AGENTS.md');
      fs.writeFileSync(file, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(rendered.get('AGENTS.md').replace(/\n/g, '\r\n'))]));
      expect(findDrift(dir, rendered)).toEqual(['AGENTS.md']);
    });
  });
});
