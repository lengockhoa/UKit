import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { claimRunDir, makeContext, parseArgs } from '../../template_project/.claude/ukit/index/test-batches.mjs';

const made = [];
const root = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'run-folder-')); made.push(d); return d; };
afterEach(() => { vi.useRealTimers(); for (const d of made.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

it('two runs started in the same millisecond get folders of their own, so the first to finish cannot take the reporter of the other', () => {
  vi.useFakeTimers({ now: Date.parse('2026-12-23T10:00:00.000Z'), toFake: ['Date'] });
  const at = root();
  const [a, b] = [makeContext(parseArgs(['run']), at), makeContext(parseArgs(['run']), at)];
  expect(a.runId).toBe('run-2026-12-23T10-00-00-000Z');
  expect(b.runId).toBe('run-2026-12-23T10-00-00-000Z-2');
  fs.rmSync(a.pluginDir, { recursive: true, force: true }); // what a finished run does
  expect(fs.existsSync(b.reporterFile)).toBe(true);
});

it('a folder the caller names is used as it is, and an unwritable parent is reported instead of retried', () => {
  const at = root();
  const out = path.join(at, 'mine');
  fs.mkdirSync(out);
  expect(claimRunDir(path.join(at, 'runs'), 'run-x', out)).toEqual({ runId: 'run-x', runDir: out });
  fs.writeFileSync(path.join(at, 'file'), '');
  expect(() => claimRunDir(path.join(at, 'file'), 'run-x')).toThrow();
});
