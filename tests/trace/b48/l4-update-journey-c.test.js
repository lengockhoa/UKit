// Third part of the real `ukit update` slice: interruption, failure and the installed native runtime. Cases: 11.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { CAP, EXP, METHOD, POINTS, REPO, S, drive } from './l4-update-drive.mjs';

let d;
beforeAll(() => { d = drive(); }, 180_000);
afterAll(() => d?.close());
const I = S.interrupted.points; const N = S.native; const V = CAP.packages.candidate.version;
const keeps = (p) => { expect(p.after.owner.files).toEqual(p.before.owner.files); expect(p.after.owner.settings).toEqual(p.before.owner.settings); expect(p.after.tasks.active.plan).toEqual(p.before.tasks.active.plan); };

describe('interruption and recovery', () => {
  it('V5-11:281 V5-11:294 killed while npm replaces the package, while files are applied and while old ones are pruned: the same command finishes the update once', () => {
    expect(Object.keys(I)).toEqual(EXP.interrupted.points); for (const p of POINTS) { expect(p.killed.exit).not.toBe(0); expect(p.rerun.exit).toBe(EXP.interrupted.rerunExit); expect(p.after).toMatchObject({ projectVersion: V, globalVersion: V, journal: 'absent', doctorExit: 0 }); expect(p.after.owner.editedManaged.backupsWithExactOwnerBytes).toBe(1); keeps(p); }
    expect(d.cut.run.exit).toBe(1); expect(d.cut.rerun.exit).toBe(0); expect(d.cut.rerun.out).toMatch(/Resuming safely/); expect(d.cut.after).toEqual({ ...d.cut.before, backups: 1 }); expect(d.cut.journalLeft).toBe(false);
  });
  it('V5-11:081 before the change the journal, the snapshot and the rollback already gave checkpoints and a clean way back; a failed update still returns the project and the package', () => {
    const f = S.failed; expect(f.update.exit).toBe(1); expect(f.update.out).toMatch(/PROJECT files restored from the snapshot and verified \(\d+ files\)/); expect(f.update.out).toMatch(/Global CLI rolled back to 5\.2\.83; project files restored\. Nothing is half-updated/); expect(f.after).toMatchObject({ changed: [], projectVersion: '5.2.83', globalVersion: '5.2.83' }); expect(f.after.owner).toEqual(f.before.owner);
    expect(f.retry.exit).toBe(0); expect(f.final).toMatchObject({ projectVersion: V, globalVersion: V, journal: 'absent', doctorExit: 0 });
  });
  it('V5-11:288 an interrupted update shows its state: the journal names the phase and operation, and the rerun says it resumes', () => {
    for (const [k, p] of Object.entries(I).filter(([k]) => k !== 'npm')) { expect(p.killed.journal).toMatchObject({ status: 'in-progress', phase: k, operation: { id: expect.any(String) } }); expect(p.rerun.out).toMatch(/Resuming safely — owner files are never re-deleted/); }
    expect(I.npm.killed.globalVersion).toBeNull(); expect(I.npm.killed.projectVersion).toBe('5.2.83'); expect(d.cut.run.out).toMatch(/interrupted at apply/); expect(d.cut.journal).toMatchObject({ status: 'in-progress', phase: 'apply' }); expect(d.cut.doctor.exit).toBe(1); expect(d.cut.doctor.out).toContain(`it stopped in phase "apply", ${d.cut.journal.operation.id}`); expect(d.cut.doctorAfter.out).not.toMatch(/it stopped in phase/);
  });
  it('V5-11:289 the recovery proof was run again on the corrected source: the captured candidate holds the correction the reproduction asked for', () => {
    expect(S.interrupted.parkedCopy).toMatchObject({ sameNameAsObserved: true, left: [], unrelatedKept: true, projectVersion: V }); expect(CAP.packages.candidate.commit.startsWith(METHOD.expectations.capturedCandidate)).toBe(true);
    if (spawnSync('git', ['cat-file', '-e', `${CAP.packages.candidate.commit}^{commit}`], { cwd: REPO }).status === 0) expect(spawnSync('git', ['show', `${CAP.packages.candidate.commit}:src/core/update.js`], { cwd: REPO, encoding: 'utf8' }).stdout).toContain('export function clearInterruptedNpmCopies');
  });
  it('V5-11:290 V5-11:292 recovery ran from installed packages and is judged by the versions, files and journal found on disk afterwards', () => {
    expect(S.interrupted.predecessor).toBe('5.2.83'); for (const p of POINTS) { expect(p.rerun).toMatchObject({ command: 'ukit update', mode: 'live-cli' }); expect(p.after.cli ?? `ukit ${V}`).toBe(`ukit ${V}`); expect(p.after.differsFromClean).toEqual(I.prune.after.differsFromClean); }
    expect(I.npm.reinstalled.removedByHand).toBeTruthy();
  });
  it('V5-11:293 the installed record links the finished update to the interrupted one', () => {
    for (const k of ['apply', 'prune']) { expect(I[k].after.operation.kind).toBe('update'); expect(I[k].after.operation.resumes.map((r) => r.id)).toContain(I[k].killed.journal.operation.id); }
    expect(d.cut.ledger.operation.resumes[0].id).toBe(d.cut.journal.operation.id);
  });
});

describe('installed runtime and native binary', () => {
  it('V5-11:331 V5-11:330 one native binary is active: the one the package carries for this platform, matching its recorded digest, and it answers', () => {
    expect(N.selected.manifest).toMatchObject({ platform: N.key, target: N.key, version: V, source: 'ukit-prebuilds' }); expect(N.selected.binary).toBe(N.selected.manifest.sha256); expect(N.selected.binary).toBe(N.packagedManifest.targets[N.key].sha256); expect(N.selected.binary).toBe(N.packaged[N.key]['ukit-native']);
    expect(N.selected.resolved).toMatchObject({ ok: true, source: 'installed', version: V }); expect(N.selected.status).toMatchObject({ op: 'handshake', backend: 'native' }); expect(N.selected.hash['a.js']).toBe(N.sourceHash);
    for (const [k, t] of Object.entries(N.packagedManifest.targets)) expect(Object.values(N.packaged[k])[0], k).toBe(t.sha256);
  });
  it('V5-11:332 the claim is this platform only; every other packaged target is compared by digest, not run', () => {
    expect(N.key).toBe(METHOD.limits.platform); expect(Object.keys(N.packagedManifest.targets)).toHaveLength(8); expect(METHOD.limits.open.join()).toMatch(/other platforms/);
  });
  it('V5-11:334 V5-11:338 an unusable binary is named by its reason and nothing of it runs, whether it is damaged in the project, in the package or switched off', () => {
    expect(N.corruptedInstalled).toMatchObject({ resolved: { ok: false, reason: 'checksum-mismatch' }, tamperedRan: false, status: null }); expect(N.corruptedInstalled.query.exit).toBe(0); expect(d.damaged.packaged).toBe(true); expect(d.damaged.doctor.exit).toBe(1); expect(d.damaged.doctor.out).toMatch(/✗ {2}Native binary matches its recorded digest \(checksum-mismatch: it is not used, the JavaScript fallback runs\)/); expect(d.damaged.install.exit).toBe(0); expect(d.damaged.doctorAfter.out).not.toMatch(/checksum-mismatch/); expect(d.damaged.same).toBe(true);
    expect(N.corruptedPackage.install.out).toMatch(/native backend: skipped \(checksum-mismatch/); expect(N.corruptedPackage.binary).toBe(N.selected.binary); expect(N.disabled.install.out).toMatch(/native backend: skipped \(disabled\); JavaScript fallback/); expect(N.disabled.resolved).toMatchObject({ ok: false, reason: 'disabled' });
  });
  it('V5-11:335 V5-11:337 after the damage the ordinary install puts the packaged binary back and it is checked again by running it', () => {
    for (const r of [N.repaired, N.packageRepaired]) { expect(r.install.exit).toBe(0); expect(r.binary).toBe(N.packagedManifest.targets[N.key].sha256); expect(r.status).toMatchObject({ op: 'handshake', backend: 'native' }); expect(r.hash['a.js']).toBe(N.sourceHash); } expect(N.repaired.sameAsBefore).toBe(true); expect(N.corruptedInstalled.binary).not.toBe(N.repaired.binary);
  });
  it('V5-11:336 binary, adapters and hooks were taken from the packed candidate installed with npm, not from the source tree', () => {
    expect(CAP.packages.candidate.files).toBeGreaterThan(400); expect(N.selected.resolved.bin).toMatch(/^<W>\/native\/app\/\.claude\/ukit\/native\/ukit-native/); expect(S.latest.after.assets.adapters).toEqual({ '.claude': expect.any(Number), '.codex': expect.any(Number), '.omp': expect.any(Number) }); expect(S.latest.before.resolves).toMatch(/prefix\/bin\/ukit$/);
  });
});
