import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { HOOK_EVENT_MAP } from '../../template_project/.omp/hooks/pre/ukit-bridge.js';

// Guard: every file a shipped settings.json command or the omp bridge map names must be an
// install-plan target (manifests/platform.full.yaml). sync-installed-mirror only compares plan
// targets, so a hook registered in settings but absent from the plan is invisible to it and a
// fresh `ukit install` would ship settings that call a file that is never copied.

const ROOT = process.cwd();
const plan = YAML.parse(fs.readFileSync(path.join(ROOT, 'manifests', 'platform.full.yaml'), 'utf8'));
const planTargets = (plan.items || []).map((item) => item.targetPath);
// A directory target (e.g. .claude/ukit/runtime) ships every file beneath it.
const targets = {
  has: (file) => planTargets.some((t) => file === t || file.startsWith(`${t}/`)),
};

function settingsFiles() {
  const settings = JSON.parse(fs.readFileSync(path.join(ROOT, 'template_project/.claude/settings.json'), 'utf8'));
  const found = new Set();
  const walk = (node) => {
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (node && typeof node === 'object') {
      if (typeof node.command === 'string') {
        for (const m of node.command.matchAll(/\.claude\/((?:hooks|ukit)\/[A-Za-z0-9_./-]+?\.(?:sh|mjs|js))/g)) {
          found.add(`.claude/${m[1]}`);
        }
      }
      Object.values(node).forEach(walk);
    }
  };
  walk(settings);
  return [...found].sort();
}

function bridgeScripts() {
  const names = new Set();
  const walk = (node) => {
    if (Array.isArray(node)) { node.forEach((n) => (typeof n === 'string' ? names.add(n) : walk(n))); return; }
    if (node && typeof node === 'object') Object.values(node).forEach(walk);
  };
  walk(HOOK_EVENT_MAP);
  return [...names].sort().map((n) => `.claude/hooks/${n}`);
}

describe('hook files referenced by shipped config are in the install plan', () => {
  it('template settings.json commands resolve to plan targets', () => {
    const files = settingsFiles();
    expect(files.length).toBeGreaterThan(10);
    expect(files.filter((f) => !targets.has(f))).toEqual([]);
  });

  it('omp bridge HOOK_EVENT_MAP scripts resolve to plan targets', () => {
    const files = bridgeScripts();
    expect(files.length).toBeGreaterThan(10);
    expect(files.filter((f) => !targets.has(f))).toEqual([]);
  });
});
