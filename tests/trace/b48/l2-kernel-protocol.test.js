// UVE:591: the exchange between the Rust kernel and the test adapters. A real project, the real kernel binary and the shipped runner:
// the kernel names the tests, the batch requests carry exactly those, the receipts answer them, and only then does the kernel move on.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NATIVE_ERROR_CODES, NATIVE_PROTOCOL_V2, NATIVE_STATUSES, negotiateNativeProtocol, runNativeOp, runNativeOpV2 } from '../../../template_project/.claude/ukit/index/lib/native.mjs';
import { commitImpactCheckpoint, projectId } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { PROTOCOL_VERSION, validateRequest, validateResponse } from '../../../template_project/.claude/ukit/index/uve-worker-protocol.mjs';
import { resolveHostBinary } from '../../native/helpers/hostBinary.js';
import { A, O, openGate, passed, t } from './l1-kit.js';

const bin = resolveHostBinary();
const native = { env: { ...process.env, UKIT_NATIVE_BIN: bin ?? '' } };
const SUBJECT = t("import { subject } from '../src/subject.js';", 'subject');
const open = [];
let p; let red; let green; let asked;
/** The batch requests and receipts one run left behind. */
const batches = (body) => {
  const dir = p.runDir(body);
  return fs.readdirSync(dir).filter((d) => d.startsWith('batch-')).map((d) => { const json = (f) => JSON.parse(fs.readFileSync(path.join(dir, d, f), 'utf8')); return { request: json('request.json'), receipt: json('batch.json').receipt }; });
};
const kernelAsks = async () => { const { body } = await p.json(['plan', '--changed']); return body.plan; };

describe.skipIf(!bin)('UVE:591 the kernel and the adapters', () => {
  beforeAll(async () => {
    p = await passed({ [A]: SUBJECT }, undefined, open);
    await openGate(p); await p.refresh(); await p.pass();
    await p.edit({ 'src/subject.js': 'export const subject = 0;\n' });
    asked = await kernelAsks();
    red = (await p.json(['run', '--changed'])).body; red.after = await kernelAsks();
    await p.edit({ 'src/subject.js': 'export const subject = 2;\n' });
    green = (await p.json(['run', '--changed'])).body; green.after = await kernelAsks();
  }, 240_000);
  afterAll(async () => { for (const x of open) await x.cleanup?.(); });

  it('UVE:591 both ends speak a negotiated version with the same statuses and error codes', async () => {
    const hs = await runNativeOp('handshake', {}, { timeoutMs: 10_000, ...native });
    expect(hs.value.protocols).toContain(NATIVE_PROTOCOL_V2);
    expect(hs.value.statuses).toEqual([...NATIVE_STATUSES]); expect(hs.value.errorCodes).toEqual([...NATIVE_ERROR_CODES]);
    expect((await negotiateNativeProtocol(native)).version).toBe(NATIVE_PROTOCOL_V2);
    const no = await runNativeOpV2('start-tests', {}, { candidateId: 'c1', requestId: 'r1', ...native }); // the kernel runs no tests and says so
    expect([no.ok, no.reason, no.requestId, no.candidateId]).toEqual([false, 'unknown-op', 'r1', 'c1']);
  });
  it('UVE:591 the kernel names the test, and the request to the adapter carries that test under the same candidate and project', () => {
    expect([asked.files[A].status, asked.files[O].status]).toEqual(['required', 'unaffected']);
    const [b, ...more] = batches(red); expect(more).toEqual([]);
    expect(b.request.protocol).toBe(PROTOCOL_VERSION); expect(validateRequest(b.request)).toEqual({ ok: true, errors: [] });
    expect(b.request.tests).toEqual([A]); expect(b.request.adapter).toBe('vitest');
    expect(b.request.candidateId).toBe(red.plan.candidate); expect(b.request.projectId).toBe(projectId(p.root));
  });
  it('UVE:591 the receipt answers that request and no other', () => {
    for (const [body, status] of [[red, 'test-failure'], [green, 'ok']]) {
      const [{ request, receipt }] = batches(body);
      expect(receipt.status).toBe(status); expect(validateResponse(receipt, request).errors).toEqual([]);
    }
    expect(validateResponse(batches(red)[0].receipt, batches(green)[0].request).ok).toBe(false);
  });
  it('UVE:591 a failed receipt never reaches the kernel: it asks for the same test again; a good one moves it on', () => {
    expect(red.verdict).toBe('FAIL'); expect(red.uveImpactCheckpoint?.committed ?? false).toBe(false); expect(red.after.files[A].status).toBe('required');
    expect(green.verdict).toBe('PASS'); expect(green.uveImpactCheckpoint).toEqual({ committed: true, reason: 'committed' });
    expect([green.after.files[A].status, green.after.files[O].status]).not.toContain('required');
  });
  it('UVE:591 the commit is sent under the candidate the batches ran for, and an answer for another candidate does not count', async () => {
    const sent = []; const request = { root: p.root }; const plan = { candidate: 'cand-7', impactRequest: request, native: { backend: 'native' } };
    const r = await commitImpactCheckpoint(plan, { nativeImpactImpl: async (req, o) => { sent.push([req.persist, o.candidateId]); return { persisted: true, commit: 'written' }; } });
    expect(sent).toEqual([[true, 'cand-7']]); expect(r).toEqual({ committed: true, reason: 'written' });
    if (process.platform === 'win32') return; // the stand-in kernel below is a script with a shebang line
    const liar = path.join(p.home, 'liar'); fs.writeFileSync(liar, `#!${process.execPath}\nprocess.stdin.once('data', (d) => { const q = JSON.parse(d); console.log(JSON.stringify({ v: 2, ok: true, status: 'ok', requestId: q.requestId, candidateId: 'another', payload: { persisted: true } })); process.exit(0); });\n`, { mode: 0o755 });
    const l = await runNativeOpV2('impact', {}, { candidateId: 'cand-7', env: { ...process.env, UKIT_NATIVE_BIN: liar } });
    expect([l.ok, l.status, l.reason]).toEqual([false, 'infra-failure', 'id-mismatch']);
  });
});
