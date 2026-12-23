// The program answers when the request line is complete. A caller whose pipe is closed late, or never, still gets the answer.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runNativeOp, runNativeOpSync } from '../../template_project/.claude/ukit/index/lib/native.mjs';
import { resolveHostBinary } from './helpers/hostBinary.js';

let dir; const bin = resolveHostBinary();
beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-line-')); });
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('native request framing', () => {
  it.skipIf(process.platform === 'win32')('both callers end the request with a line end', async () => {
    // `read` fails when the input ends without a line end, and then nothing is printed.
    const fake = path.join(dir, 'fake'); fs.writeFileSync(fake, '#!/bin/sh\nread -r line && printf \'{"protocol":1,"ok":true,"answered":"line"}\\n\'\n', { mode: 0o755 });
    const env = { ...process.env, UKIT_NATIVE: '', UKIT_NATIVE_BIN: fake };
    expect(runNativeOpSync('select', {}, { env })).toMatchObject({ ok: true, value: { answered: 'line' } });
    expect(await runNativeOp('hash', {}, { env })).toMatchObject({ ok: true, value: { answered: 'line' } });
  });

  it.skipIf(!bin)('the program answers a complete line while the input is still open', async () => {
    const child = spawn(bin, [], { stdio: ['pipe', 'pipe', 'ignore'] }); let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stdin.on('error', () => {});
    child.stdin.write(`${JSON.stringify({ op: 'hash', protocol: 1, root: dir, files: [] })}\n`); // never ended
    try {
      await new Promise((resolve, reject) => { child.on('error', reject); child.on('close', resolve); });
      expect(JSON.parse(out).ok).toBe(true);
    } finally { child.kill('SIGKILL'); }
  }, 20_000);
});
