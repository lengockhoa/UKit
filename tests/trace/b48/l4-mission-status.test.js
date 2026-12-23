// @test-size medium
// `ukit mission verify` keeps command, evidence owner and exact resulting status of release checks in the mission itself.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { setup, feed, loadGraph, cleanRoots } from '../../mission/_wp3-helpers.js';
import { REPO, VERSION, cleanup, decisionPath, guard, repo, review, sha, staged, verify } from './l4-release-helpers.mjs';

let ctx; let good; let ran; let result; let receipt; let bad; let ledger;
const ukit = (...args) => { const r = spawnSync(process.execPath, [path.join(REPO, 'bin/ukit'), 'mission', ...args], { cwd: ctx.projectRoot, encoding: 'utf8', timeout: 60_000, env: { ...process.env, UKIT_SESSION_ID: ctx.sessionKey, CLAUDE_SESSION_ID: ctx.sessionKey } }); return { status: r.status, out: `${r.stdout}${r.stderr}` }; };
const put = (name, file) => { const to = path.join(ctx.projectRoot, 'evidence', name); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(file, to); return `evidence/${name}`; };
const records = async (id) => { const g = await loadGraph(ctx); return g.state.acs[id].evidence; };

beforeAll(async () => {
  ctx = await setup('s1');
  fs.mkdirSync(path.join(ctx.projectRoot, '.claude'), { recursive: true });
  await feed(ctx, '1. Add the release check of the candidate\n2. Fix the publish acknowledgment replay\n3. Update the release document');
  good = repo(); const v = verify(good); const rc = review(good);
  expect(guard(good, { result: v.file, receipt: rc }).status).toBe(0);
  result = put('verify-result.json', v.file); receipt = put('review-receipt.json', rc);
  ran = put('publish-decision.json', decisionPath(good));
  bad = { verify: put('verify-red.json', verify(good, { fail: 7 }).file), review: put('review-red.json', review(good, { verdict: 'CHANGES_REQUESTED' })) };
  const s = staged({ publish: 'lands-then-fails' }); s.run(); ledger = { ok: put('staged.json', s.ledgerFile) };
  const f = staged({ publish: 'refused' }); f.run(); ledger.failed = put('staged-failed.json', f.ledgerFile);
}, 180_000);
afterAll(() => { cleanRoots(); cleanup(); });
const last = async () => (await records('AC-1')).at(-1);

describe('mission verify keeps the exact status', () => {
  it('V5-11:352 the verifier result, the review and the publish decision each leave command, owner and the status they really report', async () => {
    for (const [kind, ref, status] of [['receipt', result, 'passed'], ['review', receipt, 'APPROVED'], ['receipt', ran, 'APPROVED']]) {
      const r = ukit('verify', 'AC-1', kind, ref); expect(r.status, r.out).toBe(0);
      const e = await last();
      expect(e).toMatchObject({ kind, command: ref, status, statusSource: { ref, sha256: sha(fs.readFileSync(path.join(ctx.projectRoot, ref))) } });
      expect(e.producer.engine).toBeTruthy(); expect(e.producer.session).toBeTruthy();
    }
  });
  it('V5-11:352 a red verifier run or a rejected review is refused with its own status instead of being recorded as proof', async () => {
    const n = (await records('AC-1')).length;
    const a = ukit('verify', 'AC-1', 'receipt', bad.verify); expect(a.status).toBe(1); expect(a.out).toMatch(/reports "failed"/);
    const b = ukit('verify', 'AC-1', 'review', bad.review); expect(b.status).toBe(1); expect(b.out).toMatch(/reports "CHANGES_REQUESTED"/);
    expect((await records('AC-1')).length).toBe(n);
  });
  it('V5-11:352 a reference that names no readable record is stored as claimed, never as passed', async () => {
    expect(ukit('verify', 'AC-1', 'review', 'reviewed by a colleague yesterday').status).toBe(0);
    const e = await last(); expect(e.status).toBe('claimed'); expect(e.statusSource).toBeUndefined();
  });
  it('V5-11:375 the publish guard run through mission verification leaves its command, owner and exact exit in the release task', async () => {
    const remoteFree = `node ${path.join(REPO, 'scripts/release/publish-guard-core.mjs')}`; // no evidence supplied: exits 2
    const r = ukit('verify', 'AC-1', 'test', remoteFree, '--run'); expect(r.status).toBe(1); expect(r.out).toMatch(/exited 2/);
    const events = fs.readdirSync(path.join(ctx.projectRoot, '.ukit/storage'), { recursive: true }).filter((f) => /\.jsonl$/.test(String(f))).flatMap((f) => fs.readFileSync(path.join(ctx.projectRoot, '.ukit/storage', String(f)), 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return {}; } }));
    const e = events.filter((x) => x.kind === 'verify.run').at(-1);
    expect(e.data).toMatchObject({ target: 'AC-1', command: expect.stringContaining('publish-guard-core.mjs'), status: 'failed', observed: { exitCode: 2, timedOut: false } });
    expect(e.data.evidenceOwner).toBeTruthy();
    expect(ukit('verify', 'AC-1', 'receipt', ran).status).toBe(0); // and the accepted decision keeps its verdict
    expect((await records('AC-1')).find((x) => x.command === ran)).toMatchObject({ kind: 'receipt', status: 'APPROVED' });
  });
  it('V5-11:398 the reconcile ledger of a replayed publish leaves command, owner and its resulting state; a stopped one is refused', async () => {
    const r = ukit('verify', 'AC-1', 'receipt', ledger.ok); expect(r.status, r.out).toBe(0);
    expect(await last()).toMatchObject({ kind: 'receipt', command: ledger.ok, status: 'usable', statusSource: { ref: ledger.ok } });
    expect((await last()).producer.session).toBeTruthy();
    const f = ukit('verify', 'AC-1', 'receipt', ledger.failed); expect(f.status).toBe(1); expect(f.out).toMatch(/reports "failed"/);
  });
  it('V5-11:372 the authorized candidate proves only its own requirement; the remaining one keeps the mission open', async () => {
    const g = await loadGraph(ctx); const ids = Object.keys(g.state.acs); expect(ids.length).toBeGreaterThan(1);
    const e = (await records('AC-1')).filter((x) => x.command === ran).at(-1);
    const decision = JSON.parse(fs.readFileSync(path.join(ctx.projectRoot, ran), 'utf8'));
    expect(decision).toMatchObject({ version: VERSION, review: { verdict: 'APPROVED' } }); expect(e.status).toBe('APPROVED');
    for (const id of ids.slice(1)) expect(g.state.acs[id].evidence ?? []).toEqual([]);
    const c = ukit('close-check'); expect(c.out).toMatch(/not-closable \(1\/3 requirement/); expect(c.out).toMatch(/R-2: no verified AC evidence/);
  });
});
