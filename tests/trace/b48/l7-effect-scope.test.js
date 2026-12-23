// @test-size medium
// V5-10:098, V5-10:189, V5-07:189 and V5-07:220: an effect record, a release record, a review finding and an advisor
// note name the requirement and owner prompt they were made for, and keep that name when their state changes later.
// Plan: 5 cases, one temp project per case; real prompt hook and CLI, a scripted `codex` stands in for the reviewer.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest';
import { installBase, project, removeTmp } from '../../mission/w81InstalledPathHarness.js';
import { readPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import * as sol from '../../../template_project/.claude/ukit/runtime/sol-review.mjs';
import * as adv from '../../../template_project/.claude/ukit/runtime/sol-advisor.mjs';
import { execFileSync } from 'node:child_process';

const S = 's1'; const FIRST = 'Add the export button to the report page and publish version 1.0.1 to npm.'; const LATER = 'Add a tooltip to the search field of the login page.';
const at = (promptId, r) => ({ promptId, requirements: expect.arrayContaining([r]), tasks: expect.arrayContaining([expect.stringMatching(/^T-\d+$/)]) });
let p; let saved;
const planNow = () => readPlan(p.root, path.basename(p.missionDir()));
const cli = (...a) => p.cli(...a, '--session', S);
// The owner's request, then the durable plan effects are recorded against.
const begin = () => { p.prompt(FIRST); fs.writeFileSync(path.join(p.root, '.ukit/plan.json'), JSON.stringify({ objective: FIRST, milestones: [{ id: 'm1', title: 'publish 1.0.1' }] })); expect(cli('plan', 'set', '.ukit/plan.json').code).toBe(0); };

beforeAll(installBase); afterAll(removeTmp);
beforeEach(() => { saved = { ...process.env }; p = project(); fs.writeFileSync(path.join(p.root, '.gitignore'), '.ukit\n.claude\nfake\nbin\n'); fs.writeFileSync(path.join(p.root, 'a.js'), 'export const a = 1;\n'); for (const a of [['init', '-q'], ['add', 'a.js', '.gitignore'], ['-c', 'user.email=a@b', '-c', 'user.name=t', 'commit', '-qm', 'i']]) execFileSync('git', a, { cwd: p.root, stdio: 'ignore' }); });
afterEach(() => { process.env = saved; });

describe('V5-10 effects carry their requirement', () => {
  it('V5-10:098 an effect started for one requirement keeps it when it is reconciled while another is being worked on', () => {
    begin(); expect(cli('plan', 'intent', 'pub-1', 'npm publish', 'demo@1.0.1').code).toBe(0);
    expect(planNow().mutations[0]).toMatchObject({ id: 'pub-1', status: 'unknown', scopeRef: at('P-1', 'R-1') });
    p.prompt(LATER); const recon = cli('plan', 'reconcile'); expect(recon.out).toContain('pub-1');
    expect(cli('close-check').out).toContain('not-closable'); // an effect with an unknown result never closes the work
    expect(cli('plan', 'receipt', 'pub-1', 'failure', 'E503').code).toBe(0);
    const m = planNow().mutations[0]; expect(m).toMatchObject({ status: 'failure', scopeRef: at('P-1', 'R-1') }); expect(m.scopeRef.requirements).not.toContain(m.receiptScopeRef.requirements.at(-1)); expect(m.receiptScopeRef.promptId).toBe('P-2');
    expect(cli('plan', 'intent', 'pub-1', 'npm publish', 'demo@1.0.1').code).toBe(0); expect(planNow().mutations[0]).toMatchObject({ attempt: 2, scopeRef: { promptId: 'P-2' } });
  });

  it('V5-10:189 a release keeps its requirement while the registry check and the installed consumer are added', () => {
    begin(); expect(cli('plan', 'release', '1.0.1', 'latest').code).toBe(0); expect(planNow().releases[0]).toMatchObject({ version: '1.0.1', scopeRef: at('P-1', 'R-1') });
    p.prompt(LATER); expect(cli('plan', 'release', '1.0.1', 'latest', '', '--verified-ref', 'npm view: 1.0.1').code).toBe(0); expect(cli('plan', 'release', '1.0.1', 'latest', '', '--consumer-ref', 'installed 1.0.1').code).toBe(0);
    expect(planNow().releases).toEqual([expect.objectContaining({ verifiedRef: 'npm view: 1.0.1', consumerRef: 'installed 1.0.1', scopeRef: at('P-1', 'R-1') })]);
  });

  it('V5-10:098 a session without a work order records the effect without inventing a requirement', () => {
    begin(); expect(p.cli('plan', 'intent', 'tag-1', 'git tag', 'v1.0.1', '--session', 'other').code).toBe(0); expect(planNow().mutations[0].scopeRef).toBeUndefined();
  });
});

const FAKE = `#!/usr/bin/env node
const fs = require('fs'); const path = require('path'); const a = process.argv.slice(2); const val = (k) => a[a.indexOf(k) + 1];
if (a[0] === 'exec') { fs.readFileSync(0, 'utf8'); fs.writeFileSync(val('-o'), fs.readFileSync(path.join(process.env.FAKE_DIR, 'answer.json'), 'utf8')); }
`;
const reviewer = () => { const d = path.join(p.root, 'fake'); for (const x of ['fake', 'bin']) fs.mkdirSync(path.join(p.root, x)); fs.writeFileSync(path.join(p.root, 'bin/codex'), FAKE, { mode: 0o755 }); process.env.PATH = `${path.join(p.root, 'bin')}${path.delimiter}${process.env.PATH}`; process.env.FAKE_DIR = d; };
const answer = (v) => fs.writeFileSync(path.join(p.root, 'fake/answer.json'), JSON.stringify(v));

describe('V5-07 review records carry their requirement', () => {
  it('V5-07:189 a finding keeps its requirement when a later decision and the final review change its state', async () => {
    p.prompt(FIRST); reviewer(); sol.writeActivation(p.root, { sessionId: S, goal: FIRST, details: {} }); sol.bindActivation(p.root, { sessionId: S, taskInstanceId: 'T1' });
    const dir = path.join(p.root, '.ukit/storage/cache/route-state'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, `${S}.json`), JSON.stringify({ sessionId: S, engine: 'claude', taskInstanceId: 'T1' }));
    const f = (o) => ({ ref: 'new', status: 'open', severity: 'major', blocking: true, root_cause: 'the retry has no limit', issue: 'the retry in a.js never ends', evidence: 'a.js', new_evidence: '', ...o });
    const run = (phase, more) => sol.runReview({ projectRoot: p.root, sessionId: S, phase, ...more }); const task = () => sol.readSolState(p.root, S).tasks.T1;
    answer({ verdict: 'PHẢN BIỆN', grounds: ['g'], findings: [f()] }); await run('plan', { planText: 'p1' }); const [first] = task().review.plan.findings; expect(first.scopeRef).toMatchObject(at('P-1', 'R-1')); expect(task().jobs[0].scopeRef).toMatchObject(at('P-1', 'R-1'));
    p.prompt(LATER); answer({ verdict: 'ĐỒNG Ý', grounds: ['g'], findings: [f({ ref: first.id, status: 'closed' })] });
    await run('plan', { planText: 'p2', counter: [{ id: first.id, decision: 'ACCEPTED', evidence: 'a.js line 1 read', action: 'add a limit' }] });
    expect(task().review.plan.findings[0]).toMatchObject({ id: first.id, status: 'VERIFIED', scopeRef: at('P-1', 'R-1') }); expect(task().jobs.at(-1).scopeRef.promptId).toBe('P-2');
  }, 60_000);

  it('V5-07:220 the advisor entry keeps the requirement of its call and note when the note is resolved later', async () => {
    p.prompt(FIRST); reviewer(); answer({ assessment: 'adjust', summary: 's', items: [{ kind: 'concern', title: 'the export has no size limit', why: 'a large report exhausts memory', evidence: 'a.js:1', fix: 'add a limit', confidence: 'confirmed' }] });
    const r = await adv.runAdvise({ projectRoot: p.root, sessionId: S, stage: 'implementation', question: 'Is the export safe for a large report?' }); expect(r.status, JSON.stringify(r)).toBe('done');
    const all = () => Object.values(adv.readAdvisorState(p.root, S).advisor)[0]; expect(all().calls[0].scopeRef).toMatchObject(at('P-1', 'R-1')); const note = all().findings[0]; expect(note.scopeRef).toMatchObject(at('P-1', 'R-1'));
    p.prompt(LATER); const key = Object.keys(adv.readAdvisorState(p.root, S).advisor)[0]; expect(adv.markFindingsScoped(p.root, S, key, [note.id, 'F-00000000'], 'resolved')).toMatchObject({ updated: [note.id], unmatched: ['F-00000000'] });
    expect(all().findings[0]).toMatchObject({ status: 'resolved', scopeRef: at('P-1', 'R-1') });
  }, 60_000);
});
