// @test-size medium
// UVE-P2 §20 L438-L441: the REAL update path (runInstallPipeline = `ukit update`/`ukit install` refresh) migrates UKit/UVE
// persisted state in two places: the legacy `ukit/storage` -> `.ukit/storage` move (carries UVE evidence) and the ownership
// merge of `.ukit/storage/config.json`. Each of validated / crash-safe / idempotent / recoverable is proven on that path
// (temp project, in-process, fault seam UKIT_TEST_FAULT_AT). The rollback case drives the real `runUpdate` + real
// createUpdateSnapshot/restoreUpdateSnapshot. 5 cases; no network.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runInstallPipeline } from '../../../src/core/runInstallPipeline.js';
import { createUpdateSnapshot, restoreUpdateSnapshot } from '../../../src/core/updateSafety.js';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const dirs = [];
const mkProject = () => { const d = path.join(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'b23-mig-'))), 'proj'); fs.mkdirSync(d); dirs.push(path.dirname(d)); return d; };
const put = (p, rel, c) => { const a = path.join(p, rel); fs.mkdirSync(path.dirname(a), { recursive: true }); fs.writeFileSync(a, c); };
const read = (p, rel) => fs.readFileSync(path.join(p, rel), 'utf8');
const exists = (p, rel) => fs.existsSync(path.join(p, rel));
const cfg = (project) => ({
  projectRoot: project,
  templatesRoot: path.join(ROOT, 'template_project'),
  manifestPath: path.join(ROOT, 'manifests', 'platform.full.yaml'),
  installMetaPath: path.join(project, '.claude/ukit/.ukit/install.json'),
  backupRoot: path.join(project, '.claude/ukit/.ukit/backups'),
});
const update = (project) => runInstallPipeline({ packageVersion: '0.0.0-test', pathConfig: cfg(project), dryRun: false, homeDir: path.join(path.dirname(project), 'home') });
const JOURNAL = '.claude/ukit/.ukit/install.journal.json';
const OLD_CFG = `${JSON.stringify({ version: '4.0.0', autonomy: { level: 'free-run' }, orchestration: { allowUnsafeEval: true }, myCustomKey: { keep: 1 } })}\n`;
const EVIDENCE = '{"schema":1,"runId":"run-old","note":"legacy-evidence"}\n';
const backups = (p) => {
  const bk = path.join(p, '.claude/ukit/.ukit/backups');
  if (!fs.existsSync(bk)) return [];
  return fs.readdirSync(bk, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
    .map((e) => ({ name: e.name, text: fs.readFileSync(path.join(e.parentPath, e.name), 'utf8') }));
};

// An older UKit project: legacy runtime root `ukit/storage` holds the config and UVE evidence; install.json marks a reinstall.
function seedLegacy(p) {
  put(p, '.claude/ukit/.ukit/install.json', JSON.stringify({ tool: 'ukit', version: '4.0.0', files: [] }));
  put(p, 'ukit/storage/config.json', OLD_CFG);
  put(p, 'ukit/storage/uve/evidence/ev-old.json', EVIDENCE);
}

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); vi.spyOn(console, 'log').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); delete process.env.UKIT_TEST_FAULT_AT; for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

describe('UVE-P2 §20 update-path state migration', { timeout: 120_000 }, () => {
  it('migration validated: wrong-typed or colliding legacy state is skipped, an invalid merged config is left untouched, a corrupt one is backed up', async () => {
    // (a) legacy storage is a FILE (not the expected directory): never moved, never deleted.
    const a = mkProject();
    put(a, '.claude/ukit/.ukit/install.json', JSON.stringify({ tool: 'ukit', version: '4.0.0', files: [] }));
    put(a, 'ukit/storage', 'not a directory\n');
    await update(a);
    expect(read(a, 'ukit/storage')).toBe('not a directory\n');
    expect(exists(a, '.ukit/storage/uve')).toBe(false);

    // (b) both roots exist: the newer .ukit/storage state is never overwritten and the legacy copy is kept.
    const b = mkProject();
    put(b, '.claude/ukit/.ukit/install.json', JSON.stringify({ tool: 'ukit', version: '4.0.0', files: [] }));
    put(b, 'ukit/storage/uve/evidence/ev-old.json', EVIDENCE);
    put(b, '.ukit/storage/uve/evidence/ev-new.json', '{"newer":true}\n');
    await update(b);
    expect(read(b, '.ukit/storage/uve/evidence/ev-new.json')).toBe('{"newer":true}\n');
    expect(exists(b, '.ukit/storage/uve/evidence/ev-old.json')).toBe(false);
    expect(read(b, 'ukit/storage/uve/evidence/ev-old.json')).toBe(EVIDENCE);

    // (c) a config whose merge would be invalid is validated and left byte-identical (user value not guessed away).
    const c = mkProject();
    const BAD = `${JSON.stringify({ version: '4.0.0', autonomy: { level: 'not-a-level' }, myCustomKey: 7 })}\n`;
    put(c, '.claude/ukit/.ukit/install.json', JSON.stringify({ tool: 'ukit', version: '4.0.0', files: [] }));
    put(c, '.ukit/storage/config.json', BAD);
    await update(c);
    expect(read(c, '.ukit/storage/config.json')).toBe(BAD);
    expect(exists(c, '.claude/hooks/mission-capture.mjs')).toBe(true); // the rest of the update still applied

    // (d) a corrupt config is replaced by the template, but only after a byte-exact backup.
    const d = mkProject();
    const CORRUPT = '{ this is not json';
    put(d, '.claude/ukit/.ukit/install.json', JSON.stringify({ tool: 'ukit', version: '4.0.0', files: [] }));
    put(d, '.ukit/storage/config.json', CORRUPT);
    await update(d);
    expect(() => JSON.parse(read(d, '.ukit/storage/config.json'))).not.toThrow();
    expect(backups(d).some((x) => x.name.startsWith('config.json.') && x.text === CORRUPT)).toBe(true);
  });

  it('migration validated: user values are kept, the unsafe-eval opt-in is reset, missing keys are filled and the legacy evidence moves intact', async () => {
    const p = mkProject(); seedLegacy(p);
    await update(p);
    const after = JSON.parse(read(p, '.ukit/storage/config.json'));
    expect(after.autonomy.level).toBe('free-run');
    expect(after.myCustomKey).toEqual({ keep: 1 });
    expect(after.orchestration.allowUnsafeEval).toBe(false);
    expect(after.version).not.toBe('4.0.0');
    expect(Object.keys(after).length).toBeGreaterThan(4);
    expect(read(p, '.ukit/storage/uve/evidence/ev-old.json')).toBe(EVIDENCE);
    expect(exists(p, 'ukit/storage')).toBe(false);
  });

  it.each(['intent', 'apply', 'prune', 'complete'])('migration crash-safe: killed at checkpoint %s loses no state and the rerun reaches the uninterrupted result', async (checkpoint) => {
    const ref = mkProject(); seedLegacy(ref);
    await update(ref);
    const p = mkProject(); seedLegacy(p);
    process.env.UKIT_TEST_FAULT_AT = checkpoint;
    await expect(update(p)).rejects.toThrow(/UKIT_TEST_FAULT/);
    delete process.env.UKIT_TEST_FAULT_AT;
    // Nothing lost while interrupted: the evidence is at one of its two homes, byte-exact; the journal marks the interruption.
    expect([exists(p, 'ukit/storage/uve/evidence/ev-old.json') ? read(p, 'ukit/storage/uve/evidence/ev-old.json') : null,
      exists(p, '.ukit/storage/uve/evidence/ev-old.json') ? read(p, '.ukit/storage/uve/evidence/ev-old.json') : null].filter((x) => x === EVIDENCE)).toHaveLength(1);
    expect(exists(p, JOURNAL)).toBe(true);
    const userCfg = JSON.parse(read(p, exists(p, '.ukit/storage/config.json') ? '.ukit/storage/config.json' : 'ukit/storage/config.json'));
    expect(userCfg.autonomy.level).toBe('free-run');
    expect(userCfg.myCustomKey).toEqual({ keep: 1 });

    const resumed = await update(p);
    if (checkpoint === 'complete') expect(resumed.interruptedRun).toBeNull(); // journal already marked complete: nothing to resume
    else expect(resumed.interruptedRun).toMatchObject({ interrupted: true });
    expect(exists(p, JOURNAL)).toBe(false);
    expect(read(p, '.ukit/storage/config.json')).toBe(read(ref, '.ukit/storage/config.json'));
    expect(read(p, '.ukit/storage/uve/evidence/ev-old.json')).toBe(EVIDENCE);
  });

  it('migration idempotent: a repeated update leaves config and UVE evidence byte-identical, rewrites nothing and records stable managed hashes', async () => {
    const p = mkProject(); seedLegacy(p);
    await update(p);
    const state = () => ({ cfg: read(p, '.ukit/storage/config.json'), ev: read(p, '.ukit/storage/uve/evidence/ev-old.json') });
    const recs = () => JSON.stringify(JSON.parse(read(p, '.claude/ukit/.ukit/install.json')).files);
    const first = state();
    await update(p); // settles the one-time .omp/config.yml ownership merge that is not UVE/UKit state
    const settled = recs();
    const nBackups = backups(p).length;
    const third = await update(p);
    expect(state()).toEqual(first);
    expect(recs()).toBe(settled);
    expect(third.summary.update ?? 0).toBe(0);
    expect(third.writes.filter((w) => /storage\/config\.json$/.test(w.targetPath))).toHaveLength(0);
    expect(backups(p).length).toBe(nBackups);
    expect(exists(p, JOURNAL)).toBe(false);
  });

  it('migration recoverable: the pre-migration config is kept byte-exact in a backup and an interrupted migration is reported and resumed', async () => {
    const p = mkProject(); seedLegacy(p);
    process.env.UKIT_TEST_FAULT_AT = 'prune'; // config already merged when the run dies
    await expect(update(p)).rejects.toThrow(/UKIT_TEST_FAULT/);
    delete process.env.UKIT_TEST_FAULT_AT;
    const interrupted = JSON.parse(read(p, JOURNAL));
    expect(interrupted).toMatchObject({ status: 'in-progress', phase: 'prune' });
    const resumed = await update(p);
    expect(resumed.interruptedRun).toMatchObject({ interrupted: true, phase: 'prune' });
    // The merge overwrote config.json only after saving the original bytes.
    expect(backups(p).some((x) => x.name.startsWith('config.json.') && x.text === OLD_CFG)).toBe(true);
    expect(JSON.parse(read(p, '.ukit/storage/config.json')).orchestration.allowUnsafeEval).toBe(false);
  });

  it('migration recoverable: a failed update refresh is rolled back by the real update rollback, restoring the pre-migration config byte-exact', async () => {
    const p = mkProject();
    put(p, '.claude/ukit/.ukit/install.json', JSON.stringify({ tool: 'ukit', version: '4.0.0', files: [] }));
    put(p, '.ukit/storage/config.json', OLD_CFG);
    const logs = [];
    vi.spyOn(console, 'log').mockImplementation((m) => logs.push(String(m)));
    vi.resetModules();
    vi.doMock('../../../src/core/update.js', () => ({
      UKIT_PACKAGE_NAME: '@ngockhoale/ukit', updateUkit: () => {}, readInstalledGlobalVersion: () => '4.0.1',
      runInstallAfterUpdate: () => ({ ran: false, reason: 'install-exited-1' }), runAdvisorRefreshAfterUpdate: () => {},
    }));
    try {
      const { runUpdate } = await import('../../../src/cli/commands/update.js');
      let migratedConfig = null;
      const safety = {
        preflightUpdate: async () => ({ ok: true, problems: [] }),
        // The refresh that runs after the snapshot is the real migration; it dies half-way (config already merged).
        createUpdateSnapshot: async (a) => {
          const snap = await createUpdateSnapshot(a);
          process.env.UKIT_TEST_FAULT_AT = 'prune';
          await update(p).catch(() => {});
          delete process.env.UKIT_TEST_FAULT_AT;
          migratedConfig = read(p, '.ukit/storage/config.json');
          return snap;
        },
        restoreUpdateSnapshot,
        verifyInstalledPackage: () => ({ status: 'ok', problems: [], notes: [] }),
        isGlobalUkitLinked: () => true,
        refreshAdvisor: () => {},
      };
      await runUpdate({ packageVersion: '4.0.0', argv: [], cwd: p, safety });
      expect(migratedConfig).not.toBe(OLD_CFG); // the migration really changed the config before the failure
      expect(JSON.parse(migratedConfig).orchestration.allowUnsafeEval).toBe(false);
      expect(logs.join('\n')).toMatch(/PROJECT files restored from the snapshot and verified/);
      expect(read(p, '.ukit/storage/config.json')).toBe(OLD_CFG); // product rollback, byte-exact
    } finally {
      vi.doUnmock('../../../src/core/update.js');
      vi.resetModules();
      process.exitCode = undefined;
    }
  });
});
