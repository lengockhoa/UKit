// Isolated candidate snapshots: `test-batches.mjs run --isolated` while other processes edit, crash or cancel.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { project, until } from './l1-kit.js';

// The fixture test announces itself (cwd, tmp dir), waits for the go file, then reads the source it verifies FROM DISK.
const WAITING = `import fs from 'node:fs';
import { it, expect } from 'vitest';
it('reads v', async () => {
  const id = process.env.L1_ID;
  if (id) {
    fs.writeFileSync(id + '.started', JSON.stringify({ cwd: process.cwd(), tmp: process.env.UKIT_TEST_TMPDIR }));
    const end = Date.now() + 40000;
    while (!fs.existsSync(id + '.go') && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
  }
  const text = fs.readFileSync(new URL('../src/v.js', import.meta.url), 'utf8');
  if (id) fs.writeFileSync(id + '.saw', text);
  expect(text).toContain('v = 1');
}, 60000);
`;
const FILES = { 'src/v.js': 'export const v = 1;\n', 'tests/a.test.js': WAITING };
const SLOTS = { UKIT_UVE_MAX_SLOTS: '4' }; // these runs hold their test open side by side; on a small machine the second would wait for the first
const id = (p, n) => path.join(p.home, n);
const started = (p, n) => until(() => { try { return JSON.parse(fs.readFileSync(`${id(p, n)}.started`, 'utf8')); } catch { return null; } });
const go = (p, n) => fs.writeFileSync(`${id(p, n)}.go`, '');
const saw = (p, n) => fs.readFileSync(`${id(p, n)}.saw`, 'utf8');
const kinds = (b) => (b.warnings ?? []).map((w) => w.kind);

describe('UVE isolated snapshot under concurrent edits', () => {
  let p; let at; let isolated; let live; let snapDirDuring; let treesDuring;
  beforeAll(async () => {
    p = await project(FILES);
    p.write('src/v.js', 'export const v = 1; // local edit before the snapshot\n');
    p.write('src/before.js', 'export {};\n');
    const run = p.start(['run', '--isolated'], { L1_ID: id(p, 'iso') });
    at = await started(p, 'iso');
    snapDirDuring = p.snapshots(); treesDuring = p.worktrees();
    p.write('src/v.js', 'export const v = 666; // another session\n'); p.write('src/after.js', 'export {};\n');
    go(p, 'iso'); isolated = await run.done;
    p.write('src/v.js', 'export const v = 1;\n');
    const second = p.start(['run'], { L1_ID: id(p, 'live') });
    await started(p, 'live'); p.write('src/v.js', 'export const v = 1; // edited mid-run\n'); go(p, 'live'); live = await second.done;
  }, 90_000);
  afterAll(() => p?.cleanup());

  it('UVE:091 worktree isolation is internal: one flag on a plain checkout, created and removed by the runner', () => {
    expect(isolated.status).toBe(0);
    expect(treesDuring.length).toBe(2);
    expect(treesDuring).toContain(fs.realpathSync(path.dirname(path.dirname(at.cwd))) + path.sep + path.relative(path.dirname(path.dirname(at.cwd)), at.cwd));
    expect(p.worktrees()).toEqual([p.root]);
    expect(p.snapshots()).toEqual([]);
  });
  it('UVE:092 another session editing the project cannot change files of the active snapshot', () => {
    expect(saw(p, 'iso')).toBe('export const v = 1; // local edit before the snapshot\n');
    expect(isolated.body.candidate).toMatchObject({ isolated: true, moved: false });
    expect(at.cwd.startsWith(p.root)).toBe(false);
  });
  it('UVE:097 the source snapshot holds no build output or test temp file; those live under the run directory', () => {
    expect(snapDirDuring).toHaveLength(1);
    const snap = path.dirname(at.cwd);
    expect(at.tmp.startsWith(p.runDir(isolated.body) + path.sep)).toBe(true);
    expect(at.tmp.startsWith(snap)).toBe(false);
    expect(fs.existsSync(path.join(p.runDir(isolated.body), 'batch-001', 'report.json'))).toBe(true);
    expect(isolated.body.candidate.paths).toEqual([]); // nothing was written into the snapshot by the run
  });
  it('UVE:307 a change made before the snapshot belongs to the candidate, one made afterwards is told apart', () => {
    const c = p.candidate(isolated.body);
    expect(c.source.dirty.map((d) => d.path).sort()).toEqual(['src/before.js', 'src/v.js']);
    expect(c.source.dirty.some((d) => d.path === 'src/after.js')).toBe(false);
    expect(live.body.candidate).toMatchObject({ isolated: false, moved: true, paths: ['src/v.js'] });
    expect(kinds(live.body)).toContain('candidate-moved');
    expect(kinds(isolated.body)).not.toContain('candidate-moved');
  });
});

describe('UVE snapshot integrity', () => {
  let p;
  afterEach(() => p?.cleanup());

  it('UVE:093 a run that mutates its own snapshot inputs is detected and leaves no reusable evidence', async () => {
    p = await project({ 'src/v.js': 'export const v = 1;\n', 'src/w.js': 'export const w = 1;\n',
      'tests/a.test.js': "import fs from 'node:fs';\nimport { it, expect } from 'vitest';\nimport { v } from '../src/v.js';\nit('a', () => { if (process.env.L1_MUTATE) fs.writeFileSync(new URL('../src/w.js', import.meta.url), 'export const w = 2;\\n'); expect(v).toBe(1); });\n" });
    p.config({ evidenceContracts: { 'tests/a.test.js': { allow: { filesystem: 'writes src/w.js on request only' }, inputs: ['src/w.js'] } } }); // a test that opens files is reusable only when it says which
    const bad = await p.json(['run', '--isolated'], { L1_MUTATE: '1' });
    expect(bad.body.candidate).toMatchObject({ moved: true, paths: ['src/w.js'] });
    expect(kinds(bad.body)).toContain('snapshot-mutated');
    expect(p.evidence()).toEqual([]);
    expect(fs.readFileSync(path.join(p.root, 'src/w.js'), 'utf8')).toBe('export const w = 1;\n');
    const good = await p.json(['run', '--isolated']);
    expect(good.body.candidate.moved).toBe(false);
    expect(p.evidence().map((e) => e.rec.file ?? e.rec.test)).toHaveLength(1);
  }, 60_000);

  it.skipIf(process.platform === 'win32')('UVE:094 a link or path that leaves the project is reported, never read, and refuses isolation', async () => {
    p = await project();
    fs.mkdirSync(path.join(p.home, 'outside')); fs.writeFileSync(path.join(p.home, 'outside', 'private.txt'), 'outside-content');
    fs.symlinkSync(path.join(p.home, 'outside', 'private.txt'), path.join(p.root, 'src/leak.js'));
    fs.symlinkSync('v.js', path.join(p.root, 'src/alias.js'));
    p.config({ candidateInputs: ['../outside-of-project.json'] });
    const { body } = await p.json(['run']);
    const c = p.candidate(body);
    const by = Object.fromEntries(c.source.dirty.map((d) => [d.path, d]));
    expect(by['src/leak.js']).toMatchObject({ state: 'escape' });
    expect(by['src/leak.js']).not.toHaveProperty('sha256');
    expect(by['src/alias.js']).toMatchObject({ state: 'file', link: 'v.js' });
    expect(c.generated['../outside-of-project.json']).toEqual({ state: 'escape' });
    const iso = await p.json(['run', '--isolated']);
    expect(iso.status).not.toBe(0);
    expect(iso.body.error).toMatch(/leaves the project: .*src\/leak\.js/);
    expect(p.snapshots()).toEqual([]);
  }, 60_000);

  it('UVE:099 a crashed session leaves a snapshot that the next run removes without touching a live one', async () => {
    p = await project(FILES);
    const crashed = p.start(['run', '--isolated'], { ...SLOTS, L1_ID: id(p, 'crash') }); await started(p, 'crash');
    const active = p.start(['run', '--isolated'], { ...SLOTS, L1_ID: id(p, 'active') }); const live = await started(p, 'active');
    expect(p.snapshots()).toHaveLength(2);
    crashed.child.kill('SIGKILL'); await crashed.done; go(p, 'crash');
    expect(p.snapshots()).toHaveLength(2); // nothing cleaned it up: the process is gone
    const next = await p.json(['run', '--isolated']);
    expect(next.status).toBe(0);
    expect(p.snapshots()).toEqual([path.basename(path.dirname(live.cwd))]);
    expect(fs.existsSync(path.join(live.cwd, 'src/v.js'))).toBe(true);
    go(p, 'active'); const r = await active.done;
    expect(r.body.verdict).toBe('PASS');
    expect(p.snapshots()).toEqual([]);
    expect(p.worktrees()).toEqual([p.root]);
  }, 90_000);
});

describe('UVE concurrent candidates', () => {
  let p; let a; let b; let first; let second;
  beforeAll(async () => {
    p = await project(FILES);
    a = p.start(['run', '--isolated'], { ...SLOTS, L1_ID: id(p, 'A') }); first = await started(p, 'A');
    p.write('src/v.js', 'export const v = 2;\n');
    b = p.start(['run', '--isolated'], { ...SLOTS, L1_ID: id(p, 'B') }); second = await started(p, 'B');
    p.write('src/v.js', 'export const v = 3;\n'); // a third edit while both are active
    go(p, 'A'); go(p, 'B'); [a, b] = await Promise.all([a.done, b.done]);
  }, 90_000);
  afterAll(() => p?.cleanup());

  it('UVE:305 two candidates verified at the same time keep their own results', () => {
    expect([a.body.verdict, b.body.verdict]).toEqual(['PASS', 'FAIL']);
    expect(a.body.candidate.id).not.toBe(b.body.candidate.id);
    expect(a.body.runDir).not.toBe(b.body.runDir);
    for (const r of [a, b]) for (const d of r.body.batchDetail) expect(d.receipt.candidateId).toBe(r.body.candidate.id);
    expect(a.body.failedIds ?? []).toEqual([]);
  });
  it('UVE:475 two concurrent sessions cannot mutate one another\'s candidate', () => {
    expect(first.cwd).not.toBe(second.cwd);
    expect(saw(p, 'A')).toBe('export const v = 1;\n');
    expect(saw(p, 'B')).toBe('export const v = 2;\n');
    expect([a.body.candidate.moved, b.body.candidate.moved]).toEqual([false, false]);
  });

  it('UVE:304 UVE:100 continuous edits, cancellation, crashes and repeated runs never reach a verified candidate', async () => {
    p.write('src/v.js', 'export const v = 1;\n');
    let n = 0; let stop = false;
    const editor = (async () => { while (!stop) { n += 1; p.write('src/other.js', `export const n = ${n};\n`); p.write('src/v.js', `export const v = 1; // ${n}\n`); await new Promise((r) => setTimeout(r, 40)); } })();
    const kill = async (name, sig) => { const r = p.start(['run', '--isolated'], { ...SLOTS, L1_ID: id(p, name) }); await Promise.race([started(p, name).catch(() => null), r.done]); r.child.kill(sig); await r.done; go(p, name); };
    const seen = [];
    try {
      for (let i = 0; i < 4; i += 1) {
        const r = await p.json(['run', '--isolated']);
        // A tree that moves while it is being copied is refused by name; a snapshot that was taken is exact.
        if (r.body.error) expect(r.body.error).toMatch(/changed while the snapshot was being taken|does not match its candidate/);
        else { expect(r.body.candidate).toMatchObject({ isolated: true, moved: false }); expect(r.body.verdict).toBe('PASS'); }
        seen.push(r.body.error ? 'refused' : 'exact');
      }
    } finally { stop = true; await editor; }
    await kill('cancel', 'SIGTERM'); await kill('crash', 'SIGKILL');
    for (let i = 0; i < 2; i += 1) expect((await p.json(['run', '--isolated'])).body.verdict).toBe('PASS');
    expect(n).toBeGreaterThan(20);
    expect(seen).toHaveLength(4);
    expect(seen.filter((x) => x === 'exact').length, seen.join()).toBeGreaterThan(1);
    expect(p.snapshots()).toEqual([]);
    expect(p.worktrees()).toEqual([p.root]);
  }, 120_000);
});
