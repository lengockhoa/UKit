import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// V5-18: two worktrees holding different versions of one symbol, incremental refresh on
// modify/rename/delete, and safe-patch refusal of stale/ambiguous transformations.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const INDEX = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index');
const core = await import(path.join(INDEX, 'lib', 'index-core.mjs'));
const { applySafePatch } = await import(path.join(INDEX, 'safe-patch.mjs'));

const FILLER = 120;
let sandbox;
let A;
let B;
const timings = {};

const git = (cwd, ...args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout;
};
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const sym = async (root) => (await core.querySymbolCandidates({ rootDir: root, query: 'computeTotal' }))
  .filter((c) => c.name === 'computeTotal');
const ms = async (fn) => { const t = performance.now(); const v = await fn(); return [performance.now() - t, v]; };
const p50 = (xs) => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)];

beforeAll(async () => {
  sandbox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-v518-')));
  A = path.join(sandbox, 'A');
  B = path.join(sandbox, 'B');
  fs.mkdirSync(A);
  git(A, 'init', '-q', '-b', 'main');
  git(A, 'config', 'user.email', 't@t');
  git(A, 'config', 'user.name', 't');
  fs.writeFileSync(path.join(A, '.gitignore'), '.cache/\n');
  fs.writeFileSync(path.join(A, 'calc.js'), 'export function computeTotal(a, b) {\n  return a + b;\n}\n');
  for (let i = 0; i < FILLER; i += 1) {
    fs.writeFileSync(path.join(A, `mod${i}.js`), `export function helper${i}(x) {\n  return x + ${i};\n}\n`);
  }
  git(A, 'add', '.');
  git(A, 'commit', '-q', '-m', 'init');
  git(A, 'worktree', 'add', '-q', '-b', 'other', B);
  // Different version of the same symbol in B: other signature, different line.
  fs.writeFileSync(path.join(B, 'calc.js'), '// pricing v2\n// extra\nexport function computeTotal(items, taxRate, discount) {\n  return items.length * taxRate - discount;\n}\n');
  await core.buildCodeIndex({ rootDir: A });
  await core.buildCodeIndex({ rootDir: B });
}, 120000);

afterAll(() => {
  try { git(A, 'worktree', 'remove', B); } catch { /* dirty worktree: prune below */ }
  try { fs.rmSync(sandbox, { recursive: true, force: true }); } catch { /* best effort */ }
  try { git(A, 'worktree', 'prune'); } catch { /* repo already gone */ }
  if (process.env.UKIT_V518_LOG) console.log(`V518_TIMINGS ${JSON.stringify(timings)}`);
});

describe('two worktrees, one symbol', () => {
  it('keeps the index cache under each worktree root', () => {
    expect(core.getIndexDir(A)).toBe(path.join(A, '.cache', 'index'));
    expect(core.getIndexDir(B)).toBe(path.join(B, '.cache', 'index'));
    expect(fs.existsSync(core.getIndexDir(A))).toBe(true);
    expect(fs.existsSync(core.getIndexDir(B))).toBe(true);
  });

  it('A and B each resolve their own location and never see the other version', async () => {
    const a = await sym(A);
    const b = await sym(B);
    expect(a).toHaveLength(1);
    expect(b).toHaveLength(1);
    expect(a[0]).toMatchObject({ filePath: 'calc.js', line: 1 });
    expect(b[0]).toMatchObject({ filePath: 'calc.js', line: 3 });
    const outlineA = JSON.stringify(await core.getFileOutline({ rootDir: A, filePath: 'calc.js' }));
    const outlineB = JSON.stringify(await core.getFileOutline({ rootDir: B, filePath: 'calc.js' }));
    expect(outlineA).toContain('computeTotal');
    expect(outlineA).not.toContain('discount');
    expect(outlineB).toContain('computeTotal');
  });

  it('queries are isolated (measured p50 per worktree)', async () => {
    for (const [name, root] of [['A', A], ['B', B]]) {
      const xs = [];
      for (let i = 0; i < 15; i += 1) xs.push((await ms(() => sym(root)))[0]);
      timings[`queryP50_${name}`] = Number(p50(xs).toFixed(2));
      expect(timings[`queryP50_${name}`]).toBeLessThan(2000);
    }
  });
});

describe('incremental refresh while querying (worktree A)', () => {
  const full = async () => (await ms(() => core.buildCodeIndex({ rootDir: A })))[0];

  it('modify: symbol line moves and the refresh reuses unchanged files', async () => {
    fs.writeFileSync(path.join(A, 'calc.js'), '// header\n// header 2\n// header 3\nexport function computeTotal(a, b) {\n  return a + b;\n}\n');
    const [inc, summary] = await ms(() => core.buildCodeIndex({ rootDir: A, changedFiles: ['calc.js'] }));
    expect(summary.mode).toBe('incremental');
    expect(summary.parsedCodeFileCount).toBe(1);
    expect(summary.reusedCodeFileCount).toBeGreaterThanOrEqual(FILLER);
    expect((await sym(A))[0]).toMatchObject({ filePath: 'calc.js', line: 4 });
    expect((await sym(B))[0]).toMatchObject({ line: 3 });
    timings.incrementalModifyMs = Number(inc.toFixed(1));
  });

  it('rename: new path answers, old path is gone', async () => {
    fs.renameSync(path.join(A, 'calc.js'), path.join(A, 'totals.js'));
    const [inc, summary] = await ms(() => core.buildCodeIndex({ rootDir: A, changedFiles: ['calc.js', 'totals.js'] }));
    expect(summary.mode).toBe('incremental');
    const found = await sym(A);
    expect(found.map((c) => c.filePath)).toEqual(['totals.js']);
    timings.incrementalRenameMs = Number(inc.toFixed(1));
  });

  it('delete: symbol disappears from A only', async () => {
    fs.rmSync(path.join(A, 'totals.js'));
    const [inc, summary] = await ms(() => core.buildCodeIndex({ rootDir: A, changedFiles: ['totals.js'] }));
    expect(summary.mode).toBe('incremental');
    expect(summary.removedFiles).toContain('totals.js');
    expect(await sym(A)).toHaveLength(0);
    expect(await sym(B)).toHaveLength(1);
    timings.incrementalDeleteMs = Number(inc.toFixed(1));
  });

  it('measures incremental vs warm-full vs cold-full rebuild (numbers logged, no speed claim asserted)', async () => {
    const incs = [];
    const warm = [];
    const cold = [];
    for (let i = 0; i < 5; i += 1) {
      fs.writeFileSync(path.join(A, 'mod0.js'), `export function helper0(x) {\n  return x + ${i + 100};\n}\n`);
      incs.push((await ms(() => core.buildCodeIndex({ rootDir: A, changedFiles: ['mod0.js'] })))[0]);
      fs.writeFileSync(path.join(A, 'mod0.js'), `export function helper0(x) {\n  return x + ${i + 200};\n}\n`);
      warm.push(await full());
    }
    for (let i = 0; i < 3; i += 1) {
      fs.rmSync(core.getIndexDir(A), { recursive: true, force: true });
      core.clearIndexArtifactCache(A);
      cold.push(await full());
    }
    timings.incrementalP50Ms = Number(p50(incs).toFixed(1));
    timings.warmFullP50Ms = Number(p50(warm).toFixed(1));
    timings.coldFullP50Ms = Number(p50(cold).toFixed(1));
    timings.files = FILLER + 1;
    // Correctness after every path: the index still answers for helper0 and B is unaffected.
    expect((await core.querySymbolCandidates({ rootDir: A, query: 'helper0' })).some((c) => c.name === 'helper0')).toBe(true);
    expect(await sym(B)).toHaveLength(1);
    expect(Object.values(timings).every((v) => Number.isFinite(v))).toBe(true);
  }, 60000);
});

describe('safe-patch deterministic transformation', () => {
  const run = (file, extra) => applySafePatch({ projectRoot: B, filePath: file, ...extra });

  it('valid anchored patch applies (with matching expectSha)', async () => {
    const f = path.join(B, 'calc.js');
    const r = await run('calc.js', {
      anchor: 'computeTotal', oldString: 'items.length * taxRate - discount', newString: 'items.length * taxRate',
      expectSha: sha(f),
    });
    expect(r.status).toBe('patched');
    expect(fs.readFileSync(f, 'utf8')).toContain('return items.length * taxRate;');
  });

  it('outdated snapshot is refused and the file stays byte-identical', async () => {
    const f = path.join(B, 'calc.js');
    const snapshot = sha(f);
    fs.appendFileSync(f, '// concurrent edit by the user\n');
    const before = fs.readFileSync(f);
    await expect(run('calc.js', {
      anchor: 'computeTotal', oldString: 'items.length * taxRate', newString: 'ZERO', expectSha: snapshot,
    })).rejects.toThrow(/Stale snapshot/);
    expect(fs.readFileSync(f).equals(before)).toBe(true);
    expect(fs.readFileSync(f, 'utf8')).toContain('concurrent edit by the user');
  });

  it('old text removed after the anchor was read is refused, user edit preserved', async () => {
    const f = path.join(B, 'calc.js');
    fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('items.length * taxRate', 'items.length * 2'));
    const before = fs.readFileSync(f);
    await expect(run('calc.js', {
      anchor: 'computeTotal', oldString: 'items.length * taxRate', newString: 'ZERO',
    })).rejects.toThrow(/occurrence is 0/);
    expect(fs.readFileSync(f).equals(before)).toBe(true);
  });

  it('a concurrent edit after the checks but before the write is refused (single-read + recheck)', async () => {
    const f = path.join(B, 'calc.js');
    fs.writeFileSync(f, 'export function computeTotal(items, taxRate) {\n  return items.length * taxRate;\n}\n');
    const snapshot = sha(f);
    await expect(run('calc.js', {
      anchor: 'computeTotal', oldString: 'items.length * taxRate', newString: 'ZERO', expectSha: snapshot,
      beforeCommit: () => fs.appendFileSync(f, '// racing user edit\n'),
    })).rejects.toThrow(/changed while the patch was being prepared/);
    const text = fs.readFileSync(f, 'utf8');
    expect(text).toContain('racing user edit');
    expect(text).toContain('items.length * taxRate');
    expect(text).not.toContain('ZERO');
  });

  it('a patched result reports before/after digests that chain into the next expectSha', async () => {
    const f = path.join(B, 'calc.js');
    fs.writeFileSync(f, 'export function computeTotal(items, taxRate) {\n  return items.length * taxRate;\n}\n');
    const r = await run('calc.js', { anchor: 'computeTotal', oldString: 'items.length * taxRate', newString: 'items.length * rate', expectSha: sha(f) });
    expect(r.sha256.before).not.toBe(r.sha256.after);
    expect(r.sha256.after).toBe(sha(f));
  });

  it('ambiguous anchor and ambiguous old text are refused, file untouched', async () => {
    const f = path.join(B, 'dup.js');
    fs.writeFileSync(f, 'export function twin() {\n  return 1;\n}\nexport function twin2() {\n  return 1;\n}\n');
    const before = fs.readFileSync(f);
    await expect(run('dup.js', { anchor: 'return 1;', oldString: 'return 1;', newString: 'return 2;' })).rejects.toThrow(/Anchor is/);
    await expect(run('dup.js', { anchor: 'function twin()', oldString: 'return 1;', newString: 'return 2;', contextLines: 20 }))
      .rejects.toThrow(/occurrence is 2/);
    expect(fs.readFileSync(f).equals(before)).toBe(true);
  });
});
