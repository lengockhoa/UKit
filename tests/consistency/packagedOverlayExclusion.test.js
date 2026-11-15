import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { renderInstructionsFromDisk } from '../../src/render/instructionRenderer.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const REPO_OVERLAY = 'template_project/instructions/overlays/repo.md';

describe('repo-only overlay stays out of the npm tarball', () => {
  it('package.json files excludes the repo overlay', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    expect(pkg.files).toContain(`!${REPO_OVERLAY}`);
  });

  it('npm pack --dry-run does not list the repo overlay but keeps the other overlays', () => {
    const out = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
      cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 120_000,
    });
    const paths = JSON.parse(out)[0].files.map((f) => f.path);
    expect(paths).not.toContain(REPO_OVERLAY);
    expect(paths).toContain('template_project/instructions/overlays/claude.md');
  });

  it('renderer skips the overlay when repo.md is absent (packed layout)', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-no-repo-overlay-'));
    try {
      fs.cpSync(path.join(repoRoot, 'template_project/instructions'), path.join(root, 'template_project/instructions'), {
        recursive: true,
        filter: (src) => !src.endsWith(path.join('overlays', 'repo.md')),
      });
      fs.copyFileSync(path.join(repoRoot, 'package.json'), path.join(root, 'package.json'));
      const rendered = await renderInstructionsFromDisk({ repoRoot: root, write: false });
      const claude = rendered.get('CLAUDE.md');
      expect(claude).toBeTruthy();
      expect(claude).not.toContain('Release Policy (mandatory');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
