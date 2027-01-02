import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  readWorkerFinalMessage, parseReviewVerdict, buildReviewRecord, recordWorkerReview,
  readReviewRecords, readDispatchRecords, appendDispatchRecord, buildDispatchRecord,
} from '../../template_project/.claude/ukit/runtime/dispatch-record.mjs';

const dirs = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'wrev-')); dirs.push(d); return d; };
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });
const line = (o) => `${JSON.stringify(o)}\n`;
const asst = (model, text, uuid = 'u1') => line({ type: 'assistant', uuid, message: { model, content: [{ type: 'text', text }] } });
const SHA = 'a'.repeat(64);
const VERDICT = `Reviewed.\nFinal verdict: APPROVED\nCommit: abc1234\nCandidate fingerprint: ${SHA}\nVersion: 5.3.6\n`;

function setup(workerLines, parentLines = '') {
  const d = tmp();
  const parent = path.join(d, 'sess.jsonl');
  fs.writeFileSync(parent, parentLines);
  if (workerLines != null) {
    fs.mkdirSync(path.join(d, 'sess', 'subagents'), { recursive: true });
    fs.writeFileSync(path.join(d, 'sess', 'subagents', 'agent-a1.jsonl'), workerLines);
  }
  return { d, parent, worker: path.join(d, 'sess', 'subagents', 'agent-a1.jsonl') };
}

describe('worker review record', () => {
  it('picks the last non-synthetic assistant message with text', async () => {
    const { worker } = setup(asst('opus', 'first', 'u1') + asst('opus', 'final text', 'u2')
      + asst('<synthetic>', 'noise', 'u3') + line({ type: 'assistant', uuid: 'u4', message: { model: 'opus', content: [] } }));
    const final = await readWorkerFinalMessage(worker);
    expect(final).toMatchObject({ uuid: 'u2', model: 'opus', text: 'final text' });
    expect(final.contentSha256).toBe(crypto.createHash('sha256').update('final text').digest('hex'));
  });

  it('tail read tolerates a torn first line and returns null when nothing qualifies', async () => {
    const big = asst('opus', 'x'.repeat(2000), 'old');
    const { worker } = setup(big + asst('opus', 'tail answer', 'new'));
    expect((await readWorkerFinalMessage(worker, { maxBytes: 600 })).text).toBe('tail answer');
    const none = setup(asst('<synthetic>', 'x'));
    expect(await readWorkerFinalMessage(none.worker)).toBeNull();
    expect(await readWorkerFinalMessage(path.join(none.d, 'missing.jsonl'))).toBeNull();
  });

  it('parses a single verdict with commit, candidate and version', () => {
    expect(parseReviewVerdict(VERDICT)).toEqual({ verdict: 'APPROVED', commit: 'abc1234', candidate: SHA, version: '5.3.6' });
    expect(parseReviewVerdict('**Final verdict:** CHANGES-REQUESTED')).toMatchObject({ verdict: 'CHANGES-REQUESTED', commit: null });
    expect(parseReviewVerdict('Final verdict: APPROVED-WITH-MINOR').verdict).toBe('APPROVED-WITH-MINOR');
  });

  it('fails closed on multiple or missing verdict lines', () => {
    expect(parseReviewVerdict('Final verdict: APPROVED\nFinal verdict: CRITICAL')).toBeNull();
    expect(parseReviewVerdict('Looks good to me')).toBeNull();
    expect(parseReviewVerdict('Final verdict: APPROVED\nVERDICT: CRITICAL')).toBeNull();
  });

  it('rejects malformed or ambiguous verdict lines', () => {
    for (const bad of ['Final verdict: APPROVED-PENDING-CHANGES', 'VERDICT: APPROVED / CHANGES-REQUESTED',
      'Final verdict: APPROVED is not justified', 'VERDICTAPPROVED', 'Final verdict APPROVED']) {
      expect(parseReviewVerdict(bad)).toBeNull();
    }
    expect(parseReviewVerdict('VERDICT: APPROVED\nFinal verdict: CHANGES-REQUESTED — unresolved regression')).toBeNull();
    expect(parseReviewVerdict('Final verdict: APPROVED\nVERDICT - approved?')).toBeNull();
    expect(parseReviewVerdict('**Final verdict**: APPROVED').verdict).toBe('APPROVED');
    expect(parseReviewVerdict('Final verdict: **APPROVED**.').verdict).toBe('APPROVED');
  });

  it('reads the code-reviewer VERDICT block and ignores a pasted template line', () => {
    expect(parseReviewVerdict('## Reviewer Verdict\n\nVERDICT: APPROVED-WITH-MINOR\nCANDIDATE: abcdef1234567 + uncommitted changes'))
      .toMatchObject({ verdict: 'APPROVED-WITH-MINOR', commit: 'abcdef1234567' });
    expect(parseReviewVerdict('VERDICT: changes_requested').verdict).toBe('CHANGES-REQUESTED');
    expect(parseReviewVerdict('VERDICT: critical_block').verdict).toBe('CRITICAL');
    expect(parseReviewVerdict('VERDICT: APPROVED | APPROVED-WITH-MINOR | CHANGES-REQUESTED | CRITICAL')).toBeNull();
  });

  it('computes independence against every executor model', () => {
    const base = { final: { model: 'opus', uuid: 'u', contentSha256: 'h' }, parsed: { verdict: 'APPROVED' } };
    expect(buildReviewRecord({ ...base, executorModel: 'sonnet' }).independent).toBe(true);
    expect(buildReviewRecord({ ...base, executorModel: 'opus' }).independent).toBe(false);
    expect(buildReviewRecord({ ...base, executorModel: ['sol', 'opus'] }).independent).toBe(false);
    expect(buildReviewRecord({ ...base, executorModel: ['sol', 'sonnet'] })).toMatchObject({ independent: true, executorModels: ['sol', 'sonnet'] });
    expect(buildReviewRecord({ ...base, executorModel: null }).independent).toBeNull();
    expect(buildReviewRecord({ ...base, executorModel: [] }).independent).toBeNull();
    const nine = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'opus'];
    expect(buildReviewRecord({ ...base, executorModel: nine })).toMatchObject({ independent: false, executorModels: nine.slice(0, 8) });
    expect(buildReviewRecord({ final: base.final, parsed: null })).toBeNull();
  });

  it('records a review row with all executor models from the parent transcript', async () => {
    const { d, parent } = setup(asst('opus-x', VERDICT, 'm1'),
      asst('sonnet-y', 'hi', 'p1') + asst('<synthetic>', 'x', 'p2') + asst('sol-z', 'later', 'p3'));
    expect(await recordWorkerReview(d, { requestKey: null, parentTranscriptPath: parent, agentId: 'a1', subagentType: 'code-reviewer' })).toBe(true);
    const [row] = await readReviewRecords(d);
    expect(row).toMatchObject({
      kind: 'review', observedModel: 'opus-x', executorModels: ['sonnet-y', 'sol-z'], independent: true, verdict: 'APPROVED',
      commit: 'abc1234', candidate: SHA, version: '5.3.6', messageUuid: 'm1', subagentType: 'code-reviewer', requestKey: null,
    });
  });

  it('marks a reviewer that shares any executor model as not independent', async () => {
    const { d, parent } = setup(asst('opus-x', VERDICT, 'm1'), asst('opus-x', 'a', 'p1') + asst('sol-z', 'b', 'p2'));
    await recordWorkerReview(d, { parentTranscriptPath: parent, agentId: 'a1' });
    expect((await readReviewRecords(d))[0]).toMatchObject({ independent: false, executorModels: ['opus-x', 'sol-z'] });
  });

  it('appends no row for a non-review handback', async () => {
    const { d, parent } = setup(asst('opus', 'just did the work'));
    expect(await recordWorkerReview(d, { parentTranscriptPath: parent, agentId: 'a1' })).toBe(false);
    expect(await readReviewRecords(d)).toEqual([]);
  });

  it('readReviewRecords returns only review rows and readDispatchRecords ignores them', async () => {
    const { d, parent } = setup(asst('opus', VERDICT));
    await appendDispatchRecord(d, buildDispatchRecord({ tierLane: { instruction: 'x', tier: 'smart', mainTier: 'code' } }, { requestKey: 'rk' }));
    await recordWorkerReview(d, { requestKey: 'rk', parentTranscriptPath: parent, agentId: 'a1' });
    expect((await readReviewRecords(d)).map((r) => r.kind)).toEqual(['review']);
    expect((await readDispatchRecords(d)).map((r) => r.kind)).toEqual(['dispatch']);
  });

  it('never throws on a missing transcript or bad input', async () => {
    const { d, parent } = setup(null);
    expect(await recordWorkerReview(d, { parentTranscriptPath: parent, agentId: 'a1' })).toBe(false);
    expect(await recordWorkerReview(d, { parentTranscriptPath: null, agentId: 'a1' })).toBe(false);
    // Traversal id with a valid parent path: the verdict file sits where '../x' would resolve, yet no row is written.
    const t = setup(asst('opus', VERDICT));
    fs.mkdirSync(path.join(t.d, 'sess', 'subagents', 'agent-..'), { recursive: true });
    fs.writeFileSync(path.join(t.d, 'sess', 'subagents', 'agent-..', 'x.jsonl'), asst('opus', VERDICT));
    expect(await recordWorkerReview(t.d, { parentTranscriptPath: t.parent, agentId: '../x' })).toBe(false);
    expect(await readReviewRecords(t.d)).toEqual([]);
    expect(await recordWorkerReview(null, {})).toBe(false);
  });
});
