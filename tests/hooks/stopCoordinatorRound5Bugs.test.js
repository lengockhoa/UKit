import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const RT = '../../template_project/.claude/ukit/runtime';
const sc = await import(`${RT}/stop-coordinator.mjs`);
const { reconcileTaskRecord } = await import(`${RT}/task-record-reconciliation.mjs`);
const prov = await import(`${RT}/handoff-provenance.mjs`);
const pd = await import(`${RT}/plan-dispatch.mjs`);
const { withAsyncLock } = await import(`${RT}/async-lock.mjs`);
const { resumableRunPath } = await import(`${RT}/resumable-run.mjs`);

const dirs = [];
async function tmp() {
  const d = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-r5-'));
  dirs.push(d);
  return d;
}
afterEach(async () => {
  while (dirs.length) await fs.rm(dirs.pop(), { recursive: true, force: true });
});

describe('task-record-reconciliation: preamble before the first heading', () => {
  const source = '# TASK-001\n\n- Status: `ready`\n\n## AC\n- No loss\n## Reviewer Verdict\nVERDICT: APPROVED\n';
  it('refuses an addition whose text before the first metadata heading edits the last source section', () => {
    const addition = '- Extra AC: drop half the rows\n### Recovery evidence\nhelper refused\n';
    const ev = new Map([['e', addition]]);
    expect(() => reconcileTaskRecord(source, source + addition, { additions: [{ text: addition, evidence: 'e' }] }, ev))
      .toThrow(/metadata-section/);
  });
  it('still accepts a pure metadata-section addition', () => {
    const addition = '\n### Recovery evidence\nhelper refused\n';
    const ev = new Map([['e', addition]]);
    expect(reconcileTaskRecord(source, source + addition, { additions: [{ text: addition, evidence: 'e' }] }, ev).completion).toBe(false);
  });
});

describe('plan-dispatch: lock contention is IO trouble, fail-open', () => {
  it('dispatchSubtask does not block a delegation just because the dispatch lock is busy', async () => {
    const root = await tmp();
    const lockTarget = `${resumableRunPath(root, 'TASK-9')}.dispatch`;
    await fs.mkdir(path.dirname(lockTarget), { recursive: true });
    let verdict;
    const held = await withAsyncLock(lockTarget, {}, async () => {
      verdict = await pd.dispatchSubtask(root, 'TASK-9.1');
    });
    expect(held.ok).toBe(true);
    expect(verdict.ok).toBe(true);
  }, 15000);
});

describe('handoff-provenance: empty field never swallows the next line', () => {
  async function cursorRoot(text) {
    const root = await tmp();
    await fs.mkdir(path.join(root, 'docs/AI_HANDOFF'), { recursive: true });
    await fs.writeFile(path.join(root, 'docs/AI_HANDOFF/RUN.md'), text);
    await fs.mkdir(path.join(root, '.ukit/storage/cache/route-state'), { recursive: true });
    await fs.writeFile(path.join(root, '.ukit/storage/cache/route-state/s1.json'),
      JSON.stringify({ sessionId: 's1', taskInstanceId: 't1', routeGeneration: 'g1' }));
    return root;
  }
  it('an empty `RunId:` line followed by an empty field is no RunId at all (legacy, not owned)', async () => {
    const root = await cursorRoot('Command: handoff-fullstack\nRunId:\nNext:\nPhase: implement\n');
    const r = await prov.resolveCursorApplicability({ projectRoot: root, sessionId: 's1' });
    expect(r.status).toBe('NOT_OWNED');
  });
  it('describeLegacyHandoffCursor still offers a live legacy cursor', async () => {
    const root = await cursorRoot('Command: handoff-fullstack\nPhase: implement\n');
    expect((await prov.describeLegacyHandoffCursor({ runRoot: root }))?.runId).toMatch(/^handoff-[a-f0-9]{64}$/);
  });
});

describe('stop-coordinator readRunCycle: empty `Cycle:` does not read the next line', () => {
  it('returns null, not invalid:<next line>', async () => {
    const root = await tmp();
    await fs.mkdir(path.join(root, 'docs/AI_HANDOFF'), { recursive: true });
    await fs.writeFile(path.join(root, 'docs/AI_HANDOFF/RUN.md'), 'Command: x\nCycle:\nPhase: implement\n');
    expect(await sc.readRunCycle(root)).toBeNull();
  });
  it('still normalises a real value', async () => {
    const root = await tmp();
    await fs.mkdir(path.join(root, 'docs/AI_HANDOFF'), { recursive: true });
    await fs.writeFile(path.join(root, 'docs/AI_HANDOFF/RUN.md'), 'Cycle: 2\nPhase: implement\n');
    expect(await sc.readRunCycle(root)).toBe('cycle-02');
  });
});

describe('verify:pass picks the NEWEST ledger even beyond 64 files', () => {
  it('releases a done run whose newest ledger (last in readdir order) passed', async () => {
    const root = await tmp();
    await fs.mkdir(path.join(root, 'docs/AI_HANDOFF'), { recursive: true });
    await fs.writeFile(path.join(root, 'docs/AI_HANDOFF/RUN.md'), 'Command: handoff-fullstack\nPhase: done\nExitPredicate: verify:pass\n');
    const dir = path.join(root, '.ukit/storage/cache/exec-ledger');
    await fs.mkdir(dir, { recursive: true });
    const fail = JSON.stringify({ receipts: [{ kind: 'verification', success: false }] });
    const pass = JSON.stringify({ receipts: [{ kind: 'verification', success: true }] });
    for (let i = 0; i < 70; i += 1) await fs.writeFile(path.join(dir, `s${String(i).padStart(3, '0')}.json`), fail);
    const order = fsSync.readdirSync(dir);
    const newest = order[order.length - 1];
    await fs.writeFile(path.join(dir, newest), pass);
    const old = new Date(Date.now() - 3600_000);
    for (const n of order) if (n !== newest) await fs.utimes(path.join(dir, n), old, old);
    const r = await sc.evaluateHandoffCursor({ projectRoot: root, runRoot: root, ownership: { status: 'OWNED' } });
    expect(r.kind).toBe('none');
  });
});

describe('markRunCursorPaused: case-insensitive/CRLF cursor fields', () => {
  async function cursor(text) {
    const root = await tmp();
    await fs.mkdir(path.join(root, 'docs/AI_HANDOFF'), { recursive: true });
    const f = path.join(root, 'docs/AI_HANDOFF/RUN.md');
    await fs.writeFile(f, text);
    return { root, f };
  }
  it('a lowercase `paused: no` line is rewritten, leaving exactly one Paused: yes', async () => {
    const { root, f } = await cursor('Command: x\nPhase: implement\npaused: no\n');
    await sc.markRunCursorPaused(root);
    const out = await fs.readFile(f, 'utf8');
    expect((out.match(/^paused:/gim) || []).length).toBe(1);
    expect(out).toMatch(/^Paused: yes\s*$/im);
    expect(out).not.toMatch(/paused: no/i);
  });
  it('a CRLF cursor keeps its line endings consistent', async () => {
    const { root, f } = await cursor('Command: x\r\nPhase: implement\r\nPaused: no\r\n');
    await sc.markRunCursorPaused(root);
    expect(await fs.readFile(f, 'utf8')).toBe('Command: x\r\nPhase: implement\r\nPaused: yes\r\n');
  });
});
