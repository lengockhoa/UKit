// @test-size medium
// b27 lane C: one real install (runInstallPipeline into a temp project, HOME isolated, env restored) drives the INSTALLED
// safe-patch copy against the template copy under a barrier, the installed test-batches CLI, and the install journal. Cases: 3
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { runInstallPipeline } from '../../../src/core/runInstallPipeline.js';
import { REPO, makeTmp, startRace, sleep } from './_patch-helpers.js';
import { sh } from './_uve-fixture.js';

const ENV_KEYS = ['HOME', 'USERPROFILE', 'UKIT_CODEX_PLUGIN', 'UKIT_SELF_IMPROVE', 'UKIT_TEST_FAULT_AT'];
let base; let proj; let meta; let cfg; let savedEnv;
const install = (version) => runInstallPipeline({ packageVersion: version, pathConfig: cfg, dryRun: false, homeDir: path.join(base, 'home') });
const quiet = async (fn) => { const a = vi.spyOn(console, 'log').mockImplementation(() => {}); const b = vi.spyOn(console, 'warn').mockImplementation(() => {}); try { return await fn(); } finally { a.mockRestore(); b.mockRestore(); } };

beforeAll(async () => {
  savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  base = makeTmp('ukit-b27-inst-');
  fs.mkdirSync(path.join(base, 'home'));
  Object.assign(process.env, { HOME: path.join(base, 'home'), USERPROFILE: path.join(base, 'home'), UKIT_CODEX_PLUGIN: 'off', UKIT_SELF_IMPROVE: '0' });
  delete process.env.UKIT_TEST_FAULT_AT;
  proj = path.join(base, 'proj');
  fs.mkdirSync(proj);
  execFileSync('git', ['init', '-q'], { cwd: proj });
  meta = path.join(proj, '.claude/ukit/.ukit/install.json');
  cfg = { projectRoot: proj, templatesRoot: path.join(REPO, 'template_project'), manifestPath: path.join(REPO, 'manifests', 'platform.full.yaml'), installMetaPath: meta, backupRoot: path.join(proj, '.claude/ukit/.ukit/backups') };
  await quiet(() => install('9.9.0-c'));
}, 60000);
afterAll(() => {
  for (const [k, v] of Object.entries(savedEnv ?? {})) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  if (base) fs.rmSync(base, { recursive: true, force: true });
});

const INSTALLED_PATCH = () => path.join(proj, '.claude', 'ukit', 'index', 'safe-patch.mjs');
const lockDir = () => path.join(proj, '.ukit', 'storage', 'locks', 'safe-patch');

describe('b27 lane C: installed copy and install journal', () => {
  it('[V5-18:348] [V5-18:359] the installed and the template safe-patch copies serialise through the same project lock dir (not tmp): both patches land', async () => {
    expect(fs.existsSync(INSTALLED_PATCH())).toBe(true);
    const file = path.join(proj, 'shared.txt');
    fs.writeFileSync(file, 'slot-0: old\nslot-1: old\n');
    const holdSignal = path.join(proj, 'held.flag');
    const fakeTmp = makeTmp('ukit-b27-inst-tmp-');
    const env = { TMPDIR: fakeTmp, TMP: fakeTmp, TEMP: fakeTmp };
    const r = await startRace(proj, [
      { module: INSTALLED_PATCH(), file: 'shared.txt', anchor: 'slot-0:', old: 'slot-0: old', new: 'slot-0: installed', delayMs: 700, holdSignal },
      { file: 'shared.txt', anchor: 'slot-1:', old: 'slot-1: old', new: 'slot-1: template', delayMs: 1 },
    ], env);
    r.release();
    const end = Date.now() + 15000;
    while (!fs.existsSync(holdSignal) && Date.now() < end) await sleep(5);
    const during = fs.existsSync(lockDir()) ? fs.readdirSync(lockDir()) : [];
    const out = await r.results();
    r.cleanup();
    expect(out.map((o) => o.ok)).toEqual([true, true]); // a lockless race would refuse one as stale
    expect(fs.readFileSync(file, 'utf8')).toBe('slot-0: installed\nslot-1: template\n');
    expect(during.length).toBe(1); // the held lock lives in the project's .ukit/storage/locks/safe-patch
    expect(fs.existsSync(path.join(fakeTmp, 'ukit-safe-patch-locks'))).toBe(false); // not in the tmp fallback
    fs.rmSync(fakeTmp, { recursive: true, force: true });
  });

  it('[UVE:448] the installed test-batches CLI resolves after install and plans a project from its own root', async () => {
    const cliPath = path.join(proj, '.claude', 'ukit', 'index', 'test-batches.mjs');
    expect(fs.existsSync(cliPath)).toBe(true);
    const demo = makeTmp('ukit-b27-inst-demo-');
    fs.writeFileSync(path.join(demo, 'package.json'), '{"name":"d","type":"module"}\n');
    fs.writeFileSync(path.join(demo, 'vitest.config.js'), 'export default {};\n');
    fs.mkdirSync(path.join(demo, 'tests'));
    fs.writeFileSync(path.join(demo, 'tests', 'a.test.js'), "import { it } from 'vitest';\nit('a', () => {});\n");
    fs.symlinkSync(path.join(REPO, 'node_modules'), path.join(demo, 'node_modules'));
    const res = await sh([cliPath, 'plan', '--root', demo], demo, { HOME: path.join(base, 'home') });
    fs.rmSync(demo, { recursive: true, force: true });
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('plan vitest');
    expect(res.stdout).toContain('1 files, 1 tests');
  });

  it('[UVE:444] the interrupted journal written by a real update carries schemaVersion 1, and resuming then re-running the same update is idempotent', async () => {
    const A = '.claude/skills/c-old-a/SKILL.md';
    const put = (rel, c) => { const a = path.join(proj, rel); fs.mkdirSync(path.dirname(a), { recursive: true }); fs.writeFileSync(a, c); };
    const m = JSON.parse(fs.readFileSync(meta, 'utf8'));
    put(A, 'a');
    m.files.push({ p: A, t: 'file', h: createHash('sha256').update('a').digest('hex') });
    fs.writeFileSync(meta, JSON.stringify(m, null, 2));
    process.env.UKIT_TEST_FAULT_AT = 'pruneDone';
    try { await expect(quiet(() => install('9.9.1-c'))).rejects.toThrow('UKIT_TEST_FAULT: interrupted at pruneDone'); } finally { delete process.env.UKIT_TEST_FAULT_AT; }
    const journalFile = path.join(proj, '.claude/ukit/.ukit/install.journal.json');
    const j = JSON.parse(fs.readFileSync(journalFile, 'utf8'));
    expect(j).toMatchObject({ schemaVersion: 1, status: 'in-progress', phase: 'prune', version: '9.9.1-c' });
    expect(fs.existsSync(path.join(proj, A))).toBe(false);
    const resumed = await quiet(() => install('9.9.1-c'));
    expect(resumed.interruptedRun).toMatchObject({ interrupted: true, version: '9.9.1-c', prunedPaths: [A] });
    expect(fs.existsSync(journalFile)).toBe(false); // completed run removes the journal
    const snap = () => ({ safe: fs.readFileSync(INSTALLED_PATCH(), 'utf8'), claude: fs.readFileSync(path.join(proj, 'CLAUDE.md'), 'utf8') });
    const first = snap();
    const again = await quiet(() => install('9.9.1-c'));
    expect(again.interruptedRun ?? null).toBeNull(); // nothing left to resume
    expect(again.prune.removed).toBe(0);
    expect(snap()).toEqual(first);
    expect(fs.existsSync(path.join(proj, A))).toBe(false); // the removed old file is not recreated
  });
});
