// Code Mode journal: torn tails at every state boundary, reconcile never replays, compaction, isolation. ~22 cases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as J from '../../template_project/.claude/ukit/codemode/journal.mjs';
import { OP_STATES } from '../../template_project/.claude/ukit/codemode/contracts.mjs';

let root;
const open = (o = {}) => J.openJournal({ projectRoot: root, sessionId: 'sess-1', executionId: 'cx-1', ...o });
beforeEach(() => { root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'cm-jrn-'))); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
const rec = (j, op, state, extra = {}) => j.record(op, { state, class: 'idempotent-write', tool: 'Write', targetDigest: 'src/a.js', ...extra });

describe('records', () => {
  it('appends one JSON line per record with ids, states and classes only', () => {
    const j = open(); rec(j, 'op1', 'AUTHORIZED'); rec(j, 'op1', 'DISPATCHED');
    const lines = fs.readFileSync(j.file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(lines.map((l) => l.state)).toEqual(['AUTHORIZED', 'DISPATCHED']);
    expect(lines[0]).toMatchObject({ op: 'op1', class: 'idempotent-write', tool: 'Write', target: 'src/a.js', exec: 'cx-1' });
    expect(j.get('op1').state).toBe('DISPATCHED');
  });
  it.each([['/etc/passwd'], ['../../x'], [path.win32.join('C:', 'Users', 'a', 'b.txt')], ['src/../../x']])('absolute or escaping target %s is stored as a digest', (t) => {
    const j = open(); rec(j, 'o', 'AUTHORIZED', { targetDigest: t });
    const r = j.get('o');
    expect(r.target).toBeUndefined(); expect(r.digest).toMatch(/^[a-f0-9]{32}$/);
    expect(fs.readFileSync(j.file, 'utf8')).not.toContain(t.replace(/\\/g, '\\\\'));
  });
  it('redacts Bearer tokens and JWT-looking strings in string evidence', () => {
    const jwt = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxMjM0NTY3ODkwIn0', 'abcdefghijk'].join('.');
    const j = open(); rec(j, 'o', 'AUTHORIZED', { evidence: `auth Bearer abc123def456ghi789 and ${jwt}` });
    const raw = fs.readFileSync(j.file, 'utf8');
    expect(raw).not.toContain('abc123def456ghi789'); expect(raw).not.toContain(jwt); expect(j.get('o').evidence).toContain('Bearer <redacted>');
  });
  it('keeps an existing digest and redacts/digests evidence, never payloads', () => {
    const j = open(); rec(j, 'o', 'AUTHORIZED', { targetDigest: 'sha256:' + 'ab'.repeat(16), evidence: { body: 'file content SECRET' } });
    const raw = fs.readFileSync(j.file, 'utf8');
    expect(raw).not.toContain('SECRET'); expect(j.get('o').digest).toBe('ab'.repeat(16)); expect(j.get('o').evidence).toMatch(/^sha256:/);
  });
  it('rejects a bad state and a bad op id; refuses to regress a resolved op', () => {
    const j = open();
    expect(() => j.record('o', { state: 'NOPE' })).toThrow(); expect(() => j.record('', { state: 'AUTHORIZED' })).toThrow();
    rec(j, 'o', 'DISPATCHED'); rec(j, 'o', 'SUCCEEDED');
    expect(rec(j, 'o', 'AUTHORIZED')).toMatchObject({ ok: false, reason: 'regress' });
    expect(rec(j, 'o', 'VERIFIED').ok).toBe(true);
  });
  it('coerces an unknown class to external', () => {
    const j = open(); j.record('o', { state: 'AUTHORIZED', class: 'weird' });
    expect(j.get('o').class).toBe('external');
  });
  it('a closed handle writes nothing', () => {
    const j = open(); j.close();
    expect(rec(j, 'o', 'AUTHORIZED')).toMatchObject({ ok: false, reason: 'closed' });
  });
});

describe('crash safety', () => {
  const states = ['AUTHORIZED', 'DISPATCHED', 'SUCCEEDED'];
  it.each(states)('a torn line while writing %s is skipped and the op keeps its previous state', (state) => {
    const j = open(); rec(j, 'op', 'AUTHORIZED');
    const idx = states.indexOf(state);
    for (let i = 1; i < idx; i += 1) rec(j, 'op', states[i]);
    if (idx > 0) {
      const line = JSON.stringify({ v: 1, t: 1, op: 'op', state });
      fs.appendFileSync(j.file, line.slice(0, line.length - 7)); // crash mid-write: no newline
      expect(open().get('op').state).toBe(states[idx - 1]);
    } else {
      fs.appendFileSync(j.file, '{"v":1,"op":"o');
      expect(open().get('op').state).toBe('AUTHORIZED');
    }
  });
  it('a record appended after a torn tail lands on its own line', () => {
    const j = open(); rec(j, 'a', 'AUTHORIZED'); fs.appendFileSync(j.file, '{"op":"x","sta');
    rec(open(), 'b', 'AUTHORIZED');
    const fresh = open();
    expect([fresh.get('a').state, fresh.get('b').state]).toEqual(['AUTHORIZED', 'AUTHORIZED']);
  });
  it('corrupt and foreign lines are ignored', () => {
    const j = open(); rec(j, 'a', 'DISPATCHED');
    fs.appendFileSync(j.file, 'garbage\n{"op":5}\n{"op":"z","state":"BOGUS"}\n\n');
    expect(open().unresolved().map((o) => o.op)).toEqual(['a']);
  });
  it('an absent journal reads as empty', () => { expect(open().unresolved()).toEqual([]); });
});

describe('reconcile', () => {
  it('without a probe a DISPATCHED effect op becomes UNKNOWN, never SUCCEEDED', async () => {
    const j = open(); rec(j, 'w', 'DISPATCHED');
    const r = await J.reconcileSession({ projectRoot: root, sessionId: 'sess-1' });
    expect(r).toMatchObject({ resolved: [], unknown: ['w'] });
    expect(open().get('w').state).toBe('UNKNOWN');
  });
  it('probe evidence resolves UNKNOWN and DISPATCHED; an invalid verdict stays UNKNOWN', async () => {
    const j = open(); rec(j, 'a', 'DISPATCHED'); rec(j, 'b', 'UNKNOWN'); rec(j, 'c', 'DISPATCHED');
    const verdicts = { a: 'SUCCEEDED', b: 'FAILED_BEFORE_EFFECT', c: 'VERIFIED' };
    const r = await J.reconcileSession({ projectRoot: root, sessionId: 'sess-1', probe: async (op) => verdicts[op.op] });
    const f = open();
    expect([f.get('a').state, f.get('b').state, f.get('c').state]).toEqual(['SUCCEEDED', 'FAILED_BEFORE_EFFECT', 'UNKNOWN']);
    expect(r.resolved).toHaveLength(2);
  });
  it('a throwing probe leaves the op UNKNOWN', async () => {
    rec(open(), 'a', 'DISPATCHED');
    await J.reconcileSession({ projectRoot: root, sessionId: 'sess-1', probe: () => { throw new Error('boom'); } });
    expect(open().get('a').state).toBe('UNKNOWN');
  });
  it('an op that never reached DISPATCHED is cancelled, not replayed', async () => {
    rec(open(), 'a', 'AUTHORIZED');
    await J.reconcileSession({ projectRoot: root, sessionId: 'sess-1', probe: () => 'SUCCEEDED' });
    expect(open().get('a')).toMatchObject({ state: 'CANCELLED', evidence: 'crash-before-dispatch' });
  });
  it('pure and read-only ops cannot have had an effect', async () => {
    const j = open(); j.record('r', { state: 'DISPATCHED', class: 'read-only', tool: 'Read' });
    await J.reconcileSession({ projectRoot: root, sessionId: 'sess-1' });
    expect(open().get('r').state).toBe('FAILED_BEFORE_EFFECT');
  });
  it('is idempotent: resolved ops are not probed again, and the current execution can be excluded', async () => {
    const j = open(); rec(j, 'a', 'DISPATCHED'); j.record('live', { state: 'DISPATCHED', class: 'external' });
    let calls = 0; const probe = () => { calls += 1; return 'SUCCEEDED'; };
    await J.reconcileSession({ projectRoot: root, sessionId: 'sess-1', probe, exceptExecutionId: 'cx-1' });
    expect(calls).toBe(0);
    await J.reconcileSession({ projectRoot: root, sessionId: 'sess-1', probe });
    await J.reconcileSession({ projectRoot: root, sessionId: 'sess-1', probe });
    expect(calls).toBe(2);
  });
  it('never invents a state outside OP_STATES', async () => {
    rec(open(), 'a', 'DISPATCHED');
    await J.reconcileSession({ projectRoot: root, sessionId: 'sess-1', probe: () => 'DONE!' });
    expect(Object.values(OP_STATES)).toContain(open().get('a').state);
  });
});

describe('bounds and isolation', () => {
  it('compaction keeps every unresolved op and the newest resolved ones within the cap', () => {
    const j = open({ segmentBytes: 4096 });
    for (let i = 0; i < 120; i += 1) { rec(j, `done${i}`, 'DISPATCHED'); rec(j, `done${i}`, 'SUCCEEDED'); }
    rec(j, 'pending-a', 'DISPATCHED'); rec(j, 'pending-b', 'UNKNOWN');
    for (let i = 120; i < 200; i += 1) rec(j, `done${i}`, 'SUCCEEDED');
    expect(fs.statSync(j.file).size).toBeLessThanOrEqual(4096 + 400);
    const f = open();
    expect(f.unresolved().map((o) => o.op).sort()).toEqual(['pending-a', 'pending-b']);
    expect(f.get('done199').state).toBe('SUCCEEDED'); expect(f.get('done0')).toBeNull();
  });
  it('the default segment cap is 1 MiB', () => { expect(J.JOURNAL_SEGMENT_BYTES).toBe(1024 * 1024); });
  it.each([['../../evil'], ['a/b'], ['..'], ['con'], ['x\0y']])('session id %j cannot escape the journal directory', (sid) => {
    const file = J.journalFile(root, sid);
    expect(path.dirname(file)).toBe(J.journalDir(root));
    expect(path.basename(file)).toMatch(/^[A-Za-z0-9._-]+\.jsonl$/);
  });
  it('different ids never share a file (a/b vs a_b), and sessions do not see each other', () => {
    expect(J.journalFile(root, 'a/b')).not.toBe(J.journalFile(root, 'a_b'));
    rec(J.openJournal({ projectRoot: root, sessionId: 'one' }), 'op', 'DISPATCHED');
    const two = J.openJournal({ projectRoot: root, sessionId: 'two' });
    expect(two.unresolved()).toEqual([]);
  });
  it('reconciling one session leaves another untouched', async () => {
    rec(J.openJournal({ projectRoot: root, sessionId: 'one' }), 'op', 'DISPATCHED');
    rec(J.openJournal({ projectRoot: root, sessionId: 'two' }), 'op', 'DISPATCHED');
    await J.reconcileSession({ projectRoot: root, sessionId: 'one' });
    expect(J.openJournal({ projectRoot: root, sessionId: 'two' }).get('op').state).toBe('DISPATCHED');
  });
});
