// @test-size medium
// V5-07 wave-8 proofs: changed scope reopens only affected findings, ledger continuity across update/resume,
// operation counts, ownership of the persistent effect and the packaged entry route of the Sol advisor.
// Fake codex on PATH (w62SolHarness); every case runs in its own temp repo.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { makeWorld, load, advice, item, RT } from './w62SolHarness.js';

const adv = await load('sol-advisor.mjs');
const rev = await load('sol-review.mjs');
const journal = await load('mission/journal.mjs');
const SID = 'sess-w85r';
const CLI = path.join(RT, 'sol-review.mjs');
let w; let tmp;
beforeEach(() => { w = makeWorld('w85r'); tmp = w.tmp; });
afterEach(() => { w.cleanup(); });

const say = (text) => journal.recordPrompt({ projectRoot: tmp, sessionKey: SID, sessionId: SID, text, origin: 'user' });
const ask = (over = {}) => adv.runAdvise({ projectRoot: tmp, sessionId: SID, stage: 'implementation', question: 'Is this right?', ownerStop: () => false, ...over });
const ledger = () => adv.readAdvisorLedger(tmp, SID, 'session');
const find = (id) => ledger().findings.find((f) => f.id === id);
const edit = (txt) => fs.writeFileSync(path.join(tmp, 'src/a.js'), txt);
const A = 'Exporter drops the last row';
const B = 'Importer ignores the header encoding';
const cli = (args, env = {}) => {
  const r = spawnSync(process.execPath, [CLI, ...args, '--root', tmp], { env: { ...process.env, CLAUDE_CODE_SESSION_ID: SID, UKIT_HARNESS: 'claude', ...env }, encoding: 'utf8', timeout: 30000 });
  let json = null; try { json = JSON.parse(r.stdout.trim().split('\n').pop()); } catch { /* not json */ }
  return { ...r, json };
};
const resolveBoth = async () => {
  await say('Export and import every row.');
  advice([item(A), item(B)]);
  const r = await ask({ question: 'Rows and headers kept?' });
  const [a, b] = r.items.map((i) => i.id);
  expect(adv.markFindings(tmp, SID, 'session', [a, b], 'resolved', 'fixed')).toBe(2);
  return { a, b };
};

describe('changed scope reopens only the affected findings', () => {
  // V5-07 #348 #349 #353
  it('after a candidate change only the finding re-raised on the new revision reopens, the other stays resolved', async () => {
    const { a, b } = await resolveBoth();
    edit('export const a = 2;\n');
    advice([item(A)]);
    const r = await ask({ question: 'Still dropping rows?' });
    expect(r.items.map((i) => i.id)).toEqual([a]);
    expect(find(a)).toMatchObject({ status: 'open', reopenCause: 'candidate-changed' });
    expect(find(a).history.map((h) => h.event)).toEqual(['raised', 'resolved', 'reopened']);
    expect(find(b).status).toBe('resolved');
  });

  // V5-07 #355 #353
  it('a resolved finding re-raised on the unchanged candidate is dropped as already resolved, not reopened', async () => {
    const { a } = await resolveBoth();
    advice([item(A)]);
    const r = await ask({ question: 'Check rows again on the same code' });
    expect(r.items).toEqual([]);
    expect(r.dropped).toEqual([{ id: a, reason: 'already-resolved' }]);
    expect(find(a).status).toBe('resolved');
  });

  // V5-07 #350
  it('a new user requirement on the same candidate reopens the re-raised finding with the requirement-changed cause', async () => {
    const { a, b } = await resolveBoth();
    await say('Also keep rows that only contain whitespace.');
    advice([item(A)]);
    const r = await ask({ question: 'Rows kept under the new requirement?' });
    expect(r.items[0]).toMatchObject({ id: a, reopenCause: 'requirement-changed' });
    expect(find(a).binding.promptRevs).toEqual(['P-1', 'P-2']);
    expect(find(b).status).toBe('resolved');
  });

  // V5-07 #350 #438
  it('a reworded restatement of an open finding keeps its identity instead of creating a second finding', async () => {
    await say('Export every row.');
    advice([item('The exporter drops the last row of the file')]);
    const id = (await ask({ question: 'q1' })).items[0].id;
    advice([item('Exporter drops last row of the file')]);
    const r = await ask({ question: 'q2' });
    expect(r.items).toEqual([]);
    expect(r.dropped).toEqual([{ id, reason: 'already-raised' }]);
    expect(ledger().findings).toHaveLength(1);
  });
});

describe('continuity after update or resume', () => {
  // V5-07 #252 #444
  it('a ledger left by an earlier process is read by a new process and carried into its packet', async () => {
    await say('Export every row.');
    advice([item(A)]);
    const id = (await ask()).items[0].id;
    delete process.env.FAKE_ADVICE;
    const r = cli(['advise', '--question', 'Anything else after restart?', '--json']);
    expect(r.json.status).toBe('done');
    expect(w.calls()[1].input).toContain(`${id} [concern] ${A}`);
  });

  // V5-07 #252 #256
  it('a pre-v2 ledger at the old path or without the identity version is never read as this session', async () => {
    const old = path.join(tmp, '.ukit/storage/sol-review/advisor', `${SID}.json`);
    fs.mkdirSync(path.dirname(old), { recursive: true });
    const stale = { schema: adv.ADVISOR_SCHEMA_ID, sessionId: SID, advisor: { session: { findings: [{ id: 'F-deadbeef', kind: 'critical', title: 'Legacy finding', status: 'open' }], calls: [] } } };
    fs.writeFileSync(old, JSON.stringify(stale));
    const v2 = adv.advisorStateFile(tmp, SID);
    fs.mkdirSync(path.dirname(v2), { recursive: true });
    fs.writeFileSync(v2, JSON.stringify(stale));
    expect(ledger()).toBeNull();
    await say('Goal.');
    await ask();
    expect(w.calls()[0].input).not.toContain('Legacy finding');
    expect(ledger().findings).toEqual([]);
    expect(JSON.parse(fs.readFileSync(old, 'utf8'))).toEqual(stale);
  });
});

describe('operation counts and recorded inputs', () => {
  // V5-07 #257 #433
  it('three identical asks on an unchanged state make one model call and one recorded call', async () => {
    await say('Goal.');
    advice([item(A)]);
    const r1 = await ask();
    const r2 = await ask();
    const r3 = await ask();
    expect(w.calls()).toHaveLength(1);
    expect(ledger().calls).toHaveLength(1);
    expect([r2.cached, r3.cached, r2.callId, r3.callId]).toEqual([true, true, r1.callId, r1.callId]);
    expect(ledger().attempts).toBe(1);
  });

  // V5-07 #428 #437 #212
  it('each call records its stage, question, candidate revision, prompt revisions, terminal status and elapsed time', async () => {
    await say('Goal.');
    const r = await ask({ stage: 'testing', question: 'Are the tests enough?' });
    const c = ledger().calls[0];
    expect(c).toMatchObject({ id: r.callId, stage: 'testing', question: 'Are the tests enough?', status: 'done', promptRevs: ['P-1'] });
    expect(c.rev).toMatch(/^[0-9a-f]{8}\+[0-9a-f]{12}$/);
    expect(c.ms).toBe(r.ms);
    expect(c.requestHash).toMatch(/^[0-9a-f]{16}$/);
  });

  // V5-07 #212 #195
  it('a cancel from another session leaves this session in-flight and finished calls untouched', async () => {
    await say('Goal.');
    await ask();
    const f = adv.advisorStateFile(tmp, SID);
    const st = JSON.parse(fs.readFileSync(f, 'utf8'));
    st.advisor.session.calls.push({ id: 'adv-inflight', stage: 'testing', status: 'running', pid: null, at: new Date().toISOString() });
    fs.writeFileSync(f, JSON.stringify(st));
    expect(adv.cancelAdvisor(tmp, 'sess-other')).toBe(0);
    expect(ledger().calls.map((c) => c.status)).toEqual(['done', 'running']);
    expect((await ask({ question: 'another' })).status).toBe('busy');
    expect(adv.cancelAdvisor(tmp, SID, 'owner cancel')).toBe(1);
    expect(ledger().calls.map((c) => c.status)).toEqual(['done', 'cancelled']);
  });
});

describe('ownership of the persistent effect and the packaged entry route', () => {
  // V5-07 #195 #196 #192
  it('advice writes only the engine-scoped advisor ledger and never the sol-review task state or obligations', async () => {
    await say('Goal.');
    advice([item(A, 'critical')]);
    await ask();
    const solDir = path.join(tmp, '.ukit/storage/sol-review');
    const files = fs.readdirSync(solDir, { recursive: true }).filter((f) => f.endsWith('.json')).map((f) => f.split(path.sep).join('/'));
    expect(files).toEqual([path.relative(solDir, adv.advisorStateFile(tmp, SID)).split(path.sep).join('/')]);
    expect(fs.existsSync(rev.solStateFile(tmp, SID))).toBe(false);
    expect(rev.solObligations(tmp, SID).active).toBe(false);
  });

  // V5-07 #426 #445 #440
  it('the installed command routes to the shipped runtime script, which imports the same advisor module the tests load', () => {
    const cmd = fs.readFileSync(path.resolve('template_project/.claude/commands/ukit/sol-review.md'), 'utf8');
    expect(cmd).toContain('node .claude/ukit/runtime/sol-review.mjs');
    expect(fs.existsSync(path.resolve('template_project/.claude/ukit/runtime/sol-review.mjs'))).toBe(true);
    expect(fs.readFileSync(CLI, 'utf8')).toMatch(/from '\.\/sol-advisor\.mjs'/);
    expect(JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8')).files).toContain('template_project/');
  });

  // V5-07 #426 #436
  it('the CLI entry runs the configured reviewer model through the read-only codex lane', () => {
    fs.mkdirSync(path.join(tmp, '.ukit/storage'), { recursive: true });
    fs.writeFileSync(path.join(tmp, '.ukit/storage/config.json'), JSON.stringify({ solReview: { reviewerModel: 'sol-x', advisor: { effort: 'low' } } }));
    expect(cli(['advise', '--question', 'Ready?', '--json']).json.status).toBe('done');
    const a = w.calls()[0].argv;
    expect(a.slice(0, 3)).toEqual(['exec', '--model', 'sol-x']);
    expect(a).toContain('model_reasoning_effort=low');
    expect(a[a.indexOf('--sandbox') + 1]).toBe('read-only');
  });
});
