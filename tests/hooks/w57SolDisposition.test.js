// V5-10 wave-5: Sol advisor review disposition — packet binding to original scope, steering and candidate,
// commentary kept apart from verified work, finding dispositions, invalidation by requirement or environment
// change, honest unavailability, and the installed CLI entry. Fake `codex` on PATH (no network).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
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
  if (process.env.FAKE_FAIL) { process.stderr.write(process.env.FAKE_FAIL + '\\n'); process.exit(1); }
  fs.writeFileSync(val('-o'), process.env.FAKE_ADVICE || JSON.stringify({ assessment: 'on-track', summary: 'Looks aligned.', items: [] }));
  process.exit(0);
});
`;

let tmp; let saved; let log;
const SID = 'sess-w57d';
beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w57sol-')));
  fs.mkdirSync(path.join(tmp, 'bin'));
  fs.writeFileSync(path.join(tmp, 'bin/codex'), FAKE, { mode: 0o755 });
  fs.mkdirSync(path.join(tmp, 'src'));
  fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(tmp, '.gitignore'), 'bin/\n.ukit/\n');
  seedGitRepo(tmp);
  saved = { ...process.env };
  process.env.PATH = `${path.join(tmp, 'bin')}${path.delimiter}${saved.PATH}`;
  log = path.join(os.tmpdir(), `ukit-w57sol-log-${process.pid}-${Date.now()}.jsonl`);
  process.env.FAKE_CODEX_LOG = log;
  for (const k of ['FAKE_ADVICE', 'FAKE_FAIL', 'UKIT_SOL_ADVISOR']) delete process.env[k];
});
afterEach(() => { process.env = saved; fs.rmSync(tmp, { recursive: true, force: true }); fs.rmSync(log, { force: true }); });

const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const say = (text) => journal.recordPrompt({ projectRoot: tmp, sessionKey: SID, sessionId: SID, text, origin: 'user' });
const ask = (over = {}) => adv.runAdvise({ projectRoot: tmp, sessionId: SID, stage: 'implementation', question: 'Is this right?', ownerStop: () => false, ...over });
const record = (o) => adv.runAdvise({ projectRoot: tmp, sessionId: SID, question: '', ownerStop: () => false, ...o });
const ledger = () => adv.readAdvisorLedger(tmp, SID, 'session');
const find = (id) => ledger().findings.find((f) => f.id === id);
const item = (title, kind = 'concern') => ({ kind, title, why: 'w', evidence: 'e', fix: 'f', confidence: 'confirmed' });
const advice = (items, assessment = 'adjust') => { process.env.FAKE_ADVICE = JSON.stringify({ assessment, summary: 'sum', items }); };
const line = (input, k) => (input.match(new RegExp(`^${k}: (.*)$`, 'm')) || [])[1];
const setConfig = (solReview) => { fs.mkdirSync(path.join(tmp, '.ukit/storage'), { recursive: true }); fs.writeFileSync(path.join(tmp, '.ukit/storage/config.json'), JSON.stringify({ solReview })); };
const A = 'Exporter drops rows with empty cells';
const B = 'Date column uses local timezone';

describe('the review packet is bound to original scope, current steering and the exact candidate', () => {
  // V5-10 #122
  it('the packet carries the original prompt, each steering prompt and the git HEAD plus diff revision it reviews', async () => {
    const p1 = await say('Export the orders table to CSV.');
    const p2 = await say('Steer: write empty cells as NULL.');
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 2;\n');
    await ask();
    const input = calls()[0].input;
    expect(input).toMatch(new RegExp(`## ${p1.prompt.promptId} ORIGINAL[^\\n]*\\nExport the orders table to CSV\\.`));
    expect(input).toMatch(new RegExp(`## ${p2.prompt.promptId} STEERING LATEST[^\\n]*\\nSteer: write empty cells as NULL\\.`));
    expect(input).toContain(`# STEERING REVISIONS (P-ids after the ORIGINAL, in order: ${p2.prompt.promptId};`);
    const head = execFileSync('git', ['-C', tmp, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    expect(line(input, 'git HEAD')).toBe(head);
    expect(line(input, 'prompt revisions')).toBe(`${p1.prompt.promptId}, ${p2.prompt.promptId}`);
    expect(line(input, 'rev')).toBe(`${head.slice(0, 8)}+${line(input, 'dirty-diff sha256').slice(0, 12)}`);
    expect(ledger().calls[0]).toMatchObject({ rev: line(input, 'rev'), promptRevs: [p1.prompt.promptId, p2.prompt.promptId] });
  });
});

describe('commentary stays distinct from verified work', () => {
  // V5-10 #123
  it('advice is labelled advisory, never approval, and its findings stay open until the primary records an outcome', async () => {
    await say('Export CSV.');
    advice([item(A)]);
    const r = await ask();
    expect(calls()[0].input).toContain('it is not the independently required completion review and never approves completion');
    const text = adv.renderAdvice(r);
    expect(text).toContain('Advisory critique only (optional) — not the independently required review/completion gate');
    expect(find(r.items[0].id).status).toBe('open');
    // an on-track answer is still only commentary: it resolves nothing and verifies nothing
    delete process.env.FAKE_ADVICE;
    const ok = await ask({ question: 'and now?' });
    expect(ok.assessment).toBe('on-track');
    expect(find(r.items[0].id).status).toBe('open');
    expect(find(r.items[0].id).history.map((e) => e.event)).toEqual(['raised']);
  });

  // V5-10 #124
  it('each finding is associated with the requirement revisions it was judged against', async () => {
    const p1 = await say('Export CSV.');
    advice([item(A)]);
    const first = await ask();
    const p2 = await say('Steer: dates must be UTC.');
    advice([item(B)]);
    const second = await ask({ question: 'after the steer?' });
    expect(find(first.items[0].id).binding.promptRevs).toEqual([p1.prompt.promptId]);
    expect(find(second.items[0].id).binding.promptRevs).toEqual([p1.prompt.promptId, p2.prompt.promptId]);
  });

  // V5-10 #125
  it('a fix and a rejection each keep their evidence note, and only the rejection is fed back as rejected with evidence', async () => {
    await say('Export CSV.');
    advice([item(A), item(B)]);
    const r = await ask();
    const [ia, ib] = r.items.map((i) => i.id);
    await record({ resolve: [ia], note: 'guard added in src/a.js; exporter.test.js passes' });
    await record({ dismiss: [ib], note: 'UTC enforced by src/time.js:12' });
    expect(find(ia).history.at(-1)).toMatchObject({ event: 'resolved', note: 'guard added in src/a.js; exporter.test.js passes' });
    expect(find(ib).history.at(-1)).toMatchObject({ event: 'dismissed', note: 'UTC enforced by src/time.js:12' });
    delete process.env.FAKE_ADVICE;
    await ask({ question: 'next' });
    const input = calls()[1].input;
    expect(input).toContain(`${ia} [concern, RESOLVED] ${A} — guard added in src/a.js; exporter.test.js passes`);
    expect(input).toContain(`${ib} [concern] ${B} — REJECTED by primary with evidence: UTC enforced by src/time.js:12`);
  });
});

describe('findings are resolved or open on the right candidate after a change', () => {
  // V5-10 #137 #331
  it('a requirement change reopens only the re-raised finding; the other resolution stays on its candidate', async () => {
    await say('Export CSV.');
    advice([item(A), item(B)]);
    const r = await ask();
    const [ia, ib] = r.items.map((i) => i.id);
    await record({ resolve: [ia, ib], note: 'both fixed' });
    const bBinding = find(ib).binding;
    await say('Steer: empty cells must be NULL.');
    advice([item(A)]);
    const again = await ask({ question: 'after the steer?' });
    expect(again.items.map((i) => [i.id, i.reopenCause])).toEqual([[ia, 'requirement-changed']]);
    expect(find(ia).history.at(-1)).toMatchObject({ event: 'reopened', cause: 'requirement-changed', callId: again.callId });
    expect(find(ia).status).toBe('open');
    expect(find(ib)).toMatchObject({ status: 'resolved', binding: bBinding });
  });

  // V5-10 #337 #132 #130
  it('an advisor environment change is a new review, while an identical repeat reuses the cached answer', async () => {
    await say('Export CSV.');
    const first = await ask();
    const again = await ask();
    expect(again.cached).toBe(true);
    expect(calls()).toHaveLength(1);
    setConfig({ reviewerModel: 'unic-sol-next' });
    const changed = await ask();
    expect(changed.cached).toBeUndefined();
    expect(calls()).toHaveLength(2);
    expect(calls()[1].argv[calls()[1].argv.indexOf('--model') + 1]).toBe('unic-sol-next');
    // each answer keeps the environment that produced it
    expect(line(calls()[0].input, 'advisor config')).toMatch(/^model=unic-sol /);
    expect(line(calls()[1].input, 'advisor config')).toMatch(/^model=unic-sol-next /);
    expect(first.callId).not.toBe(changed.callId);
  });
});

describe('unavailable reviewer, concurrency and ownership', () => {
  // V5-10 #127 #334
  it('a quota failure is reported as unavailable with its reason and is never approval', async () => {
    await say('Export CSV.');
    process.env.FAKE_FAIL = 'Error: quota exceeded for this account';
    const r = await ask();
    expect(r).toMatchObject({ status: 'unavailable', unavailableReason: 'quota' });
    expect(r.reason).toContain('quota exceeded');
    expect(adv.renderAdvice(r)).toMatch(/^Sol advisor unavailable \[quota\] .*This is NOT approval/);
    expect(ledger().calls.at(-1)).toMatchObject({ status: 'failed', reason: 'quota' });
    expect(ledger().findings).toEqual([]);
  });

  // V5-10 #136
  it('a second call while one is running for the session is refused as busy and starts no model call', async () => {
    await say('Export CSV.');
    await ask();
    const file = adv.advisorStateFile(tmp, SID);
    const st = JSON.parse(fs.readFileSync(file, 'utf8'));
    st.advisor.session.calls.push({ id: 'adv-live', status: 'running', pid: process.pid, at: new Date().toISOString() });
    fs.writeFileSync(file, JSON.stringify(st));
    const r = await ask({ question: 'parallel question' });
    expect(r.status).toBe('busy');
    expect(r.reason).toContain('adv-live still running');
    expect(calls()).toHaveLength(1);
  });

  // V5-10 #134
  it('the advisor owns only its ledger: the repository files and git state are unchanged by a review', async () => {
    await say('Export CSV.');
    advice([item(A, 'critical')], 'rethink');
    const before = execFileSync('git', ['-C', tmp, 'status', '--porcelain'], { encoding: 'utf8' });
    const src = fs.readFileSync(path.join(tmp, 'src/a.js'), 'utf8');
    const r = await ask();
    expect(r.items).toHaveLength(1);
    expect(execFileSync('git', ['-C', tmp, 'status', '--porcelain'], { encoding: 'utf8' })).toBe(before);
    expect(fs.readFileSync(path.join(tmp, 'src/a.js'), 'utf8')).toBe(src);
    expect(adv.advisorStateFile(tmp, SID)).toBe(path.join(tmp, '.ukit/storage/sol-review/advisor/v2', `${SID}.json`));
    expect(JSON.parse(fs.readFileSync(adv.advisorStateFile(tmp, SID), 'utf8')).advisor.session.findings[0].id).toBe(r.items[0].id);
    expect(calls()[0].argv).toEqual(expect.arrayContaining(['--sandbox', 'read-only']));
  });

  // V5-10 #140
  it('the sol-review advise entry runs the advisor for the host session and exits non-zero when it is unavailable', async () => {
    await say('Export CSV.');
    const cli = (env, q = 'Is the exporter right?') => spawnSync(process.execPath, [path.join(RT, 'sol-review.mjs'), 'advise', '--question', q, '--json'], {
      cwd: tmp, encoding: 'utf8', timeout: 30_000, env: { ...process.env, CLAUDE_PROJECT_DIR: tmp, CLAUDE_CODE_SESSION_ID: SID, UKIT_HARNESS: 'claude', ...env },
    });
    advice([item(A)]);
    const ok = cli({});
    expect(ok.status, ok.stderr).toBe(0);
    const out = JSON.parse(ok.stdout);
    expect(out.status).toBe('done');
    expect(find(out.items[0].id).callId).toBe(out.callId);
    const down = cli({ FAKE_FAIL: 'Error: 401 unauthorized' }, 'And the date column?');
    expect(down.status).toBe(3);
    expect(JSON.parse(down.stdout)).toMatchObject({ status: 'unavailable', unavailableReason: 'auth' });
  });
});
