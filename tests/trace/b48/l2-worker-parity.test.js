// @test-size large
// The way of starting a batch that was removed (executeRequest in uve-worker-protocol.mjs at NOW) against the one that stayed (runBatch):
// the same framework processes through both, the same answer. The recorded answers serve a checkout without history.
// Update the record: UKIT_WRITE_PARITY=1 with the full history.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { processes } from '../../helpers/uveBatchWorker.js';
import { hasHistory, NOW, ROOT } from './l2-history.mjs';

const AT = 'template_project/.claude/ukit/index'; const RECORD = path.join(ROOT, 'docs/release/evidence/v5-b48-l2-worker-parity.json');
const SLEEP = 'Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0);'; const report = (rs) => `fs.writeFileSync(report,JSON.stringify({results:${rs}}));`;
const SCENARIOS = {
  'every test passes': ['green()'],
  'one test fails': ["green({'tests/b.test.js':'failed'});process.exitCode=1"],
  'a failing test and exit 0': ["green({'tests/b.test.js':'failed'})"],
  'every test passes, the framework exits 1': ['green();process.exitCode=1'],
  'every test passes, the framework exits 2': ['green();process.exitCode=2'],
  'the framework crashes': ['process.exit(3)'],
  'the framework is killed': ["process.kill(process.pid,'SIGKILL')"],
  'no report': [''],
  'an unreadable report': ["fs.writeFileSync(report,'{')"],
  'a report without tests': [report('[]')],
  'one file is missing in the report': [report("[{id:'a',file:files[0],outcome:'passed'}]")],
  'time is up': [SLEEP, { timeoutMs: 3000 }],
  'the caller cancels': [SLEEP, { cancel: true }],
};
const FILES = ['tests/a.test.js', 'tests/b.test.js']; const history = hasHistory();

describe.skipIf(process.platform === 'win32')('UVE-P2:L460 the removed way of starting a batch and the one that stayed', () => {
  const p = processes(FILES); let dir; let old; let shim; const recorded = fs.existsSync(RECORD) ? JSON.parse(fs.readFileSync(RECORD, 'utf8')) : { answers: {} }; const seen = {};
  beforeAll(async () => {
    if (!history) return;
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uve-parity-')); const url = (f) => pathToFileURL(f).href;
    const text = spawnSync('git', ['show', `${NOW}:${AT}/uve-worker-protocol.mjs`], { cwd: ROOT, encoding: 'utf8' }).stdout; expect(text).toContain('export async function executeRequest');
    fs.writeFileSync(path.join(dir, 'adapters.mjs'), `export { adapterManifest } from ${JSON.stringify(url(path.join(ROOT, AT, 'test-batches-adapters.mjs')))};\nexport const ADAPTERS = {};\n`); // the scripted framework in place of vitest
    fs.writeFileSync(path.join(dir, 'old.mjs'), text.replace("'./test-batches-adapters.mjs'", "'./adapters.mjs'").replace("'./uve-worker-hygiene.mjs'", JSON.stringify(url(path.join(ROOT, AT, 'uve-worker-hygiene.mjs')))));
    old = await import(/* @vite-ignore */ url(path.join(dir, 'old.mjs'))); shim = await import(/* @vite-ignore */ url(path.join(dir, 'adapters.mjs')));
  });
  afterAll(() => { p.cleanup(); if (dir) fs.rmSync(dir, { recursive: true, force: true }); if (history && process.env.UKIT_WRITE_PARITY) fs.writeFileSync(RECORD, `${JSON.stringify({ kind: 'uve-worker-parity', schema: 1, removedAfter: NOW, answers: seen }, null, 1)}\n`); });
  const signal = (o) => { if (!o.cancel) return {}; const c = new AbortController(); setTimeout(() => c.abort('the test'), 1500); return { signal: c.signal }; };
  const short = (status, results, more) => ({ status, outcomes: (results ?? []).map((r) => r.outcome), incomplete: more.incomplete === true });

  const same = async (name) => {
    const [body, o = {}] = SCENARIOS[name];
    const r = await p.run(body, { ...(o.timeoutMs ? { timeoutMs: o.timeoutMs } : {}), ...signal(o) }); const now = short(r.receipt.status, r.results, r.receipt);
    if (history) {
      shim.ADAPTERS.vitest = p.script(body);
      const was = await old.executeRequest(old.makeRequest({ adapter: 'vitest', tests: FILES, timeoutMs: o.timeoutMs ?? 20_000 }), { ctx: { root: p.root }, dir: fs.mkdtempSync(path.join(dir, 'r-')), ...signal(o) });
      seen[name] = short(was.status, was.results, was); if (!process.env.UKIT_WRITE_PARITY) expect(recorded.answers[name], name).toEqual(seen[name]);
      expect(now.status, name).toBe(seen[name].status);
    }
    const before = history ? seen[name] : recorded.answers[name];
    expect(now.status, name).toBe(before.status); if (before.outcomes.length) expect(now.outcomes, name).toEqual(before.outcomes); if (before.incomplete) expect(now.incomplete, name).toBe(true);
  };
  const cut = (name) => Boolean(SCENARIOS[name][1]);
  it('same answer for every way the framework itself ends', async () => { for (const name of Object.keys(SCENARIOS).filter((n) => !cut(n))) await same(name); }, 300_000);
  it('same answer when the time is up and when the caller cancels', async () => { const names = Object.keys(SCENARIOS).filter(cut); expect(names).toHaveLength(2); for (const name of names) await same(name); }, 120_000);
});
