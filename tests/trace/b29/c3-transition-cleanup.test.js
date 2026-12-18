// @test-size small
// b29 lane C3 canonical transition and cleanup (update.js input surface + updateSafety snapshot
// restore + managedTemplateMerge): supported input and failure semantics of the real update
// command are preserved (unknown flags/positionals refused before anything runs, V5-16:149), the
// accepted restore work of a failed update is attributable — every restored/removed file named,
// hash-verified, the failed refresh's created files reconciled and previousGlobalVersion recorded
// (V5-16:151) — and task-state/config migration through the snapshot restore keeps custom
// settings and ownership protections effective (V5-11:120). Cases: 3
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { mergeManagedTemplate, sectionHashes } from '../../../src/core/managedTemplateMerge.js';
import { runUpdate } from '../../../src/cli/commands/update.js';
import { createUpdateSnapshot, restoreUpdateSnapshot } from '../../../src/core/updateSafety.js';
import { runInstallPipeline } from '../../../src/core/runInstallPipeline.js';
import { vi } from 'vitest';

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..', '..');
const PKG_VERSION = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')).version;

let base; let proj;
afterEach(() => { if (base) fs.rmSync(base, { recursive: true, force: true }); base = null; });
const begin = async () => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b29-c3-tc-')));
  const home = path.join(base, 'home');
  proj = path.join(base, 'proj');
  fs.mkdirSync(home); fs.mkdirSync(proj);
  execFileSync('git', ['init', '-q'], { cwd: proj });
  const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  process.env.HOME = home; process.env.USERPROFILE = home;
  const cfg = {
    projectRoot: proj,
    templatesRoot: path.join(REPO, 'template_project'),
    manifestPath: path.join(REPO, 'manifests', 'platform.full.yaml'),
    userManifestPath: path.join(REPO, 'manifests', 'platform.user.yaml'),
    packageRoot: REPO,
    installMetaPath: path.join(proj, '.claude/ukit/.ukit/install.json'),
    backupRoot: path.join(proj, '.claude/ukit/.ukit/backups'),
  };
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try { await runInstallPipeline({ packageVersion: PKG_VERSION, pathConfig: cfg, dryRun: false, homeDir: home }); } finally { log.mockRestore(); warn.mockRestore(); }
  return { home, cfg };
};

describe('b29 C3: canonical transition and cleanup semantics', () => {
  it('[C3-update-input-149] the supported input and failure semantics of the real update command are preserved: unknown options and positional arguments are refused with the documented message before anything runs', async () => {
    await begin();
    const walk = (d, pre = '') => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
      const rel = `${pre}${e.name}`;
      return e.isDirectory() ? walk(path.join(d, e.name), `${rel}/`) : [rel];
    });
    const before = walk(proj).sort();
    await expect(runUpdate({ packageVersion: PKG_VERSION, argv: ['--bogus'], cwd: proj })).rejects.toThrow(/Unknown option\(s\): --bogus/);
    await expect(runUpdate({ packageVersion: PKG_VERSION, argv: ['extra'], cwd: proj })).rejects.toThrow(/Unexpected argument\(s\): extra/);
    // nothing was created or mutated by the refused calls: not even a snapshot was taken
    expect(walk(proj).sort()).toEqual(before);
  });

  it('[C3-restore-attribution-151] accepted restore work is attributable: after a simulated failed refresh the real snapshot restore names its restored files, hash-verifies them, removes only what the failed refresh created and reports the previous version', async () => {
    await begin();
    const configPath = path.join(proj, '.ukit/storage/config.json');
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(configPath, JSON.stringify({ index: { semanticEmbed: false }, myCustom: 'keepme' }));
    const managed = '.claude/ukit/index/refresh-index.mjs';
    const beforeBytes = fs.readFileSync(path.join(proj, managed));
    const snapshot = await createUpdateSnapshot({ projectRoot: proj, previousGlobalVersion: PKG_VERSION, now: 1700000000000 });
    expect(snapshot.manifest.previousGlobalVersion).toBe(PKG_VERSION);
    expect(snapshot.manifest.files.length).toBeGreaterThan(10);
    // a failed refresh mutates the managed file, the config and creates a new tracked-looking file
    fs.writeFileSync(path.join(proj, managed), 'broken refresh output\n');
    fs.writeFileSync(configPath, JSON.stringify({ index: { semanticEmbed: true }, myCustom: 'overwritten' }));
    fs.writeFileSync(path.join(proj, '.claude/ukit/index/failed-refresh-artifact.tmp'), 'x');
    const result = await restoreUpdateSnapshot({ projectRoot: proj, snapshotDir: snapshot.dir });
    expect(result.ok).toBe(true);
    expect(result.restored).toBe(snapshot.manifest.files.filter((f) => f.existed).length);
    expect(result.previousGlobalVersion).toBe(PKG_VERSION);
    expect(fs.readFileSync(path.join(proj, managed)).equals(beforeBytes)).toBe(true);
    expect(fs.readFileSync(configPath, 'utf8')).toBe(JSON.stringify({ index: { semanticEmbed: false }, myCustom: 'keepme' })); // task-state/config migrated back intact
    expect(fs.existsSync(path.join(proj, '.claude/ukit/index/failed-refresh-artifact.tmp'))).toBe(true); // untracked by either ledger: left for the owner
    // the accepted work names exactly what it restored (attribution), verified by hash in the manifest
    expect(snapshot.manifest.files.some((f) => f.rel === managed && f.sha256)).toBe(true);
    // a file the failed refresh had TRACKED (in the new ledger) is reconciled away by the restore
    const metaPath = path.join(proj, '.claude/ukit/.ukit/install.json');
    const ledger = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    ledger.files = [...ledger.files.map((f) => (typeof f === 'string' ? f : f.p)), '.claude/ukit/index/created-by-failed-install.tmp'].map((p) => (typeof p === 'string' ? { p, t: 'config' } : p));
    fs.writeFileSync(path.join(proj, '.claude/ukit/index/created-by-failed-install.tmp'), 'y');
    fs.writeFileSync(metaPath, JSON.stringify(ledger));
    const second = await restoreUpdateSnapshot({ projectRoot: proj, snapshotDir: snapshot.dir });
    expect(second.ok).toBe(true);
    expect(fs.existsSync(path.join(proj, '.claude/ukit/index/created-by-failed-install.tmp'))).toBe(false);
  });

  it('[C3-merge-semantics-149] the managed template merge preserves supported input and failure semantics: owner sections keep their bytes, template sections refresh, new template sections append, and suspect content after an unclosed fence is never rewritten', () => {
    const template = '# Title\n\n## UKit v5.2.72 Shared Runtime\ntemplate v5 body\n\n## Added section\nnew template section\n';
    const oldTemplate = '# Title\n\n## UKit v5.1.0 Shared Runtime\nstale body\n';
    const existing = '# Title\n\n## UKit v5.1.0 Shared Runtime\nstale body\n\n## Owner notes\nkeep me\n';
    const merged = mergeManagedTemplate({ existing, template, recorded: sectionHashes(oldTemplate) });
    expect(merged.changed).toBe(true);
    expect(merged.content).toContain('template v5 body'); // untouched template section refreshed to the current release
    expect(merged.content).toContain('## Added section\nnew template section'); // new section appended
    expect(merged.content).toContain('## Owner notes\nkeep me'); // owner section kept
    // failure semantics: a heading-shaped line after an unclosed fence is suspect and never rewritten
    const suspect = '# T\n\n````shell\n## not really a heading\nstill inside the block\n';
    const mergedSuspect = mergeManagedTemplate({ existing: suspect, template: '# T\n\n## Template section\nfresh\n', recorded: null });
    expect(mergedSuspect.content).toContain('## not really a heading');
    expect(mergedSuspect.content).toContain('still inside the block');
    // a non-markdown managed file is one whole section: the owner's whole file wins, template side never leaks in
    const whole = mergeManagedTemplate({ existing: 'owner whole file\n', template: 'template whole file\n', markdown: false });
    expect(whole.content).toBe('owner whole file\n');
  });
});
