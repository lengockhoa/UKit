// V5-07 wave-6 proofs: what the Sol advisor packet carries, provenance, and cache/revision scope. Fake codex on PATH.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { makeWorld, load, advice, item } from './w62SolHarness.js';

const adv = await load('sol-advisor.mjs');
const journal = await load('mission/journal.mjs');
const SID = 'sess-w62p';
let w; let tmp;
beforeEach(() => { w = makeWorld('pkt'); tmp = w.tmp; });
afterEach(() => w.cleanup());

const say = (text) => journal.recordPrompt({ projectRoot: tmp, sessionKey: SID, sessionId: SID, text, origin: 'user' });
const ask = (over = {}) => adv.runAdvise({ projectRoot: tmp, sessionId: SID, stage: 'implementation', question: 'Is this right?', ownerStop: () => false, ...over });
const ledger = () => adv.readAdvisorLedger(tmp, SID, 'session');

describe('packet content', () => {
  // V5-07 #63
  it('packet states the English working language, the latest steering and the explicit exclusions', async () => {
    await say('MASTER-GOAL build exporter.');
    await say('LATEST-STEER keep it dependency free.');
    fs.writeFileSync(path.join(tmp, '.env'), 'API_TOKEN=old\n');
    const g = (...x) => execFileSync('git', ['-c', 'user.email=a@b', '-c', 'user.name=t', ...x], { cwd: tmp, stdio: 'ignore' });
    g('add', '-f', '.env'); g('commit', '-qm', 'env');
    fs.writeFileSync(path.join(tmp, '.env'), 'API_TOKEN=abc123\n');
    await ask();
    const input = w.calls()[0].input;
    expect(input).toContain('Working language: English');
    expect(input).toMatch(/STEERING LATEST/);
    expect(input).toContain('LATEST-STEER keep it dependency free.');
    expect(input).toMatch(/Withheld by sensitive-file policy: .*\.env/);
    expect(input).not.toContain('abc123');
  });

  // V5-07 #65
  it('packet includes current evidence, unresolved findings and the review obligation applicability', async () => {
    await say('Goal.');
    advice([item('Missing null check in exporter')]);
    await ask();
    delete process.env.FAKE_ADVICE;
    const evFile = path.join(tmp, 'ev.txt');
    fs.writeFileSync(evFile, 'EVIDENCE-LINE 3 passed 1 failed');
    await ask({ question: 'Second look', evidenceText: fs.readFileSync(evFile, 'utf8') });
    const input = w.calls()[1].input;
    expect(input).toContain('EVIDENCE-LINE 3 passed 1 failed');
    expect(input).toMatch(/PRIOR FINDINGS IN THIS TASK[\s\S]*Missing null check in exporter/);
    expect(input).toMatch(/Review obligation: advisory critique only[^\n]*never approves completion/);
  });

  // V5-07 #69 #100 #191
  it('evidence, diff and user prompts sit under distinct labelled sections so their provenance is never merged', async () => {
    await say('PROMPT-TEXT-XYZ');
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 2; // DIFF-TEXT-XYZ\n');
    await ask({ evidenceText: 'EVIDENCE-TEXT-XYZ' });
    const input = w.calls()[0].input;
    const at = (needle) => input.indexOf(needle);
    const sec = (h) => input.indexOf(h);
    expect(sec('# USER PROMPTS')).toBeLessThan(at('PROMPT-TEXT-XYZ'));
    expect(sec('# WORKING TREE DIFF vs HEAD')).toBeLessThan(at('DIFF-TEXT-XYZ'));
    expect(sec('# EVIDENCE (test/command output supplied by the primary agent')).toBeLessThan(at('EVIDENCE-TEXT-XYZ'));
    // each text appears under exactly its own section: the evidence section starts after the diff text
    expect(at('DIFF-TEXT-XYZ')).toBeLessThan(sec('# EVIDENCE'));
    expect(at('PROMPT-TEXT-XYZ')).toBeLessThan(sec('# WORKING TREE DIFF'));
    const c = ledger().calls[0];
    expect(c.rev).toMatch(/^[0-9a-f]{8}\+[0-9a-f]{12}$/);
    expect(c.promptRevs).toHaveLength(1);
  });

  // V5-07 #181 #198 #381
  it('advice is rendered as advisory and not approval, so it cannot grant effects or replace accepted evidence', async () => {
    await say('Goal.');
    advice([item('Unsafe path join', 'critical')], 'rethink');
    const r = await ask();
    const text = adv.renderAdvice(r);
    expect(text).toMatch(/Advisory critique only \(optional\) — not the independently required review\/completion gate/);
    expect(text).toMatch(/do not obey blindly, do not expand scope/);
    expect(r).not.toHaveProperty('approved');
    expect(r.assessment).toBe('rethink');
    expect(ledger().findings[0].status).toBe('open');
  });

  // V5-07 #244
  it('recommendations are returned to the primary agent with the exact commands to record the outcome', async () => {
    await say('Goal.');
    advice([item('Off by one in the pager')]);
    const r = await ask();
    expect(r.items[0]).toMatchObject({ title: 'Off by one in the pager', fix: 'f' });
    const text = adv.renderAdvice(r);
    expect(text).toContain(r.items[0].id);
    expect(text).toContain('--resolve');
    expect(text).toContain('--dismiss');
  });
});

describe('cache and revision scope', () => {
  // V5-07 #83
  it('a verified previous review is reused (no model call) when the question and state are unchanged', async () => {
    await say('Goal.');
    advice([item('Duplicate id generation')]);
    const a = await ask();
    const b = await ask();
    expect(b.cached).toBe(true);
    expect(b.callId).toBe(a.callId);
    expect(w.calls()).toHaveLength(1);
    expect(adv.renderAdvice(b)).toMatch(/cached: same question, unchanged state/);
  });

  // V5-07 #145
  it('follow-up is scoped to material differences: rewriting identical content keeps the revision, a real change does not', async () => {
    await say('Goal.');
    fs.writeFileSync(path.join(tmp, 'src/new.js'), 'export const n = 1;\n');
    await ask();
    const rev1 = ledger().calls[0].rev;
    fs.writeFileSync(path.join(tmp, 'src/new.js'), 'export const n = 1;\n'); // touched, same content
    const same = await ask();
    expect(same.cached).toBe(true);
    expect(w.calls()).toHaveLength(1);
    fs.writeFileSync(path.join(tmp, 'src/new.js'), 'export const n = 2;\n');
    await ask();
    expect(w.calls()).toHaveLength(2);
    expect(ledger().calls[1].rev).not.toBe(rev1);
  });

  // V5-07 #93 #215
  it('a decision is bound to the current requirement: a new user prompt makes the same question a fresh model call', async () => {
    await say('Goal one.');
    await ask();
    await ask();
    expect(w.calls()).toHaveLength(1);
    await say('STEER-NEW: also support TSV.');
    await ask();
    expect(w.calls()).toHaveLength(2);
    expect(ledger().calls[1].promptRevs).toHaveLength(2);
    expect(ledger().calls[0].promptRevs).toHaveLength(1);
  });

  // V5-07 #188
  it('findings from unchanged evidence are not re-raised: guard drops an already-raised and an already-resolved repeat', () => {
    const raw = { kind: 'concern', title: 'Missing null check in exporter' };
    const open = { id: adv.findingId(raw), title: raw.title, kind: 'concern', status: 'open', binding: { rev: 'r1', promptRevs: ['p1'] } };
    expect(adv.guardItems([raw], [open], { rev: 'r1', promptRevs: ['p1'] })).toMatchObject({ items: [], dropped: [{ reason: 'already-raised' }] });
    const done = { ...open, status: 'resolved' };
    expect(adv.guardItems([raw], [done], { rev: 'r1', promptRevs: ['p1'] })).toMatchObject({ items: [], dropped: [{ reason: 'already-resolved' }] });
    // control: the candidate changed, so the same resolved finding is a fresh observation and is kept
    expect(adv.guardItems([raw], [done], { rev: 'r2', promptRevs: ['p1'] }).items[0]).toMatchObject({ id: open.id, reopenCause: 'candidate-changed' });
  });
});

describe('validation happens before any downstream effect', () => {
  // V5-07 #96 #157 #218
  it('invalid stage, empty question and a disabled advisor are refused before codex is ever spawned', async () => {
    await say('Goal.');
    expect(await ask({ stage: 'bogus' })).toMatchObject({ status: 'usage', reason: expect.stringMatching(/stage must be one of/) });
    expect(await ask({ question: '   ' })).toMatchObject({ status: 'usage', reason: '--question required' });
    fs.mkdirSync(path.join(tmp, '.ukit/storage'), { recursive: true });
    fs.writeFileSync(path.join(tmp, '.ukit/storage/config.json'), JSON.stringify({ solReview: { enabled: false } }));
    expect(await ask()).toMatchObject({ status: 'failed', reason: expect.stringMatching(/disabled/) });
    expect(w.calls()).toHaveLength(0);
  });

  // V5-07 #45
  it('the advisor spawns the existing codex exec read-only with approvals off and refuses to nest itself', async () => {
    await say('Goal.');
    await ask();
    const { argv, advisorEnv } = w.calls()[0];
    expect(argv[0]).toBe('exec');
    expect(argv[argv.indexOf('--sandbox') + 1]).toBe('read-only');
    expect(argv).toContain('approval_policy="never"');
    expect(argv).toContain('mcp_servers={}');
    expect(advisorEnv).toBe('1');
    const nested = await ask({ question: 'again, different', env: { ...process.env, UKIT_SOL_ADVISOR: '1' } });
    expect(nested).toMatchObject({ status: 'failed', reason: 'recursive-call-refused' });
    expect(w.calls()).toHaveLength(1);
  });
});
