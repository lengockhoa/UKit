// @test-size medium
// Wave 9 (N=5): the Sol advisor packet binds the effective master and the exact work together, advice never grants an
// effect or replaces release evidence, dispositions keep their requirement rationale, and every unavailable part has a
// clear status with an exact recovery condition. Fake codex on PATH (w62SolHarness); each case runs in its own temp repo.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { makeWorld, load, advice, item, RT } from './w62SolHarness.js';

const adv = await load('sol-advisor.mjs');
const rev = await load('sol-review.mjs');
const journal = await load('mission/journal.mjs');
const plan = await load('mission/plan.mjs');
const store = await load('mission/store.mjs');
const SID = 'sess-w95a';
const CLI = path.join(RT, 'sol-review.mjs');
let w; let tmp;
beforeEach(() => { w = makeWorld('w95a'); tmp = w.tmp; });
afterEach(() => { w.cleanup(); });

const say = (text) => journal.recordPrompt({ projectRoot: tmp, sessionKey: SID, sessionId: SID, text, origin: 'user' });
const ask = (over = {}) => adv.runAdvise({ projectRoot: tmp, sessionId: SID, stage: 'implementation', question: 'Is this right?', ownerStop: () => false, ...over });
const ledger = () => adv.readAdvisorLedger(tmp, SID, 'session');
const find = (id) => ledger().findings.find((f) => f.id === id);
const edit = (txt) => fs.writeFileSync(path.join(tmp, 'src/a.js'), txt);
const packet = (i) => w.calls()[i].input;
const cli = (args, env) => {
  const r = spawnSync(process.execPath, [CLI, ...args, '--root', tmp], { env, encoding: 'utf8', timeout: 30000 });
  let json = null; try { json = JSON.parse(r.stdout.trim().split('\n').pop()); } catch { /* not json */ }
  return { ...r, json };
};
const bare = () => { const e = { ...process.env }; for (const k of ['CLAUDE_CODE_SESSION_ID', 'CLAUDE_SESSION_ID', 'OMP_SESSION_ID', 'CODEX_SESSION_ID', 'UKIT_HARNESS']) delete e[k]; return e; };
const ageCalls = (ms) => {
  const f = adv.advisorStateFile(tmp, SID);
  const st = JSON.parse(fs.readFileSync(f, 'utf8'));
  for (const c of st.advisor.session.calls) c.at = new Date(Date.parse(c.at) - ms).toISOString();
  fs.writeFileSync(f, JSON.stringify(st));
};

describe('the reviewer sees the effective master and the exact work together', () => {
  // V5-07 #76
  it('after a requirement change and a source change the next packet carries the new prompt, the new diff and a new revision', async () => {
    await say('Export every row to CSV.');
    await ask({ question: 'first look' });
    const first = adv.readAdvisorLedger(tmp, SID, 'session').calls[0];
    await say('Also export the header row.');
    edit('export const a = 2; // header\n');
    await ask({ question: 'second look' });
    const p = packet(1);
    const second = ledger().calls[1];
    expect(p).toContain('Export every row to CSV.');
    expect(p).toContain('Also export the header row.');
    expect(p).toContain('+export const a = 2; // header');
    expect(p).toContain('prompt revisions: P-1, P-2');
    expect(p).toContain(`rev: ${second.rev}`);
    expect(second.rev).not.toBe(first.rev);
    expect(second.promptRevs).toEqual(['P-1', 'P-2']);
    expect(first.promptRevs).toEqual(['P-1']);
  });

  // V5-07 #224
  it('the packet is bound to the integrated source: committing the work changes the bound HEAD and the diff hash', async () => {
    await say('Export every row.');
    edit('export const a = 3;\n');
    await ask({ question: 'before integration' });
    const before = ledger().calls[0].rev;
    execFileSync('git', ['-C', tmp, 'add', '-A']);
    execFileSync('git', ['-C', tmp, '-c', 'user.email=t@example.invalid', '-c', 'user.name=t', 'commit', '-q', '-m', 'integrate']);
    const head = execFileSync('git', ['-C', tmp, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    await ask({ question: 'after integration' });
    const after = ledger().calls[1].rev;
    expect(after.startsWith(head.slice(0, 8))).toBe(true);
    expect(before.startsWith(head.slice(0, 8))).toBe(false);
    expect(packet(1)).toContain(`git HEAD: ${head}`);
  });

  // V5-07 #303
  it('a finding is traced to the requirement revision it was judged against and the source file the packet showed', async () => {
    await say('Export every row to CSV.');
    advice([item('Exporter drops the last row')]);
    const r = await ask({ question: 'rows kept?', files: ['src/a.js'] });
    expect(packet(0)).toMatch(/# FILES THE PRIMARY AGENT POINTED AT[\s\S]*src\/a\.js[\s\S]*export const a = 1;/);
    expect(find(r.items[0].id).binding).toMatchObject({ promptRevs: ['P-1'], rev: ledger().calls[0].rev });
  });
});

describe('advice never grants an effect or replaces accepted evidence', () => {
  // V5-07 #198
  // V5-07 #225
  it('an on-track advisor answer is not a release receipt: publish stays gated before and after a candidate change', async () => {
    const { missionId } = store.ensureMission({ projectRoot: tmp, sessionKey: 'm1' });
    const A = { projectRoot: tmp, missionId };
    await plan.setPlan({ ...A, objective: 'ship', milestones: [{ id: 'release', title: 'publish' }] });
    await plan.setCandidate({ ...A, id: 'cand-A', version: '1.0.0' });
    await plan.addEvidence({ ...A, kind: 'release-verify', ref: 'PASS' });
    await say('Ship it.');
    advice([], 'on-track');
    const r = await ask({ stage: 'completion', question: 'Ready to publish?' });
    expect(r).toMatchObject({ status: 'done', assessment: 'on-track' });
    expect(adv.renderAdvice(r)).toContain('not the independently required review/completion gate');
    const st = plan.readPlan(tmp, missionId);
    expect(plan.publishDecision(st, { version: '1.0.0' })).toEqual({ decision: 'not-eligible', missing: ['review'] });
    expect(plan.guardCommand('npm publish', { st })).toMatchObject({ allowed: false, missing: ['review'] });
    await plan.addEvidence({ ...A, kind: 'review', ref: 'reviewer APPROVED' });
    expect(plan.publishDecision(plan.readPlan(tmp, missionId), { version: '1.0.0' }).decision).toBe('eligible');
    await plan.setCandidate({ ...A, id: 'cand-B', version: '1.0.0' });
    expect(plan.publishDecision(plan.readPlan(tmp, missionId), { version: '1.0.0' }).missing).toEqual(['release-verify', 'review']);
  });

  // V5-07 #198
  it('a resolution recorded on an old requirement is not carried after the requirement changes', async () => {
    await say('Export every row.');
    advice([item('Exporter drops the last row')]);
    const id = (await ask({ question: 'q1' })).items[0].id;
    adv.markFindings(tmp, SID, 'session', [id], 'resolved', 'fixed in a.js');
    await say('Rows with only whitespace count too.');
    advice([item('Exporter drops the last row')]);
    const r = await ask({ question: 'q2' });
    expect(r.items[0]).toMatchObject({ id, reopenCause: 'requirement-changed' });
    expect(adv.advisorSummary(adv._readAdvisorStateForTest(tmp, SID)).openFindings).toEqual([expect.objectContaining({ id, reopenCause: 'requirement-changed' })]);
  });
});

describe('disposition rationale against the actual requirements', () => {
  // V5-07 #123
  // V5-07 #306
  it('a concern outside the master scope is dismissed with the requirement rationale, fed back as rejected and not re-raised', async () => {
    await say('Export every row to CSV. Do not change the importer.');
    advice([item('Importer should also validate encodings', 'advice'), item('Exporter drops the last row')]);
    const r = await ask({ question: 'review exporter' });
    const out = r.items.find((i) => /Importer/.test(i.title)).id;
    const inScope = r.items.find((i) => /Exporter/.test(i.title)).id;
    const note = 'outside master scope: prompt P-1 says do not change the importer';
    const rec = await ask({ question: '', dismiss: [out], note });
    expect(rec).toMatchObject({ status: 'recorded' });
    expect(find(out)).toMatchObject({ status: 'dismissed', note });
    expect(find(out).history.map((h) => h.event)).toEqual(['raised', 'dismissed']);
    expect(find(inScope).status).toBe('open');
    advice([item('Importer should also validate encodings', 'advice')]);
    const again = await ask({ question: 'anything else?' });
    expect(again.items).toEqual([]);
    expect(again.dropped).toEqual([{ id: out, reason: 'already-raised' }]);
    expect(packet(1)).toContain(`${out} [advice] Importer should also validate encodings — REJECTED by primary with evidence: ${note}`);
  });
});

describe('clear status and exact recovery when the advisor cannot run', () => {
  // V5-07 #209
  // V5-07 #148
  it('after three failures the refusal names retryAt, which is exactly ten minutes after the last failure, and nothing is spawned', async () => {
    await say('Goal.');
    process.env.FAKE_MODE = 'quota';
    for (const q of ['a', 'b', 'c']) await ask({ question: q });
    const last = ledger().calls[2].at;
    const r = await ask({ question: 'd' });
    expect(r).toMatchObject({ status: 'unavailable', unavailableReason: 'quota' });
    expect(Date.parse(r.retryAt) - Date.parse(last)).toBe(10 * 60 * 1000);
    expect(w.calls()).toHaveLength(3);
    expect(adv.renderAdvice(r)).toMatch(/This is NOT approval/);
    delete process.env.FAKE_MODE;
    ageCalls(10 * 60 * 1000 + 1000);
    expect((await ask({ question: 'e' })).status).toBe('done');
    expect(w.calls()).toHaveLength(4);
  });

  // V5-07 #95
  // V5-07 #217
  // V5-07 #156
  it('without a host session id the CLI states which parts cannot run: plan/final refused, advise limited to the shared bucket', () => {
    const env = bare();
    const p = cli(['final', '--session', SID], env);
    expect(p.status).toBe(2);
    expect(p.json).toMatchObject({ status: 'usage', reason: expect.stringMatching(/^session-unverified: .*run only inside its Claude Code session/) });
    const d = cli(['advise', '--question', 'q', '--dismiss', 'F-00000000', '--note', 'n', '--json'], env);
    expect(d.json).toMatchObject({ status: 'usage', reason: expect.stringMatching(/^session-unverified: --resolve\/--dismiss need the host session id/) });
    process.env.PATH = process.env.PATH.split(path.delimiter).filter((x) => x !== path.join(tmp, 'bin')).join(path.delimiter);
    const u = cli(['advise', '--question', 'q', '--json'], { ...env, PATH: '/nonexistent-ukit-bin', CODEX_SESSION_ID: 'cx-1', UKIT_HARNESS: 'codex' });
    expect(u.status).toBe(3);
    expect(u.json).toMatchObject({ status: 'unavailable', unavailableReason: 'no-cli' });
  });
});

describe('timing and closure evidence', () => {
  // V5-07 #222
  it('review and remediation time are measured from recorded timestamps and compared under the same requirement', () => {
    const t = (m) => new Date(Date.UTC(2026, 0, 1, 0, m)).toISOString();
    const advisor = { session: { calls: [{ id: 'c1', stage: 'implementation', status: 'done', at: t(0), ms: 60000 }, { id: 'c2', stage: 'implementation', status: 'done', at: t(10), ms: 30000 }],
      findings: [{ id: 'F-1', status: 'resolved', firstSeen: t(1), at: t(6) }, { id: 'F-2', status: 'open', firstSeen: t(2) }] } };
    const tasks = { t1: { jobs: [{ id: 'j1', phase: 'final', status: 'done', startedAt: t(20), endedAt: t(22) }] } };
    const r = rev.computeSolTiming({ tasks, advisor });
    expect(r.reviewMs).toBe(60000 + 30000 + 120000);
    expect(r.remediationMs).toBe(5 * 60000);
    expect(r.totalMs).toBe(r.reviewMs + r.remediationMs);
    expect(r.unknown).toEqual({ rounds: 0, remediation: 0, openFindings: 1 });
    expect(r.remediationMs).toBeGreaterThan(r.reviewMs);
  });

  // V5-07 #427
  it('closure needs trustworthy final review and verification on the current candidate; advisor done results never count', async () => {
    const { missionId } = store.ensureMission({ projectRoot: tmp, sessionKey: 'm1' });
    const A = { projectRoot: tmp, missionId };
    await plan.setPlan({ ...A, objective: 'ship', milestones: [{ id: 'release', title: 'publish' }] });
    await plan.setCandidate({ ...A, id: 'cand-A', version: '1.0.0' });
    await plan.addEvidence({ ...A, kind: 'review', ref: 'APPROVED' });
    await plan.addEvidence({ ...A, kind: 'release-verify', ref: 'verify', ok: false });
    await say('Ship.');
    expect((await ask({ stage: 'completion', question: 'done?' })).status).toBe('done');
    expect(plan.publishDecision(plan.readPlan(tmp, missionId), { version: '1.0.0' }).missing).toEqual(['release-verify']);
    await plan.addEvidence({ ...A, kind: 'release-verify', ref: 'yarn release:verify PASS' });
    expect(plan.publishDecision(plan.readPlan(tmp, missionId), { version: '1.0.0' }).decision).toBe('eligible');
  });
});
