import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// Node hashes with the processor's SHA-256 instructions. A native binary without them is slower
// than the JavaScript it replaces: 5.2.91 and earlier shipped such binaries for every ARM target.

const PREBUILDS = path.resolve(import.meta.dirname, '..', '..', 'prebuilds');
const targets = Object.keys(JSON.parse(fs.readFileSync(path.join(PREBUILDS, 'manifest.json'), 'utf8')).targets);

// ARM64 `SHA256H Qd, Qn, Vm.4S`: fixed bits 0x5E004000, registers in the masked-out bits.
function countSha256h(bytes) {
  let n = 0;
  for (let i = 0; i + 4 <= bytes.length; i += 4) if (((bytes.readUInt32LE(i) & 0xffe0fc00) >>> 0) === 0x5e004000) n += 1;
  return n;
}

// x86-64 `SHA256RNDS2`: opcode 0F 38 CB.
function countSha256rnds2(bytes) {
  let n = 0;
  for (let i = bytes.indexOf('0f38cb', 0, 'hex'); i !== -1; i = bytes.indexOf('0f38cb', i + 1, 'hex')) n += 1;
  return n;
}

describe('every shipped native binary can hash with the SHA-256 instructions of its processor', { testSize: 'small' }, () => {
  it.each(targets)('%s', (key) => {
    const bytes = fs.readFileSync(path.join(PREBUILDS, key, key.startsWith('win32') ? 'ukit-native.exe' : 'ukit-native'));
    const count = key.includes('-arm64') ? countSha256h(bytes) : countSha256rnds2(bytes);
    // One block takes 32 of either instruction pair; a stray match in data does not reach this.
    expect(count).toBeGreaterThanOrEqual(16);
  });
});
