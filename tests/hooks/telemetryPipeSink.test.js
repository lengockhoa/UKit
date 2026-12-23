// A hook's own log that never drains must not hold the hook: the row is dropped and the call returns.
import { afterAll, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const REPO = path.resolve(import.meta.dirname, '../..');
const url = (f) => JSON.stringify(pathToFileURL(path.join(REPO, f)).href);
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sink-'));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

it.runIf(process.platform !== 'win32')('a pipe nobody reads in place of the hook log drops the row at once; the timeline skips it and shows the other session', () => {
  const dir = path.join(root, '.ukit/storage/cache/hook-latency'); fs.mkdirSync(dir, { recursive: true });
  expect(spawnSync('mkfifo', [path.join(dir, 's1.jsonl')]).status).toBe(0);
  const code = `import { appendTelemetryRow as a } from ${url('template_project/.claude/ukit/runtime/hook-telemetry.mjs')}; import { buildTimeline as b } from ${url('src/core/observability/support/timeline.js')};
    const row = { ts: 1, hook: 'h', elapsedMs: 1, traceId: 't' }; const root = ${JSON.stringify(root)}; const pipe = a(root, 's1', row); const file = a(root, 's2', row); console.log(JSON.stringify({ pipe, file, traces: b({ projectRoot: root }).traces.map((t) => t.session) }));`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 20_000, env: { ...process.env, UKIT_TELEMETRY_DENY_ROOT: '' } });
  expect(r.signal).toBeNull(); expect(JSON.parse(r.stdout)).toEqual({ pipe: false, file: true, traces: ['s2'] });
});
