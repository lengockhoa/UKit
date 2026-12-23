// The `execute` op itself, driven by its shipped caller and by a bare session: no shell, no environment in what it says, a cancel
// line that reaches a running op, which program may be the controller, and whose word decides what is stored (UVE:501, 504, 507).
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { recordEvidence } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { openNativeSession } from '../../../template_project/.claude/ukit/index/lib/native.mjs';
import { execute, executorReady } from '../../../template_project/.claude/ukit/index/uve-execute.mjs';
import { resolveHostBinary } from '../../native/helpers/hostBinary.js';
import { project, texts } from './l1-kit.js';

const posix = it.skipIf(process.platform === 'win32'); const bin = resolveHostBinary(); const env = { ...process.env, UKIT_NATIVE_BIN: bin };
const pass = "import { it } from 'vitest';\nit('ok', () => {});\n";
const files = { 'tests/a.test.js': pass, 'tests/b.test.js': pass, 'src/store.js': 'export const s = { n: 0 };\n' };
for (const f of ['one', 'two']) files[`tests/leak/${f}.test.js`] = "import { expect, it } from 'vitest';\nimport { s } from '../../src/store.js';\nit('starts clean', () => { const n = s.n; s.n += 1; expect(n).toBe(0); });\n";
let p; beforeAll(async () => { p = await project(files, { index: false }); await p.refresh(); }); afterAll(() => p?.cleanup());

const request = (n, more = {}) => ({ batches: Array.from({ length: n }, (_, i) => ({ index: i + 1, files: [`f${i + 1}`] })), ...more });
const spec = (args, more = {}) => ({ cmd: process.execPath, args, cwd: p.home, env: {}, logFile: path.join(p.home, 'log'), timeoutMs: 60_000, ...more });
const good = { complete: true, cancelled: false, failures: [], silent: [], dirtyFile: null, ran: [], peakMb: null };

describe('the execute op', () => {
  it('UVE:501 a program gets its arguments as they are, without a shell, and no message repeats its environment', async () => {
    const odd = ['$HOME', '`id`', 'a b', '"q"', '; exit 9', '*']; const secret = ['not', 'to', 'be', 'said'].join('-'); const frames = [];
    const session = openNativeSession('execute', request(1), { env, onFrame: (f) => {
      frames.push(f);
      if (f.event === 'need') session.send({ type: 'command', id: f.id, cmd: process.execPath, args: ['-e', 'console.log(JSON.stringify([process.argv.slice(1), process.env.TOKEN, process.env.PATH ?? null]))', ...odd], cwd: p.home, env: { TOKEN: secret, PATH: null }, log: path.join(p.home, 'log'), timeoutMs: 60_000 });
      if (f.event === 'ended') session.send({ type: 'report', id: f.id, ...good });
    } });
    const end = await session.done;
    expect(end).toMatchObject({ ok: true, payload: { stopped: null, notRun: [] } });
    expect(JSON.parse(fs.readFileSync(path.join(p.home, 'log'), 'utf8'))).toEqual([odd, secret, null]);
    expect(frames.map((f) => f.event)).toEqual(['limits', 'batch-start', 'need', 'started', 'ended', 'batch-end']);
    expect(JSON.stringify([frames, end])).not.toContain(secret);
    const line = await execute(request(1), { env, prepare: () => ({ spec: spec([], { cmd: `${process.execPath} --version` }), finish: (proc) => ({ ...good, complete: !proc.error, error: proc.error }) }), onFrame: (f) => frames.push(f) });
    expect([line.ok, frames.at(-1).event, frames.at(-1).complete]).toEqual([true, 'batch-end', false]); // a command line is not a program
  }, 60_000);

  it('UVE:501 a cancel line reaches the op while a process runs: the process is ended and the next batch is not started', async () => {
    const stop = new AbortController(); const seen = []; const began = Date.now();
    const out = await execute(request(2), { env, signal: stop.signal, onFrame: (f) => seen.push(f.event), prepare: (need) => ({
      spec: spec(['-e', "const fs = require('node:fs'); fs.appendFileSync(process.env.UKIT_EV, JSON.stringify({ event: 'file-start', file: 'f1', at: Date.now() }) + '\\n'); setTimeout(() => {}, 60000)"], { env: { UKIT_EV: path.join(p.home, 'ev') }, eventsFile: path.join(p.home, 'ev'), onEvents: () => stop.abort() }),
      finish: (proc) => { seen.push([need.batch, proc.code]); return { ...good, complete: false, cancelled: true }; },
    }) });
    expect(out).toMatchObject({ ok: true, stopped: { reason: 'cancelled', batch: 2 }, notRun: [2] });
    expect(seen).toEqual(['batch-start', [1, process.platform === 'win32' ? 1 : null], 'batch-end']);
    expect(Date.now() - began).toBeLessThan(12_000); // the caller would have killed a deaf program only after 15 s
  }, 60_000);

  it('UVE:504 a run is given to the native program only when it came with this engine and knows the op, and the summary says which', async () => {
    const run = async (extra) => (await p.json(['run'], extra)).body;
    expect(await run({ UKIT_NATIVE_BIN: bin })).toMatchObject({ verdict: 'PASS', execution: { backend: 'native', reason: null, parallel: 1 } });
    const copy = path.join(p.home, path.basename(bin)); fs.copyFileSync(bin, copy); fs.appendFileSync(copy, 'x'); // not the bytes of a shipped program
    expect(await run({ UKIT_NATIVE_BIN: copy })).toMatchObject({ verdict: 'PASS', execution: { backend: 'js', reason: 'not-delivered-with-this-engine' } });
    expect(await run({ UKIT_NATIVE: '0' })).toMatchObject({ verdict: 'PASS', execution: { backend: 'js' } });
    expect(await executorReady({ ours: true, env })).toEqual({ native: true, reason: null });
    expect(await executorReady({ ours: true, env: { ...env, UKIT_NATIVE: '0' } })).toEqual({ native: false, reason: 'not-available' });
  }, 90_000);

  posix('UVE:504 a program that ends before it started anything leaves the run to the JavaScript path, with the reason', async () => {
    const early = path.join(p.home, 'early'); fs.writeFileSync(early, '#!/bin/sh\nread x\nexit 2\n', { mode: 0o755 });
    let asked = 0; const out = await execute(request(1), { env: { ...env, UKIT_NATIVE_BIN: early }, prepare: () => { asked += 1; return { report: good }; } });
    expect([out, asked]).toEqual([{ ok: false, reason: 'crashed', started: false, limits: null }, 0]);
  }, 30_000);

  it('UVE:501 state one file leaves in a reused process is found, repeated in a clean one and retires it, as on the JavaScript path', async () => {
    const seen = [];
    for (const extra of [{ UKIT_NATIVE_BIN: bin }, { UKIT_NATIVE: '0' }]) {
      const { body } = await p.json(['run', '--persistent-workers', '--batch-files', '2'], extra); seen.push(body);
      expect(body.persistentWorkers.fallbacks).toEqual([expect.objectContaining({ reason: 'contamination: fresh process is cleaner than reused worker', reusedFailures: 1, freshFailures: 0 })]);
    }
    expect(seen.map((b) => b.execution.backend)).toEqual(['native', 'js']);
    const said = (b) => ({ verdict: b.verdict, counts: b.counts, workers: b.persistentWorkers });
    expect(said(seen[0])).toEqual(said(seen[1])); expect(seen[0].verdict).toBe('PASS');
  }, 120_000);

  it('UVE:507 what the kernel does not name as evidence is not stored, whatever the results say, and what it names is', () => {
    const f = 'tests/a.test.js'; const store = path.join(p.root, '.ukit', 'storage', 'uve', 'evidence'); const count = () => (fs.existsSync(store) ? texts(store).length : 0);
    const summary = (evidence) => ({ runId: 'r', verdict: 'PASS', fileResults: { [f]: { count: 1, passed: 1, failed: 0, complete: true, batchExit: 0 } }, judge: { evidence: new Set(evidence) } });
    const had = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE }; Object.assign(process.env, { HOME: p.env.HOME, USERPROFILE: p.env.HOME });
    try {
      const before = count();
      expect(recordEvidence(p.root, null, summary([]), [f])).toMatchObject({ written: 0, skipped: 1 }); expect(count()).toBe(before);
      expect(recordEvidence(p.root, null, summary([f]), [f])).toMatchObject({ written: 1, skipped: 0 });
    } finally { for (const [k, v] of Object.entries(had)) if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }, 60_000);
});
