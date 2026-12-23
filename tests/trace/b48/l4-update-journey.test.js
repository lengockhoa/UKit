// Real `ukit update` from the published 4.0.1 and 5.2.83 (committed capture) judged against expectations written before the
// run, next to one live drive of this tree's bin/ukit. This file: predecessors, ownership, memory. -b: tasks, scope, method.
// -c: interruption, failure, installed runtime. Cases: 26.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { CAP, EXP, METHOD, POINTS, REPO, S, UPDATES, drive, row, src } from './l4-update-drive.mjs';

let d;
beforeAll(() => { d = drive(); }, 180_000);
afterAll(() => d?.close());
const pk = CAP.packages;
const ownerSame = (a, b) => { expect(Object.keys(b.files).length).toBeGreaterThan(5); expect(b.files).toEqual(a.files); expect(b.settings).toEqual(a.settings); expect(b.claudeMdSection).toBe(true); };
const at = (o, k) => k.split('.').reduce((x, y) => x?.[y], o);

describe('real update: predecessors and entry points', () => {
  it('V5-11:021 V5-11:500 the predecessors are the published packages, the updater and chain are the shipped ones, and publishing is refused outside the release repository', () => {
    for (const p of pk.predecessors) { expect(p.integrity).toMatch(/^sha512-/); expect(p.integrity, p.version).toBe(p.registryIntegrity); }
    expect([S.v4.predecessor, S.latest.predecessor]).toEqual(['4.0.1', '5.2.83']);
    expect(pk.predecessors.map((p) => p.version)).toEqual(expect.arrayContaining(['4.0.1', '5.2.83']));
    const [file, fn] = METHOD.path.updater.split('#'); expect(src(file)).toMatch(new RegExp(`export (async )?function ${fn}\\b`)); expect(src(METHOD.path.command)).toContain(fn);
    for (const u of UPDATES) { expect(u.update.out).toMatch(/Running: npm install -g @ngockhoale\/ukit/); expect(u.update.out).toMatch(/Refreshing this project: ukit install/); expect(u.before.resolves).toMatch(/prefix\/bin\/ukit$/); }
    const dir = path.join(d.w.root, 'installed-copy'); fs.mkdirSync(dir); fs.copyFileSync(path.join(REPO, METHOD.path.authorizationBoundary), path.join(dir, 'publish-guard.mjs'));
    const r = spawnSync(process.execPath, [path.join(dir, 'publish-guard.mjs')], { encoding: 'utf8' }); expect(r.status).toBe(1); expect(r.stderr).toMatch(/REFUSED: the release publish gate is maintainer-only/);
    expect(JSON.parse(src('package.json')).scripts.prepublishOnly).toContain(path.basename(METHOD.path.authorizationBoundary));
  });
  it('V5-11:242 V5-11:205 a published v4 is installed in a clean consumer with its normal command and updated with `ukit update`', () => {
    expect(S.v4.before).toMatchObject({ globalVersion: '4.0.1', cli: 'ukit 4.0.1', projectVersion: '4.0.1' }); expect(S.v4.before.assets.summary.create).toBeGreaterThan(400);
    expect(S.v4.update).toMatchObject({ command: 'ukit update', mode: 'live-cli', exit: EXP.routes?.updateExit ?? 0 });
    expect(S.v4.after).toMatchObject({ globalVersion: pk.candidate.version, cli: `ukit ${pk.candidate.version}`, projectVersion: pk.candidate.version, journal: 'absent' });
    expect(S.latest.after).toMatchObject({ globalVersion: pk.candidate.version, projectVersion: pk.candidate.version, journal: 'absent' });
  });
  it('V5-11:247 V5-11:253 V5-11:287 each route records predecessor, channel, command, host, inputs, landed package, journal state and terminal result', () => {
    expect(CAP.channel).toMatch(/local static registry on 127\.0\.0\.1 .*not npmjs/); expect(pk.candidate).toMatchObject({ shippedTreeDirty: false }); expect(pk.candidate.commit).toMatch(/^[0-9a-f]{40}$/); expect(pk.candidate.integrity).toMatch(/^sha512-/);
    for (const u of UPDATES) {
      expect(u.host).toMatchObject({ os: expect.stringMatching(/^Darwin .* arm64$/), node: expect.stringMatching(/^v\d+/), npm: expect.stringMatching(/^\d+\./) });
      expect(u.taskSeed.length).toBeGreaterThan(5); expect(u.update).toMatchObject({ command: 'ukit update', exit: 0, ms: expect.any(Number) });
      expect(u.registryCalls.length).toBeGreaterThan(0); expect(u.after.assets.version).toBe(pk.candidate.version); expect(u.after.journal).toBe('absent');
    }
    for (const p of [S.interrupted.points.apply, S.interrupted.points.prune]) expect(p.killed.journal).toMatchObject({ status: 'in-progress', version: pk.candidate.version, operation: { id: expect.stringMatching(/^install-/) } });
  });
  it('V5-11:259 V5-17:388 every observation says whether it was a real process or a replayed host payload, and only the notice is a replay', () => {
    expect(CAP.modes['live-cli']).toMatch(/real processes/); expect(CAP.modes.replay).toMatch(/no model or host session/);
    for (const u of UPDATES) { expect(u.notice.mode).toBe('replay'); expect(u.second.update.mode).toBe('live-cli'); expect(u.after.memory.recall.mode).toBe('live-cli'); expect(u.after.assets.doctor.mode).toBe('live-cli'); }
    const modes = new Set(); JSON.stringify(CAP, (k, v) => { if (k === 'mode') modes.add(v); return v; }); expect([...modes].sort()).toEqual(['live-cli', 'replay']);
  });
  it('V5-11:047 the claim covers exactly the routes, platform and channel that were run, and names what is open', () => {
    for (const u of UPDATES) expect(METHOD.limits.route).toContain(u.predecessor);
    expect(METHOD.limits.platform).toBe(S.native.key); expect(METHOD.limits.registry).toMatch(/not npmjs/); expect(METHOD.limits.open.join(' ')).toMatch(/other platforms.*published final version/);
    expect(Object.keys(METHOD.limits)).not.toContain('all');
  });
  it('V5-11:254 V5-11:215 the run is bound to one committed source, one package integrity and the ledger text it answers', () => {
    expect(pk.candidate.commit.startsWith(METHOD.expectations.capturedCandidate)).toBe(true); expect(pk.candidate.version).toBe(S.latest.after.assets.provenance.managed.version);
    for (const a of METHOD.acceptance) { expect(row(a.item).textSha, a.item).toBe(a.textSha); expect(EXP, a.item).toHaveProperty(a.expectation); }
    expect(d.after.ledger.provenance.managed).toMatchObject({ source: 'package', name: '@ngockhoale/ukit', version: JSON.parse(src('package.json')).version });
  });
  it('V5-11:256 a half-implemented upgrade would show: every project file equals a fresh install of the candidate except the ones holding owner or project state', () => {
    for (const u of UPDATES) {
      expect(u.freshDiff).toEqual(['.claude/settings.json', '.ukit/storage/cache/compact-history.json', '.ukit/storage/cache/compact-pressure.json', '.ukit/storage/cache/prompt-cache.json', '.ukit/storage/config.json', 'CLAUDE.md']);
      expect(u.after.assets.ledgerFiles).toBe(u.freshLedger); expect(u.after.assets.missingOnDisk).toEqual([]);
    }
    expect(S.v4.before.assets.ledgerFiles).toBeLessThan(S.v4.after.assets.ledgerFiles); expect(S.v4.after.assets.summary).toMatchObject({ create: expect.any(Number), update: expect.any(Number) }); expect(S.v4.after.assets.summary.create).toBeGreaterThan(20);
  });
  it('V5-11:260 V5-11:457 V5-17:389 time is compared on the same project, owner state and cache for both versions, with the same acceptance on every sample', () => {
    const { runs, baseline, candidate } = S.timing; expect([baseline, candidate]).toEqual(['5.2.83', pk.candidate.version]); expect(S.timing.workload).toMatch(/same owner state/);
    for (const [k, v] of [['baseline', baseline], ['candidate', candidate]]) { expect(runs[k]).toHaveLength(EXP.timing.samplesPerSide); for (const r of runs[k]) expect(r).toMatchObject({ exit: 0, landed: v, files: 481, ms: expect.any(Number) }); }
    const ms = (k) => runs[k].map((r) => r.ms); expect(Math.min(...ms('candidate'))).toBeLessThan(Math.max(...ms('baseline'))); expect(Math.min(...ms('baseline'))).toBeLessThan(Math.max(...ms('candidate')));
    expect(METHOD.performance.claim).toBe('none');
  });
});

describe('real update: what belongs to the owner', () => {
  it('V5-11:261 V5-11:211 V5-11:059 settings, skills, project files and private notes of the owner are byte-identical after both updates', () => {
    for (const u of UPDATES) { ownerSame(u.before.owner, u.after.owner); expect(u.after.owner.settings).toEqual({ allow: ['Bash(acme-tool:*)'], env: 'owner-7788', customKey: { keep: 'me' } }); }
    expect(d.after.owner).toEqual({ ...d.before.owner, backups: 1 }); expect(d.after.owner).toMatchObject({ env: 'owner-7788', allow: true, section: true });
  });
  it('V5-11:265 the owner permission and the STOP keep exactly their scope: nothing wider is allowed after the update', () => {
    for (const u of UPDATES) { expect(u.after.owner.settings.allow).toEqual(u.before.owner.settings.allow); expect(u.after.tasks.stopped.plan.ownerStop).toBe(u.before.tasks.stopped.plan.ownerStop); expect(u.after.tasks.stopped.guard.exit).toBe(1); expect(u.after.tasks.active.plan.ownerStop).toBeNull(); }
    const s = JSON.parse(fs.readFileSync(path.join(d.p, '.claude/settings.json'), 'utf8')); expect(s.permissions.allow.filter((x) => /acme/.test(x))).toEqual(['Bash(acme-tool:*)']);
  });
  it('V5-11:266 every active managed file and hook is known to the ownership record; what is outside it is owned by the project or local-only', () => {
    const local = ['.claude/.gitattributes', '.claude/settings.local.json', '.claude/skills/acme-release-notes/SKILL.md', '.codex/settings.local.json'];
    for (const u of UPDATES) { const a = u.after.assets; expect(a.unledgered).toEqual(local); expect(a.missingOnDisk).toEqual([]); expect(a.hookScriptsUnledgered).toEqual([]); expect(a.hookScriptsMissing).toEqual([]); expect(a.hookCommands).toBeGreaterThan(15); }
  });
  it('V5-11:326 V5-11:065 one hook per event, the three host adapters owned by the record, and nothing retired left on disk', () => {
    for (const u of UPDATES) { const a = u.after.assets; expect(a.duplicateHooks).toEqual([]); expect(Object.keys(a.adapters)).toEqual(EXP.assets.adapters ?? ['.claude', '.codex', '.omp']); for (const n of Object.values(a.adapters)) expect(n).toBeGreaterThan(0); expect(u.after.retired.filter((x) => x.onDisk)).toEqual([]); }
    expect(S.v4.after.assets.hookCommands).not.toBe(S.v4.before.assets.hookCommands);
  });
  it('V5-11:268 a changed owner value, a second edit and a new STOP made after the first update are honoured by the next one', () => {
    for (const u of UPDATES) { const c = u.changedInput; expect(c.update.exit).toBe(0); expect(c.before.settings.env).toBe(EXP.changedInput.ownerValueKept); ownerSame(c.before, c.after); expect(c.before.files['docs/PROJECT.md']).not.toBe(u.after.owner.files['docs/PROJECT.md']); expect(c.after.editedManaged.backupsWithExactOwnerBytes).toBe(1); expect(c.tasks.active.plan.ownerStop).not.toBeNull(); expect(c.tasks.active.plan.nextStep).toBe('stopped'); }
  });
  it('V5-11:269 V5-11:273 without a readable ownership record nothing is reported as passing: status and doctor name it and the command that restores it', () => {
    const { manifestMissing: m, manifestUnreadable: u } = S.latest; for (const x of [m, u]) { expect(x.doctor.exit).toBe(1); expect(x.doctor.out).not.toMatch(/All checks passed/); }
    expect(m.status.out).toMatch(/Install record: missing - run `ukit install`/); expect(m.doctor.out).toMatch(/✗\s+Install record \.claude\/ukit\/\.ukit\/install\.json/); expect(u.status.out).toMatch(/Install record: unreadable - remove .*then run `ukit install`/);
    expect(d.cut.noRecord.doctor.exit).toBe(1); expect(d.cut.noRecord.doctor.out).toMatch(/✗\s+Install record/); expect(d.cut.noRecord.doctor.out).not.toMatch(/All checks passed/); expect(d.cut.noRecord.status.out).toMatch(/Install record: missing - run `ukit install`/);
    expect(d.cut.doctorAfter.out).not.toMatch(/✗\s+Install record/);
  });
  it('V5-11:275 V5-11:279 an edited managed file is replaced once, with exactly one backup holding the exact owner bytes, on both routes', () => {
    for (const u of UPDATES) { expect(u.before.owner.editedManaged).toMatchObject({ liveHasOwnerEdit: true, backupsWithExactOwnerBytes: 0 }); expect(u.after.owner.editedManaged).toMatchObject({ liveHasOwnerEdit: false, backupsWithExactOwnerBytes: 1 }); expect(u.update.out).toMatch(/Replaced managed file\(s\) you edited, previous content kept in backups: .*delivery\/SKILL\.md/); }
    expect(d.before.owner.backups).toBe(0); expect(d.after.owner.backups).toBe(1); expect(d.second.out).toMatch(/Replaced managed file\(s\) you edited/);
  });
  it('V5-11:280 repeating the same update creates, updates and backs up nothing', () => {
    for (const u of UPDATES) { expect(u.second.update.exit).toBe(0); expect(u.second).toMatchObject({ contentChanged: [], rewritten: 0, backups: 1 }); expect(u.second.summary).toMatchObject({ create: 0, update: 0 }); }
    expect(d.third.exit).toBe(0); expect(d.thirdChanged).toEqual([]); expect(d.backupsAfterThird).toBe(1);
  });
  it('V5-11:278 hooks, router, recall and doctor that depend on the updated files work before the update is accepted', () => {
    for (const u of UPDATES) { expect(u.after.assets.doctor.exit).toBe(0); expect(u.route.join('')).toMatch(/acme-release-notes\/SKILL\.md/); expect(u.after.memory.recall).toMatchObject({ exit: 0 }); expect(u.after.assets.hookScriptsMissing).toEqual([]); }
  });
  it('V5-11:208 stored settings, the v1 memory store and the generated adapter copies that depend on the old behaviour were checked on the old version first', () => {
    for (const u of UPDATES) { expect(u.before.owner.settings.env).toBe('owner-7788'); expect(Object.keys(u.before.memory.v1Stores)).toContain('acmeproj7q.json'); expect(u.before.assets.adapters).toMatchObject({ '.claude': expect.any(Number), '.codex': 6, '.omp': 12 }); expect(u.before.assets.doctor.exit).toBe(0); }
    expect(S.v4.update.out).toMatch(/settings\.json: migrated previous UKit default\(s\) model: .*previous file backed up/);
  });
  it('V5-11:076 candidate, requirement and environment changes are what invalidates the proof: each is recorded and compared', () => {
    expect(METHOD.expectations.capturedCandidate).toBe(pk.candidate.commit.slice(0, 8)); for (const a of METHOD.acceptance) expect(row(a.item).textSha).toBe(a.textSha);
    expect(S.latest.after.assets.provenance.host).toEqual({ platform: 'darwin', arch: 'arm64', node: S.latest.host.node }); expect(d.after.ledger.provenance.host).toEqual({ platform: process.platform, arch: process.arch, node: process.version });
  });
});

describe('real update: memory written by the predecessor', () => {
  const same = (u, m) => { expect(m.v1Stores).toEqual(u.before.memory.v1Stores); expect(m.v1Rules).toEqual(['Acme invoices always round half-even to two decimals']); expect(m.v2Records).toEqual(u.before.memory.v2Records); };
  it('V5-17:384 V5-17:387 V5-17:425 `ukit update` in an isolated consumer lands the candidate with the approved rule still recalled by the installed CLI', () => {
    for (const u of UPDATES) { expect(u.update).toMatchObject({ command: 'ukit update', mode: 'live-cli', exit: 0 }); expect(u.after).toMatchObject({ cli: `ukit ${pk.candidate.version}`, projectVersion: pk.candidate.version }); expect(u.after.memory.recall.out).toMatch(/project_rule=Acme invoices always round half-even/); expect(u.after.memory.recall.out).toBe(u.before.memory.recall.out); }
  });
  it('V5-17:181 V5-19:444 the v1 store, the v2 records and the migration mark of the predecessor are read as they are and stay byte-identical', () => {
    for (const u of UPDATES) { same(u, u.after.memory); for (const f of ['v2/migrated-from-v1.json', 'v2/records.json', 'projects/acmeproj7q.json']) expect(u.after.memory.storeFiles).toContain(f); }
  });
  it('V5-17:189 V5-17:393 type, trust, origin and status of each record survive: the draft nobody approved is still no rule', () => {
    for (const u of UPDATES) { const [rule, draft] = u.after.memory.v2Records; expect(rule).toMatchObject({ type: 'project_rule', trust: 'verified', status: 'active', createdBy: 'propose' }); expect(draft).toMatchObject({ type: 'derived_fact', trust: 'candidate' }); expect(u.after.memory.recall.out).not.toMatch(/project_rule=Acme drafts/); expect(u.changedInput.memory.out).toMatch(/project_rule=Acme invoices/); }
  });
  it('V5-17:190 V5-17:195 the update never writes a memory store: the memory commands own them', () => {
    for (const u of UPDATES) { expect(u.after.memory.v1Stores).toEqual(u.before.memory.v1Stores); expect(u.update.out).not.toMatch(/memory\/(projects|v2)/); }
    expect(METHOD.owners.memoryStores).toMatch(/memory runtime/); for (const f of ['src/core/update.js', 'src/core/runInstallPipeline.js', 'src/core/applyPlan.js']) expect(src(f), f).not.toMatch(/memory\/(projects|v2)\/|records\.json/);
  });
  it('V5-17:398 command, owner of the evidence and resulting status of the memory check are kept per route', () => {
    for (const u of UPDATES) { expect(u.memorySeed.approve).toMatchObject({ command: 'ukit memory approve <id>', exit: 0 }); expect(u.after.memory.recall).toMatchObject({ command: expect.stringMatching(/^ukit memory recall/), mode: 'live-cli', exit: 0, ms: expect.any(Number) }); }
    expect(METHOD.owners.memoryStores).toBeTruthy(); expect(at(CAP, 'packages.candidate.commit')).toBeTruthy();
  });
  it('V5-17:193 no cache, option or layer was added for old memory: recall on the migrated store costs what it cost before', () => {
    for (const u of UPDATES) { expect(u.after.memory.recall.ms).toBeLessThan(u.before.memory.recall.ms * 2); const added = u.after.memory.storeFiles.filter((f) => !u.before.memory.storeFiles.includes(f)); expect(added.every((f) => f === 'bm25-index.json'), added.join()).toBe(true); }
    expect(METHOD.performance.why).toMatch(/no cache, option or abstraction/);
  });
  it('V5-17:188 V5-17:200 the unchanged memory proof is reused as is, and the open part goes to the next caller with its prerequisite', () => {
    for (const f of METHOD.reused.unchanged) expect(fs.existsSync(path.join(REPO, f)), f).toBe(true); for (const f of METHOD.reused.tests) expect(fs.existsSync(path.join(REPO, f)), f).toBe(true);
    expect(METHOD.followUp.prerequisite).toMatch(/exact candidate/); expect(fs.existsSync(path.join(REPO, METHOD.followUp.nextCaller))).toBe(true); for (const p of POINTS) expect(p.after.projectVersion).toBe(pk.candidate.version);
  });
});
