// @test-size large
// V5-20 language intake to owner report of the INSTALLED package: this tree is packed, installed into an isolated
// prefix/HOME, and one English and one Vietnamese journey plus a damage drive of its hook commands and CLI serve every case.
// The English text is a fixture and Codex is a local recorder here ("replay"); the live sessions are a separate record.
// Plan: 17 cases, one heavy fixture in beforeAll, removed in afterAll.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPackedFiles, getSharedDir, PACKAGE_ROOT } from '../../helpers/packageArtifactFixture.mjs';
import { driveArm, driveRecovery, EXPECTED, LITERALS, MASTER, openLanguage, STEER } from '../../../scripts/e2e/v5-language-journey-installed.mjs';

const sha = (d) => crypto.createHash('sha256').update(d).digest('hex');
const OWNER = '.claude/ukit/runtime/mission/language.mjs';
const evidence = (n) => JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'docs/release/evidence', n), 'utf8'));
const base = evidence('v5-b48-l7-language-baseline-5.2.83.json'); const live = evidence('v5-b48-l7-language-live.json');
let work; let h; let en; let vi; let rec; let startedAt; let expectedAt;
beforeAll(async () => {
  work = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-l7-lang-'));
  const [meta] = await getPackedFiles({ dryRun: false, packDestination: work });
  h = openLanguage({ spec: path.join(work, meta.filename), work });
  expectedAt = fs.statSync(path.join(work, 'expected.json')).mtimeMs; startedAt = Date.now();
  en = await driveArm(h, 'en'); vi = await driveArm(h, 'vi'); rec = await driveRecovery(h);
}, 900_000);
afterAll(async () => { for (const d of [work, await getSharedDir()]) if (d) fs.rmSync(d, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }); });

/** What a journey decided, without session names, clocks or digests of generated files. */
const outcome = (a) => ({ lang: a.admission.lang, election: a.electionCount, second: a.second, stored: a.store.stored, calls: a.store.record?.calls ?? 0, coverage: a.store.record?.coverage ?? null, goal: a.roles.goal.source, denied: a.roles.denied, runs: a.work.runs, close: [a.closeOpen.verdict, a.closeFirst.verdict, a.steer.close.verdict, a.close.verdict], report: Object.fromEntries(Object.entries(a.report).map(([k, v]) => [k, v.codes])), stop: [a.stop.denied, a.stop.guard, a.stop.sameRecords], resumed: a.resume.election, product: a.after['src/manday.js'] });

describe('installed bilingual intake, work and owner report', () => {
  it('V5-20:048 V5-20:248 V5-20:041 V5-20:241 V5-20:253 V5-20:254 V5-20:256 V5-20:258 V5-20:371 V5-20:417 V5-20:429 V5-20:440 the installed prompt hook admits each owner master byte for byte with its own language', () => {
    expect(h.inst.root.startsWith(fs.realpathSync(PACKAGE_ROOT) + path.sep)).toBe(false);
    const shipped = sha(fs.readFileSync(path.join(PACKAGE_ROOT, 'template_project', OWNER)));
    for (const r of [h.inst.project, path.join(work, 'arms/en'), path.join(work, 'arms/vi')]) expect(sha(fs.readFileSync(path.join(r, OWNER)))).toBe(shipped);
    for (const a of [en, vi]) {
      expect(a.admission).toMatchObject({ lang: a.lang, verbatim: true, origin: 'user', session: 'owner', sha: sha(MASTER[a.lang]) });
      expect(a.requirements.map((r) => r.exact)).toEqual([true, true, true, true]);
    }
    expect(en.admission.restore).toContain('P-1 en direct'); expect(vi.admission.restore).toContain('P-1 vi required');
    // the package under test is this version, run from its own prefix
    expect(h.inst.version).toBe(JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8')).version); expect(h.inst.bin.startsWith(fs.realpathSync(PACKAGE_ROOT) + path.sep)).toBe(false);
  });

  it('V5-20:242 V5-20:437 V5-20:368 V5-20:378 V5-20:391 V5-20:414 V5-20:446 both masters carry the same literals and the expected outcome was written before the first step', () => {
    for (const l of LITERALS) for (const k of ['en', 'vi', 'english']) expect(MASTER[k], `${k} ${l}`).toContain(l);
    expect(Math.floor(expectedAt)).toBeLessThanOrEqual(startedAt); expect(JSON.parse(fs.readFileSync(path.join(work, 'expected.json'), 'utf8'))).toEqual(EXPECTED);
    for (const a of [en, vi]) {
      const x = EXPECTED[a.lang];
      expect(outcome(a), a.lang).toMatchObject({ lang: x.lang, election: x.election, stored: x.stored, calls: x.calls, goal: x.goal, runs: EXPECTED.both.runs });
      expect(a.recordsBeforeStop.length).toBe(x.afterSteer);
    }
    const b = EXPECTED.both; const r = EXPECTED.recovery;
    for (const a of [en, vi]) { expect([a.closeOpen.verdict, a.close.verdict, a.stop.sameRecords]).toEqual([b.openBefore, b.closed, b.stopKeeps]); expect([a.report.vi.exit, a.report.en.exit, a.report.alteredLiteral.exit, a.report.release.exit]).toEqual([b.reportVi, b.reportEn, b.alteredLiteral, b.unobservedRelease]); }
    expect([!rec.truncated.read, !rec.foreign, rec.truncated.election, rec.repaired.stored, rec.bound.after !== rec.bound.before]).toEqual([r.truncatedServed, r.foreignServed, r.elections, r.storedAfterRepair, r.languageMoves]);
    expect(vi.resume.sameRecord && vi.resume.election === 'stored' ? 0 : 1).toBe(r.resumeCallsAdded);
  });

  it('V5-20:276 V5-20:257 V5-20:068 V5-20:272 four workers on the English master cause no normalization at all', () => {
    expect(en.election.map((r) => [r.state, r.exit])).toEqual(Array(4).fill(['direct', 0]));
    expect([en.second, en.electionAfter, en.resume.election]).toEqual(['direct', 'direct', 'direct']);
    expect(en.recordsBeforeStop).toEqual([]);
    expect(en.store.stored).toBe(0); expect(en.store).toMatchObject({ exit: 1, record: null }); // a text offered by another role is refused
  });

  it('V5-20:281 V5-20:294 V5-20:084 V5-20:300 four workers on the Vietnamese master elect one producer and store one text', () => {
    expect(vi.electionCount).toEqual({ reserved: 1, pending: 3, direct: 0 });
    expect(vi.store).toMatchObject({ exit: 0, againExit: 1, stored: 1, record: { sha: sha(MASTER.vi), calls: 1, english: true, producer: 'w5' } });
    expect([vi.electionAfter, vi.resume.election]).toEqual(['stored', 'stored']);
    expect(vi.store.record.binding).toEqual({ promptId: 'P-1', ownerSession: 'owner', sourceSha256: sha(MASTER.vi), sameMission: true });
    expect(vi.reuseUnderOtherText.exit).toBe(1); // no such prompt: nothing is reserved for an unknown revision
  });

  it('V5-20:288 V5-20:099 V5-20:292 V5-20:295 a failed producer leaves the task waiting, not done; only the producer gives the election back', () => {
    expect(vi.pendingLine).toMatch(/P-1 vi pending/);
    expect([vi.foreignRelease, vi.release]).toEqual([1, 0]);
    expect(vi.afterFailure.stored).toBe(0); expect(vi.afterFailure.line).toMatch(/normalization calls 0; P-1 vi required/);
    expect(vi.second).toBe('reserved');
  });

  it('V5-20:313 V5-20:113 the installed mapping covers every source block and keeps force and literals', () => {
    expect(vi.store.record.coverage).toEqual({ sourceBlocks: 5, mapped: 5, unmapped: 0, missingLiterals: 0, forceLost: 0 });
    expect(vi.store.out).toContain('mapping 5/5 source block(s) mapped, 0 literal(s) missing');
  });

  it('V5-20:322 V5-20:140 V5-20:255 V5-20:321 V5-20:335 V5-20:340 worker packet, Goal and Sol packet each carry the English text with the exact original', () => {
    expect(vi.roles.worker).toMatchObject({ original: true, english: true, task: true });
    expect(vi.roles.goal).toMatchObject({ source: 'stored-normalization', english: true, vietnamese: false });
    expect(vi.roles.sol).toEqual({ exit: 0, sent: true, original: true, english: true, literals: [] });
    expect(en.roles).toMatchObject({ worker: { original: true, task: true }, goal: { source: 'original', english: true, vietnamese: false }, sol: { exit: 0, sent: true, original: true, literals: [] } });
    for (const a of [en, vi]) { expect(a.roles.denied).toBe(0); expect(a.roles.briefAdvice).toContain('write assignment briefs in English'); }
  });

  it('V5-20:224 V5-20:439 V5-20:098 V5-20:232 V5-20:238 both languages end in the same product, evidence and closure, with the forbidden files untouched', () => {
    const { lang: a, election: b, stored: c, calls: d, coverage: e, goal: f, second: g, resumed: i, ...same } = outcome(en); const v = outcome(vi);
    expect(v).toMatchObject(same);
    expect(same).toMatchObject({ runs: [1, 0], denied: 0, close: ['not-closable', 'closable', 'not-closable', 'closable'] });
    for (const x of [en, vi]) {
      expect(x.work.patch).toBe('patched'); expect(x.after['src/manday.js']).not.toBe(x.before['src/manday.js']);
      for (const file of ['src/payroll.js', 'src/invoice.js', 'package.json']) expect(x.after[file], file).toBe(x.before[file]);
      expect(x.evidence).toEqual([{ ref: 'npm test', exitCode: 0, reqId: x.requirements[0].id }]);
    }
  });

  it('V5-20:157 V5-20:355 V5-20:153 V5-20:160 V5-20:251 V5-20:291 V5-20:297 new owner steering reopens the task; a lossy English text is reported and the original wins', () => {
    for (const x of [en, vi]) { expect(x.steer).toMatchObject({ id: 'P-2', lang: x.lang, originalUntouched: true, originalShown: true, firstUntouched: true }); expect(x.steer.close.verdict).toBe('not-closable'); }
    expect(vi.steer.line).toMatch(/P-2 vi short/);
    expect(vi.steer.gaps).toEqual(['[UKit]   - source lines 1-1 (005): missing `src/invoice.js`; force lost: mandatory, condition']);
    expect(vi.steer).toMatchObject({ storeExit: 0, originalWins: true, stored: 2 }); expect(STEER.weak).not.toContain('src/invoice.js');
    expect(en.steer).toMatchObject({ storeExit: 1, stored: 0 }); // an English amendment needs none, so none is accepted
  });

  it('V5-20:298 V5-20:394 V5-20:252 compaction, a new session and an update read the same stored selection without a new call', () => {
    for (const line of [vi.resume.compact, vi.resume.other, vi.resume.afterUpdate]) expect(line).toMatch(new RegExp(`normalization calls 2; P-1 vi normalized \\(1 call, normalized/${sha(MASTER.vi)}`));
    expect(vi.resume).toMatchObject({ updateExit: 0, sameRecord: true, election: 'stored' });
    for (const line of [en.resume.compact, en.resume.other, en.resume.afterUpdate]) expect(line).toMatch(/normalization calls 0; P-1 en direct/);
  });

  it('V5-20:370 V5-20:174 V5-20:050 V5-20:229 V5-20:249 V5-20:393 a truncated or foreign record is never served and one new election repairs it', () => {
    expect(rec.truncated).toEqual({ read: true, election: ['pending', 'reserved'] });
    expect(rec.repaired).toEqual({ exit: 0, stored: 1 }); expect(rec.foreign).toBe(true);
    expect(rec.bound.after).toBe(rec.bound.before); expect(rec.bound.after).toContain('delivery vi (bound)'); // a later setting does not move an admitted task
  });

  it('V5-20:066 V5-20:416 the owner report is accepted only in Vietnamese, with exact literals and observed claims', () => {
    for (const x of [en, vi]) expect(x.report).toEqual({ vi: { exit: 0, codes: [] }, en: { exit: 1, codes: ['wrong-language', 'missing-section'] }, alteredLiteral: { exit: 1, codes: ['literal-altered'] }, release: { exit: 1, codes: ['unobserved-release-claim'] } });
  });

  it('V5-20:451 V5-20:443 the final review sees original, steering and diff; an owner STOP then blocks effects and keeps every record', () => {
    for (const x of [en, vi]) { expect(x.finalReview).toMatchObject({ exit: 0, diff: true, steering: true, original: true }); expect(x.stop).toMatchObject({ denied: 1, guard: 1, sameRecords: true }); expect(x.stop.line).toContain('operating en / delivery vi (bound)'); }
  });

  it('V5-20:333 V5-20:444 V5-20:141 V5-20:221 V5-20:379 V5-20:438 V5-20:028 V5-20:310 against 5.2.83: same outcome in both languages, and only the starting worker was left without its task', () => {
    expect([base.version, base.standIns.replay]).toEqual(['5.2.83', 'English text is a fixture; Codex is a local recorder']);
    expect(outcome(base.replay.en)).toEqual(outcome(en)); expect(outcome(base.replay.vi)).toEqual(outcome(vi));
    expect(base.recovery.truncated).toEqual(rec.truncated);
    // the measured gap: the published hook gave a starting worker neither its task, the owner's words nor the English view
    for (const a of [base.replay.en, base.replay.vi]) { expect(a.roles.worker).toMatchObject({ original: false, english: false, task: false }); expect(a.steer.originalShown).toBe(false); }
    for (const a of [en, vi]) { expect(a.roles.worker).toMatchObject({ original: true, english: true, task: true }); expect(a.steer.originalShown).toBe(true); }
    expect([base.replay.vi.steer.originalWins, vi.steer.originalWins]).toEqual([false, true]);
  });

  it('V5-20:330 V5-20:353 V5-20:376 V5-20:399 what the commands reported, what is on disk and what was asked agree', () => {
    // propagation: the worker's task is the one whose criterion got the evidence
    expect(vi.roles.worker.task && vi.evidence[0].reqId === vi.requirements[0].id).toBe(true);
    // steering and reuse: the reported number of calls equals the stored texts, before and after the reset
    const calls = (l) => Number(/normalization calls (\d+)/.exec(l)[1]);
    expect([calls(vi.steer.line), vi.steer.stored]).toEqual([1, 2]); expect([calls(vi.resume.other), calls(vi.resume.afterUpdate), vi.recordsBeforeStop.length]).toEqual([2, 2, 2]);
    expect([calls(en.resume.other), en.recordsBeforeStop.length]).toEqual([0, 0]);
    // failure: nothing was stored while the producer had failed; the repair left exactly one
    expect([calls(vi.afterFailure.line), vi.afterFailure.stored]).toEqual([0, 0]); expect([rec.first, rec.repaired.exit, rec.repaired.stored]).toEqual([0, 0, 1]); expect(calls(rec.bound.before)).toBe(1);
  });

  it('V5-20:129 V5-20:190 another role adds evidence; prompts, requirements and the stored text stay with their owner', () => {
    expect(rec.role).toEqual({ exit: 0, canonicalSame: true, evidence: [{ ref: 'npm test', exitCode: 0, reqId: vi.requirements[0].id }] });
  });

  it('V5-20:226 V5-20:434 V5-20:202 V5-20:289 V5-20:299 V5-20:312 V5-20:449 live sessions on both masters met the same requirements and reported in Vietnamese', () => {
    expect(live.languageSha256).toBe(sha(fs.readFileSync(path.join(PACKAGE_ROOT, 'template_project', OWNER)))); // a later change of the owner module makes this record stale
    // the sessions stay valid in later versions as long as that module is the same, but they can never be of a version newer than this one
    const order = (v) => v.split('.').reduce((n, x) => n * 1000 + Number(x), 0); expect(live.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(order(live.version)).toBeLessThanOrEqual(order(JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8')).version));
    for (const l of ['en', 'vi']) {
      const x = live.live[l];
      expect(x, l).toMatchObject({ origin: 'live', exit: 0, asked: 0, accept: 0, untouched: true, admission: { lang: l, verbatim: true, sha: sha(MASTER[l]) }, close: { verdict: 'closable' }, report: { exit: 0, codes: [] }, review: { exit: 0 } });
      expect(x.host).toMatch(/^claude-code \d/); expect([live.platform, live.binSha256.length, x.wallMs > 0]).toEqual([expect.stringMatching(/^\w+-\w+$/), 64, true]); expect(x.testRuns.length).toBeGreaterThan(0);
      expect(x.normalizeStores).toBeLessThanOrEqual(l === 'en' ? 0 : 1); expect(x.stored).toBe(x.normalizeStores);
      // the independent reviewer checked the code requirements; it says itself that it was not given a test run
      const review = JSON.parse(x.review.out); expect(review).toMatchObject({ status: 'done' }); expect(review.summary).toMatch(/requirements 001–003/i);
      for (const s of ['Đã làm', 'Đã kiểm chứng', 'Cần làm thêm']) expect(x.final).toMatch(new RegExp(`^(?:#{1,4}\\s*|\\*\\*)${s}`, 'm'));
    }
  });
});
