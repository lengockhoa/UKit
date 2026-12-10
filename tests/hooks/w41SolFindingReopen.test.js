// V5-07 wave-4 proofs: Sol advisor finding lifecycle — reopen causes, unaffected findings, stale favourable
// results, dispositions and task binding. Fake `codex` on PATH (no network).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { seedGitRepo } from '../helpers/gitSeed.js';

const ROOT = path.resolve('.');
const RT = path.join(ROOT, 'template_project/.claude/ukit/runtime');
const adv = await import(pathToFileURL(path.join(RT, 'sol-advisor.mjs')).href);
const journal = await import(pathToFileURL(path.join(RT, 'mission/journal.mjs')).href);

const FAKE = `#!/usr/bin/env node
const fs = require('fs');
const a = process.argv.slice(2);
const val = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
if (a[0] !== 'exec') process.exit(1);
let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  if (process.env.FAKE_CODEX_LOG) fs.appendFileSync(process.env.FAKE_CODEX_LOG, JSON.stringify({ argv: a, input }) + '\\n');
  fs.writeFileSync(val('-o'), process.env.FAKE_ADVICE || JSON.stringify({ assessment: 'on-track', summary: 'Looks aligned.', items: [] }));
  process.exit(0);
});
`;

let tmp; let saved; let log;
const SID = 'sess-w41f';
beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w41fr-')));
  fs.mkdirSync(path.join(tmp, 'bin'));
  fs.writeFileSync(path.join(tmp, 'bin/codex'), FAKE, { mode: 0o755 });
  fs.mkdirSync(path.join(tmp, 'src'));
  fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(tmp, 'package.json'), '{"name":"x","dependencies":{"lib":"1.0.0"}}\n');
  seedGitRepo(tmp);
  saved = { ...process.env };
  process.env.PATH = `${path.join(tmp, 'bin')}${path.delimiter}${saved.PATH}`;
  log = path.join(os.tmpdir(), `ukit-w41fr-log-${process.pid}-${Date.now()}.jsonl`);
  process.env.FAKE_CODEX_LOG = log;
  delete process.env.FAKE_ADVICE; delete process.env.UKIT_SOL_ADVISOR;
});
afterEach(() => { process.env = saved; fs.rmSync(tmp, { recursive: true, force: true }); fs.rmSync(log, { force: true }); });

const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const say = (text) => journal.recordPrompt({ projectRoot: tmp, sessionKey: SID, sessionId: SID, text, origin: 'user' });
const ask = (over = {}) => adv.runAdvise({ projectRoot: tmp, sessionId: SID, stage: 'implementation', question: 'Is this right?', ownerStop: () => false, ...over });
const record = (o) => adv.runAdvise({ projectRoot: tmp, sessionId: SID, question: '', ownerStop: () => false, ...o });
const ledger = (task = 'session') => adv.readAdvisorLedger(tmp, SID, task);
const find = (id, task) => ledger(task).findings.find((f) => f.id === id);
const item = (title, kind = 'concern') => ({ kind, title, why: 'w', evidence: 'e', fix: 'f', confidence: 'confirmed' });
const advice = (items, assessment = 'adjust') => { process.env.FAKE_ADVICE = JSON.stringify({ assessment, summary: 'sum', items }); };
const A = 'Exporter drops rows with empty cells';
const B = 'Date column uses local timezone';
const routeState = (task) => {
  const d = path.join(tmp, '.ukit/storage/cache/route-state'); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, `${SID}.json`), JSON.stringify({ sessionId: SID, engine: 'claude', taskInstanceId: task }));
};

describe('requirement and candidate changes reopen findings by cause', () => {
  // V5-07 #144 #137
  it('a requirement change reopens a resolved finding that is re-raised, with cause requirement-changed', async () => {
    await say('Export CSV.');
    advice([item(A)]);
    const r = await ask();
    const id = r.items[0].id;
    await record({ resolve: [id], note: 'fixed in src/a.js, test exporter.test.js passes' });
    await say('Steer: empty cells must be written as NULL.');
    const again = await ask({ question: 'After the new requirement?' });
    expect(again.items.map((i) => i.id)).toEqual([id]);
    expect(again.items[0].reopenCause).toBe('requirement-changed');
    expect(find(id)).toMatchObject({ status: 'open', reopenCause: 'requirement-changed' });
  });

  // V5-07 #144
  it('without a requirement or candidate change the same resolved finding stays resolved', async () => {
    await say('Export CSV.');
    advice([item(A)]);
    const id = (await ask()).items[0].id;
    await record({ resolve: [id], note: 'fixed' });
    const again = await ask({ question: 'still fine?' });
    expect(again.items).toEqual([]);
    expect(again.dropped).toContainEqual({ id, reason: 'already-resolved' });
    expect(find(id).status).toBe('resolved');
  });

  // V5-07 #153 #345 #127
  it('a changed candidate reopens only the re-raised finding; the unaffected resolved finding keeps its proof', async () => {
    await say('Export CSV.');
    advice([item(A), item(B)]);
    const r = await ask();
    const [ia, ib] = r.items.map((i) => i.id);
    await record({ resolve: [ia, ib], note: 'both fixed' });
    const bBefore = JSON.stringify(find(ib));
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 2;\n');
    advice([item(A)]);
    const again = await ask({ question: 'after change' });
    expect(again.items.map((i) => i.id)).toEqual([ia]);
    expect(again.items[0].reopenCause).toBe('candidate-changed');
    expect(find(ia).status).toBe('open');
    expect(JSON.stringify(find(ib))).toBe(bBefore);
    expect(find(ib)).toMatchObject({ status: 'resolved', note: 'both fixed' });
  });

  // V5-07 #223
  it('tracks raised, resolved and reopened events with their real cause in the finding history', async () => {
    await say('Export CSV.');
    advice([item(A)]);
    const r = await ask();
    const id = r.items[0].id;
    await record({ resolve: [id], note: 'guarded empty cells' });
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 9;\n');
    const again = await ask({ question: 'recheck' });
    const h = find(id).history;
    expect(h.map((e) => e.event)).toEqual(['raised', 'resolved', 'reopened']);
    expect(h[0].callId).toBe(r.callId);
    expect(h[1].note).toBe('guarded empty cells');
    expect(h[2]).toMatchObject({ cause: 'candidate-changed', callId: again.callId });
    expect(h[2].rev).not.toBe(h[0].rev);
  });

  // V5-07 #342
  it('altering a relevant dependency after a review gives a new revision and a fresh model call', async () => {
    await say('Export CSV.');
    const first = await ask();
    fs.writeFileSync(path.join(tmp, 'package.json'), '{"name":"x","dependencies":{"lib":"2.0.0"}}\n');
    const second = await ask();
    expect(second.cached).toBeUndefined();
    expect(second.callId).not.toBe(first.callId);
    expect(calls()).toHaveLength(2);
    expect(calls()[1].input).toContain('"lib":"2.0.0"');
    const [c1, c2] = ledger().calls;
    expect(c1.rev).not.toBe(c2.rev);
  });
});

describe('stale favourable results and corrective changes', () => {
  // V5-07 #343 #423
  it('an old favourable result is not reused for a changed candidate; it stays bound to the candidate it saw', async () => {
    await say('Export CSV.');
    const ok = await ask();
    expect(ok.assessment).toBe('on-track');
    const okRev = ledger().calls[0].rev;
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = "broken";\n');
    advice([item(A, 'critical')], 'rethink');
    const now = await ask();
    expect(now.cached).toBeUndefined();
    expect(now.assessment).toBe('rethink');
    const [c1, c2] = ledger().calls;
    expect(c1).toMatchObject({ assessment: 'on-track', rev: okRev });
    expect(c2.rev).not.toBe(okRev);
    expect(c2.rev).toBe(calls()[1].input.match(/^rev: (\S+)$/m)[1]);
  });

  // V5-07 #312 #228
  it('after a corrective change the accepted resolution is re-checked: the packet marks it as raised on another revision', async () => {
    await say('Export CSV.');
    advice([item(A)]);
    const r = await ask();
    const id = r.items[0].id;
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 3;\n');
    delete process.env.FAKE_ADVICE;
    const again = await ask({ resolve: [id], note: 'fixed' });
    expect(again.cached).toBeUndefined();
    const input = calls()[1].input;
    expect(input).toMatch(new RegExp(`${id} \\[concern, RESOLVED\\] \\(raised on [^,]+, current [^:]+: re-check — not a current finding\\)`));
  });

  // V5-07 #424
  it('repeated review count follows real changes: identical repeats add no attempt, each change adds one', async () => {
    await say('Export CSV.');
    for (let i = 0; i < 3; i++) await ask();
    expect(ledger().attempts).toBe(1);
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 4;\n');
    await ask(); await ask();
    await say('Steer: add header row.');
    await ask(); await ask();
    expect(ledger().attempts).toBe(3);
    expect(calls()).toHaveLength(3);
  });
});

describe('dispositions and recorded evidence', () => {
  // V5-07 #307 #106
  it('a dismissal records its evidence note and is fed back as rejected-with-evidence, not as a current finding', async () => {
    await say('Export CSV.');
    advice([item(B, 'minor')]);
    const id = (await ask()).items[0].id;
    const rec = await record({ dismiss: [id], note: 'UTC enforced by src/time.js:12, test tz.test.js' });
    expect(rec.status).toBe('recorded');
    expect(find(id)).toMatchObject({ status: 'dismissed', note: 'UTC enforced by src/time.js:12, test tz.test.js' });
    expect(find(id).history.at(-1)).toMatchObject({ event: 'dismissed', note: 'UTC enforced by src/time.js:12, test tz.test.js' });
    delete process.env.FAKE_ADVICE;
    await ask({ question: 'next' });
    expect(calls()[1].input).toContain(`${id} [minor] ${B} — REJECTED by primary with evidence: UTC enforced by src/time.js:12`);
  });

  // V5-07 #103 #303
  it('a finding records its severity, the call and candidate it came from, and the prompt revisions it was judged against', async () => {
    const p = await say('Export CSV with header.');
    advice([item(A, 'critical')]);
    const r = await ask({ files: ['src/a.js'] });
    const f = find(r.items[0].id);
    expect(f.kind).toBe('critical');
    expect(f.callId).toBe(r.callId);
    expect(f.binding.rev).toBe(calls()[0].input.match(/^rev: (\S+)$/m)[1]);
    expect(f.binding.promptRevs).toEqual([p.prompt.promptId]);
    expect(f.binding.worktree).toBe(tmp);
    expect(calls()[0].input).toContain('### src/a.js');
  });

  // V5-07 #304 #104
  it('a material finding is returned with a concrete fix and the verify-or-record instruction', async () => {
    await say('Export CSV.');
    process.env.FAKE_ADVICE = JSON.stringify({ assessment: 'adjust', summary: 's', items: [{ kind: 'critical', title: A, why: 'rows lost', evidence: 'src/a.js:1', fix: 'add test exporter.test.js for empty cells, then guard in src/a.js', confidence: 'confirmed' }] });
    const txt = adv.renderAdvice(await ask());
    expect(txt).toMatch(/CRITICAL \[confirmed\] Exporter drops rows/);
    expect(txt).toContain('fix: add test exporter.test.js for empty cells, then guard in src/a.js');
    expect(txt).toMatch(/record outcomes with `--resolve <ids>` or `--dismiss <ids> --note/);
  });
});

describe('findings are bound to the current task', () => {
  // V5-07 #154 #206
  it('findings and cache are per task: a new task starts clean and the old task keeps its findings', async () => {
    await say('Export CSV.');
    routeState('T-1');
    advice([item(A)]);
    const r = await ask();
    expect(r.taskKey).toBe('T-1');
    routeState('T-2');
    const r2 = await ask();
    expect(r2.taskKey).toBe('T-2');
    expect(r2.cached).toBeUndefined();
    expect(calls()[1].input).not.toContain('# PRIOR FINDINGS IN THIS TASK');
    expect(ledger('T-1').findings.map((f) => f.id)).toEqual([r.items[0].id]);
    expect(ledger('T-2').findings).toEqual([r2.items[0]].map((i) => expect.objectContaining({ id: i.id })));
  });

  // V5-07 #320 #251
  it('a material input change keeps unrelated findings usable and shown with their state', async () => {
    await say('Export CSV.');
    advice([item(A), item(B, 'minor')]);
    const r = await ask();
    const [ia, ib] = r.items.map((i) => i.id);
    await record({ resolve: [ib], note: 'tz fixed' });
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 7;\n');
    delete process.env.FAKE_ADVICE;
    await ask({ question: 'after change' });
    const input = calls()[1].input;
    expect(input).toContain(`${ia} [concern]`);
    expect(input).toContain(`${ib} [minor, RESOLVED]`);
    expect(find(ia).status).toBe('open');
    expect(find(ib).status).toBe('resolved');
  });
});
