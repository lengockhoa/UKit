// One goal about a source symbol, driven through the project this tree installs (l4-source-drive.mjs). Cases: 27.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { row } from './l4-memory-drive.mjs';
import { sourceDrive } from './l4-source-drive.mjs';

let r; const grantOf = (t) => JSON.parse(t).evidence.find((e) => e.kind === 'release-grant');
beforeAll(() => { r = sourceDrive(); }, 300_000);
afterAll(() => r?.close());

describe('source and worktrees', () => {
  it('V5-18:002 V5-18:427 lookup, a refused stale result, a scoped edit and an incremental refresh hold in one installed project', () => {
    expect(r.where).toEqual([['src/price.js:2'], ['src/price.js:4']]); expect(r.crossed).toMatchObject({ exit: 1, receipt: null }); expect(r.crossed.out).toMatch(/Stale snapshot/); expect(r.bSame).toBe(true); expect(r.edit.exit).toBe(0); expect(r.editDiff).toBe('src/price.js'); expect(r.incremental).toMatch(/mode: incremental[\s\S]*parsed: 1\n/);
  });
  it('V5-18:393 V5-18:416 the edit stays inside its own project', () => {
    expect(r.escape.exit).toBe(1); expect(r.escape.out).toMatch(/Path escapes project root/); expect(r.bStill).toBe(true);
  });
  it('V5-18:089 V5-18:120 what the owner ignores stays out of the index through every refresh, also when it repeats a symbol, and the setting file is untouched', () => {
    expect(r.ignored[0]).toEqual(['src/price.js:2']); expect(r.ignored[1]).toEqual([]); expect(r.ignored[2]).not.toMatch(/private\/copy\.js/); expect(r.ignoredJs).toEqual([0, false, ['src/price.js:2'], []]); expect(r.cfgSame).toBe(true);
  });
  it('V5-18:438 dependents follow the source and a renamed or deleted file leaves no answer behind', () => {
    expect(r.deps0).toBe('src/cart.js'); expect(r.depsAdded).toBe('src/cart.js, src/refund.js'); expect(r.depsDropped).toBe('src/cart.js'); expect(r.renamed).toEqual(['src/payback.js:2']); expect(r.deleted).toEqual([]); expect(r.leftIn).toEqual([]);
  });
});

describe('who owns what', () => {
  it('V5-18:126 a line the owner had not committed, the owner of the file and its mode are the same after the edit', () => {
    expect(r.owned.exact).toBe(true); expect(r.owned.after).toEqual(r.owned.before);
  });
  it('V5-18:129 another session may add its finding under its own name, marked as a claim without a candidate, and no finding lets an old snapshot write', () => {
    expect(r.otherSays.exit).toBe(0); const e = r.otherEvidence.at(-1); expect(e).toMatchObject({ reqId: 'R-2', status: 'claimed' }); expect(e.producer.session).not.toBe(r.evidence[0].producer.session); expect(r.otherSame).toBe(true); expect(r.otherStale.exit).toBe(1); expect(r.otherStale.out).toMatch(/Stale snapshot/); expect(JSON.parse(r.otherClose.text).candidateUnbound).toEqual(['AC-2']);
  });
});

describe('a lookup module of an earlier release', () => {
  it('V5-18:167 the update retires the recorded copy, keeps the one the owner changed, and the lookup answers as before', () => {
    expect(r.again2).toBe(0); expect(r.retired).toEqual([false, true, true]); expect(r.whereAfter).toEqual(['src/price.js:2']);
  });
});

describe('evidence for the edit', () => {
  it('V5-18:431 the check fails before the edit and passes after it, and only the passing run counts', () => {
    expect(r.failed.exit).toBe(1); expect(r.failed.out).toMatch(/refused - .* exited 1; no evidence recorded/); expect(r.early.verdict).toBe('not-closable'); expect(r.afterFailed.verdict).toBe('not-closable'); expect(r.verified.exit).toBe(0); expect(r.done.verdict).toBe('closable');
  });
  it('V5-18:188 V5-18:450 a change elsewhere keeps the finding and nothing is run again', () => {
    expect(r.unrelated.verdict).toBe('closable'); expect(r.runsUnrelated).toBe(r.runs1); expect(r.runs1).toBe(2);
  });
  it('V5-18:449 a change to the edited file drops the finding until the check has run again', () => {
    expect(r.touched.verdict).toBe('not-closable'); expect(r.touched.text).toMatch(/stale evidence \(src\/price\.js\)/); expect(r.again.verdict).toBe('closable');
  });
  it('V5-18:432 the check ran three times for three reasons, and the edit was applied once', () => {
    expect(r.runs2).toBe(3); expect(r.edit.receipt.sha256.before).not.toBe(r.edit.receipt.sha256.after); expect(r.plan.mutations).toHaveLength(1); expect(r.plan.mutations[0].attempt).toBe(1);
  });
  it('V5-18:448 a finding names the candidate, the revision and the files it was made on', () => {
    const e = r.evidence[0]; expect(e.candidate.head).toMatch(/^[0-9a-f]{40}$/); expect(e.candidate.dirtySha).toBeTruthy(); expect(e.taskRevision).toBe(1); expect(Object.keys(e.hashes)).toEqual(['src/price.js']); expect(e.candidate.head).not.toBe(r.plan.candidate.id);
  });
  it('V5-18:375 V5-18:446 the task record keeps the command, who ran it, where and how it ended', () => {
    expect(r.evidence[0]).toMatchObject({ command: 'node check.mjs', status: 'passed', runBound: { exitCode: 0, via: 'run' }, env: { platform: process.platform, arch: process.arch }, producer: { session: expect.any(String) }, evidenceOwner: expect.any(String) });
  });
  it('V5-18:395 V5-18:418 the finding is linked to its requirement and what is still open stays named', () => {
    expect(r.evidence[0]).toMatchObject({ reqId: 'R-1', taskId: 'T-1' }); expect(JSON.parse(r.done.text).audit[0]).toMatchObject({ id: 'R-1', outcome: 'satisfied', results: [{ acId: 'AC-1' }] }); expect(JSON.parse(r.steered.text).unverified).toEqual([{ id: 'R-2', reason: 'unverified-ac' }]);
  });
});

describe('the requirement and the owner', () => {
  it('V5-18:159 V5-18:189 V5-18:220 the decision keeps the requirement and the scope it was made for', () => {
    expect(r.decisions).toEqual([expect.objectContaining({ id: 'D-1', taskId: 'T-1', reqId: 'R-1', taskRev: 1, scope: 'src/price.js' })]); expect(r.plan.decisions).toEqual(r.decisions); for (const n of ['159', '189', '220']) expect(row(`V5-18:${n}`).textSha).toBeTruthy();
  });
  it('V5-18:443 the first request and the later steering are both kept word for word', () => {
    expect(r.req.text).toBe(r.request.replace(/\.$/, '')); expect(r.req.status).toBe('active'); expect(r.other).toContain(r.request); expect(r.other).toContain(r.steer.replace(/\.$/, '')); expect(JSON.parse(r.steered.text).requirements).toEqual({ total: 2, satisfied: 1 });
  });
  it('V5-18:451 a STOP holds the goal, and the resumed goal is where it was', () => {
    expect(r.stopped.kind).toBe('stopped'); expect(r.stoppedClose.text).toMatch(/standing owner STOP/); expect(r.resumed).toMatchObject({ kind: 'milestone', milestone: 'M2' }); expect(r.plan.milestones.map((m) => m.status)).toEqual(['done', 'pending']);
  });
  it('V5-18:498 another session reads the decision, the candidate and the next step from the project', () => {
    expect(r.other).toMatch(/decision D-1: edit the check in place/); expect(r.other).toContain(r.plan.candidate.id.slice(0, 12)); expect(r.other).toMatch(/next \(milestone\): Start M2/);
  });
});

describe('operations and approvals', () => {
  it('V5-18:452 an operation without a receipt is looked up at its target and is not repeated', () => {
    expect(r.uncertain).toMatch(/has an intent but no receipt/); expect(r.uncertain).toMatch(/never replay blindly/); expect(r.settled).toMatch(/reconciled, no mismatch/); expect(r.plan.mutations[0]).toMatchObject({ status: 'success', ref: r.plan.candidate.id });
  });
  it('V5-18:453 active, failed, waiting, blocked, stopped and verified read differently', () => {
    expect(r.early.text).toMatch(/no verified AC evidence/); expect(r.failed.out).toMatch(/exited 1/); expect(r.touched.text).toMatch(/stale evidence/); expect(r.blockedOnly.kind).toBe('blocked'); expect(r.stopped.kind).toBe('stopped'); expect(r.done.verdict).toBe('closable');
  });
  it('V5-18:454 V5-18:470 while one part waits for the owner the independent part is next', () => {
    expect(r.blockedNext).toMatchObject({ kind: 'milestone', milestone: 'M1' }); expect(r.blockedOnly.kind).toBe('blocked');
  });
  it('V5-18:459 V5-18:497 a wait names its cause and the condition that ends it', () => {
    expect(r.blockedOnly.blockers).toEqual([expect.objectContaining({ id: 'B-docs', cause: 'the docs wording is not approved', prerequisite: 'owner wording', milestone: 'M2' })]);
  });
  it('V5-18:469 V5-18:471 a grant counts for the source it was given for and no longer once the source has changed', () => {
    expect(grantOf(r.grant)).toMatchObject({ ok: true, stale: false, ref: 'publish@1.0.0' }); expect(grantOf(r.grantMoved)).toMatchObject({ stale: true }); expect(grantOf(r.grantMoved).candidate).not.toBe(r.plan.candidate.id);
  });
});
