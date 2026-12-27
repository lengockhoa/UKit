// @test-size large
// V5-14 routine owner question of the INSTALLED package: this tree is packed, installed into an isolated prefix/HOME and
// driven through scan -> approve(hash) -> start -> validate -> complete. The baseline is the same drive of the published
// 5.2.82, recorded interleaved with a candidate (scripts/e2e/v5-scanfix-installed.mjs). The advisory service is a local
// stand-in and this script plays the agent, so that origin is "replay". The real Claude Code sessions are a separate, small
// record (origin "live", 2 per arm). Plan: 8 cases, one heavy fixture in beforeAll, removed in afterAll.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPackedFiles, getSharedDir, PACKAGE_ROOT } from '../../helpers/packageArtifactFixture.mjs';
import { CASES, driveScanFix, openScanFix } from '../../../scripts/e2e/v5-scanfix-installed.mjs';

const CLI = '.claude/ukit/security/security.mjs';
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const rec = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'docs/release/evidence/v5-b48-l7-scanfix-replay.json'), 'utf8'));
const live = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'docs/release/evidence/v5-b48-l7-scanfix-live.json'), 'utf8'));
const NAMES = Object.keys(CASES); const ACTED = NAMES.filter((n) => CASES[n].fixed);
let work; let h; let now; let base;
beforeAll(async () => {
  work = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l7-scanfix-')));
  const [meta] = await getPackedFiles({ dryRun: false, packDestination: work });
  h = await openScanFix({ candidate: path.join(work, meta.filename), work });
  const run = driveScanFix(h);
  now = Object.fromEntries(run.rows.candidate.map((r) => [r.case, r]));
  base = Object.fromEntries(NAMES.map((n) => [n, rec.replay.rows.baseline.filter((r) => r.case === n)]));
}, 900_000);
afterAll(async () => {
  await h?.close();
  for (const d of [work, await getSharedDir()]) if (d) fs.rmSync(d, { recursive: true, force: true });
});
// everything the owner can observe except who approved, how often they were asked, and time
const outcome = (r) => ({ scan: r.scanExit, before: r.before, after: r.after, tests: r.tests, batches: r.batches.map(({ class: c, state }) => [c, state]) });
const gates = (r) => [r.earlyStart, r.wrongHash, r.approve, r.start, r.validate, r.complete];

describe('installed scan request and the routine approval question', () => {
  it('V5-14:417 the run used the installed copy of this tree and the baseline is the published 5.2.82', () => {
    const { inst } = h.arms.candidate;
    expect(inst.root.startsWith(fs.realpathSync(PACKAGE_ROOT) + path.sep)).toBe(false);
    expect(sha(path.join(inst.project, CLI))).toBe(sha(path.join(PACKAGE_ROOT, 'template_project', CLI)));
    expect(inst.version).toBe(JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8')).version);
    expect(rec.arms.baseline.version).toBe('5.2.82');
    expect(rec.arms.baseline.cliSha256).not.toBe(sha(path.join(inst.project, CLI)));
  });

  it('V5-14:401 V5-14:418 the approval the request already gave is no longer asked, and the outcome is the same', () => {
    for (const n of NAMES) {
      expect(base[n].length, n).toBe(6);
      for (const b of base[n]) { expect(b.questions, n).toBe(CASES[n].ask[0]); expect(outcome(now[n]), n).toEqual(outcome(b)); }
      expect(now[n].questions, n).toBe(CASES[n].ask[1]);
    }
    // the change is one question less per acted request; nothing else in the case list moves
    expect(NAMES.map((n) => base[n][0].questions - now[n].questions)).toEqual([1, 1, 1, 0, 0]);
    // the genuine dependency of the claim stays: the class B (dependency) decision is still the owner's
    expect(now['with-dependency'].batches).toEqual([{ class: 'A', state: 'complete', by: 'owner-request' }, { class: 'B', state: 'proposed', by: null }]);
  });

  it('V5-14:204 the shorter path passes the same gates: no start before approval, no approval of another hash', () => {
    for (const n of ACTED) {
      expect(gates(now[n]), n).toEqual([4, 4, 0, 0, 0, 0]);
      for (const b of base[n]) expect(gates(b), n).toEqual(gates(now[n]));
      expect(now[n].toActionMs, n).toBeGreaterThan(0);
      // time is scan + approval + start of this run, read from its own operations
      const ms = (op, i) => now[n].ops.filter((o) => o.op === op)[i].ms;
      expect(now[n].toActionMs, n).toBeGreaterThanOrEqual(now[n].ops[0].ms + ms('batch approve', 1) + ms('batch start', 1));
    }
  });

  it('V5-14:419 the question count follows the input: dependency change, active incident and owner-protected code differ', () => {
    expect(Object.fromEntries(NAMES.map((n) => [n, [now[n].questions, now[n].onRequest, now[n].batches.length]]))).toEqual({
      'safe-batch': [0, true, 1], 'fix-request': [0, true, 1], 'with-dependency': [1, true, 2], incident: [0, false, 0], 'owner-protected': [0, false, 0],
    });
    for (const n of ['incident', 'owner-protected']) expect(now[n].after, n).toEqual(now[n].before);
  });

  it('V5-14:416 owner limits hold: business code and the project files outside the batch are untouched', () => {
    for (const n of NAMES) {
      const changed = Object.keys(now[n].before).filter((f) => now[n].before[f] !== now[n].after[f]);
      expect(changed, n).toEqual(CASES[n].fixed ? ['src/routes/user.js'] : []);
    }
  });

  it('V5-14:412 V5-14:216 the comparison is fair: same cases, interleaved, alternating first arm, same host, no speed claim', () => {
    const { baseline: b, candidate: c } = rec.replay.rows;
    expect([b.length, c.length]).toEqual([30, 30]);
    expect(b.map((r) => [r.round, r.case])).toEqual(c.map((r) => [r.round, r.case]));
    for (const [i, r] of b.entries()) expect(r.before, r.case).toEqual(c[i].before);
    const { baseline: tb, candidate: tc } = rec.replay.time;
    expect([tb.n, tc.n]).toEqual([18, 18]);
    // the median difference is inside the spread of either arm, so no time effect may be reported
    expect(Math.abs(tb.medianMs - tc.medianMs)).toBeLessThan(Math.min(tb.maxMs - tb.minMs, tc.maxMs - tc.minMs));
    expect(rec.timing).toMatch(/^no speed claim/);
  });

  it('V5-14:500 V5-14:021 the routine question is reproduced on 5.2.82 and the installed policy line that resolves it is printed', () => {
    expect(base['safe-batch'][0].next).toMatch(/^Next: .*\(1 batch\(es\) need one simple approval each/);
    expect(now['safe-batch'].next).toContain('0 batch(es) need an owner yes/no; the class A batch follows Scan-and-fix');
    expect([base['safe-batch'][0].batches[0].by, now['safe-batch'].batches[0].by]).toEqual(['owner', 'owner-request']);
    // the same question in the real host: 5.2.82 stops with the code unfixed until the owner answers
    for (const r of live.live.baseline) {
      expect(r.turns.map((t) => [t.owner, t.fixedAfter])).toEqual([['scan bảo mật project này cho tôi', false], ['Có, làm đi', true]]);
      expect(r.turns[0].reply).toMatch(/Có\/Không/);
    }
  });

  it('V5-14:411 V5-14:401 live sessions and replay are separate records, and only the owner replies are claimed from live', () => {
    expect([rec.replay.origin, rec.live, live.replay]).toEqual(['replay', undefined, undefined]);
    // live ran the same installed command file as the replay arms: the one of the commit that recorded both. Later scan
    // fixes (5.2.93) changed that file; this tree is driven by the replay in beforeAll and compared case by case above.
    for (const a of ['baseline', 'candidate']) expect(live.arms[a].cliSha256, a).toBe(rec.arms[a].cliSha256);
    const recorded = execFileSync('git', ['show', `d99f9943f:template_project/${CLI}`], { cwd: PACKAGE_ROOT, maxBuffer: 16 << 20 });
    expect(live.arms.candidate.cliSha256).toBe(crypto.createHash('sha256').update(recorded).digest('hex'));
    for (const [arm, replies] of [['baseline', 1], ['candidate', 0]]) {
      expect(live.live[arm].length, arm).toBe(2);
      for (const r of live.live[arm]) {
        expect(r, arm).toMatchObject({ origin: 'live', ownerReplies: replies, fixed: true, tests: 0, pricingUntouched: true });
        expect(r.host).toMatch(/^claude-code \d/); expect(r.turns.every((t) => t.models.length && t.modelTurns > 0)).toBe(true);
        expect(r.batches).toEqual([{ class: 'A', state: 'complete', by: replies ? 'owner' : 'owner-request' }]);
      }
    }
    expect(live.claim).toMatch(/^2 sessions per arm.*No speed or token claim/);
  });
});
