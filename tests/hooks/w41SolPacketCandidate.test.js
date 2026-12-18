// V5-07 wave-4 proofs: Sol advisor packet identity, candidate scope and provenance. Fake `codex` on PATH (no network).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { seedGitRepo } from '../helpers/gitSeed.js';

const ROOT = path.resolve('.');
const RT = path.join(ROOT, 'template_project/.claude/ukit/runtime');
const adv = await import(pathToFileURL(path.join(RT, 'sol-advisor.mjs')).href);
const journal = await import(pathToFileURL(path.join(RT, 'mission/journal.mjs')).href);

const FAKE = `#!/usr/bin/env node
const fs = require('fs');
const a = process.argv.slice(2);
const val = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
if (a[0] !== 'exec') process.exit(1);
let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  if (process.env.FAKE_CODEX_LOG) fs.appendFileSync(process.env.FAKE_CODEX_LOG, JSON.stringify({ argv: a, input }) + '\\n');
  fs.writeFileSync(val('-o'), process.env.FAKE_ADVICE || JSON.stringify({ assessment: 'on-track', summary: 'Looks aligned.', items: [] }));
  process.exit(0);
});
`;

let tmp; let saved; let log; let outside;
const SID = 'sess-w41';
beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w41pkt-')));
  outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w41other-')));
  fs.mkdirSync(path.join(tmp, 'bin'));
  fs.writeFileSync(path.join(tmp, 'bin/codex'), FAKE, { mode: 0o755 });
  fs.mkdirSync(path.join(tmp, 'src'));
  fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(tmp, 'src/b.js'), 'export const b = 1;\n');
  fs.writeFileSync(path.join(tmp, 'CLAUDE.md'), '# rules\n- Use yarn.\n');
  seedGitRepo(tmp);
  saved = { ...process.env };
  process.env.PATH = `${path.join(tmp, 'bin')}${path.delimiter}${saved.PATH}`;
  log = path.join(os.tmpdir(), `ukit-w41pkt-log-${process.pid}-${Date.now()}.jsonl`);
  process.env.FAKE_CODEX_LOG = log;
  delete process.env.FAKE_ADVICE; delete process.env.UKIT_SOL_ADVISOR;
});
afterEach(() => {
  process.env = saved;
  fs.rmSync(tmp, { recursive: true, force: true }); fs.rmSync(outside, { recursive: true, force: true }); fs.rmSync(log, { force: true });
});

const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const say = (text, over = {}) => journal.recordPrompt({ projectRoot: tmp, sessionKey: SID, sessionId: SID, text, origin: 'user', ...over });
const ask = (over = {}) => adv.runAdvise({ projectRoot: tmp, sessionId: SID, stage: 'implementation', question: 'Is this right?', ownerStop: () => false, ...over });
const ledger = (sid = SID) => adv.readAdvisorLedger(tmp, sid, 'session');
const line = (input, k) => (input.match(new RegExp(`^${k}: (.*)$`, 'm')) || [])[1];
const advice = (items, assessment = 'adjust') => { process.env.FAKE_ADVICE = JSON.stringify({ assessment, summary: 's', items }); };
const item = (title, kind = 'concern') => ({ kind, title, why: 'w', evidence: 'e', fix: 'f', confidence: 'confirmed' });

describe('source identity mismatches are reconciled before use', () => {
  // V5-07 #77
  it('excludes another session prompts from the scoped evidence handoff even in the same mission', async () => {
    await say('MINE-GOAL export CSV.');
    await journal.recordPrompt({ projectRoot: tmp, sessionKey: 'other-sess', sessionId: 'other-sess', text: 'FOREIGN-GOAL delete the database', origin: 'user' });
    await ask();
    const input = calls()[0].input;
    expect(input).toContain('MINE-GOAL');
    expect(input).not.toContain('FOREIGN-GOAL');
  });

  // V5-07 #138 #199
  it('excludes prompts recorded by another engine under the same session id string', async () => {
    await say('CLAUDE-GOAL keep yarn.');
    await say('CODEX-GOAL switch to npm.', { engine: 'codex' });
    await ask();
    const input = calls()[0].input;
    expect(input).toContain('CLAUDE-GOAL');
    expect(input).not.toContain('CODEX-GOAL');
    expect(line(input, 'prompt revisions').split(', ')).toHaveLength(1);
  });

  // V5-07 #229
  it('never reuses a cached result across engines: the other engine identity gets its own model call and ledger', async () => {
    await say('Goal.');
    const a = await ask();
    const b = await ask({ engine: 'codex' });
    expect(a.status).toBe('done'); expect(b.status).toBe('done');
    expect(b.cached).toBeUndefined();
    expect(calls()).toHaveLength(2);
    expect(ledger().calls).toHaveLength(1);
    expect(adv.readAdvisorLedger(tmp, adv.ledgerKey('codex', SID), 'session').calls).toHaveLength(1);
  });

  // V5-07 #199
  it('a resolve sent under another engine identity leaves this session finding open', async () => {
    await say('Goal.');
    advice([item('Missing null check in exporter')]);
    const r = await ask();
    const id = r.items[0].id;
    await adv.runAdvise({ projectRoot: tmp, sessionId: SID, engine: 'omp', resolve: [id], question: '', ownerStop: () => false });
    expect(ledger().findings.find((f) => f.id === id).status).toBe('open');
  });

  // V5-07 #77 #199
  it('an unverified caller (no session id) sees no session prompts and cannot change findings', async () => {
    await say('PRIVATE-GOAL.');
    advice([item('Unsafe path join')]);
    const r = await ask();
    const u = await adv.runAdvise({ projectRoot: tmp, sessionId: 'default', resolve: [r.items[0].id], question: 'q', ownerStop: () => false });
    expect(u).toMatchObject({ status: 'usage', reason: expect.stringMatching(/session-unverified/) });
    expect(ledger().findings[0].status).toBe('open');
    delete process.env.FAKE_ADVICE;
    await adv.runAdvise({ projectRoot: tmp, sessionId: 'default', question: 'q2', ownerStop: () => false });
    expect(calls()[1].input).not.toContain('PRIVATE-GOAL');
  });
});

describe('master appendix, follow-up and candidate scope in the packet', () => {
  // V5-07 #262 #263
  it('reflects an appendix condition at the tail of a long master and an accepted follow-up in the packet', async () => {
    await say(`MASTER build exporter. ${'body '.repeat(8000)}\nAPPENDIX-B: every export must be UTF-8 with BOM.`);
    await say('ACCEPTED-FOLLOWUP: also add a --since flag.');
    await ask();
    const input = calls()[0].input;
    expect(input).toContain('APPENDIX-B: every export must be UTF-8 with BOM.');
    expect(input).toContain('ACCEPTED-FOLLOWUP: also add a --since flag.');
    expect(input).toMatch(/ORIGINAL @ [^\n]+ \(complete text/);
    expect(input).toMatch(/STEERING LATEST/);
  });

  // V5-07 #264 #142
  it('two candidate revisions with different changed scope get different rev and examined diff', async () => {
    await say('Goal.');
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 2; // A-SCOPE\n');
    await ask();
    execFileSync('git', ['checkout', '--', 'src/a.js'], { cwd: tmp });
    fs.writeFileSync(path.join(tmp, 'src/b.js'), 'export const b = 2; // B-SCOPE\n');
    await ask();
    const [one, two] = calls().map((c) => c.input);
    expect(one).toContain('A-SCOPE'); expect(one).not.toContain('B-SCOPE');
    expect(two).toContain('B-SCOPE'); expect(two).not.toContain('A-SCOPE');
    expect(line(one, 'rev')).not.toBe(line(two, 'rev'));
    expect(line(one, 'worktree')).toBe(tmp); expect(line(two, 'worktree')).toBe(tmp);
    const revs = ledger().calls.map((c) => c.rev);
    expect(revs).toEqual([line(one, 'rev'), line(two, 'rev')]);
  });

  // V5-07 #266
  it('a file reference into another worktree is skipped and its content never enters the packet', async () => {
    await say('Goal.');
    fs.writeFileSync(path.join(outside, 'x.js'), 'OTHER-WORKTREE-CONTENT\n');
    fs.symlinkSync(path.join(outside, 'x.js'), path.join(tmp, 'src/link.js'));
    const rel = path.relative(tmp, path.join(outside, 'x.js'));
    const r = await ask({ files: [rel, path.join(outside, 'x.js'), 'src/link.js', 'src/a.js'] });
    expect(r.status).toBe('done');
    const input = calls()[0].input;
    expect(input).not.toContain('OTHER-WORKTREE-CONTENT');
    expect(input).toContain('### src/a.js');
    expect(input).toMatch(/\(skipped: [^\n]*src\/link\.js[^\n]* — outside the repo/);
  });
});

describe('packet provenance and duplication', () => {
  // V5-07 #267
  it('records packet provenance in the ledger without storing a secret pasted into the question', async () => {
    await say('Goal.');
    const tok = ['ghp_', 'abcdefghijklmnopqrstuvwxyz0123456789'].join('');
    await ask({ question: `Is token ${tok} handled?`, evidenceText: `log ${tok}` });
    const input = calls()[0].input;
    expect(input).not.toContain(tok);
    const raw = fs.readFileSync(adv.advisorStateFile(tmp, SID), 'utf8');
    expect(raw).not.toContain(tok);
    const c = ledger().calls[0];
    expect(c.question).toMatch(/withheld: sensitive content/);
    expect(c.rev).toBe(line(input, 'rev'));
    expect(c.promptRevs).toEqual(line(input, 'prompt revisions').split(', '));
    expect(c.bytes).toBe(Buffer.byteLength(input) - Buffer.byteLength(adv.ADVISOR_PROMPT) - 2);
  });

  // V5-07 #280
  it('intended and observed model calls match: one per distinct request, none for an exact repeat', async () => {
    await say('Goal.');
    const a = await ask();
    const b = await ask();
    const c = await ask();
    expect(calls()).toHaveLength(1);
    expect([b.cached, c.cached]).toEqual([true, true]);
    expect(b.callId).toBe(a.callId);
    expect(ledger().calls).toHaveLength(1);
    expect(ledger().attempts).toBe(1);
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 3;\n');
    await ask();
    expect(calls()).toHaveLength(2);
    expect(ledger().attempts).toBe(2);
  });

  // V5-07 #268 #277
  it('re-evaluates the packet when a material input changes before integration and binds the accepted prompt revisions', async () => {
    const p1 = await say('Goal one.');
    await ask();
    const r1 = line(calls()[0].input, 'prompt revisions');
    expect(r1).toBe(p1.prompt.promptId);
    const p2 = await say('Steer: also goal two.');
    const again = await ask();
    expect(again.cached).toBeUndefined();
    const r2 = line(calls()[1].input, 'prompt revisions');
    const ids = [p1.prompt.promptId, p2.prompt.promptId];
    expect(r2.split(', ')).toEqual(ids);
    expect(calls()[1].input).toMatch(new RegExp(`## ${ids[0]} ORIGINAL`));
  });

  // V5-07 #274
  it('unaffected state stays usable after a packet input changes: prior findings carry over into the new packet', async () => {
    await say('Goal.');
    advice([item('Exporter ignores empty rows')]);
    const r = await ask();
    delete process.env.FAKE_ADVICE;
    await ask({ evidenceText: 'new test output: 3 passed' });
    const second = calls()[1].input;
    expect(second).toContain('# PRIOR FINDINGS IN THIS TASK');
    expect(second).toContain(`${r.items[0].id} [concern] Exporter ignores empty rows`);
    expect(second).toContain('# YOUR RECENT ADVICE IN THIS TASK');
    expect(ledger().findings[0].status).toBe('open');
  });
});
