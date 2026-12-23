import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { backgroundThreads, runNativeOp, runNativeOpSync } from '../../template_project/.claude/ukit/index/lib/native.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-native-threads-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

// Stands in for the program and answers with the request it was given.
const echo = path.join(dir, 'echo-native');
fs.writeFileSync(echo, `#!${process.execPath}\nconst q = JSON.parse(require('fs').readFileSync(0));\nprocess.stdout.write(JSON.stringify({ ok: true, protocol: q.protocol, result: q }) + '\\n');\n`, { mode: 0o755 });
const env = { ...process.env, UKIT_NATIVE: '1', UKIT_NATIVE_BIN: echo };
const seen = (r) => r.value?.result ?? r.value;

describe.skipIf(process.platform === 'win32')('native index work leaves processors to other programs', () => {
  it('takes a quarter of the processors, at least one and at most four', () => {
    expect([1, 2, 4, 8, 10, 16, 64].map((n) => backgroundThreads(n))).toEqual([1, 1, 1, 2, 2, 4, 4]);
  });

  it('sends the bound with every index operation, on both call paths', async () => {
    for (const op of ['discover', 'hash', 'strip']) {
      expect(seen(await runNativeOp(op, { root: dir }, { env })).threads, op).toBe(backgroundThreads());
      expect(seen(runNativeOpSync(op, { root: dir }, { env })).threads, op).toBe(backgroundThreads());
    }
  });

  it('keeps a number the caller chose and adds none to the operations a user waits for', async () => {
    expect(seen(await runNativeOp('hash', { threads: 7 }, { env })).threads).toBe(7);
    for (const op of ['grep', 'select', 'judge']) expect(seen(await runNativeOp(op, {}, { env })), op).not.toHaveProperty('threads');
  });
});
