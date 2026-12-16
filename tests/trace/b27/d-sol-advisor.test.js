// @test-size small
// b27 lane D — the Sol advisor (runAdvise: real ledger, real packet builder, real git checkout in a temp project; only
// the external Codex CLI is replaced by an in-process fake that records the packet it was sent and writes its answer):
// finding identity under rewording, malformed/unavailable replies and recovery, candidate change reopening only the
// affected finding, packet scoping of withheld/outside files, and the withheld list surfaced to the owner. 4 cases.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const RT = path.resolve('template_project/.claude/ukit/runtime');
const adv = await import(pathToFileURL(path.join(RT, 'sol-advisor.mjs')).href);

const SID = 'sess-b27d-sol';
const item = (title, over = {}) => ({ kind: 'concern', title, why: 'w', evidence: 'src/a.js line 1', fix: 'f', confidence: 'confirmed', ...over });
let tmp; let packets;
// mode: array of items (valid answer) | 'malformed' | { exit, stderr }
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
const ask = (mode, question, over = {}) => adv.runAdvise({ projectRoot: tmp, sessionId: SID, stage: 'implementation', question, ownerStop: () => false, spawn: reviewer(mode), ...over });
const ledger = (sid = SID) => adv.readAdvisorLedger(tmp, sid, 'session');
const git = (...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: tmp, stdio: 'pipe' });

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b27d-sol-')));
  packets = [];
  fs.mkdirSync(path.join(tmp, 'src'));
  fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(tmp, 'src/b.js'), 'export const b = 1;\n');
  git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'base');
  fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 2;\n'); // a dirty candidate
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('finding quality and identity: rewording, failure injection, recovery', () => {
  it('[V5-07:318] a reworded finding keeps one identity, a different one gets its own, and malformed or unavailable replies change nothing until a later valid answer', async () => {
    const first = await ask([item('Exporter drops empty rows')], 'q1');
    const id = first.items[0].id;
    // rewording (case/punctuation, and a close paraphrase) is the same finding: not a second one, not re-notified.
    const again = await ask([item('EXPORTER drops empty rows!!')], 'q2');
    expect(again.items).toEqual([]);
    expect(again.dropped).toEqual([{ id, reason: 'already-raised' }]);
    const para = await ask([item('Exporter silently drops empty rows')], 'q3');
    expect(para.dropped).toEqual([{ id, reason: 'already-raised' }]);
    expect(ledger().findings.map((f) => f.id)).toEqual([id]);
    // a different concern is a new identity.
    const other = await ask([item('Importer trims header whitespace')], 'q4');
    expect(other.items[0].id).not.toBe(id);
    expect(ledger().findings).toHaveLength(2);
    const snapshot = JSON.stringify(ledger().findings);
    // failure injection: a malformed reply and a quota failure record no finding and change none.
    const bad = await ask('malformed', 'q5');
    expect(bad).toMatchObject({ status: 'failed', reason: 'malformed advisor response (ignored, not approval)' });
    const quota = await ask({ exit: 1, stderr: 'quota exceeded' }, 'q6');
    expect(quota).toMatchObject({ status: 'unavailable', unavailableReason: 'quota' });
    expect(JSON.stringify(ledger().findings)).toBe(snapshot);
    expect(ledger().calls.slice(-2).map((c) => [c.status, c.reason])).toEqual([['failed', 'malformed'], ['failed', 'quota']]);
    // recovery: the next valid answer is recorded and the earlier findings are intact.
    const rec = await ask([item('Totals row miscounted')], 'q7');
    expect(rec.status).toBe('done');
    expect(ledger().findings).toHaveLength(3);
    expect(ledger().findings.find((f) => f.id === id).status).toBe('open');
  });
});

describe('primary decision, code changes and affected verification', () => {
  it('[V5-07:340] a changed candidate reopens only the finding that is re-raised; an unaffected resolved finding stays resolved and an unchanged input replays without a model call', async () => {
    const r1 = await ask([item('Exporter drops empty rows'), item('Importer trims header whitespace')], 'review', { stage: 'review' });
    const [a, b] = r1.items.map((i) => i.id);
    expect(ledger().calls[0].stage).toBe('review');
    expect(ledger().findings.map((f) => f.binding.rev)).toHaveLength(2);
    // unchanged input: replay from the stored answer, no second model call.
    const calls = packets.length;
    const replay = await ask([item('Exporter drops empty rows'), item('Importer trims header whitespace')], 'review', { stage: 'review' });
    expect(replay.cached).toBe(true);
    expect(packets.length).toBe(calls);
    await ask([], '', { resolve: [a, b], note: 'fixed in src/a.js' });
    // material input changes: the candidate is different, the same question is a new call.
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 3; // changed again\n');
    const r2 = await ask([item('Exporter drops empty rows')], 'review', { stage: 'review' });
    expect(r2.cached).toBeUndefined();
    expect(packets.length).toBe(calls + 1);
    // only the re-raised finding reopens, with its cause; the unaffected one stays resolved and usable.
    expect(r2.items.map((i) => [i.id, i.reopenCause])).toEqual([[a, 'candidate-changed']]);
    const after = ledger().findings;
    expect(after.find((f) => f.id === a).status).toBe('open');
    expect(after.find((f) => f.id === b)).toMatchObject({ status: 'resolved', note: 'fixed in src/a.js' });
    // the model-call record links the finding to the call that raised it.
    expect(after.find((f) => f.id === a).history.map((h) => h.event)).toEqual(expect.arrayContaining(['raised', 'reopened']));
  });
});

describe('scoped evidence handoff to the Codex plugin', () => {
  it('[V5-07:270][V5-07:272] the packet names only scoped evidence: outside, sensitive and secret files are withheld and listed, and mutating a file changes the next packet', async () => {
    fs.writeFileSync(path.join(tmp, '.env'), 'API_TOKEN=abc123supersecretvalue\n');
    fs.writeFileSync(path.join(tmp, 'src/c.js'), 'export const key = "AKIAABCDEFGHIJKLMNOP";\n');
    const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b27d-out-')));
    fs.writeFileSync(path.join(outside, 'x.txt'), 'OUTSIDE-MARKER');
    fs.symlinkSync(path.join(outside, 'x.txt'), path.join(tmp, 'src/link.txt'));
    try {
      const files = ['src/b.js', '.env', 'src/c.js', 'src/link.txt', path.join(outside, 'x.txt')];
      await ask([], 'handoff', { files });
      const p = packets[0];
      expect(p).toContain('export const b = 1;');
      for (const leak of ['abc123supersecretvalue', 'AKIAABCDEFGHIJKLMNOP', 'OUTSIDE-MARKER']) expect(p).not.toContain(leak);
      expect(p).toMatch(/\(skipped: [^)]*\.env[^)]*src\/c\.js[^)]*src\/link\.txt[^)]*\)/);
      // packet mutation: a changed in-scope file produces a different packet and a fresh call, not a cache hit.
      fs.writeFileSync(path.join(tmp, 'src/b.js'), 'export const b = 2; // MUTATED-MARKER\n');
      const r = await ask([], 'handoff', { files });
      expect(r.cached).toBeUndefined();
      expect(packets).toHaveLength(2);
      expect(packets[1]).toContain('MUTATED-MARKER');
      expect(packets[0]).not.toContain('MUTATED-MARKER');
    } finally { fs.rmSync(outside, { recursive: true, force: true }); }
  });

  it('[V5-07:270 R2] the advise result and its rendered text list the withheld files to the owner, never their content, and list none when everything was in scope', async () => {
    fs.writeFileSync(path.join(tmp, '.env'), 'API_TOKEN=abc123supersecretvalue\n');
    const clean = await ask([], 'handoff', { files: ['src/b.js'] });
    expect(clean.withheld).toBeUndefined();
    expect(adv.renderAdvice(clean)).not.toContain('Withheld from the reviewer packet');
    const r = await ask([], 'handoff again', { files: ['src/b.js', '.env', '../outside-b27.txt'] });
    expect(r.status).toBe('done');
    expect(r.withheld).toEqual(['.env', '../outside-b27.txt']);
    const shown = adv.renderAdvice(r);
    expect(shown).toContain('Withheld from the reviewer packet');
    expect(shown).toContain('.env, ../outside-b27.txt');
    expect(shown).not.toContain('abc123supersecretvalue');
    expect(shown).not.toContain('src/b.js'); // the packet itself still carries the in-scope file's content
    expect(packets.at(-1)).toContain('export const b = 1;');
    expect(packets.at(-1)).toContain('.env'); // withheld in the packet by name only
  });
});
