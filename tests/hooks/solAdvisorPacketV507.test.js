// V5-07 packet / config / role proofs for the Sol advisor (`sol-review.mjs advise`) — FIXTURE tests with a fake
// `codex` on PATH (no live model, no network). Each it() names the requirement ids it proves.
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

let tmp; let saved; let log;
const SID = 'sess-P';
beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-solpkt-')));
  fs.mkdirSync(path.join(tmp, 'bin'));
  fs.writeFileSync(path.join(tmp, 'bin/codex'), FAKE, { mode: 0o755 });
  fs.mkdirSync(path.join(tmp, 'src'));
  fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(tmp, 'CLAUDE.md'), '# rules\n- Use yarn.\n');
  seedGitRepo(tmp);
  saved = { ...process.env };
  process.env.PATH = `${path.join(tmp, 'bin')}${path.delimiter}${saved.PATH}`;
  log = path.join(os.tmpdir(), `ukit-solpkt-log-${process.pid}-${Date.now()}.jsonl`);
  process.env.FAKE_CODEX_LOG = log;
  delete process.env.FAKE_ADVICE; delete process.env.UKIT_SOL_ADVISOR;
});
afterEach(() => { process.env = saved; fs.rmSync(tmp, { recursive: true, force: true }); fs.rmSync(log, { force: true }); });

const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const say = (text) => journal.recordPrompt({ projectRoot: tmp, sessionKey: SID, sessionId: SID, text, origin: 'user' });
const ask = (over = {}) => adv.runAdvise({ projectRoot: tmp, sessionId: SID, stage: 'implementation', question: 'Is this right?', ownerStop: () => false, ...over });
const cfgWrite = (o) => { fs.mkdirSync(path.join(tmp, '.ukit/storage'), { recursive: true }); fs.writeFileSync(path.join(tmp, '.ukit/storage/config.json'), JSON.stringify({ solReview: o })); };
const git = (...a) => execFileSync('git', a, { cwd: tmp, encoding: 'utf8' });

describe('V5-07 review packet content', () => {
  it('binds worktree path, advisor configuration, English working context and review obligation in the packet', async () => {
    // V5-07 #63 #64 #65
    await say('Ship the exporter.');
    cfgWrite({ reviewerModel: 'unic-sol', advisor: { effort: 'low' } });
    await ask();
    const input = calls()[0].input;
    expect(input).toMatch(/Working language: English/);
    expect(input).toContain(`worktree: ${tmp}`);
    expect(input).toMatch(/advisor config: model=unic-sol effort=low repoAccess=false/);
    expect(input).toMatch(/Review obligation: advisory critique only/);
    expect(input).toMatch(/not the independently required completion review/);
  });

  it('keeps exact command and source literals verbatim in the packet', async () => {
    // V5-07 #67
    const lit = 'yarn vitest run tests/a.test.js --reporter=dot && node -e "process.exit(+(1<2))" # $HOME/{x}|y';
    await say(`Run exactly: ${lit}`);
    await ask({ question: `Does ${lit} cover it?`, evidenceText: 'at src/a.js:12:5 ReferenceError: foo is not defined' });
    const input = calls()[0].input;
    expect(input.split(lit).length - 1).toBeGreaterThanOrEqual(2);
    expect(input).toContain('at src/a.js:12:5 ReferenceError: foo is not defined');
  });

  it('puts the diff and the user requirements into one packet, and a requirement change rebinds the prompt revisions', async () => {
    // V5-07 #76
    await say('Requirement one: export CSV.');
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 2;\n');
    await ask();
    const first = calls()[0].input;
    expect(first).toContain('Requirement one: export CSV.');
    expect(first).toContain('export const a = 2');
    expect(first.match(/^rev: (\S+)$/m)[1]).toMatch(/^[0-9a-f]{8}\+[0-9a-f]{12}$/);
    await say('Requirement two: add ISO dates.');
    await ask({ question: 'again?' });
    const second = calls()[1].input;
    expect(second).toContain('Requirement two: add ISO dates.');
    expect(second).toContain('src/a.js | 2 +-'); // unchanged diff is sent as stat only
    expect(first.match(/^prompt revisions: (.*)$/m)[1]).not.toBe(second.match(/^prompt revisions: (.*)$/m)[1]);
  });

  it('labels evidence and plan as supplied by the primary agent, after the user words', async () => {
    // V5-07 #69
    await say('Fix the bug.');
    await ask({ evidenceText: 'EVID-LINE', planText: 'PLAN-LINE' });
    const input = calls()[0].input;
    expect(input).toMatch(/# EVIDENCE \(test\/command output supplied by the primary agent/);
    expect(input).toMatch(/# PRIMARY AGENT PLAN\nPLAN-LINE/);
    expect(input.indexOf('# USER PROMPTS')).toBeLessThan(input.indexOf('# EVIDENCE'));
  });
});

describe('V5-07 advisor role, settings and capability changes', () => {
  it('stays read-only: sandboxed argv and an unchanged working tree after the call', async () => {
    // V5-07 #43
    await say('Goal.');
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 5;\n');
    const before = git('status', '--porcelain') + git('diff');
    expect((await ask()).status).toBe('done');
    const argv = calls()[0].argv;
    expect(argv[argv.indexOf('--sandbox') + 1]).toBe('read-only');
    expect(argv).toContain('--ephemeral');
    expect(git('status', '--porcelain') + git('diff')).toBe(before);
    expect(fs.readFileSync(path.join(tmp, 'src/a.js'), 'utf8')).toBe('export const a = 5;\n');
  });

  it('honours custom solReview settings: model alias, effort and both enabled toggles', async () => {
    // V5-07 #59 #89
    await say('Goal.');
    cfgWrite({ reviewerModel: 'my-alias', advisor: { effort: 'low' } });
    await ask();
    const argv = calls()[0].argv;
    expect(argv[argv.indexOf('--model') + 1]).toBe('my-alias');
    expect(argv).toContain('model_reasoning_effort=low');
    cfgWrite({ advisor: { enabled: false } });
    expect(await ask({ question: 'next' })).toMatchObject({ status: 'failed', reason: expect.stringMatching(/disabled/) });
    cfgWrite({ enabled: false });
    expect(await ask({ question: 'next2' })).toMatchObject({ status: 'failed', reason: expect.stringMatching(/disabled/) });
    expect(calls()).toHaveLength(1);
  });

  it('a malformed model alias in settings is not passed to the CLI (default alias used)', async () => {
    // V5-07 #58
    await say('Goal.');
    cfgWrite({ reviewerModel: 'bad alias; touch pwned' });
    await ask();
    const argv = calls()[0].argv;
    expect(argv[argv.indexOf('--model') + 1]).toBe('unic-sol');
    expect(argv.join(' ')).not.toContain('pwned');
  });

  it('capability removed between two calls (CLI gone) degrades to unavailable no-cli, and a later call recovers', async () => {
    // V5-07 #50 #57
    await say('Goal.');
    expect((await ask()).status).toBe('done');
    const bin = path.join(tmp, 'bin/codex'); const keep = fs.readFileSync(bin, 'utf8');
    fs.rmSync(bin);
    const lost = await ask({ question: 'second', env: { ...process.env, PATH: path.join(tmp, 'bin') } });
    expect(lost).toMatchObject({ status: 'unavailable', unavailableReason: 'no-cli' });
    expect(adv.renderAdvice(lost)).toMatch(/NOT approval/);
    fs.writeFileSync(bin, keep, { mode: 0o755 });
    expect((await ask({ question: 'third' })).status).toBe('done');
    expect(adv.readAdvisorLedger(tmp, SID, 'session').calls.map((c) => c.status)).toEqual(['done', 'failed', 'done']);
  });

  it('renders advice as optional advisory critique, distinct from the required review gate', async () => {
    // V5-07 #84
    await say('Goal.');
    process.env.FAKE_ADVICE = JSON.stringify({ assessment: 'adjust', summary: 's', items: [{ kind: 'concern', title: 'Edge case missing', why: 'w', evidence: 'e', fix: 'f', confidence: 'confirmed' }] });
    const txt = adv.renderAdvice(await ask());
    expect(txt).toMatch(/Advisory critique only \(optional\)/);
    expect(txt).toMatch(/not the independently required review\/completion gate/);
  });
});
