// @test-size medium
// Distribution, not execution on foreign hosts. Keep the expected matrix independent of NATIVE_TARGETS.
import { expect, it } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installNativePrebuild } from '../../src/native/prebuilds.js';

const packageRoot = fileURLToPath(new URL('../../', import.meta.url));
const targets = [
  ['darwin-arm64', 0x0100000c], ['darwin-x64', 0x01000007],
  ['win32-x64', 0x8664], ['win32-arm64', 0xaa64],
  ['linux-x64-gnu', 62], ['linux-arm64-gnu', 183],
  ['linux-x64-musl', 62], ['linux-arm64-musl', 183],
];

for (const [key, machine] of targets) {
  it(`installs the packaged ${key} executable with matching format, CPU and digest`, async () => {
    const [platform, arch, libc] = key.split('-');
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-distribution-'));
    try {
      const result = await installNativePrebuild({ packageRoot, projectRoot, platform, arch, libc, env: {} });
      expect(result).toMatchObject({ status: 'installed', key });
      const dir = path.join(projectRoot, '.claude', 'ukit', 'native');
      const bytes = await readFile(path.join(dir, platform === 'win32' ? 'ukit-native.exe' : 'ukit-native'));
      const manifest = JSON.parse(await readFile(path.join(packageRoot, 'prebuilds', 'manifest.json'), 'utf8'));
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      expect(manifest.targets[key]).toMatchObject({ sha256, size: bytes.length });
      expect(JSON.parse(await readFile(path.join(dir, 'manifest.json'), 'utf8'))).toMatchObject({ target: key, sha256 });
      if (platform === 'darwin') {
        expect(bytes.readUInt32LE(0)).toBe(0xfeedfacf);
        expect(bytes.readUInt32LE(4)).toBe(machine);
        expect(bytes.readUInt32LE(12)).toBe(2); // MH_EXECUTE
      } else if (platform === 'win32') {
        expect(bytes.readUInt16LE(0)).toBe(0x5a4d);
        const pe = bytes.readUInt32LE(0x3c);
        expect(bytes.readUInt32LE(pe)).toBe(0x4550);
        expect(bytes.readUInt16LE(pe + 4)).toBe(machine);
        expect(bytes.readUInt16LE(pe + 24)).toBe(0x20b); // PE32+
      } else {
        expect(bytes.subarray(0, 6).toString('hex')).toBe('7f454c460201'); // ELF64 little endian
        expect(bytes.readUInt16LE(18)).toBe(machine);
        const offset = Number(bytes.readBigUInt64LE(32));
        const stride = bytes.readUInt16LE(54);
        const count = bytes.readUInt16LE(56);
        const headers = Array.from({ length: count }, (_, i) => offset + i * stride);
        expect(headers.some(h => bytes.readUInt32LE(h) === 1)).toBe(true); // PT_LOAD
        const interp = headers.find(h => bytes.readUInt32LE(h) === 3); // PT_INTERP
        if (libc === 'musl') expect(interp).toBeUndefined(); // static builds
        else {
          const start = Number(bytes.readBigUInt64LE(interp + 8));
          expect(bytes.toString('ascii', start, bytes.indexOf(0, start))).toContain('/ld-linux-');
        }
      }
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });
}
