// Reqs 664/680: recovery after state loss, corruption, kill and concurrent recovery; never invented test evidence.
// Both engines (JS twin always, native binary when present). Companion bench: scripts/bench/uve-recovery.mjs.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { computeImpact } from '../../template_project/.claude/ukit/index/lib/impact.mjs';
import { resolveHostBinary } from './helpers/hostBinary.js';
import { checkState, evidenceHonest } from '../../scripts/bench/uve-recovery.mjs';

const bin = process.platform === 'win32' ? null : resolveHostBinary();
const tmps = [];
afterEach(() => { while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });
const setup = () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-rec-'))); tmps.push(root);
  const files = []; const edges = [];
  for (let i = 0; i < 12; i++) { fs.writeFileSync(path.join(root, `m${i}.js`), `m${i}`); files.push(`m${i}.js`); edges.push({ from: `m${i}.js`, to: `./m${(i + 1) % 12}`, kind: 'import' }); }
  return { root, stateDir: path.join(root, '.state'), projectId: 'bench', edges, files };
};
const cd = (q) => path.join(q.stateDir, 'cache');
const ptr = (q) => path.join(cd(q), 'checkpoint-bench.json');
const segOf = (q) => path.join(cd(q), JSON.parse(fs.readFileSync(ptr(q), 'utf8')).segment);
const engines = [['js', (q, x = {}) => computeImpact({ ...q, ...x })]];
if (bin) engines.push(['native', (q, x = {}) => JSON.parse(spawnSync(bin, [], { input: `${JSON.stringify({ v: 2, requestId: 'r', candidateId: 'c', projectId: 'bench', op: 'impact', payload: { ...q, ...x } })}\n`, encoding: 'utf8' }).stdout.trim().split('\n').pop()).payload]);

describe.each(engines)('recovery after state loss and corruption (%s)', (_n, run) => {
  const corruptions = {
    'pointer truncated': [(q) => fs.writeFileSync(ptr(q), fs.readFileSync(ptr(q)).subarray(0, 30)), 'checkpoint-corrupt'],
    'segment bit flip': [(q) => { const f = segOf(q); const b = fs.readFileSync(f); b[b.length >> 1] ^= 1; fs.writeFileSync(f, b); }, 'segment-digest-mismatch'],
    'segment deleted': [(q) => fs.unlinkSync(segOf(q)), 'segment-missing'],
  };
  it.each(Object.entries(corruptions))('%s: detected with a named reason, full required, consistent rebuild, no invented evidence', (_c, [corrupt, reason]) => {
    const q = setup(); run(q); corrupt(q);
    const r = run(q);
    expect(r.cold).toBe(true); expect(r.uncertain).toBe(true); expect(r.reasons).toContain(`cold-reason:${reason}`);
    expect(r.plan.fullRequired).toBe(true); expect(evidenceHonest(r)).toBe(true);
    expect(checkState(q)).toMatchObject({ ok: true }); expect(run(q).cold).toBe(false);
  });
  it('deleting the whole disposable cache rebuilds from generation 1 and is consistent', () => {
    const q = setup(); run(q); run(q); fs.rmSync(cd(q), { recursive: true, force: true });
    const r = run(q); expect(r.cold).toBe(true); expect(r.state.graphRevision).toBe(1); expect(checkState(q).ok).toBe(true);
  });
  it('a lock + tmp left by a SIGKILLed owner does not stop recovery and never yields test results', () => {
    const q = setup(); run(q);
    const lp = path.join(cd(q), 'checkpoint-bench.lock'); fs.writeFileSync(lp, '{"pid":1}'); fs.writeFileSync(path.join(cd(q), 'checkpoint-bench.1.dead.tmp'), '{"half');
    const old = new Date(Date.now() - 60_000); fs.utimesSync(lp, old, old);
    const r = run(q); expect(r.commit).toBe('committed'); expect(r.evidence.testResults).toBeNull(); expect(checkState(q).ok).toBe(true);
  });
  it('recovered state never contains pass/fail records (664)', () => {
    const q = setup(); run(q); fs.writeFileSync(ptr(q), '{x'); run(q);
    expect(fs.readFileSync(segOf(q), 'utf8')).not.toMatch(/"(pass|passed|fail|failed|status)"/i);
  });
});

describe('concurrent recovery under writers (real processes)', () => {
  const worker = (q, extra) => new Promise((res) => {
    const c = spawn(process.execPath, [path.resolve('scripts/bench/uve-recovery.mjs'), '--worker', 'writer', JSON.stringify({ engine: 'js', q, ...extra })], { stdio: 'ignore' });
    c.on('close', () => res());
  });
  it('mutators racing a recovery from a corrupt pointer: generation is monotonic, state is transactionally consistent', async () => {
    const q = setup(); computeImpact(q); fs.writeFileSync(ptr(q), '{x');
    await Promise.all([0, 1, 2, 3].map((i) => worker(q, { mutate: q.files[i], tag: i, rounds: 3 })));
    const final = computeImpact(q); // settles whatever the race left behind
    expect(final.ok).toBe(true); expect(evidenceHonest(final)).toBe(true);
    const st = checkState(q); expect(st.problems.filter((p) => !p.startsWith('entry-mismatch'))).toEqual([]);
    expect(checkState(q).ok).toBe(true); expect(st.generation).toBeGreaterThanOrEqual(1);
  }, 30_000);
  it('SIGKILL of a writer mid-loop leaves a readable state that recovery settles', async () => {
    const q = setup(); computeImpact(q);
    const c = spawn(process.execPath, [path.resolve('scripts/bench/uve-recovery.mjs'), '--worker', 'writer', JSON.stringify({ engine: 'js', q, mutate: 'm0.js', tag: 'k' })], { stdio: 'ignore' });
    const lp = path.join(cd(q), 'checkpoint-bench.lock');
    // Condition-based: kill once the writer is demonstrably mid-loop (holds its lock), bounded at 5 s.
    for (let i = 0; i < 100 && !fs.existsSync(lp); i += 1) await new Promise((s) => setTimeout(s, 50));
    c.kill('SIGKILL'); await new Promise((s) => c.on('close', s));
    if (fs.existsSync(lp)) { const old = new Date(Date.now() - 60_000); fs.utimesSync(lp, old, old); }
    const r = computeImpact(q); expect(['committed', 'superseded']).toContain(r.commit); expect(evidenceHonest(r)).toBe(true);
    expect(checkState(q).ok).toBe(true);
  }, 30_000);
});
