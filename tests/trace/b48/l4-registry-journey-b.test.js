// @test-size heavy
// Packaged, released and usable stay three different states: authority of the real publication, and the claim stages.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { CAP, CHANGE, EXP, METHOD, NAME, REPO, REPORT, S, V, codes, row, src, stages, work, world } from './l4-registry-drive.mjs';
import { releaseSteps } from '../../../scripts/release/release-steps.mjs';

let k; let s; let w; const REC = 'docs/release/evidence/release-guard-records'; const json = (f) => JSON.parse(src(f)); const D = json(`${REC}/publish-5.2.83.json`);
const git = (...a) => spawnSync('git', a, { cwd: REPO, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); const has = (c) => git('cat-file', '-e', `${c}^{commit}`).status === 0;
beforeAll(async () => { k = await world(); s = stages(k); w = work(k); }, 180_000);
afterAll(() => k?.close());
const determine = (...a) => spawnSync(process.execPath, [path.join(REPO, 'scripts/release/delivery-scope-determination.mjs'), '--version', '5.2.84', '--candidate', CAP.candidate.commit, '--ledger', path.join(REPO, 'docs/release/v5-trace'), ...a], { encoding: 'utf8' });

/** The release fingerprint of a tagged tree, computed from git objects alone (same rule as candidate-state.mjs). */
function fingerprintOf(ref) {
  const mutable = new RegExp(/const mutable = \/(.*)\/;/.exec(src('scripts/release/candidate-state.mjs'))[1]);
  const files = git('ls-tree', '-r', '-z', ref).stdout.split('\0').filter(Boolean).map((l) => { const [a, f] = l.split('\t'); const [m, , o] = a.split(' '); return { m, o, f }; }).filter((e) => !mutable.test(e.f)).sort((a, b) => (a.f < b.f ? -1 : 1));
  const buf = spawnSync('git', ['cat-file', '--batch'], { cwd: REPO, input: `${files.map((e) => e.o).join('\n')}\n`, maxBuffer: 1024 ** 3 }).stdout; const h = crypto.createHash('sha256'); let i = 0;
  for (const e of files) { const nl = buf.indexOf(10, i); const len = Number(buf.subarray(i, nl).toString().split(' ')[2]); const c = buf.subarray(nl + 1, nl + 1 + len); i = nl + 2 + len; h.update(JSON.stringify(e.f)); h.update(`\0${parseInt(e.m, 8)}\0`); if (e.m === '120000') h.update('link\0'); h.update(c); h.update('\0'); }
  return h.digest('hex');
}

describe('who allowed the publication that is on the registry', () => {
  it('V5-11:377 the recorded decision names the bytes that the registry serves', () => {
    expect(D).toMatchObject({ package: '@ngockhoale/ukit', version: S.state.served.version, effect: 'npm publish', dryRun: false, source: { gitHead: S.state.provenance.commit, tags: ['v5.2.83'] } }); expect(S.state.provenance.differentFromTag).toEqual([]); expect(S.state.tarball.sri).toBe(S.state.served.integrity);
    if (has('v5.2.83')) expect(fingerprintOf('v5.2.83')).toBe(D.candidate);
  });
  it('V5-11:361 the published candidate had a passed verification and an independent approval of exactly those bytes', () => {
    const r = json(`${REC}/review-5.2.83.json`); const text = src(`${REC}/review-5.2.83.md`); expect(D.verified).toMatchObject({ result: 'passed', exitCode: 0, candidate: D.candidate }); expect(D.review).toMatchObject({ verdict: 'APPROVED', requiredFindings: [] }); expect(D.review.reviewer.model).not.toBe(D.review.reviewer.executorModel); expect(D.review.nativeReviewMessage.observedModel).toBe(D.review.reviewer.model);
    expect(r).toMatchObject({ candidate: D.candidate, version: '5.2.83', verdict: 'APPROVED' }); expect(crypto.createHash('sha256').update(text).digest('hex')).toBe(D.review.transcriptSha256); expect(text).toContain(D.candidate); expect(text).toMatch(/Final verdict: APPROVED/); expect(Date.parse(D.decidedAt)).toBeGreaterThan(Date.parse(D.verified.finishedAt)); expect(Date.parse(D.decidedAt)).toBeGreaterThan(Date.parse(D.review.reviewedAt)); expect(S.state.distTags.value.latest).toBe('5.2.83');
  });
  it('V5-11:142 the written policy, the package scripts and the guard ask for the same two gates', () => {
    const policy = src('PROJECT_IMPORTANT.md'); expect(policy).toMatch(/release verification \(`yarn release:verify`\) PASS and an independent review with final verdict APPROVED, both on the exact candidate/); const { scripts } = json('package.json'); expect(scripts['release:verify']).toMatch(/verify-release\.mjs$/); expect(scripts.prepublishOnly).toMatch(/publish-guard\.mjs$/); expect(D.verified.phases).toBe(15); expect(releaseSteps.length).toBeGreaterThanOrEqual(D.verified.phases); // 5.2.83 ran the 15 phases it had; later versions only add
   
    const r = spawnSync(process.execPath, [path.join(REPO, 'scripts/release/publish-guard-core.mjs')], { cwd: REPO, encoding: 'utf8', env: { ...process.env, UKIT_RELEASE_VERIFY_RESULT: '', UKIT_RELEASE_REVIEW_RECEIPT: '' } }); expect(r.status).toBe(2); expect(r.stdout + r.stderr).toMatch(/stays blocked until a PASSING verify-release run[\s\S]*exactly-APPROVED review/); expect(src('scripts/release/publish-guard-core.mjs')).toMatch(/publishes without any approval message/);
  });
  it('V5-11:162 the approval comes from the two gates under a standing owner grant, and the record of the publication carries both', () => {
    const policy = src('PROJECT_IMPORTANT.md'); expect(policy).toMatch(/no owner-approval step for publishing, and none may be added again/); expect(policy).toMatch(/run the whole ship chain in the same cycle/); expect(D.verified.resultSha256).toMatch(/^[a-f0-9]{64}$/); expect(D.review.receiptSha256).toMatch(/^[a-f0-9]{64}$/); expect(D.review.nativeReviewMessage.messageUuid).toBeTruthy(); expect(D).not.toHaveProperty('ownerApproval'); expect(D.guard).toBe('scripts/release/publish-guard-core.mjs');
  });
});

describe('claim stages', () => {
  it('V5-11:421 packed, sent, on the registry and usable by a consumer are four states with their own missing proof', () => {
    const want = [['packaged', EXP.claims.packagedOnly], ['receipt', EXP.claims.publishReceiptOnly], ['registry', EXP.claims.registryProofOnly]]; for (const [x, c] of want) expect(s[x].codes, x).toEqual([c]); expect(s.consumer.codes).toEqual([]); const L = S.claims.stages; expect([L.packagedOnly.codes, L.receiptOnly.codes, L.registryProof.codes, L.consumerProof.codes]).toEqual([...want.map((x) => [x[1]]), []]);
  });
  it('V5-11:410 V5-11:433 a plan, an intent, a typed receipt or a release record never counts as a usable npm package', () => {
    for (const x of ['packaged', 'intent', 'receipt', 'recorded', 'registry']) { expect(s[x].exit, x).toBe(1); expect(s[x].codes, x).toHaveLength(1); } expect(s.recordedUnserved.out).toMatch(/consulted registry does not serve it/); expect(S.claims.recordWithoutRegistry.out).toMatch(/consulted registry does not serve it/); expect(s.receipt.out).toMatch(/package proof only/);
  });
  it('V5-11:408 V5-11:431 a partial implementation is caught: every missing proof has a different answer', () => {
    const seen = ['packaged', 'receipt', 'registry', 'consumer'].map((x) => s[x].codes.join()); expect(new Set(seen).size).toBe(4); expect([s.absent, s.failing, s.served].map((x) => (/does NOT show/.test(x.out) ? 'absent' : /SHOWS/.test(x.out) ? 'served' : 'unknown'))).toEqual(['absent', 'unknown', 'served']);
  });
  it('V5-11:426 what may be said to the owner follows what a consumer gets from npm', () => {
    expect(S.candidate.fromRegistry).toMatchObject({ exit: 1, code: 'ETARGET' }); expect(S.candidate.installedFromRegistry).toBeNull(); expect(S.claims.stages.packagedOnly.reply.flagged).toBe(true); expect(S.fresh.install.exit).toBe(0); const flagged = (x) => /unobserved-release-claim/.test(s[x].reply.out); expect(REPORT).toMatch(/đã publish lên npm/); expect(['packaged', 'intent', 'receipt', 'recorded', 'registry'].map(flagged)).toEqual([true, true, true, true, false]);
  });
  it('V5-11:427 the work is not closable before release and consumer proof exist, and the open slice is refused as final', () => {
    for (const x of ['packaged', 'receipt', 'recorded', 'registry']) expect(s[x].out, x).toMatch(/not-closable/); expect(s.consumer.out).not.toMatch(/release-(?:receipt|registry|consumer)/); expect(s.consumer.out).toMatch(/R-1: no verified AC evidence/); const open = json('docs/release/v5-trace/V5-11.json').requirements.some((r) => r.status === 'partial'); const a = path.join(k.base, 'grant.json'); fs.writeFileSync(a, JSON.stringify({ authority: 'project-owner', recordedAt: '2026-12-22T00:00:00Z', statement: 'x', version: '5.2.84', candidate: CAP.candidate.commit, slices: ['V5-11'] })); if (open) expect(determine('--final', 'V5-11', '--authorization', a).status).not.toBe(0);
  });
  it('V5-11:424 an uncertain publish is answered by the registry: absent, present, or unknown when it cannot be reached', () => {
    expect(METHOD.coverage.A35.scenario).toBe('claims'); expect(s.absent.out).toMatch(/does NOT show the effect[\s\S]*run ukit mission plan receipt pub1 absent/); expect(s.served.out).toMatch(/SHOWS the effect[\s\S]*run ukit mission plan receipt pub1 success/); for (const x of [s.failing, s.offline]) { expect(x.out).toMatch(/run ukit mission plan receipt pub1 success\|absent/); expect(x.out).not.toMatch(/destination consulted|a retry may run/); }
    expect(S.claims.stages.intentOnly.reconcile.out).toContain(EXP.claims.intentForUnservedVersion.replace('destination ', '')); expect(S.claims.servedReconcile).toMatchObject({ mode: 'live-registry', out: expect.stringContaining('SHOWS the effect') }); expect(S.claims.offline.out).not.toMatch(/destination consulted/);
  });
  it('V5-11:432 one publication stays one operation: a served version is recorded, never sent again', () => {
    expect(s.served.out).toMatch(/ukit mission plan release 1\.4\.0 --verified-ref <post-publish evidence> after post-publish verification; never republish/); expect(s.decision.out).toMatch(/publish: published-unverified/); expect(s.plan.mutations).toHaveLength(1); expect(s.plan.mutations[0]).toMatchObject({ id: 'pub1', attempt: 1, status: 'success' }); expect(s.plan.releases.filter((r) => r.version === V)).toHaveLength(1); expect(s.served.requests).toHaveLength(1);
  });
  it('V5-11:411 V5-11:434 live registry observations and controlled ones are labelled apart', () => {
    for (const x of [S.state.distTags, S.fresh.install, S.update.update, S.candidate.fromRegistry, S.claims.servedReconcile]) expect(x.mode).toBe('live-registry'); for (const x of [S.update.dead, S.native.unsupported]) expect(x.mode).toBe('controlled'); expect(METHOD.coverage.A34.modes.join()).toMatch(/controlled \(host without a prebuild\)/); expect(METHOD.coverage.A35.modes.join()).toMatch(/live-registry/);
  });
  it('V5-11:435 checking and closing cost the same as before; only the repeated registry question became cheaper', () => {
    const { closeCheck: c, showPlan: p, reconcile: r } = S.cost; for (const x of [c, p]) expect(x.published.min <= x.candidate.max && x.candidate.min <= x.published.max).toBe(true); expect(r.candidate.max).toBeLessThan(r.published.min); expect(METHOD.cost.note).toMatch(/no difference beyond their spread/); expect(c.candidate.n).toBe(c.published.n);
  });
  it('V5-11:436 the limits of the delivery claim are written next to it', () => {
    expect(METHOD.limits).toMatchObject({ platform: CAP.host.platform }); expect(METHOD.limits.open).toContain('the published release of the final version'); expect(METHOD.boundaries.configuration).toContain(CAP.host.registry); expect(METHOD.boundaries.mode).toBeTruthy(); expect(METHOD.boundaries.policy).toBeTruthy(); expect(S.state.candidate.exit).toBe(1);
  });
  it('V5-11:437 every claim stage equals the expectation that was committed before the run', () => {
    const e = EXP.claims; expect(s.packaged.codes).toEqual([e.packagedOnly]); expect(s.receipt.codes).toEqual([e.publishReceiptOnly]); expect(s.registry.codes).toEqual([e.registryProofOnly]); expect(s.decision.out).toContain(e.decisionForServedVersion); expect(s.packaged.reply.out).toContain(e.reportClaimWithoutProof); expect(s.registry.reply.out).not.toContain(e.reportClaimWithoutProof);
    if (has(CAP.headCommit)) { const c = git('log', '--format=%H', '--diff-filter=A', '--', METHOD.expectations.file).stdout.trim(); expect(git('merge-base', '--is-ancestor', c, CAP.headCommit).status).toBe(0); }
  });
  it('V5-11:438 the answers of the predecessor are preserved for the same recorded state', () => {
    for (const x of ['reconcile', 'closeCheck']) { expect(S.cost[x].answers.candidate, x).toBe(S.cost[x].answers.published); expect(S.cost[x].candidate.exits, x).toEqual(S.cost[x].published.exits); }
  });
  it('V5-11:439 checking a release changes neither the project nor the registry', () => {
    for (const x of [s.absent, s.failing, s.served, s.servedAgain, s.recordedUnserved]) for (const r of x.requests) expect(r).toMatch(/^GET /); const st = spawnSync('git', ['status', '--short', 'a.js'], { cwd: s.p, encoding: 'utf8' }); expect(st.stdout).toBe(''); expect(s.plan.releases[0].version).toBe(V);
  });
  it('V5-11:440 the stages were run by the command installed from the candidate package', () => {
    expect(S.claims.setup.every((x) => x.exit === 0 && x.command.startsWith('ukit mission'))).toBe(true); expect(S.claims.setup[1].command).toContain(S.candidate.packed.commit); expect(S.candidate.version.out.trim()).toBe(`ukit ${S.candidate.packed.version}`); expect(S.candidate.fromTarball.command).toContain(`${S.candidate.packed.version}.tgz`);
  });
  it('V5-11:428 candidate, host, inputs and result are all in the capture', () => {
    expect(CAP.candidate).toMatchObject({ commit: expect.stringMatching(/^[a-f0-9]{40}$/), version: '5.2.84', sri: expect.stringMatching(/^sha512-/) }); expect(CAP.host).toMatchObject({ node: expect.stringMatching(/^v\d/), npm: expect.any(String) }); for (const x of Object.values(S.claims.stages)) expect(Number.isInteger(x.exit)).toBe(true); expect(Date.parse(CAP.finishedAt)).toBeGreaterThan(Date.parse(CAP.startedAt));
  });
  it('V5-11:418 each claim is bound to its requirement and its scenario, and what is open stays named', () => {
    for (const a of METHOD.acceptance) { expect(row(a.item).textSha, a.item).toBe(a.textSha); expect(a.expectation.split('.').reduce((o, x) => o?.[x], EXP), a.expectation).toBeTruthy(); } for (const c of Object.values(METHOD.coverage)) if (c.scenario) expect(S[c.scenario]).toBeTruthy(); else expect(c.note).toMatch(/no A12 case/); expect(METHOD.limits.open).toContain('A12');
    // this capture has no A12 case: the row is closed only through the acceptance map that was added after it
    const a12 = json('docs/release/evidence/v5-acceptance-map.json').cases.find((c) => c.id === 'A12'); if (row('V5-11:422').status === 'done') expect(a12.clauses.length).toBeGreaterThan(0);
  });
  it('V5-11:430 the commands that depend on the registry answer were run on the integrated result', () => {
    expect(s.served.exit).toBe(0); expect(s.decision.exit).toBe(0); expect(s.recordedUnserved.out).toMatch(/re-verify before any republish/); expect(s.recorded.reply.exit).toBe(1); for (const [f, cs] of Object.entries(METHOD.callers)) for (const c of cs) expect(fs.existsSync(path.join(REPO, c)), `${f} <- ${c}`).toBe(true); expect(S.cost.reconcile.candidate.exits).toEqual([0]);
  });
  it('V5-11:128 every change of package content keeps its requirement or its stated reason and its scope', () => {
    for (const c of CHANGE.changes) { expect(c.scope?.length, c.slice).toBeGreaterThan(20); expect(c.requirements.length > 0 || c.basis?.length > 40, c.slice).toBe(true); for (const id of c.requirements) expect(row(id), id).toBeTruthy(); }
    if (has(CHANGE.baseCommit) && has(CHANGE.headCommit)) expect(git('diff', '--name-only', CHANGE.baseCommit, CHANGE.headCommit, '--', 'src', 'bin', 'template_project', 'native', 'prebuilds').stdout.trim().split('\n').filter((f) => !CHANGE.changes.some((c) => c.files.includes(f)))).toEqual([]);
  });
});

describe('one journey through the normal commands', () => {
  it('V5-11:441 install, prompt, plan, uncertain publish, registry, receipts and close check work together', () => {
    expect(Object.keys(S)).toEqual(expect.arrayContaining(['state', 'fresh', 'native', 'update', 'candidate', 'claims'])); expect(s.packaged.codes).toEqual(['release-receipt-missing']); expect(s.absent.out).toMatch(/run ukit mission plan receipt pub1 absent/); expect(s.served.out).toMatch(/never republish/); expect(s.consumer.codes).toEqual([]); expect(fs.existsSync(path.join(s.p, '.claude/settings.json'))).toBe(true);
  });
  it('V5-11:443 the first request stays readable word for word beside the later owner steering', () => {
    expect(w.raw.out).toContain(w.request); expect(w.restore.out).toContain(w.steering.replace(/\.$/, '')); expect(w.restore.out).toMatch(/R-1 \(P-1\) \[active\][\s\S]*R-2 \(P-2\) \[active\]/);
  });
  it('V5-11:450 proof of an unaffected part is reused; a change of its own file asks for a new run', () => {
    expect(w.verified.status).toBe('verified'); expect(w.afterUnrelated).toEqual(w.verified); expect(codes(w.closeUnrelated.out)).toEqual(['release-receipt-missing']); expect(w.closeUnrelated.out).toMatch(/1\/2 requirement/); expect(w.closeUnrelated.out).not.toMatch(/stale/); expect(w.closeAfterChange.out).toMatch(/R-1: stale evidence \(a\.js\)/); expect(w.afterRerun.evidence).toHaveLength(2);
  });
  it('V5-11:470 preparation and verification go on while the approval of the release is still missing', () => {
    expect(w.delay.exit).toBe(0); expect(w.verify).toMatchObject({ exit: 0, out: expect.stringContaining('verified AC-1') }); expect(w.verified.evidence[0]).toMatchObject({ status: 'passed', runBound: { exitCode: 0 } }); expect(w.close.out).toMatch(/release-receipt-missing/); expect(w.plan.mutations[0]).toMatchObject({ status: 'unknown' }); expect(w.ended.exit).toBe(0); expect(NAME).toBeTruthy();
  });
});
