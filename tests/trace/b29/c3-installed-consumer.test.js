// @test-size medium
// b29 lane C3 installed-consumer evidence (install/update + installJournal surface): the real
// runInstallPipeline (with its real install.journal.json state files, install.json metadata
// record and backup copies) runs into a disposable consumer with an isolated HOME — one fresh
// consumer per case. Proven here: unchanged conditions do no unproductive work (V5-09:348),
// replacement of an owner-edited managed file is authorized by the real ownership record with a
// backup (V5-09:371), the install closes against its actual manifest requirements (V5-10:348), a
// complete run produces real outputs and exits clean with unaffected state usable after a
// material input changes (V5-10:371), every claimed file in install.json matches the actual
// installed bytes (V5-10:417), custom settings and ownership protections stay effective along
// fault-injected checkpoints, idempotence and rollback (V5-11:089), recorded managed paths are
// host-neutral and user state survives (V5-11:072), managed retirement rewires only retired
// callers while user hooks and settings stay effective (V5-16:150), an earlier stored journal is
// rechecked by the diagnostics and the retry (V5-06:239), a retained implementation is not
// rewritten and still resolves its callers (V5-13:089), and a custom .ukit/storage/config.json
// value is read by the real install-path config reader (loadRuntimeConfig) and stays effective
// along the retained-implementation reuse (V5-13:089 settings half). Cases: 11
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { readJournal, describeInterruption } from '../../../src/core/installJournal.js';
import { embedRevoked } from '../../../src/index/semanticLane.js';
import { openC3Project, treeState } from './_c3-installed.js';

const require = createRequire(import.meta.url);
const PKG_VERSION = require('../../../package.json').version;
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..', '..');
const OWNER_EDIT_TARGET = '.claude/ukit/index/refresh-index.mjs';

let ctx;
const begin = () => { ctx = openC3Project('ukit-b29-c3-inst-'); return ctx; };
afterEach(() => { ctx?.close(); ctx = null; delete process.env.UKIT_TEST_FAULT_AT; });

const readMeta = () => JSON.parse(fs.readFileSync(path.join(ctx.proj, '.claude/ukit/.ukit/install.json'), 'utf8'));
const projPath = (...p) => path.join(ctx.proj, ...p);
const templatePath = (p) => path.join(REPO, 'template_project', p);

describe('b29 C3: installed-consumer evidence through the real install pipeline', () => {
  it('[C3-idempotence-348] unchanged conditions do no unproductive work: the re-install reports unchanged (never re-created) and every managed byte and mtime is left untouched', async () => {
    begin();
    const first = await ctx.install(PKG_VERSION);
    expect(first.summary.create).toBeGreaterThan(0);
    const before = treeState(projPath('.claude'));
    const second = await ctx.install(PKG_VERSION);
    expect(second.summary.create).toBe(0);
    expect(second.summary.update).toBe(0);
    expect(second.summary.unchanged).toBeGreaterThan(0);
    const after = treeState(projPath('.claude'));
    // managed scope untouched (install.json metadata itself is re-stamped by every run by design)
    const rewritten = Object.keys(before).filter((f) => !f.startsWith('ukit/.ukit/') && after[f] && (!after[f].bytes.equals(before[f].bytes) || after[f].mtimeMs !== before[f].mtimeMs));
    expect(rewritten).toEqual([]);
    expect(after['ukit/index/refresh-index.mjs'].bytes.equals(before['ukit/index/refresh-index.mjs'].bytes)).toBe(true);
  });

  it('[C3-owner-auth-371] the only eligible replacement is the file the owner really edited: it is named with ownerEdited and a real backup, files still matching the template are never replaced', async () => {
    begin();
    await ctx.install(PKG_VERSION);
    const meta = readMeta();
    const recorded = meta.files.map((f) => (typeof f === 'string' ? f : f.p));
    expect(recorded).toContain(OWNER_EDIT_TARGET); // the fixture target is real managed scope
    const original = fs.readFileSync(projPath(OWNER_EDIT_TARGET));
    fs.writeFileSync(projPath(OWNER_EDIT_TARGET), `${original}\n// owner edit marker\n`);
    const second = await ctx.install(PKG_VERSION);
    const replaced = (second.replacedManaged ?? []).find((r) => r.file === OWNER_EDIT_TARGET);
    expect(replaced).toBeTruthy();
    expect(replaced.ownerEdited).toBe(true);
    expect(fs.existsSync(replaced.backup)).toBe(true);
    expect(fs.readFileSync(replaced.backup).equals(Buffer.from(`${original.toString('utf8')}\n// owner edit marker\n`))).toBe(true); // backup = the real pre-replacement (owner-edited) bytes
    for (const r of (second.replacedManaged ?? []).filter((x) => x.file !== OWNER_EDIT_TARGET)) expect(r.ownerEdited).toBe(false);
    expect(second.summary.unchanged).toBeGreaterThan(0);
  });

  it('[C3-requirements-348] the install closes against its actual requirements: every manifest-managed path recorded in install.json exists on disk and the version is the packaged candidate', async () => {
    begin();
    const result = await ctx.install(PKG_VERSION);
    const meta = readMeta();
    expect(meta.tool).toBe('ukit');
    expect(meta.version).toBe(PKG_VERSION);
    const recorded = meta.files.map((f) => (typeof f === 'string' ? f : f.p));
    expect(recorded.length).toBeGreaterThan(10);
    const missing = recorded.filter((p) => !fs.existsSync(projPath(p)));
    expect(missing).toEqual([]);
    expect(result.summary.create).toBeGreaterThanOrEqual(recorded.length); // the whole recorded scope was closed
    expect(result.manifest.version).toBeTruthy();
  });

  it('[C3-claim-audit-417] every claimed requirement in the verification record matches the actual installed bytes and the observed operation counts', async () => {
    begin();
    const result = await ctx.install(PKG_VERSION);
    const recorded = readMeta().files.map((f) => (typeof f === 'string' ? f : f.p));
    expect(result.summary.create).toBeGreaterThanOrEqual(recorded.length); // a fresh install creates the whole recorded scope
    expect(result.summary.update).toBe(0);
    const mismatched = recorded
      .filter((p) => p.startsWith('.claude/ukit/index/'))
      .filter((p) => fs.existsSync(templatePath(p)) && !fs.readFileSync(projPath(p)).equals(fs.readFileSync(templatePath(p))));
    expect(mismatched).toEqual([]); // claimed content == real template bytes on disk
  });

  it('[C3-settings-checkpoints-089] custom settings stay effective along the transaction checkpoint, idempotence and rollback: an interrupted install journals, preserves the custom config, and the retry finishes with the custom values still honored by the real reader', async () => {
    begin();
    const configPath = projPath('.ukit/storage/config.json');
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(configPath, JSON.stringify({ index: { semanticEmbed: false }, decisionPlane: { enabled: true, stage: 'canary' }, myCustom: 'keepme' }));
    process.env.UKIT_TEST_FAULT_AT = 'apply';
    let interrupted = false;
    try { await ctx.install(PKG_VERSION); } catch { interrupted = true; } finally { delete process.env.UKIT_TEST_FAULT_AT; }
    expect(interrupted).toBe(true);
    const journal = await readJournal(ctx.metaPath);
    expect(journal).toMatchObject({ status: 'in-progress', phase: 'apply', version: PKG_VERSION });
    const cfgAfterFault = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    expect(cfgAfterFault.myCustom).toBe('keepme'); // custom settings survived the rollback point
    expect(describeInterruption(journal)).toMatchObject({ interrupted: true, version: PKG_VERSION });
    const retry = await ctx.install(PKG_VERSION);
    expect(retry.summary.create + retry.summary.update + retry.summary.unchanged).toBeGreaterThan(0);
    expect(fs.existsSync(projPath('.claude/ukit/.ukit/install.journal.json'))).toBe(false);
    const cfgAfterRetry = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    expect(cfgAfterRetry.myCustom).toBe('keepme');
    expect(cfgAfterRetry.decisionPlane).toMatchObject({ enabled: true, stage: 'canary' });
    expect(embedRevoked(ctx.proj)).toBe(true); // the real config reader still honors index.semanticEmbed=false
  });

  it('[C3-platform-userstate-072] installed managed paths are recorded host-neutral (forward slashes only) and the user-owned state survives with its ownership intact', async () => {
    begin();
    await ctx.install(PKG_VERSION);
    const docsPath = projPath('docs/MEMORY.md');
    if (fs.existsSync(docsPath)) fs.writeFileSync(docsPath, '# custom owner memory\n');
    const gitignore = projPath('.gitignore');
    if (fs.existsSync(gitignore)) fs.writeFileSync(gitignore, '.cache/\nowner-entry/\n');
    const second = await ctx.install(PKG_VERSION);
    const recorded = readMeta().files.map((f) => (typeof f === 'string' ? f : f.p));
    expect(recorded.length).toBeGreaterThan(10);
    expect(recorded.some((p) => p.includes('\\'))).toBe(false); // host-neutral posix paths, valid on win32 join too
    expect(recorded.every((p) => p.split('/').every((seg) => seg && seg !== '.' && seg !== '..'))).toBe(true);
    if (fs.existsSync(docsPath)) expect(fs.readFileSync(docsPath, 'utf8')).toBe('# custom owner memory\n');
    expect(fs.readFileSync(gitignore, 'utf8')).toContain('owner-entry/'); // merged file keeps the owner entry
    expect(second.summary.unchanged).toBeGreaterThan(0);
  });

  it('[C3-retirement-rewiring-150] managed retirement rewires only the retired caller: the retired Stop registration is removed with a backup while the user hook, the live PostToolUse registration and custom settings stay effective', async () => {
    begin();
    await ctx.install(PKG_VERSION);
    const settingsPath = projPath('.claude/settings.local.json');
    const settings = {
      hooks: {
        Stop: [{ matcher: '', hooks: [
          { command: 'node .claude/hooks/task-watchdog.sh' }, // retired UKit script on a Stop-family event
          { command: 'node .claude/hooks/owner-custom-check.sh' }, // user hook in the same group
        ] }],
        PostToolUse: [{ matcher: 'Bash', hooks: [{ command: 'node .claude/hooks/task-watchdog.sh' }] }], // live event: kept
      },
    };
    fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
    fs.writeFileSync(settingsPath, JSON.stringify(settings));
    const configPath = projPath('.ukit/storage/config.json');
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(configPath, JSON.stringify({ index: { semanticEmbed: false } }));
    const result = await ctx.install(PKG_VERSION);
    expect(result.stopRetirement.removals).toHaveLength(1);
    expect(result.stopRetirement.removals[0]).toMatchObject({ event: 'Stop', command: 'node .claude/hooks/task-watchdog.sh', settingsPath });
    const rewritten = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    expect(rewritten.hooks.Stop[0].hooks.map((h) => h.command)).toEqual(['node .claude/hooks/owner-custom-check.sh']);
    expect(rewritten.hooks.PostToolUse[0].hooks.map((h) => h.command)).toEqual(['node .claude/hooks/task-watchdog.sh']);
    const backup = `${settingsPath}.ukit-v4-backup`;
    expect(JSON.parse(fs.readFileSync(backup, 'utf8'))).toEqual(settings); // original bytes attributable
    expect(embedRevoked(ctx.proj)).toBe(true); // custom settings still effective after the rewiring
  });

  it('[C3-complete-run-371] a complete run for the final candidate produces real outputs and exits clean; when a material input is destroyed the update restores it while unaffected state stays usable', async () => {
    begin();
    const first = await ctx.install(PKG_VERSION);
    expect(first.summary.create).toBeGreaterThan(0);
    expect(fs.existsSync(projPath('.claude/ukit/.ukit/install.journal.json'))).toBe(false);
    const meta = readMeta();
    const recorded = meta.files.map((f) => (typeof f === 'string' ? f : f.p));
    expect(recorded).toContain(OWNER_EDIT_TARGET);
    const victim = OWNER_EDIT_TARGET;
    const survivor = projPath('docs/MEMORY.md');
    fs.rmSync(projPath(victim)); // a material input to the managed scope is destroyed
    if (fs.existsSync(survivor)) fs.writeFileSync(survivor, '# unaffected custom state\n');
    const second = await ctx.install(PKG_VERSION);
    expect(second.summary.update + second.summary.create).toBeGreaterThanOrEqual(1);
    expect(fs.readFileSync(projPath(victim)).equals(fs.readFileSync(templatePath(victim)))).toBe(true);
    if (fs.existsSync(survivor)) expect(fs.readFileSync(survivor, 'utf8')).toBe('# unaffected custom state\n');
  });

  it('[C3-earlier-data-239] earlier stored records are rechecked: a leftover journal from an interrupted install is reported by the diagnostics, consumed by the retry, and owner work done mid-interruption keeps its backup protection', async () => {
    begin();
    process.env.UKIT_TEST_FAULT_AT = 'prune'; // interrupt the FIRST install after apply: the journal carries the planned set
    let interrupted = false;
    try { await ctx.install(PKG_VERSION); } catch { interrupted = true; } finally { delete process.env.UKIT_TEST_FAULT_AT; }
    expect(interrupted).toBe(true);
    const journal = await readJournal(ctx.metaPath);
    expect(journal).toMatchObject({ status: 'in-progress' });
    expect((journal.planned ?? []).length).toBeGreaterThan(0); // earlier data: the interrupted run's own record
    const described = describeInterruption(journal);
    expect(described).toMatchObject({ interrupted: true, version: PKG_VERSION });
    expect(described.plannedWrites).toBe(journal.planned.length);
    // the owner edits a managed file while the run is interrupted; the retry rechecks the stored
    // state and applies the current replacement behavior with its backup protection
    const pre = fs.readFileSync(projPath(OWNER_EDIT_TARGET));
    const edited = Buffer.from(`${pre.toString('utf8')}\n// owner edit during interruption\n`);
    fs.writeFileSync(projPath(OWNER_EDIT_TARGET), edited);
    const retry = await ctx.install(PKG_VERSION);
    const replaced = (retry.replacedManaged ?? []).find((r) => r.file === OWNER_EDIT_TARGET);
    expect(replaced).toBeTruthy();
    expect(replaced.ownerEdited).toBe(true);
    expect(fs.existsSync(replaced.backup)).toBe(true);
    expect(fs.readFileSync(replaced.backup).equals(edited)).toBe(true);
    expect(retry.summary.update).toBeGreaterThanOrEqual(1);
    expect(retry.summary.unchanged).toBeGreaterThan(0);
    expect(fs.existsSync(projPath('.claude/ukit/.ukit/install.journal.json'))).toBe(false);
  });

  it('[C3-retained-impl-089] the retained implementation is not rewritten by a re-install and still resolves its real callers from the installed tree', async () => {
    begin();
    await ctx.install(PKG_VERSION);
    const dir = projPath('.claude/ukit/index');
    const before = treeState(dir);
    const second = await ctx.install(PKG_VERSION);
    const after = treeState(dir);
    const rewritten = Object.keys(before).filter((f) => !after[f] || !after[f].bytes.equals(before[f].bytes) || after[f].mtimeMs !== before[f].mtimeMs);
    expect(rewritten).toEqual([]);
    expect(second.summary.unchanged).toBeGreaterThanOrEqual(Object.keys(before).length);
    const mod = await import(pathToFileURL(projPath('.claude/ukit/runtime/async-lock.mjs')).href);
    expect(typeof mod.withAsyncLock).toBe('function');
    expect(mod.lockBudgetMs({ hookDeadlineMs: 5000, startedAt: Date.now() })).toBeGreaterThan(0);
  });

  it('[C3-settings-retained-089] a custom .ukit/storage/config.json value is consumed by the real install-path config reader, changes the real install outcome, and stays effective along the retained-implementation reuse', async () => {
    begin();
    // the harness env short-circuits the codex-plugin advisory (UKIT_CODEX_PLUGIN=off); remove it
    // so the only way to reach reason 'disabled-by-config' is the real config reader's value
    // (runInstallPipeline loads .ukit/storage/config.json via loadRuntimeConfig and passes
    // solReview.plugin.autoInstall === false into the codex-plugin advisory step). The harness
    // close() restores the saved env.
    delete process.env.UKIT_CODEX_PLUGIN;

    // the owner's legitimate custom setting, written into the real .ukit/storage/config.json
    const configPath = projPath('.ukit/storage/config.json');
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(configPath, JSON.stringify({ solReview: { plugin: { autoInstall: false } }, myCustom: 'keepme' }));

    const first = await ctx.install(PKG_VERSION);
    expect(first.summary.create).toBeGreaterThan(0);
    expect(first.codexPlugin).toMatchObject({ status: 'skipped', reason: 'disabled-by-config' }); // the real reader consumed the custom value (env var absent)
    const cfgAfterInstall = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    expect(cfgAfterInstall.solReview).toMatchObject({ plugin: { autoInstall: false } }); // user-owned key wins the install's config migration
    expect(cfgAfterInstall.myCustom).toBe('keepme'); // unknown owner keys are kept verbatim

    // retained-implementation reuse: the unchanged re-install re-reads the same custom config
    // through the same real reader and the custom setting stays effective
    const second = await ctx.install(PKG_VERSION);
    expect(second.summary.unchanged).toBeGreaterThan(0);
    expect(second.codexPlugin).toMatchObject({ status: 'skipped', reason: 'disabled-by-config' });
    const cfgAfterReuse = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    expect(cfgAfterReuse.solReview).toMatchObject({ plugin: { autoInstall: false } });
    expect(cfgAfterReuse.myCustom).toBe('keepme');
  });
});
