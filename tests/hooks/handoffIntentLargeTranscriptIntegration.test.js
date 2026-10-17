// P1-C integration: the REAL call sites (omp bridge Stop path, Stop coordinator, Claude
// guard hook) must reach the incremental intent cache for a transcript above 32 MiB.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve('.');
const MiB = 1024 * 1024;
let dir; let cache;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p1c-int-'));
  cache = path.join(dir, 'cache');
  process.env.UKIT_INTENT_CACHE_DIR = cache;
});
afterAll(() => { delete process.env.UKIT_INTENT_CACHE_DIR; fs.rmSync(dir, { recursive: true, force: true }); });

const cmd = (c) => JSON.stringify({ type: 'user', message: { role: 'user', content: `<command-name>/ukit:${c}</command-name>` } }) + '\n';
const pad = JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'y'.repeat(4000) }] } }) + '\n';
function big(name, { head = '', middle = '', tail = '', mib = 40 }) {
  const f = path.join(dir, name);
  const half = pad.repeat(Math.ceil((mib * MiB) / 2 / pad.length));
  fs.writeFileSync(f, head + half + middle + half + tail);
  expect(fs.statSync(f).size).toBeGreaterThan(32 * MiB);
  return f;
}
const cacheFiles = () => (fs.existsSync(cache) ? fs.readdirSync(cache).filter((n) => n.endsWith('.json')) : []);
const converge = async (fn, n = 8) => { let r; for (let i = 0; i < n; i += 1) r = await fn(); return r; };

describe('P1-C real call sites use the incremental scan above 32 MiB', () => {
  for (const [label, where] of [['intent at start', 'head'], ['intent in middle', 'middle'], ['intent at end', 'tail']]) {
    it(`omp bridge Stop path (resolveStopPhase) — ${label}`, async () => {
      const bridge = await import(path.join(ROOT, 'template_project/.claude/ukit/runtime/execution-ledger.mjs')); // the module the omp bridge imports resolveStopPhase from
      const f = big(`omp-${where}.jsonl`, { [where]: cmd('handoff-create') });
      const before = cacheFiles().length;
      expect(await converge(() => bridge.resolveStopPhase(f))).toBe('create');
      expect(cacheFiles().length).toBeGreaterThan(before); // proves the cache was used, not just the module
    });
  }

  it('omp bridge Stop path — no intent anywhere stays strict (null) then converges to a conclusive null', async () => {
    const bridge = await import(path.join(ROOT, 'template_project/.claude/ukit/runtime/execution-ledger.mjs')); // the module the omp bridge imports resolveStopPhase from
    const f = big('omp-none.jsonl', {});
    expect(await bridge.resolveStopPhase(f)).toBeNull();
    expect(await converge(() => bridge.resolveStopPhase(f))).toBeNull();
  });

  it('Stop coordinator (transcriptShowsHandoffRun) — fullstack at start converges to true; no intent converges to false', async () => {
    const sc = await import(path.join(ROOT, 'template_project/.claude/ukit/runtime/stop-coordinator.mjs'));
    const a = big('sc-full.jsonl', { head: cmd('handoff-fullstack') });
    expect(await sc.transcriptShowsHandoffRun(a)).toBeNull(); // first call: inconclusive => keeps blocking
    expect(await converge(() => sc.transcriptShowsHandoffRun(a))).toBe(true);
    const b = big('sc-none.jsonl', {});
    expect(await converge(() => sc.transcriptShowsHandoffRun(b))).toBe(false);
  });

  it('Stop coordinator — a later create supersedes an older fullstack after append', async () => {
    const sc = await import(path.join(ROOT, 'template_project/.claude/ukit/runtime/stop-coordinator.mjs'));
    const f = big('sc-append.jsonl', { head: cmd('handoff-fullstack') });
    expect(await converge(() => sc.transcriptShowsHandoffRun(f))).toBe(true);
    fs.appendFileSync(f, cmd('handoff-create'));
    expect(await sc.transcriptShowsHandoffRun(f)).toBe(false);
  });

  it('claude guard hook: >32 MiB create session is enforced (denies a src write), not just advised', () => {
    const proj = path.join(dir, 'proj');
    fs.mkdirSync(path.join(proj, '.claude/hooks'), { recursive: true });
    fs.mkdirSync(path.join(proj, '.ukit/storage'), { recursive: true });
    fs.cpSync(path.join(ROOT, 'template_project/.claude/ukit'), path.join(proj, '.claude/ukit'), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'template_project/.claude/hooks/handoff-model-guard.sh'), path.join(proj, '.claude/hooks/handoff-model-guard.sh'));
    const f = big('hook-create.jsonl', { head: cmd('handoff-create') });
    const run = () => spawnSync('bash', [path.join(proj, '.claude/hooks/handoff-model-guard.sh')], {
      cwd: proj,
      env: { ...process.env, CLAUDE_PROJECT_DIR: proj, UKIT_INTENT_CACHE_DIR: '' },
      input: JSON.stringify({ tool_name: 'Write', session_id: 'sess-p1c', transcript_path: f, tool_input: { file_path: path.join(proj, 'src/app.js'), content: 'x' } }),
      encoding: 'utf8', timeout: 20000,
    });
    let r; let blocked = false;
    for (let i = 0; i < 8 && !blocked; i += 1) { r = run(); blocked = r.status === 2 || /"decision"\s*:\s*"block"|deny/i.test(r.stdout + r.stderr); }
    expect(blocked, `${r.status} ${r.stdout} ${r.stderr}`).toBe(true);
    expect(fs.readdirSync(path.join(proj, '.ukit/storage/cache/handoff-intent')).length).toBeGreaterThan(0);
  });
});
