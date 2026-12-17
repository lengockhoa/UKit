// @test-size medium
// b30 lane cfg — exhaustive-negation for the worktree tail row (V5-15:059). The master sentence reads
// "Keep legitimate custom settings and ownership protections effective along authorized checkout,
// admitted master, and ownership": a setting can only be dropped along a path that consumes it. The
// test enumerates EVERY .ukit/storage/config.json read site transitively reachable from the real named
// modules (mission/worktree-binding.mjs + index/allocate-task-worktree.mjs) — the enumerated set is
// EMPTY — and then drives the real allocation/binding path both in-process (real git repo, real linked
// worktree, real ownership claim) and through the REAL allocate-task-worktree.mjs CLI entry point with
// the child's builtin fs instrumented, proving zero config.json bytes are consumed. Cases: 2
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordCfgRead } from './_cfg-recorder.js';
import { cleanTmp, enumerateConfigSites, makeChildRecorder, mkTmp, readChildCfgReads, REPO } from './_cfg-helpers.js';

vi.mock('node:fs', async (importOriginal) => {
  const [{ recordCfgRead }, mod] = await Promise.all([import('./_cfg-recorder.js'), importOriginal()]);
  const wrap = (fn) => (p, ...a) => { recordCfgRead(p); return fn(p, ...a); };
  const named = { readFileSync: wrap(mod.readFileSync), readFile: wrap(mod.readFile) };
  const def = { ...(mod.default ?? {}), ...named };
  if (mod.promises) def.promises = { ...mod.promises, readFile: wrap(mod.promises.readFile) };
  return { ...mod, ...named, default: def };
});
vi.mock('node:fs/promises', async (importOriginal) => {
  const [{ recordCfgRead }, mod] = await Promise.all([import('./_cfg-recorder.js'), importOriginal()]);
  const wrap = (fn) => (p, ...a) => { recordCfgRead(p); return fn(p, ...a); };
  const named = { readFile: wrap(mod.readFile) };
  return { ...mod, ...named, default: { ...(mod.default ?? mod), ...named } };
});

import {
  claimWorktree,
  recordSessionBase,
  verifyWorktreeBinding,
} from '../../../template_project/.claude/ukit/runtime/mission/worktree-binding.mjs';
import { allocateTaskWorktree } from '../../../template_project/.claude/ukit/runtime/worktree-allocation.mjs';
import { cfgJsonReads, resetCfgReads } from './_cfg-recorder.js';

const ENTRIES = [
  'template_project/.claude/ukit/runtime/mission/worktree-binding.mjs',
  'template_project/.claude/ukit/index/allocate-task-worktree.mjs',
];
const CLI = path.join(REPO, 'template_project', '.claude', 'ukit', 'index', 'allocate-task-worktree.mjs');

afterEach(() => { cleanTmp(); });
beforeEach(() => { resetCfgReads(); });

const g = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim();
const CURSOR = 'Worktree-Policy: existing-only\nCycle: 01\nTaskScope: cycle-01/TASK-003 = plan:canonical\nWorktree-Allow: TASK-003 handoff/task-003 .worktrees/task-003 owner-20261218\n';

function repo() {
  const root = mkTmp('ukit-b30cfg-wt-');
  g(root, 'init', '-q', '-b', 'main');
  g(root, 'config', 'user.email', 't@example.invalid');
  g(root, 'config', 'user.name', 'T');
  fs.mkdirSync(path.join(root, 'docs/AI_HANDOFF'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs/AI_HANDOFF/RUN.md'), CURSOR);
  fs.writeFileSync(path.join(root, 'a.txt'), 'committed\n');
  fs.writeFileSync(path.join(root, '.gitignore'), '.ukit/\n.worktrees/\n');
  g(root, 'add', '-A');
  g(root, 'commit', '-qm', 'seed');
  return root;
}

describe('b30 lane cfg: worktree-binding.mjs + allocate-task-worktree.mjs consume zero config.json along authorized checkout/admitted master/ownership', () => {
  it('[V5-15:059] the enumerated config surface is empty and the real in-process allocation + ownership binding consumes zero config reads', async () => {
    const { sites } = enumerateConfigSites(REPO, ENTRIES);
    expect(sites).toEqual([]);
    const root = repo();
    resetCfgReads();
    // authorized checkout: the session base is the real HEAD of the real checkout
    const base = recordSessionBase(root, 's-cfg');
    expect(base).toBe(g(root, 'rev-parse', 'HEAD'));
    // admitted master + ownership: the real allocation honors the admitted RUN master (TaskScope/Worktree-Allow)
    const out = await allocateTaskWorktree(root, 'TASK-003');
    expect(out.base).toBe(base);
    expect(out.path).toContain('task-003');
    const intent = JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/runs/worktree-allocations/01-TASK-003.json'), 'utf8'));
    expect(intent.base).toBe(base);
    // ownership: the claim is recorded in THIS project and verified for the owning session; a foreign session is refused
    const claimed = claimWorktree({ projectRoot: root, sessionKey: 's-cfg', worktree: out.path });
    expect(claimed.claimed).toBe(true);
    const bound = verifyWorktreeBinding({ projectRoot: root, sessionKey: 's-cfg', worktree: out.path });
    expect(bound.reason).toBe('claimed-by-session');
    expect(bound.worktree).toBe(fs.realpathSync(out.path));
    const foreign = verifyWorktreeBinding({ projectRoot: root, sessionKey: 's-foreign', worktree: out.path });
    expect(foreign.reason).toBe('foreign-session');
    expect(foreign.worktree).toBeNull();
    expect(cfgJsonReads()).toEqual([]);
  });

  it('[V5-15:059-cli] the REAL allocate-task-worktree.mjs CLI entry point consumes zero config.json reads in a real child run', async () => {
    const { sites } = enumerateConfigSites(REPO, ENTRIES);
    expect(sites).toEqual([]);
    const root = repo();
    const rec = makeChildRecorder(mkTmp('ukit-b30cfg-wtrec-'));
    await new Promise((resolve) => {
      execFile(process.execPath, [CLI, root, 'TASK-003'], {
        cwd: root,
        encoding: 'utf8',
        timeout: 60_000,
        maxBuffer: 8 * 1024 * 1024,
        env: { ...process.env, NODE_OPTIONS: `--require ${rec.preload}`, UKIT_CFG_RECORDER_OUT: rec.out },
      }, (err, stdout) => {
        // the real CLI prints the allocation JSON; a non-zero exit only on refusal (none expected here)
        expect(err).toBeNull();
        const alloc = JSON.parse(stdout);
        expect(alloc.base).toBe(g(root, 'rev-parse', 'HEAD'));
        resolve();
      });
    });
    // the child's instrumented fs surface read no config.json anywhere along the real run
    const childReads = readChildCfgReads(rec.out) ?? [];
    expect(childReads.filter((p) => /config\.json/i.test(p))).toEqual([]);
    expect(fs.existsSync(path.join(root, '.ukit/storage/runs/worktree-allocations/01-TASK-003.json'))).toBe(true);
  });
});
