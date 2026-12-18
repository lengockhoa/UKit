// v4 acceptance (migration): an install/update killed at each journal checkpoint and re-run
// converges to the same state as an uninterrupted run, and never touches user-owned files.
// Fault seam: UKIT_TEST_FAULT_AT=<checkpoint> (src/core/installJournal.js).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';

const ROOT = path.resolve(import.meta.dirname, '../..');
const V3 = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/v3-settings/settings-v3.10.4.json'), 'utf8'));
const USER_HOOK = { hooks: [{ type: 'command', command: 'afplay /System/Library/Sounds/Glass.aiff' }] };
const OLD_SKILL = '.claude/skills/retired-skill/SKILL.md';
const sha = (b) => createHash('sha256').update(b).digest('hex');
const CHECKPOINTS = ['intent', 'apply', 'prune', 'pruneIntent', 'pruneDone', 'complete'];

const USER_FILES = {
  '.claude/skills/my-custom/SKILL.md': '---\nname: my-custom\n---\nmine\n',
  'docs/notes.md': '# my docs\n',
  '.ukit/storage/missions/m1.json': '{"goal":"keep"}\n',
  '.ukit/storage/owner-stop.json': '{"stop":true}\n',
};

const dirs = [];
const mk = (p) => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), p))); dirs.push(d); return d; };
// Templates render the project dir name, so every compared project uses the same basename.
const mkProject = (p) => { const d = path.join(mk(p), 'proj'); fs.mkdirSync(d); return d; };
beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); vi.spyOn(console, 'log').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); delete process.env.UKIT_TEST_FAULT_AT; for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

const put = (project, rel, c) => { const a = path.join(project, rel); fs.mkdirSync(path.dirname(a), { recursive: true }); fs.writeFileSync(a, c); };

function seedV3(project) {
  const settings = structuredClone(V3);
  settings.hooks.Stop.push(USER_HOOK);
  settings.hooks.PreToolUse = [...(settings.hooks.PreToolUse || []), { matcher: 'Bash', hooks: [{ type: 'command', command: 'node "$HOME/.vendor/guard.js"' }] }];
  put(project, '.claude/settings.json', JSON.stringify(settings, null, 2));
  put(project, 'CLAUDE.md', '# My project\n\nUser section: keep me.\n');
  for (const [r, c] of Object.entries(USER_FILES)) put(project, r, c);
  // An obsolete managed file recorded by the previous (v3) install, unmodified -> prune target.
  put(project, OLD_SKILL, 'old managed skill\n');
  put(project, '.claude/ukit/.ukit/install.json', JSON.stringify({
    tool: 'ukit', version: '3.10.4', files: [{ p: OLD_SKILL, t: 'f', h: sha('old managed skill\n') }],
  }));
}

const cfg = (project) => ({
  projectRoot: project,
  templatesRoot: path.join(ROOT, 'template_project'),
  manifestPath: path.join(ROOT, 'manifests', 'platform.full.yaml'),
  installMetaPath: path.join(project, '.claude/ukit/.ukit/install.json'),
  backupRoot: path.join(project, '.claude/ukit/.ukit/backups'),
});
const run = (project, home) => runInstallPipeline({ packageVersion: '0.0.0-test', pathConfig: cfg(project), dryRun: false, homeDir: home });

function walk(dir, base = dir, out = {}) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const a = path.join(dir, e.name);
    const rel = path.relative(base, a).split(path.sep).join('/');
    if (rel.startsWith('.claude/ukit/.ukit/backups') || rel === '.git') continue;
    if (e.isDirectory()) walk(a, base, out);
    else if (e.isFile()) out[rel] = sha(fs.readFileSync(a, 'utf8').split(base).join('<ROOT>'));
  }
  return out;
}
// Volatile per-run fields are dropped; managed file hashes + settings are compared exactly.
const VOLATILE = /install\.json$|install\.journal\.json$|(^|\/)\.ukit\/storage\/(?!missions|owner-stop)|cli-locator|project-id|\.cache\//;
const snapshot = (project) => Object.fromEntries(Object.entries(walk(project)).filter(([r]) => !VOLATILE.test(r)));
// install.json file records: order-insensitive; hashes of files that render the project path are root-dependent.
const ROOT_RENDERED = new Set(['CLAUDE.md', 'AGENTS.md']);
const records = (project) => meta(project).files
  .map((f) => (ROOT_RENDERED.has(f.p) ? { ...f, h: '<root-rendered>' } : f))
  .sort((a, b) => a.p.localeCompare(b.p));
const meta = (project) => JSON.parse(fs.readFileSync(path.join(project, '.claude/ukit/.ukit/install.json'), 'utf8'));
const hookCommands = (project) => Object.entries(JSON.parse(fs.readFileSync(path.join(project, '.claude/settings.json'), 'utf8')).hooks)
  .flatMap(([ev, gs]) => gs.flatMap((g) => g.hooks.map((h) => `${ev}:${g.matcher ?? ''}:${h.command}`)));

describe('interrupted update resumes to the uninterrupted state', { timeout: 300_000 }, () => {
  let reference; let refHome;
  // The uninterrupted reference is read-only for every case: build it once per file.
  let refDirs = [];
  beforeAll(async () => {
    const quiet = vi.spyOn(console, 'log').mockImplementation(() => {});
    const quietWarn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    refHome = mk('ukit-intr-refhome-');
    reference = mkProject('ukit-intr-ref-');
    refDirs = dirs.splice(0);
    seedV3(reference);
    try { await run(reference, refHome); } finally { quiet.mockRestore(); quietWarn.mockRestore(); }
  });
  afterAll(() => { for (const d of refDirs) fs.rmSync(d, { recursive: true, force: true }); });

  it('reference run: prunes the retired skill, keeps user files, journal cleared', () => {
    expect(fs.existsSync(path.join(reference, OLD_SKILL))).toBe(false);
    for (const [r, c] of Object.entries(USER_FILES)) expect(fs.readFileSync(path.join(reference, r), 'utf8')).toBe(c);
    expect(fs.existsSync(path.join(reference, '.claude/ukit/.ukit/install.journal.json'))).toBe(false);
  });

  it.each(CHECKPOINTS)('killed at checkpoint %s, re-run converges', async (checkpoint) => {
    const project = mkProject('ukit-intr-run-');
    const home = mk('ukit-intr-home-');
    seedV3(project);

    process.env.UKIT_TEST_FAULT_AT = checkpoint;
    await expect(run(project, home)).rejects.toThrow(/UKIT_TEST_FAULT/);
    delete process.env.UKIT_TEST_FAULT_AT;
    // The interrupted run left its journal behind (the 'complete' fault fires before the rm).
    const journal = path.join(project, '.claude/ukit/.ukit/install.journal.json');
    expect(fs.existsSync(journal)).toBe(true);

    await run(project, home);

    expect(fs.existsSync(journal)).toBe(false);
    expect(snapshot(project)).toEqual(snapshot(reference));
    expect(records(project)).toEqual(records(reference));
    expect(meta(project).managedHashes ?? null).toEqual(meta(reference).managedHashes ?? null);
    const cmds = hookCommands(project);
    expect(cmds).toEqual(hookCommands(reference));
    expect(new Set(cmds).size).toBe(cmds.length);
    expect(cmds.some((c) => c.includes('afplay'))).toBe(true);
    expect(cmds.some((c) => c.includes('.vendor/guard.js'))).toBe(true);
    for (const [r, c] of Object.entries(USER_FILES)) expect(fs.readFileSync(path.join(project, r), 'utf8')).toBe(c);
    // CLAUDE.md is overwrite_with_backup by design: the user's original must survive in a backup.
    const bk = path.join(project, '.claude/ukit/.ukit/backups');
    const saved = fs.readdirSync(bk, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile()).map((e) => fs.readFileSync(path.join(e.parentPath, e.name), 'utf8'));
    expect(saved.some((t) => t.includes('User section: keep me.'))).toBe(true);
  });

  it('killed three times in a row (prune, pruneDone, prune), a third run still converges', async () => {
    const project = mkProject('ukit-intr-run-');
    const home = mk('ukit-intr-home-');
    seedV3(project);
    for (const cp of ['prune', 'pruneDone', 'prune']) {
      process.env.UKIT_TEST_FAULT_AT = cp;
      await expect(run(project, home)).rejects.toThrow(/UKIT_TEST_FAULT/);
    }
    delete process.env.UKIT_TEST_FAULT_AT;
    await run(project, home);
    expect(snapshot(project)).toEqual(snapshot(reference));
  });
});
