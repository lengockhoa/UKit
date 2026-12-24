// b48 lane 5: `ukit update` that is refused, fails half way, is retried, or meets a project that changed under it.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mkBase, readJson, write } from './l5-installed.js';
import { JOURNAL, LEDGER, LIVE_CHANGED, OLD, PKG, RETIRED, RETIRED_EDITED, RETIRED_HOOK, differing, ledger, owned, read, tree, updateLab, world } from './l5-update.js';

let base; let lab; let w; let app; let n = 0;
const pristine = {};
const NPM = process.platform === 'win32' ? 'npm.cmd' : 'npm';

beforeAll(async () => {
  base = mkBase('rec');
  lab = await updateLab(base);
  lab.reg.published[PKG] = [lab.old];
  w = await world(lab, 'main');
  pristine.dir = await w.project('seed', { 'notes/owner.txt': 'mine\n' });
  lab.reg.published[PKG] = [lab.old, lab.next];
}, 280_000);
/** Puts the predecessor back as the global CLI when the case before this one has updated it. */
const predecessor = async () => {
  if (w.globalVersion() === OLD) return;
  const { run } = await import('./l5-update.js');
  const r = await run(NPM, ['install', '-g', `${PKG}@${OLD}`], { cwd: w.root, env: w.env });
  expect(r.code, r.out).toBe(0);
};
beforeEach(async () => {
  lab.reg.tamper = null; lab.reg.onTarball = null;
  await predecessor();
  lab.reg.log.length = 0;
  app = path.join(base, 'main', `case${n += 1}`, 'app');
  fs.cpSync(pristine.dir, app, { recursive: true, verbatimSymlinks: true });
}, 120_000);
afterAll(async () => { await lab?.reg.close(); fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }); });
const live = () => ({ ...tree(app), ...tree(app, '.codex'), ...tree(app, '.omp') });
const have = () => [RETIRED, RETIRED_EDITED, RETIRED_HOOK].map((f) => read(app, f) !== null);

describe('b48 l5 ukit update: failure, retry and changed inputs', () => {
  it('V5-13:318 failure injected after the first deletion restores project and CLI, and the retry retires every superseded file', async () => {
    const before = live();
    const failed = await w.ukit(app, ['update'], { UKIT_TEST_FAULT_AT: 'pruneDone' });
    expect(failed.code).toBe(1);
    expect(differing(before, live())).toEqual([]);
    expect([w.globalVersion(), ledger(app).version, have()]).toEqual([OLD, OLD, [true, true, true]]);
    const retry = await w.ukit(app, ['update']);
    expect(retry.code, retry.out).toBe(0);
    expect([w.globalVersion(), ledger(app).version, have()]).toEqual([lab.cand.version, lab.cand.version, [false, false, false]]);
  }, 180_000);

  it('V5-13:387 an install cut off after it replaced an owner-edited file: the next one names the file and its backup, and later installs keep that copy', async () => {
    fs.appendFileSync(path.join(app, LIVE_CHANGED), 'owner line kept\n'); const { run } = await import('./l5-update.js'); expect((await run(NPM, ['install', '-g', `${PKG}@${lab.cand.version}`], { cwd: w.root, env: w.env })).code).toBe(0);
    const cut = await w.ukit(app, ['install'], { UKIT_TEST_FAULT_AT: 'prune' }); expect([cut.code, cut.out.includes('you edited'), read(app, LIVE_CHANGED).includes('owner line kept')]).toEqual([1, false, false]);
    const other = readJson(path.join(app, JOURNAL)).planned.find((x) => x !== LIVE_CHANGED); expect(other).toBeTruthy(); write(path.join(app, '.claude/ukit/.ukit/backups'), `${other}.1000.edited.bak`, 'kept by a much older run\n');
    const next = await w.ukit(app, ['install']); expect(next.code, next.out).toBe(0); const named = next.out.split('\n').find((l) => l.includes('you edited')); expect(named).toContain(LIVE_CHANGED); expect(named).not.toContain(other); // an older backup is not this run's
    const dir = path.join(app, '.claude/ukit/.ukit/backups', path.dirname(LIVE_CHANGED)); for (let i = 0; i < 120; i += 1) fs.writeFileSync(path.join(dir, `ukit-own.${i}.bak`), 'x'); const last = await w.ukit(app, ['install']); expect(last.out).not.toContain('you edited');
    const left = fs.readdirSync(dir); expect(left.filter((n) => n.startsWith('ukit-own')).length).toBeLessThan(120); expect(left.filter((n) => n.endsWith('.edited.bak')).map((n) => fs.readFileSync(path.join(dir, n), 'utf8').endsWith('owner line kept\n'))).toEqual([true]);
  }, 180_000);

  it('V5-13:311 Capture actual error and recovery status when managed retirement cannot reach its passing outcome', async () => {
    const r = await w.ukit(app, ['update'], { UKIT_TEST_FAULT_AT: 'prune' });
    expect(r.code).toBe(1);
    expect(r.out).toContain('interrupted at prune');
    expect(r.out).toMatch(/the project refresh did not finish \(install-exited-1\)/);
    expect(r.out).toMatch(/PROJECT files restored from the snapshot and verified \(\d+ files\)/);
    expect(r.out).toContain(`Global CLI rolled back to ${OLD}`);
    expect(readJson(path.join(app, JOURNAL))).toMatchObject({ status: 'in-progress', phase: 'prune', globalRollback: { from: lab.cand.version, to: OLD, ok: true } });
  }, 120_000);

  it('V5-13:315 an update is not called complete until the refresh result is really there', async () => {
    const open = await w.ukit(app, ['update'], { UKIT_TEST_FAULT_AT: 'apply' });
    expect([open.out.includes(`Updated: ${OLD} -> ${lab.cand.version}`), /Update complete/.test(open.out), ledger(app).version]).toEqual([true, false, OLD]);
    const done = await w.ukit(app, ['update']);
    expect([/Update complete/.test(done.out), ledger(app).version, read(app, JOURNAL)]).toEqual([true, lab.cand.version, null]);
  }, 180_000);

  it('V5-13:103 the ordinary update resumes the journal an interrupted install left and never deletes an owner file recreated there', async () => {
    const shipped = Object.fromEntries([RETIRED, RETIRED_EDITED, RETIRED_HOOK].map((f) => [f, read(app, f)]));
    expect((await w.ukit(app, ['update', '--no-install'])).code).toBe(0);
    const dead = await w.ukit(app, ['install'], { UKIT_TEST_FAULT_AT: 'pruneDone' });
    expect(dead.code).toBe(1);
    const j = readJson(path.join(app, JOURNAL));
    const gone = j.pruned.filter((e) => e.done).map((e) => e.p);
    expect([j.status, gone.length, read(app, gone[0]), ledger(app).version]).toEqual(['in-progress', 1, null, OLD]);
    write(app, gone[0], shipped[gone[0]]); // the owner puts the very same bytes back on purpose
    const r = await w.ukit(app, ['update']);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain('a previous install/update was interrupted (phase: prune)');
    expect(read(app, gone[0])).toBe(shipped[gone[0]]);
    expect([RETIRED, RETIRED_EDITED, RETIRED_HOOK].filter((f) => f !== gone[0]).map((f) => read(app, f))).toEqual([null, null]);
    expect([read(app, JOURNAL), ledger(app).version]).toEqual([null, lab.cand.version]);
  }, 180_000);

  it('V5-13:111 input changed between decision and execution: a superseded file edited while npm downloads is kept', async () => {
    let edits = 0;
    lab.reg.onTarball = (name, version) => { if (name === PKG && version === lab.cand.version && !edits) { edits += 1; fs.appendFileSync(path.join(app, RETIRED), 'edited meanwhile\n'); } };
    w.env.npm_config_cache = path.join(base, 'cold-cache');
    const r = await w.ukit(app, ['update']);
    expect(r.code, r.out).toBe(0);
    expect(edits).toBe(1);
    expect(read(app, RETIRED).endsWith('edited meanwhile\n')).toBe(true);
    expect([read(app, RETIRED_EDITED), read(app, RETIRED_HOOK)]).toEqual([null, null]);
    expect(r.out).toMatch(/kept: owner-modified retired skill root-cause-tracing/);
  }, 120_000);

  it('V5-13:320 unaffected state remains usable when one input is broken: a corrupt ledger stops the update before anything changes', async () => {
    const before = live();
    fs.writeFileSync(path.join(app, LEDGER), '{broken');
    const r = await w.ukit(app, ['update']);
    expect(r.code).toBe(1);
    expect(r.out).toContain('Update NOT started — preflight failed, nothing was changed');
    expect(r.out).toContain('Install metadata is corrupt');
    expect([lab.reg.log, w.globalVersion(), differing(before, live()), read(app, LEDGER)]).toEqual([[], OLD, [], '{broken']);
    const q = spawnSync(process.execPath, [path.join(app, '.claude/ukit/index/query-index.mjs'), 'alphaOne'], { cwd: app, env: w.env, encoding: 'utf8', timeout: 60_000 });
    expect([q.status, /src\/a\.js/.test(q.stdout)]).toEqual([0, true]);
  }, 120_000);

  it('V5-13:265 V5-13:266 one valid old state and one rare supported configuration: a hashless ledger and a symlinked Skill folder', async () => {
    const outside = path.join(base, 'main', 'shared-skill');
    fs.mkdirSync(outside, { recursive: true });
    fs.copyFileSync(path.join(app, RETIRED), path.join(outside, 'SKILL.md'));
    const shared = read(outside, 'SKILL.md');
    fs.rmSync(path.dirname(path.join(app, RETIRED)), { recursive: true });
    fs.symlinkSync(outside, path.dirname(path.join(app, RETIRED)), 'junction');
    const l = ledger(app);
    const { schemaVersion: _s, tombstones: _t, ...v1 } = l;
    fs.writeFileSync(path.join(app, LEDGER), JSON.stringify({ ...v1, files: l.files.map((e) => (e.p === RETIRED ? e : e.p)) }));
    const r = await w.ukit(app, ['update']);
    expect(r.code, r.out).toBe(0);
    expect(read(outside, 'SKILL.md')).toBe(shared);
    expect(r.out).toMatch(/skipping obsolete path \.claude\/skills\/root-cause-tracing\/SKILL\.md — a parent directory is a symlink/);
    expect(read(app, RETIRED_HOOK)).not.toBeNull();
    expect(r.out).toMatch(/kept obsolete path \.claude\/hooks\/pre-edit-backup\.sh — no recorded content hash/);
    const now = ledger(app);
    expect([now.version, now.schemaVersion, typeof owned(app)[LIVE_CHANGED]]).toEqual([lab.cand.version, 2, 'string']);
  }, 120_000);
});
