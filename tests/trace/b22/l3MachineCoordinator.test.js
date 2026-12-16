// b22 lane 3: UVE coordination is machine-wide (shared by every UKit project) and purely local (no remote coordinator).
// Plan: integration, 2 cases. Throwaway HOME/USERPROFILE + two throwaway project dirs per case, restored/removed in
// afterEach; memory reader injected so host RAM cannot block; no child processes, no network.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { acquireSlot, slotsDir } from '../../../template_project/.claude/ukit/index/uve-slots.mjs';
import { acquireLease, leasesDir } from '../../../template_project/.claude/ukit/index/uve-resources.mjs';

const IDX = path.resolve('template_project/.claude/ukit/index');
const okMem = () => ({ availableMb: 100000, source: 'test', pressure: 'normal' });
let home; let saved; let projA; let projB;
beforeEach(() => {
  home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'b22l3-home-')));
  projA = fs.mkdtempSync(path.join(os.tmpdir(), 'b22l3-projA-'));
  projB = fs.mkdtempSync(path.join(os.tmpdir(), 'b22l3-projB-'));
  saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  process.env.HOME = home; process.env.USERPROFILE = home;
});
afterEach(() => {
  for (const k of ['HOME', 'USERPROFILE']) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  for (const d of [home, projA, projB]) fs.rmSync(d, { recursive: true, force: true });
});

describe('one machine-wide UVE coordinator shared by all UKit projects', () => {
  // UVE-P2 L274
  it('with no override, two different projects land in the same per-user slot directory and a run in one blocks the other at cap 1', async () => {
    const env = {}; // no UKIT_UVE_SLOTS_DIR: the product default decides where coordination lives
    const dir = slotsDir(env);
    expect(dir).toBe(path.join(home, '.ukit', 'uve', 'slots'));
    expect(dir.startsWith(projA) || dir.startsWith(projB)).toBe(false); // not per-project state
    const a = await acquireSlot({ env, cap: 1, project: projA, pollMs: 5, timeoutMs: 2000, installHandlers: false, memory: okMem });
    expect(a.ok).toBe(true);
    const b = await acquireSlot({ env, cap: 1, project: projB, pollMs: 5, timeoutMs: 80, installHandlers: false, memory: okMem });
    expect(b).toMatchObject({ ok: false, busy: true });
    expect(b.holders.map((h) => h.project)).toEqual([projA]);
    expect(fs.existsSync(path.join(projA, '.ukit')) || fs.existsSync(path.join(projB, '.ukit'))).toBe(false);
    a.release();
    // counterfactual: once project A releases, project B is admitted through the same shared directory
    const b2 = await acquireSlot({ env, cap: 1, project: projB, pollMs: 5, timeoutMs: 2000, installHandlers: false, memory: okMem });
    expect(b2.ok).toBe(true);
    b2.release();
  });

  // UVE-P2 L284
  it('coordination needs no remote service: modules import only local builtins and leases share a budget through files alone', () => {
    const allowed = new Set(['node:fs', 'node:os', 'node:path', 'node:crypto', 'node:child_process', 'node:url']);
    for (const f of ['uve-slots.mjs', 'uve-resources.mjs', 'lib/impact.mjs']) {
      const src = fs.readFileSync(path.join(IDX, f), 'utf8');
      const specs = [...src.matchAll(/(?:from\s+|import\()\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
      expect(specs.length).toBeGreaterThan(0);
      for (const s of specs) expect(allowed.has(s) || s.startsWith('./') || s.startsWith('../'), `${f} imports ${s}`).toBe(true);
      expect(src).not.toMatch(/\bfetch\(|node:(net|http|https|dgram|tls|dns)\b|new WebSocket/);
    }
    // functional: two holders on one machine split one budget with only the HOME lease directory between them
    const env = { HOME: home, USERPROFILE: home };
    const profile = { budget: 4, logicalCores: 8, availableMemMb: 16000 };
    const lease = (project) => acquireLease({ requested: 4, project, env, profile, loadavg: () => [0, 0, 0], installHandlers: false });
    const a = lease(projA); const b = lease(projB);
    expect([a.slots, b.slots]).toEqual([4, 1]);
    expect(leasesDir(env)).toBe(path.join(home, '.ukit', 'leases'));
    expect(fs.readdirSync(leasesDir(env)).filter((n) => n.endsWith('.json'))).toHaveLength(2);
    a.release(); b.release();
    const c = lease(projB);
    expect(c.slots).toBe(4); // budget returned once the other holder released
    c.release();
  });
});
