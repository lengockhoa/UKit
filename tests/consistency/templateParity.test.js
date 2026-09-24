import { describe, it, expect } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';

const ROOT = process.cwd();

function collectFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectFiles(full));
    else out.push(full);
  }
  return out;
}

function parityPairs(templateDir, liveDir) {
  const templateFiles = collectFiles(templateDir);
  expect(templateFiles.length, `template dir ${templateDir} must not be empty`).toBeGreaterThan(0);
  const relative = templateFiles.map((f) => path.relative(templateDir, f));
  const missing = [];
  const diverged = [];
  const rendered = [];
  for (const rel of relative) {
    const templatePath = path.join(templateDir, rel);
    // Install-rendered files ({{ placeholder }} in the template) are customized
    // per project at install time; byte parity only applies to raw copies.
    if (/\{\{/.test(fs.readFileSync(templatePath, 'utf8'))) {
      rendered.push(rel);
      continue;
    }
    const livePath = path.join(liveDir, rel);
    if (!fs.existsSync(livePath)) {
      missing.push(rel);
      continue;
    }
    if (!fs.readFileSync(templatePath).equals(fs.readFileSync(livePath))) {
      diverged.push(rel);
    }
  }
  return { missing, diverged, rendered };
}

function assertMirror(templateDir, liveDir) {
  const { missing, diverged } = parityPairs(templateDir, liveDir);
  expect(missing, `live mirror missing: ${missing.join(', ')}`).toEqual([]);
  expect(diverged, `live mirror diverged: ${diverged.join(', ')}`).toEqual([]);
}

describe('template ↔ live mirror byte parity', () => {
  // The live /.claude mirror is gitignored (installed by `ukit install`), so it
  // is absent on fresh clones/worktrees — skip there instead of hard-failing,
  // matching projectImportantRuntimeParity's livePresent posture.
  const liveRoot = path.join(ROOT, '.claude');
  const livePresent = fs.existsSync(liveRoot);
  const liveIt = livePresent ? it : it.skip;

  liveIt('.claude/hooks mirrors template_project/.claude/hooks byte-for-byte', () => {
    assertMirror(
      path.join(ROOT, 'template_project', '.claude', 'hooks'),
      path.join(ROOT, '.claude', 'hooks'),
    );
  });

  liveIt('.claude/ukit/runtime mirrors template_project/.claude/ukit/runtime byte-for-byte', () => {
    assertMirror(
      path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime'),
      path.join(ROOT, '.claude', 'ukit', 'runtime'),
    );
  });

  liveIt('.claude/ukit/index mirrors template_project/.claude/ukit/index byte-for-byte', () => {
    assertMirror(
      path.join(ROOT, 'template_project', '.claude', 'ukit', 'index'),
      path.join(ROOT, '.claude', 'ukit', 'index'),
    );
  });
});
