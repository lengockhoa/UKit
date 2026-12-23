// V5-08 on a packed and installed UKit: reads the committed journey record (scripts/e2e/v5-b48-recovery-journey.mjs), whose
// expectations were committed before the run. Light, no fixture; the behaviour itself is driven in l4-recovery-*, l5-recovery*
// and l4-acceptance-cases.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './l4-decision-drive.mjs';

const text = (f) => fs.readFileSync(path.join(REPO, f), 'utf8'); const ev = (n) => JSON.parse(text(`docs/release/evidence/v5-b48-l4-recovery-${n}.json`));
const R = ev('journey'); const X = ev('expectations'); const Z = R.scenarios; const D = Z.drives; const C = D.cand; const P = D.prev; const V = Z.live; const ARMS = ['prev', 'cand'];
const read = (p) => { const m = p.match(/^(.*?)\[(.+?)\]\.(.+)$/); const go = (o, q) => q.split('.').reduce((a, k) => a?.[k], o); if (!m) return [go(Z, p)]; const want = m[2].split(',').map((x) => x.split('=')); const all = go(Z, m[1]).filter((s) => want.every(([k, v]) => String(s[k]) === v)); expect(all.length, p).toBeGreaterThan(0); return all.map((s) => go(s, m[3])); };
const misses = () => Object.entries(X.candidate).flatMap(([p, v]) => { const w = typeof v === 'string' && v.startsWith('= ') ? read(v.slice(2))[0] : v; return read(p).filter((g) => g === undefined || JSON.stringify(g) !== JSON.stringify(w)).map((g) => `${p}: ${JSON.stringify(g)?.slice(0, 160)}`); });
const pick = (s, f, key) => s.filter((x) => Object.entries(f).every(([k, v]) => x[k] === v)).map((x) => x[key]); const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const apart = (a, b) => Math.max(...a) < Math.min(...b) || Math.max(...b) < Math.min(...a); const resume = (arm, mode, key) => pick(Z.resume.samples, { arm, mode }, key);
const T = Z.timing.samples; const STEPS = ['version', 'restore', 'sessionStart', 'prompt', 'renew', 'jobStatus', 'jobReconcile', 'guard', 'closeCheck', 'intent', 'receipt', 'planReconcile'];
const installed = (arm, version) => { const c = D.callers[arm]; expect(c).toMatchObject({ packageVersion: version, projectVersion: version, versionOut: `ukit ${version}`, bin: 'lib/node_modules/@ngockhoale/ukit/bin/ukit' }); const same = Object.values(c.sameAsPackage); expect(same.length).toBeGreaterThan(5); expect(same.every(Boolean)).toBe(true); return c; };
const live = (arm, mode) => V.interrupted.find((x) => x.arm === arm && x.mode === mode); const outcome = (s, re) => s.closure.rows?.find((r) => re.test(r.text ?? ''))?.outcome;

describe('V5-08 installed journey, controlled part', () => {
  it('V5-08:440 the commands and hooks that ran are those of the packed version, in both installations', () => {
    const c = installed('cand', '5.2.84'); installed('prev', '5.2.83'); for (const e of ['SessionStart', 'PreCompact', 'UserPromptSubmit', 'PreToolUse']) expect(c.hooks[e].join(), e).toContain('hook-chain-runner.mjs');
    for (const f of ['controller', 'plan', 'goal', 'closure', 'restore', 'hooks']) expect(c.sameAsPackage[`runtime/mission/${f}.mjs`], f).toBe(true); expect(Object.values(Z).filter((s) => s.harnessError)).toEqual([]);
  });
  it('V5-08:437 every expectation about the new version was written before the run, is unchanged, and was met', () => {
    expect(Date.parse(X.writtenAt)).toBeLessThan(Date.parse(R.startedAt)); expect(crypto.createHash('sha256').update(text(R.expectations.file)).digest('hex')).toBe(R.expectations.sha256); expect(Object.keys(X.candidate).length).toBeGreaterThan(50); expect(misses()).toEqual([]);
  });
  it('V5-08:034 V5-08:310 V5-08:333 V5-08:356 V5-08:379 the old version ran the same drives first, and what already worked is the same in the new one', () => {
    const same = (a, b, what) => expect(a, what).toEqual(b); const both = (f, what) => { const [a, b] = [f(P), f(C)]; expect(a, what).toBeDefined(); same(b, a, what); };
    both((d) => d.recovery.pushes, 'each tag once'); both((d) => d.recovery.jobAlive, 'job survives'); both((d) => d.stop.pushes, 'stop pushes'); both((d) => d.stop.bBefore.intent.exit, 'stop refuses'); both((d) => d.stop.neighbour.intent.exit, 'neighbour'); both((d) => d.stop.resumed.intent.exit, 'resumed'); both((d) => d.foreign.claimed.exit, 'foreign run'); both((d) => d.foreign.afterGhost.row.outcome, 'unknown job'); both((d) => d.foreign.afterTree.row.outcome, 'foreign checkout'); both((d) => d.foreign.changed.row.outcome, 'changed source'); both((d) => d.foreign.renewed.row.outcome, 'checked again'); both((d) => [d.identity.wrongProject.exit, d.identity.wrongTask.exit, d.identity.granted.exit], 'lease claims'); both((d) => d.operations.pushes, 'operations');
    for (const a of ARMS) { const l = Z.contend[a].lease; expect(l.length).toBeGreaterThanOrEqual(20); for (const x of [...l, ...Z.contend[a].intents]) expect([...x.exits].sort(), a).toEqual([0, 1]); expect(Z.contend[a].recorded).toBe(Z.contend[a].intents.length); }
  });
  it('V5-08:254 V5-08:389 the differences to the old version are the ones that were meant', () => {
    expect([P.recovery.jobs.out.includes('no goal jobs'), C.recovery.jobs.out.includes('started by session session-a')]).toEqual([true, true]); expect([P.closure.reused.verdict, C.closure.reused.verdict]).toEqual(['not-closable', 'closable']); expect([P.foreign.stillOpen.row.outcome, C.foreign.stillOpen.row.outcome]).toEqual(['satisfied', 'stale']); expect([P.resume.named.exit, C.resume.named.exit]).toEqual([0, 1]); expect(C.identity.status.out).toContain('claim task'); expect(P.identity.status.out).not.toContain('claim task');
  });
  it('V5-08:222 V5-08:435 V5-08:018 the short way back does no check and no push again; starting over repeats both, in either version', () => {
    for (const a of ARMS) { expect(resume(a, 'resume', 'checkRunsAgain').every((n) => n === 0)).toBe(true); expect(resume(a, 'resume', 'pushAttemptedAgain')).not.toContain(true); expect(resume(a, 'cold', 'checkRunsAgain').every((n) => n === 2)).toBe(true); expect(resume(a, 'cold', 'pushAttemptedAgain')).not.toContain(false); for (const m of ['resume', 'cold']) expect(resume(a, m, 'readyMs').every((x) => x > 0)).toBe(true); expect(resume(a, 'resume', 'doneMs')).toHaveLength(resume(a, 'cold', 'doneMs').length); expect(med(resume(a, 'resume', 'doneMs')), a).toBeLessThan(med(resume(a, 'cold', 'doneMs'))); }
    expect(resume('cand', 'resume', 'sameMission')).not.toContain(false); expect(resume('cand', 'resume', 'restoreNamesMission')).not.toContain(false); expect(resume('cand', 'cold', 'sameMission')).not.toContain(true);
  });
  it('V5-08:260 V5-08:412 times are taken in turn on the same work with the load next to them; neither version is called faster', () => {
    for (const k of STEPS) { const [a, b] = ARMS.map((x) => pick(T, { arm: x }, k)); expect(a.length).toBeGreaterThanOrEqual(5); expect(b).toHaveLength(a.length); expect([...a, ...b].every((x) => x > 0), k).toBe(true); } for (const s of [...T, ...Z.resume.samples, ...Z.update.samples]) expect(s.load).toBeGreaterThan(0);
    expect(new Set(T.filter((_, i) => i % 2 === 0).map((s) => s.arm)).size).toBe(2); expect(R.boundaries.load).toContain('no version is called faster'); const [u, p] = ['unfinished', 'plain'].map((kind) => pick(Z.update.samples, { kind }, 'ms')); expect(u).toHaveLength(p.length); expect(apart(u, p)).toBe(false);
  });
  it('V5-08:071 V5-08:132 V5-08:193 the recovery steps cost about one start of the command, so no cache, setting or layer was added for them', () => {
    for (const k of ['renew', 'jobStatus', 'jobReconcile', 'guard']) expect(med(pick(T, { arm: 'cand' }, k)), k).toBeLessThan(2 * med(pick(T, { arm: 'cand' }, 'version')));
  });
  it('V5-08:094 the intent record was compared with a marker file: the marker is quicker, but knows no target and cannot be tried again', () => {
    const r = Z.options.reservation; expect(r.rounds).toBeGreaterThanOrEqual(100); expect(r.marker.medianUs).toBeLessThan(r.journal.medianUs); expect(r.crash).toHaveLength(3); for (const c of r.crash) { expect(c.again).toEqual([false, false]); expect(c.journalKnows).toMatchObject({ target: 'origin', action: 'git push origin tag v9', attempt: 1 }); expect(c.markerKnows).toBe(''); } expect(r.retry).toEqual({ journal: [true, true], marker: false });
  });
  it('V5-08:155 file content was compared with size and time: the cheaper check reports untouched work as changed and misses a real edit', () => {
    const r = Z.options.revision; expect(r.cost.stat.medianUs).toBeLessThan(r.cost.content.medianUs); expect(r.cases.touchedOnly).toEqual({ content: 'satisfied', stat: 'changed' }); expect(r.cases.editedSameSizeSameTime).toEqual({ content: 'stale', stat: 'satisfied' }); expect(r.cases.restored).toEqual({ content: 'satisfied', stat: 'satisfied' });
  });
  it('V5-08:216 the update in place was compared with copying the state to a new project: the copy loses the setting of the owner', () => {
    const u = Z.update.samples.filter((s) => s.kind === 'unfinished'); expect(u.length).toBeGreaterThanOrEqual(3); for (const s of u) { expect([s.from, s.to, s.project]).toEqual(['5.2.83', '5.2.84', '5.2.84']); expect([s.inPlace.setting, s.copied.setting]).toEqual([7, null]); expect([s.inPlace.sameMission, s.copied.sameMission]).toEqual([true, true]); expect([s.copyMs, s.ms].every((x) => x > 0)).toBe(true); expect(s.pushes).toEqual(['v1.0.1']); }
  });
  it('V5-08:359 the change of source and of the request went through the installed package', () => {
    expect(C.recovery.driftClosure.stale.map((s) => s.id)).toEqual(['R-3', 'R-4']); expect(C.recovery.reproof.map((r) => r.mul)).toEqual(['stale', 'satisfied']); installed('cand', '5.2.84');
  });
  it('V5-08:413 V5-08:436 platform, kind of run, configuration and policy limits are stated', () => {
    const b = R.boundaries; expect(b.platform).toBe('darwin-arm64 only'); expect(b.hosts).toContain('omp is not part of this run'); expect(b.hosts).toContain('Codex uses the same commands without hooks'); expect(b.configuration).toContain('shipped defaults'); expect(b.configuration).toContain('solReview.maxRounds'); expect(b.policy).toContain('nothing is published'); expect(R.host.os).toContain('arm64');
  });
});
