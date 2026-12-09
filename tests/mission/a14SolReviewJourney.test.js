// A14 (V5-07): master goal + steering prompt + real git diff + Sol advisor (stub codex transport on PATH, no live model)
// -> finding -> remediation -> resolve; asserts the finding lifecycle, timing and reviewer state.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const RT = path.resolve('template_project/.claude/ukit/runtime');
const adv = await import(pathToFileURL(path.join(RT, 'sol-advisor.mjs')).href);
const sol = await import(pathToFileURL(path.join(RT, 'sol-review.mjs')).href);
const journal = await import(pathToFileURL(path.join(RT, 'mission/journal.mjs')).href);

const STUB = `#!/usr/bin/env node
const fs = require('fs');
const a = process.argv.slice(2);
const val = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  if (process.env.STUB_LOG) fs.appendFileSync(process.env.STUB_LOG, JSON.stringify({ input }) + '\\n');
  fs.writeFileSync(val('-o'), process.env.STUB_ADVICE);
});
`;
const SID = 'a14-sess';
const advice = (items, assessment) => JSON.stringify({ assessment, summary: 's', items });
const finding = { kind: 'concern', title: 'parse() lacks a null check', why: 'crash on empty input', evidence: 'src/a.js', fix: 'guard null', confidence: 'confirmed' };

let tmp; let saved; let log;
const git = (...x) => execFileSync('git', ['-c', 'user.email=a@b', '-c', 'user.name=t', ...x], { cwd: tmp, stdio: 'ignore' });
beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-a14-')));
  fs.mkdirSync(path.join(tmp, 'bin')); fs.mkdirSync(path.join(tmp, 'src'));
  fs.writeFileSync(path.join(tmp, 'bin/codex'), STUB, { mode: 0o755 });
  fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const parse = (s) => s.trim();\n');
  fs.writeFileSync(path.join(tmp, 'CLAUDE.md'), '# rules\n- Use yarn.\n');
  git('init', '-q'); git('add', '.'); git('commit', '-qm', 'init');
  saved = { ...process.env };
  process.env.PATH = `${path.join(tmp, 'bin')}${path.delimiter}${saved.PATH}`;
  log = path.join(tmp, 'stub.log'); process.env.STUB_LOG = log;
  delete process.env.UKIT_SOL_ADVISOR;
});
afterEach(() => { process.env = saved; fs.rmSync(tmp, { recursive: true, force: true }); });

const say = (text) => journal.recordPrompt({ projectRoot: tmp, sessionKey: SID, sessionId: SID, text, origin: 'user' });
const ask = (over = {}) => adv.runAdvise({ projectRoot: tmp, sessionId: SID, stage: 'implementation', question: 'Is the diff right?', ownerStop: () => false, ...over });
const sent = () => fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l).input);

describe('A14 Sol advisor journey on a real diff', () => {
  it('sends master + steering + the real diff, surfaces a finding, then remediation and resolve close it', async () => {
    await say('MASTER: make parse() robust. Keep it dependency free.');
    await say('STEERING: also keep the function name parse.');
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const parse = (s) => s.trim().toLowerCase();\n');
    process.env.STUB_ADVICE = advice([finding], 'adjust');
    const r1 = await ask();
    expect(r1.status).toBe('done');
    const input = sent()[0];
    expect(input).toContain('MASTER: make parse() robust');
    expect(input).toContain('STEERING: also keep the function name parse');
    expect(input).toContain('toLowerCase()');
    const id = r1.items[0].id;
    expect(id).toMatch(/^F-[0-9a-f]{8}$/);
    expect(adv.readAdvisorLedger(tmp, SID, 'session').findings[0]).toMatchObject({ id, status: 'open' });
    // remediation by the primary agent, then re-ask with the finding marked resolved
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const parse = (s) => (s == null ? "" : s.trim().toLowerCase());\n');
    process.env.STUB_ADVICE = advice([], 'on-track');
    const r2 = await ask({ question: 'Added the null guard.', resolve: [id] });
    expect(r2.items).toEqual([]);
    expect(sent()[1]).toMatch(new RegExp(`${id} \\[[a-z]+, RESOLVED\\]`));
    expect(sent()[1]).toContain('s == null');
    expect(adv.readAdvisorLedger(tmp, SID, 'session').findings[0]).toMatchObject({ id, status: 'resolved' });
  }, 60000);

  it('status timing and reviewer state come from the recorded finding lifecycle', async () => {
    await say('MASTER: harden parse().');
    process.env.STUB_ADVICE = advice([finding], 'adjust');
    const r1 = await ask();
    const id = r1.items[0].id;
    let st = adv._readAdvisorStateForTest(tmp, SID);
    let t = sol.computeSolTiming(st);
    expect(t.rounds).toHaveLength(1);
    expect(t.remediation[0]).toMatchObject({ id, status: 'open', closedAt: null });
    expect(t.unknown.openFindings).toBe(1);
    expect(sol.reviewerStatus(null).state).toBe('idle');
    process.env.STUB_ADVICE = advice([], 'on-track');
    await ask({ question: 'fixed', resolve: [id] });
    st = adv._readAdvisorStateForTest(tmp, SID);
    t = sol.computeSolTiming(st);
    expect(t.rounds).toHaveLength(2);
    expect(t.remediation[0].status).toBe('resolved');
    expect(t.remediation[0].closedAt).toBeTruthy();
    expect(t.unknown.openFindings).toBe(0);
    expect(t.remediation[0].ms).toBeGreaterThanOrEqual(0);
    expect(t.totalMs).not.toBeNull();
  }, 60000);
});
