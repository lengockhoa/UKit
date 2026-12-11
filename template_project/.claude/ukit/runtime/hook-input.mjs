#!/usr/bin/env node
// hook-input.mjs — canonical bounded stdin transport for UKit hooks (H01).
//
// readHookInput({ maxBytes, overflowPolicy, stdin }) ->
//   Promise<{ text, truncated, tempPath, observed }>
//   observed = { boundary, receivedBytes, deliveredBytes, complete, transformations, hostTransformations: 'not-observable',
//                completePayloadPath (a temp file holding every received byte, else null) }
//
// Policies: 'truncate' | 'temp-file' | 'refuse' (throws HookInputOverflow
// after draining stdin, so producers never see EPIPE).
//
// CLI form stages stdin to --out and prints one JSON report line:
//   node hook-input.mjs --max-bytes 2097152 --policy truncate --out /tmp/staged

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { realpathSync } from 'node:fs';

export class HookInputOverflow extends Error {
  constructor(maxBytes) {
    super(`hook stdin exceeds ${maxBytes} bytes`);
    this.name = 'HookInputOverflow';
    this.maxBytes = maxBytes;
  }
}

export async function readHookInput({
  maxBytes = 2 * 1024 * 1024,
  overflowPolicy = 'truncate',
  stdin = process.stdin,
  tempRoot = os.tmpdir(),
} = {}) {
  const chunks = [];
  let total = 0;
  let truncated = false;
  let overflow = false;
  let received = 0;
  for await (const chunk of stdin) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    received += buf.length;
    if (truncated || overflow) continue;
    if (total + buf.length > maxBytes) {
      if (overflowPolicy === 'refuse') {
        overflow = true;
        continue;
      }
      const keep = maxBytes - total;
      if (keep > 0) chunks.push(buf.subarray(0, keep));
      truncated = true;
      continue;
    }
    total += buf.length;
    chunks.push(buf);
  }
  if (overflow) throw new HookInputOverflow(maxBytes);
  let body = Buffer.concat(chunks);
  // A byte cut can land inside a multibyte code point: back off so the text never ends in U+FFFD
  // and never re-encodes to more than maxBytes. temp-file keeps the raw (cut) bytes untouched.
  let textBody = body;
  if (truncated) {
    let end = textBody.length;
    let back = 0;
    while (end > 0 && back < 3 && (textBody[end - 1] & 0xc0) === 0x80) { end -= 1; back += 1; }
    if (end > 0 && textBody[end - 1] >= 0xc0) {
      const lead = textBody[end - 1];
      const need = lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : 2;
      if (textBody.length - (end - 1) < need) end -= 1; else end = textBody.length;
    } else {
      end = textBody.length;
    }
    textBody = textBody.subarray(0, end);
  }
  let tempPath = null;
  if (overflowPolicy === 'temp-file') {
    const dir = fs.mkdtempSync(path.join(tempRoot, 'ukit-hook-in.'));
    tempPath = path.join(dir, 'payload');
    fs.writeFileSync(tempPath, body);
  }
  // Observed-boundary report: what this process actually saw on stdin. Transformations applied
  // by the host BEFORE stdin (paste collapsing, attachment inlining) are not observable here and are
  // never claimed; only the cut made at this boundary is reported.
  const transformations = truncated
    ? [{ boundary: 'hook-stdin', kind: 'byte-truncation', droppedBytes: received - textBody.length }]
    : [];
  // hostTransformations is 'not-observable', never []: an empty list would read as "the host changed nothing" when this
  // process simply cannot see edits made before stdin. completePayloadPath is only a real file that holds every received byte.
  const observed = {
    boundary: 'hook-stdin',
    receivedBytes: received,
    deliveredBytes: textBody.length,
    complete: !truncated,
    transformations,
    hostTransformations: 'not-observable',
    completePayloadPath: truncated ? null : tempPath,
  };
  return { text: textBody.toString('utf8'), truncated, tempPath, observed };
}

function parseArgs(argv) {
  const parsed = { maxBytes: 2 * 1024 * 1024, policy: 'truncate', out: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--max-bytes') parsed.maxBytes = Number.parseInt(argv[++i], 10);
    else if (arg === '--policy') parsed.policy = argv[++i];
    else if (arg === '--out') parsed.out = argv[++i];
  }
  if (!['truncate', 'temp-file', 'refuse'].includes(parsed.policy)) {
    throw new Error(`unknown overflow policy: ${parsed.policy}`);
  }
  if (!Number.isFinite(parsed.maxBytes) || parsed.maxBytes <= 0) {
    throw new Error(`invalid --max-bytes: ${parsed.maxBytes}`);
  }
  return parsed;
}

async function cli(argv) {
  const { maxBytes, policy, out } = parseArgs(argv);
  let result;
  try {
    result = await readHookInput({ maxBytes, overflowPolicy: policy });
  } catch (error) {
    if (error instanceof HookInputOverflow) {
      process.stderr.write(`${error.message} (policy: refuse)\n`);
      return 2;
    }
    throw error;
  }
  if (out) fs.writeFileSync(out, result.text, 'utf8');
  process.stdout.write(
    `${JSON.stringify({
      bytes: Buffer.byteLength(result.text),
      truncated: result.truncated,
      tempPath: result.tempPath,
      observed: result.observed,
    })}\n`,
  );
  return 0;
}

const isMain = (() => {
  try {
    return import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
})();

if (isMain) {
  cli(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error) => {
      process.stderr.write(`hook-input: ${error?.message ?? error}\n`);
      process.exit(1);
    },
  );
}
