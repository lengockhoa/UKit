import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { npmExecSync } from '../helpers/npmExec.mjs';
import { renderInstructionsFromDisk } from '../../src/render/instructionRenderer.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const REPO_OVERLAY = 'template_project/instructions/overlays/repo.md';
const SOURCES = 'template_project/instructions/';

describe('repo-only overlay stays out of the npm tarball', () => {
  it('package.json files excludes the instruction sources, repo overlay included', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    expect(pkg.files).toContain(`!${SOURCES}**`);
  });

  it('npm pack --dry-run lists the rendered instruction files but none of their sources', () => {
    const out = npmExecSync(['pack', '--dry-run', '--json', '--ignore-scripts'], {
      cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 120_000,
    });
    const paths = JSON.parse(out)[0].files.map((f) => f.path);
    expect(fs.existsSync(path.join(repoRoot, REPO_OVERLAY))).toBe(true);
    expect(paths.filter((p) => p.startsWith(SOURCES))).toEqual([]);
    expect(paths).toEqual(expect.arrayContaining(['template_project/CLAUDE.md', 'template_project/AGENTS.md', 'template_project/.omp/RULES.md']));
  });

  it('renderer skips the overlay when repo.md is absent', async () => {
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
