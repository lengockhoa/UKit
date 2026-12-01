import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const walk = (dir, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
};
const BANNED = /rea-agents|reaVersion|UKIT_SKIP_REA|UKIT_REA_|ukit rea\b|syncRea|ensureRea|check-rea-upstream/;

describe('no Full REA anywhere', () => {
  it('package.json has no rea dependency of any kind', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    for (const k of ['dependencies', 'optionalDependencies', 'devDependencies', 'peerDependencies']) {
      expect(Object.keys(pkg[k] ?? {}).filter((d) => /rea-agents/.test(d))).toEqual([]);
    }
    expect(pkg.bundledDependencies ?? pkg.bundleDependencies ?? []).not.toContain('rea-agents');
    expect(JSON.stringify(pkg.scripts ?? {})).not.toMatch(/rea-upstream|rea-agents/);
  });

  it('sync/provider modules are gone', () => {
    for (const f of ['src/core/techIntel/provider.js', 'src/core/techIntel/sync.js', 'src/core/techIntel/watchdog.cjs', 'src/core/reaSyncAfterUpdate.js', 'src/cli/commands/rea.js', 'scripts/release/check-rea-upstream.mjs']) {
      expect(fs.existsSync(path.join(ROOT, f)), f).toBe(false);
    }
    expect(fs.existsSync(path.join(ROOT, 'src/core/techIntel/provider-lock'))).toBe(false);
  });

  it('no source under src/, bin/, scripts/ or the shipped .claude template mentions REA', () => {
    const hits = [];
    for (const base of ['src', 'bin', 'scripts', 'template_project/.claude']) {
      const dir = path.join(ROOT, base);
      if (!fs.existsSync(dir)) continue;
      for (const f of walk(dir)) {
        if (!/\.(m?js|cjs|json|sh|md|ya?ml)$/.test(f)) continue;
        if (BANNED.test(fs.readFileSync(f, 'utf8'))) hits.push(path.relative(ROOT, f));
      }
    }
    expect(hits).toEqual([]);
  });

  it('install/update code make no npm spawn for an engine', () => {
    for (const f of ['src/cli/commands/install.js', 'src/cli/commands/update.js', 'src/cli/commands/intel.js']) {
      const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
      expect(s, f).not.toMatch(/ensureRea|syncRea|runReaSync|--no-rea/);
    }
    const run = fs.readFileSync(path.join(ROOT, 'src/core/techIntel/run.js'), 'utf8');
    expect(run).not.toMatch(/npm (install|i)\b|npx /);
  });

  it('npm pack file list ships no provider-lock or rea files', () => {
    const out = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
    const files = JSON.parse(out)[0].files.map((f) => f.path);
    expect(files.length).toBeGreaterThan(10);
    expect(files.filter((f) => /provider-lock|(^|\/)rea[-.]|rea-agents|reaSync/i.test(f))).toEqual([]);
  }, 60000);
});
