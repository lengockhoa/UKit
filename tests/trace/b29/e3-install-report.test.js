// @test-size medium
// b29 lane E3 CP row V5-09:411 — the real install pipeline distinguishes a LIVE observation from a CONTROLLED REPLAY
// when reporting what happened: a completed install leaves no journal (live state, install.json recorded), an
// interrupted run leaves its journal and the next run reports it as an interrupted resume with truthful limits
// (the recorded phase, the planned count, and "owner files are never re-deleted" — an owner file written between the
// runs survives byte-identical). One real pipeline per phase, disposable temp consumer, isolated HOME. Cases: 1.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openInstalledProject } from '../b27/_installedProject.js';
import { readJournal, describeInterruption } from '../../../src/core/installJournal.js';

const OWNER_DIR = '.claude/skills/my-own-skill';
const OWNER_FILE = 'SKILL.md';
const OWNER_BODY = '# owner skill\nkeep me\n';

let p;
afterEach(() => { if (p) { p.close(); p = null; } });

describe('b29 E3 CP: installed reporting distinguishes live observation from controlled replay', () => {
  it('[e3-09-411] a completed install reports live state with no journal; an interrupted run is reported as an interrupted resume with truthful limits and owner files are never re-deleted', async () => {
    p = openInstalledProject('ukit-b29-e3-inst-');
    // LIVE: a real completed install — the journal is removed on completion and install.json is recorded
    await p.install('5.2.72');
    const meta = path.join(p.proj, '.claude', 'ukit', '.ukit', 'install.json');
    expect(fs.existsSync(meta)).toBe(true);
    expect(await readJournal(meta)).toBeNull(); // no leftover journal: the completed run is observed, not replayed
    expect(describeInterruption(await readJournal(meta))).toBeNull();

    // an owner file that must survive every replay
    const ownerPath = path.join(p.proj, OWNER_DIR, OWNER_FILE);
    fs.mkdirSync(path.dirname(ownerPath), { recursive: true });
    fs.writeFileSync(ownerPath, OWNER_BODY);

    // CONTROLLED REPLAY input: the fault seam interrupts a real run right after its apply checkpoint
    process.env.UKIT_TEST_FAULT_AT = 'apply';
    let faulted = false;
    try { await p.install('5.2.73'); } catch (e) { faulted = /UKIT_TEST_FAULT: interrupted at apply/.test(String(e?.message)); }
    delete process.env.UKIT_TEST_FAULT_AT;
    expect(faulted).toBe(true);

    // the leftover journal is the replay source: reported as interrupted with the recorded phase and planned count
    const j = await readJournal(meta);
    expect(j).toMatchObject({ status: 'in-progress', phase: 'apply', version: '5.2.73' });
    expect(j.planned.length).toBeGreaterThan(0);
    const rep = describeInterruption(j);
    expect(rep).toMatchObject({ interrupted: true, phase: 'apply', version: '5.2.73', plannedWrites: j.planned.length });
    // truthful limits: only prune entries actually done are reported as pruned (none reached that phase here)
    expect(rep.prunedPaths).toEqual([]);

    // the next real run reports the interrupted resume and finishes it — the owner file survives byte-identical
    // (the shared helper silences console.warn internally, so this phase drives the pipeline entry directly to
    // capture the real report)
    const { runInstallPipeline } = await import('../../../src/core/runInstallPipeline.js');
    const { REPO } = await import('../b27/_indexFixture.js');
    const warns = [];
    const savedWarn = console.warn;
    console.warn = (l) => warns.push(String(l));
    let result;
    try {
      result = await runInstallPipeline({
        packageVersion: '5.2.73',
        pathConfig: {
          projectRoot: p.proj,
          templatesRoot: path.join(REPO, 'template_project'),
          manifestPath: path.join(REPO, 'manifests', 'platform.full.yaml'),
          userManifestPath: path.join(REPO, 'manifests', 'platform.user.yaml'),
          packageRoot: REPO,
          installMetaPath: meta,
          backupRoot: path.join(p.proj, '.claude', 'ukit', '.ukit', 'backups'),
        },
        dryRun: false,
        homeDir: path.join(p.base, 'home'),
      });
    } finally { console.warn = savedWarn; }
    expect(warns.join('\n')).toContain('previous install/update was interrupted (phase: apply)');
    expect(warns.join('\n')).toContain('owner files are never re-deleted');
    expect(result.interruptedRun).toMatchObject({ interrupted: true, phase: 'apply' });
    expect(fs.readFileSync(ownerPath, 'utf8')).toBe(OWNER_BODY);
    // the resumed run completed: live state again, journal gone
    expect(await readJournal(meta)).toBeNull();
    expect(describeInterruption(await readJournal(meta))).toBeNull();
    expect(fs.existsSync(meta)).toBe(true);
  });
});
