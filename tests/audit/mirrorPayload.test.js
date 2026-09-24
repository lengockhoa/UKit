// TASK-012 audit: shipped mirror + engine payload.
// Guards the two stale-payload defects found in this audit (shipped runtime
// state files) plus cheap parity checks between .mjs twins and their src/
// counterparts.

import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TEMPLATE = path.join(PACKAGE_ROOT, 'template_project');

function walk(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

describe('shipped payload carries no runtime state', () => {
  it('template .ukit/storage/cache ships no telemetry rows', () => {
    // Defect: template_project/.ukit/storage/cache/hook-latency/unknown.jsonl was a
    // stale dev-session telemetry file installed into every user's cache dir.
    const cacheDir = path.join(TEMPLATE, '.ukit', 'storage', 'cache');
    const shipped = walk(cacheDir).filter((f) => !path.basename(f).startsWith('.'));
    expect(shipped, `stale runtime state shipped: ${shipped.join(', ')}`).toEqual([]);
  });

  it('template .claude/ukit ships no hook-written state files', () => {
    // Defect: template_project/.claude/ukit/skill-router-state.json was a stale
    // hook-runtime artifact committed to the template (never installed — the
    // manifest ships only index/*.mjs + runtime/ — dead payload).
    const stateFiles = [
      'skill-router-state.json',
      'route-cache.json',
      'verification-progress.json',
      'verify-context-cache.json',
      'triage-cache.json',
      'permission-usage.json',
      'permission-audit.log',
    ];
    const present = stateFiles.filter((name) =>
      fs.existsSync(path.join(TEMPLATE, '.claude', 'ukit', name)));
    expect(present, `runtime state files in template: ${present.join(', ')}`).toEqual([]);
  });
});

describe('.mjs twin parity with src/', () => {
  it('route-catalog.mjs is byte-identical to src/index/routeCatalog.js', () => {
    const mirror = fs.readFileSync(path.join(TEMPLATE, '.claude/ukit/index/route-catalog.mjs'), 'utf8');
    const src = fs.readFileSync(path.join(PACKAGE_ROOT, 'src/index/routeCatalog.js'), 'utf8');
    expect(mirror).toBe(src);
  });

  it('installed mirror file list matches template (no mirror-only drift)', () => {
    // The installed .claude/ukit mirror is produced by sync-installed-mirror.mjs.
    // Every installed file must have a template source; template-only files are
    // allowed only for hook-written state (none should exist after this audit).
    const installedDir = path.join(PACKAGE_ROOT, '.claude', 'ukit');
    if (!fs.existsSync(installedDir)) return; // mirror not materialized here
    const installed = walk(installedDir)
      .map((f) => path.relative(installedDir, f))
      .filter((rel) => !rel.includes('.ukit/') && !rel.endsWith('.bak'));
    const templateSet = new Set(
      walk(path.join(TEMPLATE, '.claude', 'ukit')).map((f) =>
        path.relative(path.join(TEMPLATE, '.claude', 'ukit'), f)));
    const mirrorOnly = installed.filter((rel) => !templateSet.has(rel));
    // Runtime state files written by hooks at runtime are expected mirror-only.
    const runtimeState = new Set([
      'skill-router-state.json',
      'route-cache.json',
      'verification-progress.json',
      'verify-context-cache.json',
      'triage-cache.json',
      'permission-usage.json',
      'permission-audit.log',
    ]);
    const unexplained = mirrorOnly.filter((rel) => !runtimeState.has(rel));
    expect(unexplained, `mirror-only files with no template source: ${unexplained.join(', ')}`).toEqual([]);
  });
});
