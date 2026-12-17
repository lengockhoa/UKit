// @test-size small
// b29 lane D3 (sol rows): legitimate custom settings in the project's real `.ukit/storage/config.json`
// (`solReview.*`, read by the advisor's own readAdvisorConfig at the runAdvise entry) stay effective
// along sol-review command resolution (the spawned reviewer command) and task intake (call records);
// the review operation is bound to the original root Goal (this session's first journaled prompt) and
// controller (engine + session ledger key); and stored advice copies are rechecked — a changed advisor
// config or a changed candidate never replays an answer produced under the old one. The reviewer is a
// deterministic fake spawn (the real reviewer is an external service; nothing gateway-derived is
// asserted). 3 cases.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const RT = path.resolve('template_project/.claude/ukit/runtime');
const adv = await import(pathToFileURL(path.join(RT, 'sol-advisor.mjs')).href);

const SID = 'sess-b29d3-sol';
const item = (title, over = {}) => ({ kind: 'concern', title, why: 'w', evidence: 'src/a.js line 1', fix: 'f', confidence: 'confirmed', ...over });
let tmp; let packets; let spawnArgs; let answers;
const reviewer = (mode) => (cmd, args) => {
  spawnArgs.push(args);
  const ch = new EventEmitter(); ch.pid = 0; ch.stderr = new EventEmitter(); ch.kill = () => {};
  ch.stdin = {
    on() {},
    end(text) {
      packets.push(String(text));
      fs.writeFileSync(args[args.indexOf('-o') + 1], JSON.stringify({ assessment: 'adjust', summary: 's', items: Array.isArray(mode) ? mode : [] }));
      setImmediate(() => ch.emit('close', 0));
    },
  };
  return ch;
};
const ask = (question, over = {}) => adv.runAdvise({
  projectRoot: tmp, sessionId: SID, stage: 'review', question, ownerStop: () => false,
  spawn: reviewer(answers.shift() ?? []), ...over,
});
// readAdvisorLedger(root, sid, taskKey) takes the already-computed (engine, session) ledger key.
const ledger = (sid = SID, taskKey = 'session', engine = 'claude') => adv.readAdvisorLedger(tmp, adv.ledgerKey(engine, sid), taskKey);
const setConfig = (partial) => {
  fs.mkdirSync(path.join(tmp, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(tmp, '.ukit', 'storage', 'config.json'), JSON.stringify(partial, null, 2));
};
const git = (...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: tmp, stdio: 'pipe' });

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b29d3-sol-')));
  packets = []; spawnArgs = []; answers = [];
  fs.mkdirSync(path.join(tmp, 'src'));
  fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 1;\n');
  git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'base');
  fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 2;\n'); // dirty candidate rev
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('b29 D3: sol-review custom settings, binding and stored-copy recheck', () => {
  it('[V5-01:059] custom solReview settings from config.json resolve the reviewer command and govern task intake: model/effort land in the spawned command, maxNotes caps findings, disabled refuses, and the call record intakes stage/question/task', async () => {
    // the custom command resolution: reviewerModel and advisor.effort from config.json are exactly
    // what the spawned reviewer command carries.
    setConfig({ solReview: { enabled: true, reviewerModel: 'custom-sol-x', advisor: { effort: 'low', maxNotes: 1 } } });
    answers.push([item('finding one'), item('finding two')]);
    const r1 = await ask('review the export path');
    expect(r1.status).toBe('done');
    const args = spawnArgs[0].join(' ');
    expect(args).toContain('--model custom-sol-x');
    expect(args).toContain('model_reasoning_effort=low');
    expect(args).toContain('--sandbox read-only');
    // task intake: the call record carries stage, the scrubbed question, the request hash and the
    // candidate binding; the emission guard applied maxNotes=1 to the returned findings.
    const call = ledger().calls.at(-1);
    expect(call).toMatchObject({ stage: 'review', status: 'done', question: 'review the export path' });
    expect(call.requestHash).toBeTruthy();
    expect(call.rev).toBeTruthy();
    expect(r1.items.map((x) => x.title)).toEqual(['finding one']);
    // the note-budget emission guard trims the least valuable non-critical tail.
    expect(r1.dropped).toEqual([{ id: expect.any(String), reason: 'budget' }]);
    // ownership protection at intake: a custom reviewerModel is validated — an alias-shaped value is
    // used, a malformed one falls back to the default; and disabling the advisor refuses the command.
    setConfig({ solReview: { enabled: true, reviewerModel: 'not a valid alias!' } });
    answers.push([]);
    await ask('second question');
    expect(spawnArgs.at(-1).join(' ')).toContain('--model unic-sol');
    setConfig({ solReview: { enabled: false } });
    answers.push([]);
    const off = await ask('third question');
    expect(off).toMatchObject({ status: 'failed', reason: 'disabled (solReview.enabled/advisor.enabled=false)' });
    expect(spawnArgs).toHaveLength(2); // no reviewer command was spawned
  });

  it('[V5-07:044] the review operation is bound to the original root Goal (this session\'s first journaled prompt) and to its controller (engine+session): the packet carries the root goal and the binding rev, another engine\'s controller never sees or changes the findings', async () => {
    const { recordPrompt } = await import(pathToFileURL(path.join(RT, 'mission', 'journal.mjs')).href);
    setConfig({ solReview: { enabled: true, reviewerModel: 'custom-sol-x' } });
    // the original root Goal: this session's first journaled owner prompt.
    const rootGoal = 'Implement the CSV exporter in src/export.js and verify it';
    await recordPrompt({ projectRoot: tmp, sessionKey: SID, sessionId: SID, origin: 'user', engine: 'claude', text: rootGoal });
    answers.push([item('Exporter drops empty rows')]);
    const r1 = await ask('review the export path');
    expect(r1.status).toBe('done');
    // the reviewer packet is bound to the root goal and the candidate: the goal text and the
    // CANDIDATE REVISION block (rev/head/diff sha) are in the packet the reviewer actually received.
    expect(packets[0]).toContain(rootGoal);
    expect(packets[0]).toContain('# CANDIDATE REVISION (the exact state this review is bound to)');
    expect(packets[0]).toMatch(/rev: [0-9a-f]{8}\+/);
    // controller binding: the finding is filed under this engine+session only — the same id string on
    // another engine neither sees it nor can resolve it.
    const id = r1.items[0].id;
    expect(ledger().findings.map((f) => f.id)).toContain(id);
    expect(ledger(SID, 'session', 'codex')?.findings ?? []).toHaveLength(0);
    const foreign = await adv.runAdvise({ projectRoot: tmp, sessionId: SID, stage: 'review', question: '', ownerStop: () => false, spawn: reviewer([]), engine: 'codex', resolve: [id], note: 'foreign controller binding attempt' });
    // the id matches nothing in the codex engine's ledger — it is reported unmatched, not applied.
    expect(foreign).toMatchObject({ status: 'unmatched' });
    expect(ledger().findings.find((f) => f.id === id).status).toBe('open');
    // and the binding is to the CURRENT candidate: a new commit changes the binding rev, so the same
    // question is bound to a different revision (stored answer not reused for the new candidate).
    const revBefore = ledger().calls.at(-1).rev;
    git('add', '-A'); git('commit', '-qm', 'candidate change');
    answers.push([]);
    const r2 = await ask('review the export path');
    expect(r2.cached).toBeUndefined();
    expect(ledger().calls.at(-1).rev).not.toBe(revBefore);
    expect(ledger().calls.at(-1).rev.startsWith(git('rev-parse', 'HEAD').toString().trim().slice(0, 8))).toBe(true);
  });

  it('[V5-07:056] stored advice copies are rechecked against current behavior: an identical re-ask replays the stored answer, but a changed advisor config or candidate produces a NEW call with a new answer', async () => {
    setConfig({ solReview: { enabled: true, reviewerModel: 'custom-sol-x', advisor: { effort: 'high' } } });
    answers.push([item('first answer finding')]);
    const first = await ask('review the export path');
    expect(first.status).toBe('done');
    expect(first.cached).toBeUndefined();
    const firstCallId = first.callId;
    // the identical re-ask (same question, unchanged candidate, unchanged config) replays the stored answer.
    const replay = await ask('review the export path');
    expect(replay).toMatchObject({ status: 'done', cached: true, callId: firstCallId });
    expect(spawnArgs).toHaveLength(1);
    // stored-copy recheck vs the sol-review command configuration: a changed advisor config is part
    // of the environment the answer came from — the stored copy is NOT reused; a new call runs and
    // its (different) answer is recorded.
    setConfig({ solReview: { enabled: true, reviewerModel: 'custom-sol-x', advisor: { effort: 'low' } } });
    answers.push([item('second answer finding')]);
    const afterCfg = await ask('review the export path');
    expect(afterCfg.status).toBe('done');
    expect(afterCfg.cached).toBeUndefined();
    expect(afterCfg.callId).not.toBe(firstCallId);
    expect(afterCfg.items.map((x) => x.title)).toEqual(['second answer finding']);
    expect(spawnArgs).toHaveLength(2);
    const calls = ledger().calls.filter((c) => c.status === 'done');
    expect(calls).toHaveLength(2);
    expect(calls[0].requestHash).not.toBe(calls[1].requestHash);
    // recheck vs the final candidate: the same config again but a new commit never replays either copy.
    git('add', '-A'); git('commit', '-qm', 'candidate change 2');
    answers.push([]);
    const afterHead = await ask('review the export path');
    expect(afterHead.cached).toBeUndefined();
    expect(ledger().calls.filter((c) => c.status === 'done')).toHaveLength(3);
  });
});
