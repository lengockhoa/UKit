// End-to-end: real ukit-native engine + real broker + real tools through executeProgram (684-687, 696-698).
// Dependent sequences, reduction, conditionals, loops, parallel batches, and concurrent multi-agent / multi-workspace runs.
// Skipped with a reason when no ukit-native binary advertising "codemode" is present (UKIT_NATIVE_BIN or native/target/release).
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createNativeQuickJsEngine } from '../../template_project/.claude/ukit/codemode/engine.mjs';
import { executeProgram } from '../../template_project/.claude/ukit/codemode/run.mjs';
import { cleanTemp, mkProject } from './_helpers.js';

afterEach(cleanTemp);

const LOCAL = path.resolve('native/target/release/ukit-native');
const binEnv = process.env.UKIT_NATIVE_BIN ? process.env : fs.existsSync(LOCAL) ? { ...process.env, UKIT_NATIVE_BIN: LOCAL } : process.env;
const HAVE = Boolean((await createNativeQuickJsEngine({ env: binEnv }).available().catch(() => ({ ok: false }))).ok);
const real = HAVE ? it : it.skip;
const why = HAVE ? '' : ' [skipped: no ukit-native binary advertising "codemode" (set UKIT_NATIVE_BIN or build native/target/release/ukit-native)]';

const policy = { decide: async () => ({ allow: true, strategy: 'programmatic', reasons: [] }), recordOutcome: async () => ({}), readCodeModeConfig: async () => ({ enabled: true, mode: 'auto', writes: false }) };
const run = (p, program, extra = {}) => executeProgram(
  { program, projectRoot: p.root, sessionId: 'e2e', integration: 'claude', modelKey: 'claude|||e2e', ...extra },
  { engine: createNativeQuickJsEngine({ env: binEnv }), policy, telemetry: null, scheduler: null, journalApi: null, env: p.env, repairs: new Map() },
);
const FILES = {
  'index.txt': 'a.txt\nb.txt\nc.txt\n', 'a.txt': 'one\ntwo\nTODO fix\n', 'b.txt': 'TODO later\nTODO never\n', 'c.txt': 'clean\n',
  'config.json': '{"mode":"deep","limit":2}', 'pages/p1.txt': 'x', 'pages/p2.txt': 'y', 'pages/p3.txt': 'END', 'pages/p4.txt': 'never-read',
};

describe('end-to-end programs (real engine + broker + tools)', () => {
  real(`dependent sequence: read the list, then read each file it names${why}`, async () => {
    const p = mkProject(FILES);
    const r = await run(p, `const names = (await tools.read({ path: 'index.txt' })).text.trim().split('\\n');
      const out = []; for (const n of names) out.push({ n, lines: (await tools.read({ path: n })).text.trim().split('\\n').length }); return out;`);
    expect(r).toMatchObject({ status: 'ok', value: [{ n: 'a.txt', lines: 3 }, { n: 'b.txt', lines: 2 }, { n: 'c.txt', lines: 1 }] });
    expect(r.stats.toolCalls).toBe(4);
    expect(r.completedOps).toHaveLength(4);
  });
  real(`reduction: many files are aggregated in the sandbox and only the aggregate comes back${why}`, async () => {
    const p = mkProject(FILES);
    const r = await run(p, `const g = await tools.grep({ pattern: 'TODO' });
      const per = {}; for (const m of g.matches) per[m.path] = (per[m.path] || 0) + 1;
      return { total: g.matches.length, per, files: Object.keys(per).sort() };`);
    expect(r.status).toBe('ok');
    expect(r.value).toEqual({ total: 3, per: { 'a.txt': 1, 'b.txt': 2 }, files: ['a.txt', 'b.txt'] });
    expect(r.stats.resultBytes).toBeLessThan(200);
    expect(r.stats.intermediateBytes).toBeGreaterThanOrEqual(r.stats.resultBytes);
  });
  real(`conditionals: the branch depends on data read earlier${why}`, async () => {
    const p = mkProject(FILES);
    const prog = (file) => `const cfg = JSON.parse((await tools.read({ path: 'config.json' })).text);
      if (cfg.mode === 'deep') { const s = await tools.stat({ path: '${file}' }); return s.exists ? { branch: 'deep', size: s.size } : { branch: 'deep-missing' }; }
      return { branch: 'shallow' };`;
    expect((await run(p, prog('a.txt'))).value).toEqual({ branch: 'deep', size: 17 });
    expect((await run(p, prog('nope.txt'))).value).toEqual({ branch: 'deep-missing' });
  });
  real(`bounded loop: stops at the sentinel and never reads past it${why}`, async () => {
    const p = mkProject(FILES);
    const r = await run(p, `let i = 1; const seen = []; while (i <= 4) { const t = (await tools.read({ path: 'pages/p' + i + '.txt' })).text; seen.push(t); if (t === 'END') break; i += 1; } return seen;`);
    expect(r.value).toEqual(['x', 'y', 'END']);
    expect(r.stats.toolCalls).toBe(3);
  });
  real(`parallel batch: Promise.all over reads keeps request order${why}`, async () => {
    const p = mkProject(FILES);
    const r = await run(p, `const rs = await Promise.all(['a.txt', 'b.txt', 'c.txt'].map((f) => tools.read({ path: f }))); return rs.map((x) => x.text.split('\\n')[0]);`);
    expect(r.value).toEqual(['one', 'TODO later', 'clean']);
  });
  real(`a failing tool call inside a program is catchable and reported as data${why}`, async () => {
    const p = mkProject(FILES);
    const r = await run(p, `const out = { ok: 0, failed: 0 }; for (const f of ['a.txt', 'missing.txt', 'c.txt']) { try { await tools.read({ path: f }); out.ok += 1; } catch (e) { out.failed += 1; } } return out;`);
    expect(r.value).toEqual({ ok: 2, failed: 1 });
  });
  real(`Promise.allSettled over tools.parallel keeps the other items when one is missing or denied (the api doc's advice)${why}`, async () => {
    const p = mkProject(FILES);
    const r = await run(p, `const files = ['a.txt', 'missing.txt', '../outside.txt', 'c.txt'];
      const rs = await Promise.allSettled(tools.parallel(files.map((f) => ({ tool: 'read', args: { path: f } }))));
      return rs.map((x, i) => x.status === 'fulfilled' ? { f: files[i], first: x.value.text.split('\\n')[0] } : { f: files[i], category: x.reason.category });`);
    expect(r.status).toBe('ok');
    expect(r.value).toEqual([{ f: 'a.txt', first: 'one' }, { f: 'missing.txt', category: 'invalid-args' }, { f: '../outside.txt', category: 'permission-denied' }, { f: 'c.txt', first: 'clean' }]);
    expect(r.denials).toBe(1);
  });
});

describe('end-to-end concurrency (real engine)', () => {
  real(`two agent ids in one session and workspace run concurrently with isolated results${why}`, async () => {
    const p = mkProject(FILES);
    const prog = (tag) => `const t = (await tools.read({ path: 'a.txt' })).text; let n = 0; for (let i = 0; i < 3; i += 1) { n += (await tools.read({ path: 'b.txt' })).text.length; } return { tag: '${tag}', first: t.split('\\n')[0], n };`;
    const [a, b] = await Promise.all([run(p, prog('A'), { agentId: 'agent-a' }), run(p, prog('B'), { agentId: 'agent-b' })]);
    expect(a).toMatchObject({ status: 'ok', agentId: 'agent-a', value: { tag: 'A', first: 'one', n: 3 * 22 } });
    expect(b).toMatchObject({ status: 'ok', agentId: 'agent-b', value: { tag: 'B', first: 'one', n: 3 * 22 } });
    expect(a.executionId).not.toBe(b.executionId);
  });
  real(`one agent's failing program does not disturb the other's${why}`, async () => {
    const p = mkProject(FILES);
    const [bad, good] = await Promise.all([
      run(p, `await tools.read({ path: 'a.txt' }); throw new Error('agent-a blew up');`, { agentId: 'agent-a' }),
      run(p, `return (await tools.read({ path: 'c.txt' })).text.trim();`, { agentId: 'agent-b' }),
    ]);
    expect(bad.status).not.toBe('ok');
    expect(good).toMatchObject({ status: 'ok', value: 'clean', agentId: 'agent-b' });
  });
  real(`separate workspaces run the same program concurrently and each sees only its own files${why}`, async () => {
    const w1 = mkProject({ 'data.txt': 'workspace-one', 'only1.txt': '1' });
    const w2 = mkProject({ 'data.txt': 'workspace-two', 'only2.txt': '2' });
    const program = `const d = (await tools.read({ path: 'data.txt' })).text; const l = await tools.list({ dir: '.' }); return { d, names: l.entries.map((e) => e.name).sort() };`;
    const rs = await Promise.all([run(w1, program, { agentId: 'a1' }), run(w2, program, { agentId: 'a2' }), run(w1, program, { agentId: 'a3' }), run(w2, program, { agentId: 'a4' })]);
    expect(rs.map((r) => r.status)).toEqual(['ok', 'ok', 'ok', 'ok']);
    expect(rs[0].value).toEqual({ d: 'workspace-one', names: ['data.txt', 'only1.txt'] });
    expect(rs[2].value).toEqual(rs[0].value);
    expect(rs[1].value).toEqual({ d: 'workspace-two', names: ['data.txt', 'only2.txt'] });
    expect(rs[3].value).toEqual(rs[1].value);
  });
  real(`a program cannot reach another workspace: the path is denied and the other workspace stays unread${why}`, async () => {
    const w1 = mkProject({ 'x.txt': 'mine' });
    const w2 = mkProject({ 'secret.txt': 'theirs' });
    const r = await run(w1, `return (await tools.read({ path: ${JSON.stringify(path.join(w2.root, 'secret.txt'))} })).text;`);
    expect(r.status).not.toBe('ok');
    expect(JSON.stringify(r)).not.toContain('theirs');
    expect(r.denials).toBeGreaterThan(0);
  });
});

describe('end-to-end: skip reason is visible', () => {
  it(`reports whether the real binary is present${why}`, () => { expect(typeof HAVE).toBe('boolean'); });
});
