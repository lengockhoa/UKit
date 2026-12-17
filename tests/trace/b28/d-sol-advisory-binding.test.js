// @test-size small
// b28 lane D2 — the Sol advisor binds a reviewer suggestion only through the owner or an authorized change:
// a raised suggestion is advisory (ledger status 'open', nothing else changes), an equal re-raise cannot bind it,
// only an owner disposition (resolve, with a verified session) records the binding, an unverified session is
// refused, and a candidate-revision change is the authorized event that reopens it. The call ledger captures the
// candidate rev, scrubbed inputs and the terminal disposition for each review call. 2 cases.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const RT = path.resolve('template_project/.claude/ukit/runtime');
const adv = await import(pathToFileURL(path.join(RT, 'sol-advisor.mjs')).href);

const SID = 'sess-b28d-sol';
const item = (title, over = {}) => ({ kind: 'concern', title, why: 'w', evidence: 'src/a.js line 1', fix: 'f', confidence: 'confirmed', ...over });
let tmp; let packets;
const reviewer = (mode) => (cmd, args) => {
  const ch = new EventEmitter(); ch.pid = 0; ch.stderr = new EventEmitter(); ch.kill = () => {};
  ch.stdin = {
    on() {},
    end(text) {
      packets.push(String(text));
      if (Array.isArray(mode)) fs.writeFileSync(args[args.indexOf('-o') + 1], JSON.stringify({ assessment: 'adjust', summary: 's', items: mode }));
      else if (mode === 'malformed') fs.writeFileSync(args[args.indexOf('-o') + 1], '{not json');
      setImmediate(() => {
        if (mode && mode.exit) ch.stderr.emit('data', mode.stderr);
        ch.emit('close', mode && mode.exit ? mode.exit : 0);
      });
    },
  };
  return ch;
};
const ask = (mode, question, over = {}) => adv.runAdvise({ projectRoot: tmp, sessionId: SID, stage: 'review', question, ownerStop: () => false, spawn: reviewer(mode), ...over });
const ledger = (sid = SID, taskKey = 'session') => adv.readAdvisorLedger(tmp, sid, taskKey);
const git = (...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: tmp, stdio: 'pipe' });

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b28d-sol-')));
  packets = [];
  fs.mkdirSync(path.join(tmp, 'src'));
  fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 1;\n');
  git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'base');
  fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 2;\n'); // dirty candidate rev 1
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('advisory until the owner or an authorized decision binds it', () => {
  it('[V5-01:167] a reviewer suggestion stays advisory (open) and only an owner disposition binds it: equal re-raise cannot, an unverified session may not resolve it, and only a changed candidate reopens it', async () => {
    const r1 = await ask([item('Exporter drops empty rows')], 'review the export path');
    expect(r1.status).toBe('done');
    const id = r1.items[0].id;
    // advisory: recorded as open, with its binding to the candidate it was observed on.
    let f = ledger().findings.find((x) => x.id === id);
    expect(f).toMatchObject({ status: 'open', kind: 'concern' });
    expect(f.binding.rev).toBeTruthy();
    // the reviewer alone cannot bind it: the same suggestion again is dropped, status stays open.
    const again = await ask([item('Exporter drops empty rows')], 'a new question, same finding');
    expect(again.dropped).toEqual([{ id, reason: 'already-raised' }]);
    expect(ledger().findings.find((x) => x.id === id).status).toBe('open');
    // an unverified session (no host identity) may never change another session's findings.
    const foreign = await adv.runAdvise({ projectRoot: tmp, sessionId: 'default', stage: 'review', question: '', ownerStop: () => false, spawn: reviewer([]), resolve: [id], note: 'self-binding attempt' });
    expect(foreign).toMatchObject({ status: 'usage' });
    expect(String(foreign.reason)).toContain('session-unverified');
    expect(ledger().findings.find((x) => x.id === id).status).toBe('open');
    // the actual owner binds it: resolve records the disposition with its reason.
    const owner = await ask([], '', { resolve: [id], note: 'owner decision: fixed in src/a.js' });
    expect(owner.status).toBe('recorded');
    expect(owner.disposition.updated).toEqual([id]);
    f = ledger().findings.find((x) => x.id === id);
    expect(f).toMatchObject({ status: 'resolved', note: 'owner decision: fixed in src/a.js' });
    // while bound, a re-raise on the unchanged candidate stays dropped (already-resolved).
    const held = await ask([item('Exporter drops empty rows')], 'same question again');
    expect(held.dropped).toEqual([{ id, reason: 'already-resolved' }]);
    // authorized decision (the candidate changed): the binding is re-examined and the finding reopens.
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 3; // changed\n');
    const r2 = await ask([item('Exporter drops empty rows')], 're-review after the change');
    expect(r2.items).toEqual([expect.objectContaining({ id, reopenCause: 'candidate-changed' })]);
    expect(ledger().findings.find((x) => x.id === id).status).toBe('open');
    expect(ledger().findings.find((x) => x.id === id).history.map((h) => h.event)).toEqual(expect.arrayContaining(['raised', 'resolved', 'reopened']));
  });

  it('[V5-10:333] the ledger call record captures the candidate, scrubbed inputs and the terminal result of each review call', async () => {
    const ok = await ask([item('Exporter drops empty rows')], 'review the export path');
    expect(ok.status).toBe('done');
    const call = ledger().calls[0];
    expect(call).toMatchObject({ status: 'done', stage: 'review', assessment: 'adjust' });
    // candidate: the call is bound to the revision it reviewed (rev) and its input fingerprint.
    expect(call.rev).toBeTruthy();
    expect(typeof call.requestHash).toBe('string');
    expect(call.requestHash.length).toBeGreaterThan(8);
    // inputs: the question is recorded scrubbed, no raw secret path; the packet byte size is captured.
    expect(call.question).toBe('review the export path');
    expect(Number.isFinite(call.bytes)).toBe(true);
    // terminal disposition: the recorded result holds the items and the drop decisions.
    expect(call.result.items).toHaveLength(1);
    expect(call.result.items[0].id).toBe(ok.items[0].id);
    expect(Array.isArray(call.result.dropped)).toBe(true);
    // a terminal failure is recorded with its reason too (same shape, different disposition).
    const bad = await ask('malformed', 'second question');
    expect(bad.status).toBe('failed');
    const fail = ledger().calls.find((c) => c.id !== call.id);
    expect(fail).toMatchObject({ status: 'failed', reason: 'malformed', stage: 'review' });
    expect(fail.rev).toBeTruthy();
    // host scoping: a different engine sharing the same id string reads its own ledger, never this one's findings.
    const other = await adv.runAdvise({ projectRoot: tmp, sessionId: SID, engine: 'codex', stage: 'review', question: 'review the export path', ownerStop: () => false, spawn: reviewer([]) });
    expect(other.status).toBe('done');
    expect(other.items).toEqual([]);
    expect(ledger().findings).toHaveLength(1); // the codex-side answer did not touch the claude ledger's finding
  });
});
