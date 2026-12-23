// b48 lane 5, cases A33 and A34 (update half): `ukit update` while a job runs, one task is active and one is stopped, the owner has edits and
// a denied permission; the update is killed and retried. The first group really runs that here with a simulated older package; the second
// reads the recorded runs from the published predecessors (script and commands are in the record) and holds them to the same expectations.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REPO, mkBase, readJson } from './l5-installed.js';
import { OLD, updateLab } from './l5-update.js';
import { drive, shippedBy } from './l5-upgrade-inflight.mjs';

const E = readJson(path.join(REPO, 'docs/release/evidence/v5-b48-l5-upgrade-inflight.json'));
let base; let lab; let f; const runs = [];
beforeAll(async () => {
  base = mkBase('infl'); lab = await updateLab(base); lab.shipped = await shippedBy(lab); f = await drive(lab, OLD);
  runs.push(['here', f], ...E.runs.map((r) => [`${r.host} from ${r.from}`, r]));
}, 600_000);
afterAll(async () => { await lab?.reg.close(); if (base) fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }); });
const each = (fn) => { expect(runs.length).toBe(E.runs.length + 1); for (const [name, r] of runs) fn(r, name); };
const json = (r) => JSON.parse(r.out);

describe('b48 l5 A33: update with work in progress', () => {
  it('V5-13:387 V5-16:425 the update is killed inside the project refresh, says nothing false, and the retry finishes it', () => each((r, n) => {
    expect([r.sawRefresh, r.killed.sig, r.killed.phase, r.killed.claimedComplete], n).toEqual([true, 'SIGKILL', 'apply', false]); expect(r.atKill, n).toMatchObject({ version: r.from, journal: true, jobAlive: true });
    expect([r.retry.exit, r.retry.resumed, r.after.global, r.after.project, r.after.journal], n).toEqual([0, true, r.to, r.to, null]);
  }));

  it('V5-13:387 V5-16:425 the owner\'s files, dirty tree, index, settings and permissions are the same before, at the kill, after the retry and after a repeat', () => each((r, n) => {
    expect(r.before.owner, n).toMatchObject({ deny: true, allow: true, concurrency: 2, dirty: true, staged: 'src/m6.js', untracked: 'export const fresh = 1;\n', claudeMd: true, skill: expect.stringContaining('Mine.'), hook: '#!/bin/sh\nexit 0\n' });
    for (const s of [r.atKill.owner, r.after.owner, r.again.owner]) expect(s, n).toEqual(r.before.owner);
  }));

  it('V5-13:387 V5-16:425 an owner edit of a file the new version replaces is named and its copy is still there after two more installs', () => each((r, n) => {
    if (n === 'here' && r.liveEdit.inPlace) return; // a file that is the same in both versions keeps the edit in place
    expect(r.liveEdit.inPlace, n).toBe(false);
    expect(r.liveEdit.copies.some((c) => c.endsWith('/backups/.claude/skills/next-step/SKILL.md.<time>.edited.bak')), n).toBe(true);
    expect(r.retry.told.find((l) => l.includes('you edited')), n).toContain('.claude/skills/next-step/SKILL.md');
  }));

  it('V5-13:387 V5-16:425 only files with proof of ownership are retired: unedited ones go with their recorded hash, an edited one stays and is named', () => {
    each((r, n) => { expect(r.retirement.stale, n).toEqual([]); expect(r.retirement.proven, n).toBe(true); expect(r.retirement.kept, n).toEqual(r.edited ? [r.edited] : []); expect([...r.retirement.removed, ...r.retirement.kept].sort(), n).toEqual(r.retired); if (r.edited) expect(r.retirement.told, n).toBe(true); });
    for (const [n, r] of runs.filter(([, x]) => x.from === OLD || x.from === '4.0.0-rc.3')) expect(r.retirement.removed.length, n).toBeGreaterThan(1); // the case is really exercised
  });

  it('V5-13:387 V5-16:425 the repeated update and install change nothing', () => each((r, n) => { expect(r.again.exits, n).toEqual([0, 0]); expect([r.again.changed, r.again.duplicates], n).toEqual([[], 0]); }));

  it('V5-13:387 V5-16:425 the running job is the same process, started once; the new version sees it running, takes its result and closes the active task', () => each((r, n) => {
    expect([r.after.jobAlive, r.after.starts, r.job.starts, r.job.result], n).toEqual([true, [r.pid], 1, `ok ${r.pid}`]); expect([r.tasks.activeKept, r.tasks.session], n).toEqual([true, true]); expect(r.tasks.activeRestore, n).toContain('Add input checks to src/m3.js');
    if (r.oldKnowsPid) { expect(r.job.running.out, n).toContain(`job j1 running pid=${r.pid} liveness=${r.startKnown ? 'alive' : 'unknown'}`); expect(json(r.job.open).openJobs.map((j) => j.id), n).toEqual(['j1']); } else expect(r.job.running, n).toEqual({ exit: 0, out: '[UKit] mission plan: reconciled, no mismatch.\n' });
    expect(json(r.job.open).verdict, n).toBe('not-closable'); expect([r.job.ended.exit, r.job.verify.exit, r.job.closed.exit, json(r.job.closed).verdict], n).toEqual([0, 0, 0, 'closable']);
  }));

  it('V5-13:387 V5-16:425 the stopped task stays stopped in the new version, its running job is reported and not killed, and only the owner resumes it', () => each((r, n) => {
    const h = r.halted; expect([h.exit, h.version, h.kept, h.session, h.alive], n).toEqual([0, r.to, true, true, true]); expect(h.close, n).toMatchObject({ verdict: 'not-closable', status: 'stopped', ownerStop: { promptId: 'P-2' } });
    expect(h.guard, n).toMatchObject({ exit: 1, out: expect.stringContaining('owner STOP is in effect') }); expect(h.start.out, n).toContain('not attached'); expect(h.restore, n).toContain('owner STOP in P-2: wait for a new owner prompt');
    if (r.oldKnowsPid) { expect(h.restore, n).toContain(`${r.startKnown ? 'STILL ALIVE' : 'MAY STILL RUN'} after owner STOP: job j1`); expect(r.startKnown, n).toBe(!String(r.native.key).endsWith('-musl') || r.from === OLD); } // 5.2.83 kept no start time on Alpine
    expect(h.resumed, n).toMatchObject({ ownerStop: null, alive: true, starts: 1, result: true });
  }));
});

describe('b48 l5 A34: the native part of that update', () => {
  it('V5-16:425 without a Rust compiler the update brings the packaged binary, the installed index uses it and gives the JavaScript index', () => {
    each((r, n) => { expect(r.compilers, n).toEqual([]); expect(r.native.binary, n).toBe(r.native.packaged); expect(r.native.ops, n).toContain('strip'); expect(r.native.sameIndex, n).toBe(true); expect(r.cli.version, n).toBe(r.to); expect(r.cli.fetched, n).toEqual(expect.arrayContaining([r.from, r.to])); });
    expect(E.runs.filter((r) => r.native.replaced).length).toBeGreaterThan(0); // at least one predecessor carried a really different binary
  });

  it('V5-16:425 a damaged binary is never started; a broken packaged one is named with its reason and platform, and the next good install repairs it', () => each((r, n) => {
    expect(r.native.damaged, n).toMatchObject({ ops: [], sameIndex: true }); const b = r.native.brokenPackage; expect([b.exit, b.sameIndex, b.repaired[0], b.repaired[2]], n).toEqual([0, true, 0, true]); expect(b.says, n).toBe(`[UKit] native backend: skipped (checksum-mismatch, ${r.native.key}); JavaScript fallback in use.`);
  }));

  it('V5-16:425 the recorded matrix: one candidate, published predecessors, macOS and both Linux C libraries', () => {
    expect(new Set(E.runs.map((r) => r.candidateTarballSha256)).size).toBe(1); const seen = E.runs.map((r) => `${r.native.key} ${r.from}`); expect(seen).toEqual(expect.arrayContaining(E.predecessors.flatMap((v) => ['darwin-arm64', 'linux-arm64-gnu', 'linux-arm64-musl'].map((k) => `${k} ${v}`))));
    expect(E.notCovered.join(' ')).toMatch(/Windows/); expect(E.notCovered.join(' ')).toMatch(/registry/);
  });
});
