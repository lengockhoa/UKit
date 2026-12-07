// V5-07: Sol finding lifecycle against the real advisor module with a stubbed `codex` on PATH.
// Replay keeps resolved findings resolved, a changed candidate is re-reviewed, unavailable is truthful,
// and the distinct ukit:advisor output contract is untouched.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve('.');
const RT = path.join(ROOT, 'template_project/.claude/ukit/runtime');
const adv = await import(pathToFileURL(path.join(RT, 'sol-advisor.mjs')).href);

const FAKE = `#!/usr/bin/env node
const fs = require('fs');
const a = process.argv.slice(2);
const val = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  fs.appendFileSync(process.env.FAKE_CODEX_LOG, JSON.stringify({ input }) + '\\n');
  if (process.env.FAKE_CODEX_MODE === 'quota') { console.error('429 rate limit: quota exceeded'); process.exit(1); }
  fs.writeFileSync(val('-o'), process.env.FAKE_ADVICE);
});
`;
const item = (kind, title) => ({ kind, title, why: 'w', evidence: 'e', fix: 'f', confidence: 'confirmed' });
const advice = (items, assessment = 'adjust') => JSON.stringify({ assessment, summary: 's', items });
const SID = 'sess-life';

let tmp; let saved; let log;
beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-sollife-')));
  fs.mkdirSync(path.join(tmp, 'bin')); fs.mkdirSync(path.join(tmp, 'src'));
  fs.writeFileSync(path.join(tmp, 'bin/codex'), FAKE, { mode: 0o755 });
  fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 1;\n');
  const g = (...x) => execFileSync('git', x, { cwd: tmp, stdio: 'ignore' });
  g('init', '-q'); g('add', '.'); g('-c', 'user.email=a@b', '-c', 'user.name=t', 'commit', '-qm', 'i');
  saved = { ...process.env };
  process.env.PATH = `${path.join(tmp, 'bin')}${path.delimiter}${saved.PATH}`;
  log = path.join(os.tmpdir(), `ukit-sollife-log-${process.pid}-${Date.now()}.jsonl`);
  process.env.FAKE_CODEX_LOG = log;
  delete process.env.FAKE_CODEX_MODE; delete process.env.UKIT_SOL_ADVISOR;
});
afterEach(() => { process.env = saved; fs.rmSync(tmp, { recursive: true, force: true }); fs.rmSync(log, { force: true }); });

const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const ask = (over = {}) => adv.runAdvise({ projectRoot: tmp, sessionId: SID, stage: 'implementation', question: 'Is this right?', ownerStop: () => false, ...over });
const findings = () => adv.readAdvisorLedger(tmp, SID, 'session').findings;

describe('V5-07 Sol finding lifecycle', () => {
  it('replay of an unchanged state keeps a resolved critical finding resolved and uses the cache', async () => {
    process.env.FAKE_ADVICE = advice([item('critical', 'Race in the writer')]);
    const r1 = await ask();
    const id = r1.items[0].id;
    const rev1 = findings()[0].binding.rev;
    // Reviewer still repeats the same finding: it must not come back as open.
    const r2 = await ask({ resolve: [id] });
    expect(r2.items).toEqual([]);
    expect(findings()[0]).toMatchObject({ id, status: 'resolved' });
    expect(calls()).toHaveLength(2);
    const r3 = await ask({});
    expect(r3.cached).toBe(true);
    expect(calls()).toHaveLength(2);
    expect(findings()[0]).toMatchObject({ id, status: 'resolved' });
    expect(findings()[0].binding.rev).toBe(rev1);
  });

  it('a changed candidate gets a fresh review; the resolved finding is listed for re-check, and reopens if re-raised', async () => {
    process.env.FAKE_ADVICE = advice([item('critical', 'Race in the writer')]);
    const id = (await ask()).items[0].id;
    const rev1 = findings()[0].binding.rev;
    await ask({ resolve: [id] });
    await ask({}); // cached
    const before = calls().length;
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 2; // changed\n');
    const r = await ask({});
    expect(r.cached).toBeUndefined();
    expect(calls()).toHaveLength(before + 1);
    const input = calls().at(-1).input;
    expect(input).toMatch(new RegExp(`${id} \\[critical, RESOLVED\\] \\(raised on ${rev1.replace(/\+/g, '\\+')}, current [^)]*re-check`));
    // Re-raised on the new revision: shown as open again, bound to the new revision.
    expect(r.items.map((i) => i.id)).toEqual([id]);
    expect(findings()[0]).toMatchObject({ id, status: 'open' });
    expect(findings()[0].binding.rev).not.toBe(rev1);
  });

  it('dismiss with a note persists and survives a replay', async () => {
    process.env.FAKE_ADVICE = advice([item('concern', 'Consider caching layer')]);
    const id = (await ask()).items[0].id;
    const rec = await ask({ question: '', dismiss: [id], note: 'out of scope per owner' });
    expect(rec.status).toBe('recorded');
    await ask({});
    expect(findings()[0]).toMatchObject({ id, status: 'dismissed', note: 'out of scope per owner' });
    expect(calls().at(-1).input).toContain('REJECTED by primary with evidence: out of scope per owner');
    const again = await ask({});
    expect(again.items).toEqual([]);
    expect(findings()[0].status).toBe('dismissed');
  });

  it('an unavailable reviewer is reported truthfully: never done/approved, exit non-zero, nothing resolved', async () => {
    process.env.FAKE_ADVICE = advice([item('critical', 'Race in the writer')]);
    const id = (await ask()).items[0].id;
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 3;\n');
    process.env.FAKE_CODEX_MODE = 'quota';
    const r = await ask({});
    expect(r).toMatchObject({ status: 'unavailable', unavailableReason: 'quota' });
    expect(r.reason).toMatch(/^quota/);
    expect(r.assessment).toBeUndefined();
    expect(adv.renderAdvice(r)).toMatch(/unavailable[\s\S]*NOT approval/);
    expect(findings()[0]).toMatchObject({ id, status: 'open' });
    // CLI contract: non-zero exit, output says NOT approval.
    const cli = spawnSync('node', [path.join(RT, 'sol-review.mjs'), 'advise', '--root', tmp, '--question', 'again?', '--json'],
      { env: { ...process.env, CLAUDE_CODE_SESSION_ID: SID }, encoding: 'utf8' });
    expect(cli.status).toBe(3);
    expect(JSON.parse(cli.stdout)).toMatchObject({ status: 'unavailable', unavailableReason: 'quota' });
    // Missing CLI entirely.
    process.env.PATH = path.dirname(process.execPath);
    const m = await ask({ question: 'no cli' });
    expect(m).toMatchObject({ status: 'unavailable', unavailableReason: 'no-cli' });
    expect(m.reason).toMatch(/codex-unavailable/);
  });

  it('keeps the ukit:advisor output contract: sol-review neither shares its path nor edits its skill', () => {
    const skill = fs.readFileSync(path.join(ROOT, 'template_user/codex/skills/ukit-advisor/SKILL.md'), 'utf8');
    expect(skill).toMatch(/^name: ukit-advisor$/m);
    expect(skill).toContain('exactly one copy-ready Vietnamese prompt for Claude Code');
    expect(skill).toContain('# UKit Advisor — tactical coach for a Claude Code session');
    for (const f of ['sol-review.mjs', 'sol-advisor.mjs']) {
      const src = fs.readFileSync(path.join(RT, f), 'utf8');
      expect(src).not.toMatch(/ukit-advisor|codexAdvisor|claude-session-reader/);
    }
    const cli = fs.readFileSync(path.join(ROOT, 'src/cli/commands/advisor.js'), 'utf8');
    expect(cli).not.toMatch(/sol-review|sol-advisor/);
    expect(adv.ADVISOR_SCHEMA_ID).toBe('ukit-sol-advisor/1');
  });
});
