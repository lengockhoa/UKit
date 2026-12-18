// @test-size small
// V5-07:309 / V5-10:332 — a Sol disposition (--resolve / --dismiss) is checked against the real findings of this
// session's task before it is reported as recorded: unmatched ids are named and change nothing, and a dismissal
// without its note is refused. Drives runAdvise (real ledger, reviewer replaced by an in-process fake) and the
// sol-review.mjs CLI. 4 cases.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const RT = path.resolve('template_project/.claude/ukit/runtime');
const adv = await import(pathToFileURL(path.join(RT, 'sol-advisor.mjs')).href);

const SID = 'sess-f2-disp';
const OTHER = 'sess-f2-other';
const item = (title) => ({ kind: 'concern', title, why: 'w', evidence: 'src/a.js line 1', fix: 'f', confidence: 'confirmed' });
let tmp; let reviewerCalls;
// The external reviewer (Codex CLI) only: it writes the advice JSON to the -o file the advisor asked for.
const reviewer = (items) => (cmd, args) => {
  reviewerCalls += 1;
  const ch = new EventEmitter(); ch.pid = 0; ch.stderr = new EventEmitter(); ch.kill = () => {};
  ch.stdin = { on() {}, end() { fs.writeFileSync(args[args.indexOf('-o') + 1], JSON.stringify({ assessment: 'adjust', summary: 's', items })); setImmediate(() => ch.emit('close', 0)); } };
  return ch;
};
const ask = (over = {}) => adv.runAdvise({ projectRoot: tmp, sessionId: SID, stage: 'implementation', question: '', ownerStop: () => false, spawn: reviewer([]), ...over });
const raise = async (sid, title) => (await adv.runAdvise({ projectRoot: tmp, sessionId: sid, stage: 'implementation', question: `review ${title}`, ownerStop: () => false, spawn: reviewer([item(title)]) })).items[0].id;
const finding = (sid, id) => adv.readAdvisorLedger(tmp, sid, 'session').findings.find((f) => f.id === id);
const cli = (args) => {
  const r = spawnSync(process.execPath, [path.join(RT, 'sol-review.mjs'), 'advise', ...args, '--root', tmp], { cwd: tmp, encoding: 'utf8', timeout: 20000,
    env: { PATH: process.env.PATH, HOME: tmp, UKIT_HARNESS: 'claude', CLAUDE_CODE_SESSION_ID: SID, CLAUDE_PROJECT_DIR: tmp } });
  return { code: r.status, stdout: r.stdout };
};

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-f2-disp-')));
  fs.mkdirSync(path.join(tmp, 'src'));
  fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 1;\n');
  execFileSync('git', ['init', '-q'], { cwd: tmp });
  reviewerCalls = 0;
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('V5-07:309 resolve is checked against the real finding identity and scope', () => {
  it('[V5-07:309] resolve of an unknown or other-session finding id is reported unmatched and leaves the real findings open', async () => {
    const mine = await raise(SID, 'Exporter drops empty rows');
    const theirs = await raise(OTHER, 'Importer trims headers');
    const unknown = 'F-0badc0de';
    // Only ids that match nothing: not recorded, each id named with the task scope, nothing changed.
    const none = await ask({ resolve: [unknown, theirs] });
    expect(none.status).toBe('unmatched');
    expect(none.reason).toBe(`no finding updated — no such finding for task session in this session (not updated): ${unknown}, ${theirs}`);
    expect(none.disposition).toMatchObject({ taskKey: 'session', updated: [], unchanged: [], unmatched: [unknown, theirs] });
    expect(finding(SID, mine)).toMatchObject({ status: 'open' });
    expect(finding(OTHER, theirs)).toMatchObject({ status: 'open' });
    // Mixed: the matching id is resolved, the foreign one is reported, not counted.
    const mixed = await ask({ resolve: [mine, theirs], note: 'fixed in src/a.js' });
    expect(mixed.status).toBe('recorded');
    expect(mixed.disposition).toMatchObject({ updated: [mine], unmatched: [theirs] });
    expect(mixed.reason).toBe(`findings updated, no advice requested — resolved ${mine}; no such finding for task session in this session (not updated): ${theirs}`);
    expect(finding(SID, mine)).toMatchObject({ status: 'resolved', note: 'fixed in src/a.js' });
    expect(finding(OTHER, theirs)).toMatchObject({ status: 'open' });
    // A repeat is reported as no change, not as a fresh update.
    const again = await ask({ resolve: [mine] });
    expect(again).toMatchObject({ status: 'recorded', disposition: { updated: [], unchanged: [mine], unmatched: [] } });
    expect(again.reason).toBe(`no change, no advice requested — already resolved (no change): ${mine}`);
    // A fully matching request keeps the plain recorded reply.
    const other = await raise(SID, 'Totals row miscounted');
    expect((await ask({ resolve: [other] })).reason).toBe('findings updated, no advice requested');
    expect(reviewerCalls).toBe(3);
  });

  it('[V5-07:309] the CLI prints "Not recorded" and exits 3 for an unmatched id, and names it next to advice', async () => {
    const mine = await raise(SID, 'Exporter drops empty rows');
    const r = cli(['--resolve', 'F-0badc0de']);
    expect(r.code).toBe(3);
    expect(r.stdout).toBe('Not recorded (no finding updated — no such finding for task session in this session (not updated): F-0badc0de).\n');
    expect(finding(SID, mine)).toMatchObject({ status: 'open' });
    // Next to a real advice call the disposition scope is still reported.
    const withQ = await ask({ question: 'anything else?', resolve: ['F-0badc0de'] });
    expect(withQ.status).toBe('done');
    expect(adv.renderAdvice(withQ)).toContain('Disposition: no such finding for task session in this session (not updated): F-0badc0de.');
  });
});

describe('V5-10:332 a review disposition needs its reason and a matching finding', () => {
  it('[V5-10:332] dismiss without a note is refused and changes nothing, even with a resolve or a question', async () => {
    const a = await raise(SID, 'Exporter drops empty rows');
    const b = await raise(SID, 'Totals row miscounted');
    const calls0 = reviewerCalls;
    for (const note of ['', '   ']) {
      const r = await ask({ dismiss: [a], resolve: [b], note, question: 'still right?' });
      expect(r.status).toBe('usage');
      expect(r.reason).toBe(`dismiss-note-required: --dismiss ${a} needs --note "<why>" — a dismissal without its reason is not recorded; nothing was changed`);
    }
    expect(reviewerCalls).toBe(calls0);
    expect(finding(SID, a)).toMatchObject({ status: 'open' });
    expect(finding(SID, a).note).toBeUndefined();
    expect(finding(SID, b)).toMatchObject({ status: 'open' });
    // With the note the dismissal is recorded with its reason in the finding and its history.
    const ok = await ask({ dismiss: [a], note: 'out of scope per owner' });
    expect(ok).toMatchObject({ status: 'recorded', reason: 'findings updated, no advice requested', disposition: { updated: [a] } });
    expect(finding(SID, a)).toMatchObject({ status: 'dismissed', note: 'out of scope per owner' });
    expect(finding(SID, a).history.at(-1)).toMatchObject({ event: 'dismissed', note: 'out of scope per owner' });
    // A noted dismissal of an id this session does not hold is not recorded.
    const foreign = await ask({ dismiss: ['F-0000beef'], note: 'n' });
    expect(foreign).toMatchObject({ status: 'unmatched', disposition: { unmatched: ['F-0000beef'] } });
  });

  it('[V5-10:332] the CLI refuses an unnoted --dismiss with exit 2 and the reason', async () => {
    const a = await raise(SID, 'Exporter drops empty rows');
    const r = cli(['--dismiss', a, '--json']);
    expect(r.code).toBe(2);
    expect(JSON.parse(r.stdout)).toMatchObject({ status: 'usage', reason: expect.stringMatching(/^dismiss-note-required: /) });
    expect(finding(SID, a)).toMatchObject({ status: 'open' });
  });
});
