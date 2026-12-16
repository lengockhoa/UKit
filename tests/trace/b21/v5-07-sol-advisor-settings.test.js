// b21 lane 3: V5-07 Sol advisor — custom settings and ownership along the finding path, discriminating packet binding,
// live vs cached reporting, owner STOP vs unavailable. Fake `codex` on PATH (controlled, no network).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { seedGitRepo } from '../../helpers/gitSeed.js';

const RT = path.resolve('template_project/.claude/ukit/runtime');
const adv = await import(pathToFileURL(path.join(RT, 'sol-advisor.mjs')).href);
const journal = await import(pathToFileURL(path.join(RT, 'mission/journal.mjs')).href);

const FAKE = `#!/usr/bin/env node
const fs = require('fs');
const a = process.argv.slice(2);
const val = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  fs.appendFileSync(process.env.FAKE_CODEX_LOG, JSON.stringify({ argv: a, input }) + '\\n');
  if (process.env.FAKE_STDERR) { process.stderr.write(process.env.FAKE_STDERR); process.exit(1); }
  fs.writeFileSync(val('-o'), process.env.FAKE_ADVICE || JSON.stringify({ assessment: 'on-track', summary: 'Looks aligned.', items: [] }));
  process.exit(0);
});
`;
const SID = 'sess-L3';
let tmp; let saved; let log;
beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'b21-l3-sol-')));
  fs.mkdirSync(path.join(tmp, 'bin'));
  fs.writeFileSync(path.join(tmp, 'bin/codex'), FAKE, { mode: 0o755 });
  fs.mkdirSync(path.join(tmp, 'src'));
  fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 1;\n');
  seedGitRepo(tmp);
  saved = { ...process.env };
  process.env.PATH = `${path.join(tmp, 'bin')}${path.delimiter}${saved.PATH}`;
  log = path.join(os.tmpdir(), `b21-l3-sol-log-${process.pid}-${Date.now()}.jsonl`);
  process.env.FAKE_CODEX_LOG = log;
  delete process.env.FAKE_ADVICE; delete process.env.FAKE_STDERR; delete process.env.UKIT_SOL_ADVISOR;
});
afterEach(() => { process.env = saved; fs.rmSync(tmp, { recursive: true, force: true }); fs.rmSync(log, { force: true }); });

const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const ask = (over = {}) => adv.runAdvise({ projectRoot: tmp, sessionId: SID, stage: 'implementation', question: 'Is this right?', ownerStop: () => false, ...over });
const cfg = (o) => { fs.mkdirSync(path.join(tmp, '.ukit/storage'), { recursive: true }); fs.writeFileSync(path.join(tmp, '.ukit/storage/config.json'), JSON.stringify({ solReview: o })); };
const item = (title, kind = 'concern') => ({ kind, title, why: 'w', evidence: 'src/a.js:1', fix: 'f', confidence: 'confirmed' });
const FOUR = ['Parser misses null check on header', 'CSV export lacks the title row', 'Retry loop never terminates on 500', 'Logger writes the bearer value'];
const git = (...a) => execFileSync('git', a, { cwd: tmp, encoding: 'utf8' });

describe('V5-07 Sol advisor: custom settings, ownership, candidate binding and reporting', () => {
  it('[V5-07:120] custom solReview settings shape the real call and the finding response; ownership keeps an unverified caller from changing findings', async () => {
    cfg({ reviewerModel: 'team-sol-x', advisor: { effort: 'low', maxNotes: 2 } });
    process.env.FAKE_ADVICE = JSON.stringify({ assessment: 'adjust', summary: 's', items: FOUR.map((t) => item(t)) });
    const r = await ask();
    expect(r.status).toBe('done');
    const argv = calls()[0].argv;
    expect(argv[argv.indexOf('--model') + 1]).toBe('team-sol-x');
    expect(argv).toContain('model_reasoning_effort=low');
    // custom maxNotes=2 limits the finding response; the rest is dropped as budget (default 8 would keep all four)
    expect(r.items).toHaveLength(2);
    expect(r.dropped.filter((d) => d.reason === 'budget')).toHaveLength(2);
    const fid = r.items[0].id;
    // ownership: without a host session id the caller can neither resolve nor dismiss findings
    for (const sessionId of [undefined, 'default']) {
      const u = await ask({ sessionId, resolve: [fid], question: '' });
      expect(u.status).toBe('usage');
      expect(u.reason).toMatch(/session-unverified/);
    }
    expect(adv.readAdvisorLedger(tmp, SID, 'session').findings.find((f) => f.id === fid).status).toBe('open');
    // the verified owner can
    await ask({ resolve: [fid], question: '' });
    expect(adv.readAdvisorLedger(tmp, SID, 'session').findings.find((f) => f.id === fid).status).toBe('resolved');
  });

  it('[V5-07:150] a changed custom setting is part of the revision applicability (the same question under a new config is a fresh call, never the old answer) and a caller without the owning session id never receives the cached answer of that session', async () => {
    cfg({ advisor: { maxNotes: 2 } });
    const a = await ask();
    const b = await ask();
    expect(a.cached).toBeUndefined();
    expect(b.cached).toBe(true);
    expect(calls()).toHaveLength(1);
    cfg({ advisor: { maxNotes: 3 } });
    const c = await ask();
    expect(c.cached).toBeUndefined();
    expect(calls()).toHaveLength(2);
    expect(calls()[1].input).toMatch(/advisor config: model=unic-sol effort=high repoAccess=false timeoutMs=300000 maxNotes=3/);
    expect((await ask()).cached).toBe(true);
    const anon = await ask({ sessionId: undefined });
    expect(anon.cached).toBeUndefined();
    expect(calls()).toHaveLength(3);
  });

  it('[V5-07:279] the packet is bound to the exact candidate: a new commit or a dirty edit changes the bound rev and forces a fresh call carrying the new diff', async () => {
    await ask();
    const head1 = git('rev-parse', 'HEAD').trim();
    const in1 = calls()[0].input;
    const rev1 = in1.match(/^rev: (\S+)$/m)[1];
    expect(rev1.startsWith(head1.slice(0, 8))).toBe(true);
    expect(in1).toContain(`git HEAD: ${head1}`);
    // dirty edit: same HEAD, different diff hash -> new rev, packet carries the change
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 2; // EDIT-MARKER\n');
    const r2 = await ask();
    expect(r2.cached).toBeUndefined();
    const in2 = calls()[1].input;
    const rev2 = in2.match(/^rev: (\S+)$/m)[1];
    expect(rev2.slice(0, 8)).toBe(rev1.slice(0, 8));
    expect(rev2).not.toBe(rev1);
    expect(in2).toContain('EDIT-MARKER');
    // commit: HEAD changes -> new rev prefix
    git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qam', 'c2');
    await ask();
    const in3 = calls()[2].input;
    const head2 = git('rev-parse', 'HEAD').trim();
    expect(head2).not.toBe(head1);
    expect(in3.match(/^rev: (\S+)$/m)[1].startsWith(head2.slice(0, 8))).toBe(true);
    expect(adv.readAdvisorLedger(tmp, SID, 'session').calls.map((c) => c.rev)).toEqual([rev1, rev2, in3.match(/^rev: (\S+)$/m)[1]]);
  });

  it('[V5-07:388] reporting distinguishes a live model answer from a cached replay, and neither one is reported as approval or a gate', async () => {
    const live = await ask();
    const replay = await ask();
    expect(calls()).toHaveLength(1);
    const tl = adv.renderAdvice(live); const tr = adv.renderAdvice(replay);
    expect(tl).not.toMatch(/cached/);
    expect(tr).toMatch(/\(cached: same question, unchanged state — no new model call\)/);
    for (const t of [tl, tr]) expect(t).toMatch(/Advisory critique only \(optional\) — not the independently required review\/completion gate/);
  });

  it('[V5-07:387] owner STOP refuses new advisor work with no model call; an unavailable reviewer is reported as not approval and tells the agent to continue the independent work', async () => {
    const stop = await ask({ ownerStop: () => true });
    expect(stop).toMatchObject({ status: 'failed', reason: 'owner-stop: the user said STOP — no new advisor work' });
    expect(calls()).toHaveLength(0);
    process.env.FAKE_STDERR = 'Error: 429 rate limit / quota exceeded';
    const un = await ask();
    expect(un).toMatchObject({ status: 'unavailable', unavailableReason: 'quota' });
    expect(calls()).toHaveLength(1);
    expect(adv.renderAdvice(un)).toMatch(/unavailable \[quota\].*This is NOT approval — continue the independent work/);
  });
  it('[V5-07:449] affected advice is re-run (fresh model call, never the cached answer) after a source change, after material owner steering and after integration into a new commit; an unchanged state replays', async () => {
    const say = (text) => journal.recordPrompt({ projectRoot: tmp, sessionKey: SID, sessionId: SID, text, origin: 'user' });
    await say('Add CSV export.');
    await ask();
    expect((await ask()).cached).toBe(true);
    expect(calls()).toHaveLength(1);
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 3;\n'); // source change
    expect((await ask()).cached).toBeUndefined();
    expect(calls()).toHaveLength(2);
    await say('Also export as TSV, not only CSV.'); // owner steering
    expect((await ask()).cached).toBeUndefined();
    expect(calls()).toHaveLength(3);
    expect(calls()[2].input).toContain('Also export as TSV, not only CSV.');
    git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qam', 'integrate'); // integration
    expect((await ask()).cached).toBeUndefined();
    expect(calls()).toHaveLength(4);
    expect((await ask()).cached).toBe(true);
    expect(calls()).toHaveLength(4);
  });
});
