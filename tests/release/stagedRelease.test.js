import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runStagedRelease } from '../../scripts/release/staged-release-core.mjs';

const PKG = '@x/pkg';
const V = '4.0.0';
const dirs = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });
const ledgerFile = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'staged-rel-')); dirs.push(d); return path.join(d, 'sub', 'ledger.json'); };

// Stub registry: state.versions (Set), state.tags. publishFails: 'no' | 'before' | 'after-landing'
function stub(state = {}) {
  const s = { versions: new Set(), tags: {}, calls: [], publishFails: 'no', ...state };
  const npm = (args) => {
    s.calls.push(args.join(' '));
    if (args[0] === 'view' && args[2] === 'version') {
      const v = args[1].split('@').pop();
      return s.versions.has(v) ? { status: 0, stdout: `${v}\n` } : { status: 1, stdout: '' };
    }
    if (args[0] === 'view' && args[2] === 'dist-tags') return { status: 0, stdout: JSON.stringify(s.tags) };
    if (args[0] === 'publish') {
      if (s.publishFails === 'before') return { status: 1, stdout: '' };
      s.versions.add(V); s.tags[args[2]] = V;
      return s.publishFails === 'after-landing' ? { status: 1, stdout: '' } : { status: 0, stdout: '' };
    }
    if (args[0] === 'dist-tag') { s.tags[args[3]] = V; return { status: 0, stdout: '' }; }
    return { status: 1, stdout: '' };
  };
  return { s, npm };
}
const okVerify = (log) => (tag) => { log.push(tag); return { ok: true }; };
const run = (npm, ledgerPath, verify) => runStagedRelease({ pkg: PKG, version: V, npm, ledgerPath, verify });
const publishes = (s) => s.calls.filter((c) => c.startsWith('publish'));

describe('staged release order', () => {
  it('publishes to next, verifies next, then promotes, then verifies latest, in order', () => {
    const { s, npm } = stub(); const seen = [];
    const r = run(npm, ledgerFile(), (tag) => { seen.push([tag, s.tags.latest ?? null]); return { ok: true }; });
    expect(r.ok).toBe(true);
    expect(publishes(s)).toEqual(['publish --tag next']);
    expect(seen).toEqual([['next', null], ['latest', V]]); // latest unset while next is being verified
    expect(s.tags).toEqual({ next: V, latest: V });
  });

  it('never promotes when verification from next fails', () => {
    const { s, npm } = stub();
    const r = run(npm, ledgerFile(), () => ({ ok: false, reason: 'boom' }));
    expect(r).toMatchObject({ ok: false, stage: 'verify-next' });
    expect(s.tags.latest).toBeUndefined();
    expect(s.calls.some((c) => c.startsWith('dist-tag'))).toBe(false);
  });
});

describe('staged release resume', () => {
  it('failed verify then re-run does not republish and continues', () => {
    const { s, npm } = stub(); const f = ledgerFile();
    run(npm, f, () => ({ ok: false, reason: 'flaky' }));
    const log = [];
    const r = run(npm, f, okVerify(log));
    expect(r.ok).toBe(true);
    expect(publishes(s)).toHaveLength(1);
    expect(log).toEqual(['next', 'latest']);
  });

  it('completed ledger is a no-op', () => {
    const { s, npm } = stub(); const f = ledgerFile();
    run(npm, f, okVerify([]));
    const before = s.calls.length;
    const log = [];
    expect(run(npm, f, okVerify(log)).ok).toBe(true);
    expect(log).toEqual([]);
    expect(s.calls.slice(before).every((c) => c.startsWith('view'))).toBe(true);
  });

  it('crash after publish landed (intent, no receipt) adopts the registry version', () => {
    const { s, npm } = stub({ versions: new Set([V]), tags: { next: V } });
    const f = ledgerFile();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, JSON.stringify({ schema: 'ukit-staged-release/1', pkg: PKG, version: V, steps: { 'publish-next': { intent: 't' } } }));
    const r = run(npm, f, okVerify([]));
    expect(r.ok).toBe(true);
    expect(r.ledger.steps['publish-next'].adopted).toBe(true);
    expect(publishes(s)).toHaveLength(0);
  });

  it('npm publish exits non-zero but the version landed: adopted, no second publish', () => {
    const { s, npm } = stub({ publishFails: 'after-landing' });
    const r = run(npm, ledgerFile(), okVerify([]));
    expect(r.ok).toBe(true);
    expect(publishes(s)).toHaveLength(1);
  });

  it('genuine publish failure stops without promoting', () => {
    const { s, npm } = stub({ publishFails: 'before' });
    const r = run(npm, ledgerFile(), okVerify([]));
    expect(r).toMatchObject({ ok: false, stage: 'publish-next' });
    expect(s.tags).toEqual({});
  });

  it('refuses to publish over a version that exists with no ledger intent', () => {
    const { s, npm } = stub({ versions: new Set([V]), tags: { next: V } });
    const r = run(npm, ledgerFile(), okVerify([]));
    expect(r).toMatchObject({ ok: false, stage: 'publish-next' });
    expect(publishes(s)).toHaveLength(0);
  });

  it('crash between promote intent and receipt: re-run sees latest set and does not re-tag', () => {
    const { s, npm } = stub({ versions: new Set([V]), tags: { next: V, latest: V } });
    const f = ledgerFile();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const t = { intent: 't', receipt: 't' };
    fs.writeFileSync(f, JSON.stringify({ schema: 'ukit-staged-release/1', pkg: PKG, version: V, steps: { 'publish-next': t, 'verify-next': t, 'promote-latest': { intent: 't' } } }));
    expect(run(npm, f, okVerify([])).ok).toBe(true);
    expect(s.calls.some((c) => c.startsWith('dist-tag'))).toBe(false);
  });

  it('refuses a ledger that belongs to another version', () => {
    const f = ledgerFile();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, JSON.stringify({ pkg: PKG, version: '3.0.0', steps: {} }));
    expect(() => run(stub().npm, f, okVerify([]))).toThrow(/belongs to/);
  });
});
