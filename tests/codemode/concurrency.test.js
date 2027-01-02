// Cross-process write-target locks and host-load aware slot limits. ~7 cases.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { acquireWriteLock, adaptiveLimit } from '../../template_project/.claude/ukit/codemode/scheduler.mjs';
import { createBroker } from '../../template_project/.claude/ukit/codemode/broker.mjs';
import { cleanTemp, call, mkProject } from './_helpers.js';

afterEach(cleanTemp);

describe('write-target lock', () => {
  it('a second holder of the same target is refused until the first releases', () => {
    const p = mkProject();
    const a = acquireWriteLock({ projectRoot: p.root, target: '/x/a.txt', executionId: 'a' });
    expect(a).toBeTruthy();
    expect(acquireWriteLock({ projectRoot: p.root, target: '/x/a.txt', executionId: 'b' })).toBeNull();
    a.release();
    const b = acquireWriteLock({ projectRoot: p.root, target: '/x/a.txt', executionId: 'b' });
    expect(b).toBeTruthy(); b.release();
  });
  it('different targets do not contend and release is idempotent', () => {
    const p = mkProject();
    const a = acquireWriteLock({ projectRoot: p.root, target: '/x/a.txt' }); const b = acquireWriteLock({ projectRoot: p.root, target: '/x/b.txt' });
    expect(a && b).toBeTruthy(); a.release(); a.release(); b.release();
  });
  it('two spellings of one physical file share a lock (symlinked/8.3 parent; case on Windows and macOS)', () => {
    const p = mkProject({ 'a.txt': 'x' });
    const a = acquireWriteLock({ projectRoot: p.root, target: `${p.root}/a.txt` });
    expect(a).toBeTruthy();
    expect(acquireWriteLock({ projectRoot: p.root, target: fs.realpathSync.native(`${p.root}/a.txt`) })).toBeNull();
    if (process.platform === 'win32' || process.platform === 'darwin') expect(acquireWriteLock({ projectRoot: p.root, target: `${p.root}/A.TXT` })).toBeNull();
    a.release();
  });
  it('a lock whose owner is provably dead is reclaimed', () => {
    const p = mkProject();
    const a = acquireWriteLock({ projectRoot: p.root, target: '/x/a.txt' });
    const rec = JSON.parse(fs.readFileSync(a.file, 'utf8')); rec.owner = { pid: 2_147_483_000, start: null };
    fs.writeFileSync(a.file, JSON.stringify(rec));
    const b = acquireWriteLock({ projectRoot: p.root, target: '/x/a.txt', probe: () => 'dead' });
    expect(b).toBeTruthy(); b.release();
  });
  it('the broker fails a write (not waits) when the target is held, and the file stays untouched', async () => {
    const p = mkProject({ 'a.txt': 'orig' });
    const real = fs.realpathSync(`${p.root}/a.txt`);
    const held = acquireWriteLock({ projectRoot: p.root, target: real });
    const b = createBroker({ projectRoot: p.root, session: { sessionId: 's1' }, env: p.env, config: { writes: true }, writeLock: (t) => acquireWriteLock({ projectRoot: p.root, target: t }) });
    const [r] = await b.dispatch([call('writeFile', { path: 'a.txt', content: 'new' })]);
    expect(r).toMatchObject({ ok: false, error: { category: 'unavailable' } });
    expect(fs.readFileSync(`${p.root}/a.txt`, 'utf8')).toBe('orig');
    held.release();
    const sha = createHash('sha256').update('orig').digest('hex');
    const [r2] = await b.dispatch([call('writeFile', { path: 'a.txt', content: 'new', expectSha256: sha })]);
    expect(r2).toMatchObject({ ok: true });
    const again = acquireWriteLock({ projectRoot: p.root, target: real }); // the broker released its lock after the write
    expect(again).toBeTruthy(); again.release();
  });
});

describe('host load in the slot limit', () => {
  const base = { maxConcurrent: 4, cpus: 8, freemem: 64 * 1024 ** 3 };
  it('an idle host keeps the base limit', () => expect(adaptiveLimit({ ...base, loadavg: 0.5 })).toBe(4));
  it('load above the core count halves it; above twice the core count it drops to one', () => {
    expect(adaptiveLimit({ ...base, loadavg: 9 })).toBe(2);
    expect(adaptiveLimit({ ...base, loadavg: 17 })).toBe(1);
  });
  it('never goes below one', () => expect(adaptiveLimit({ maxConcurrent: 1, cpus: 1, freemem: 1, loadavg: 99 })).toBe(1));
});
