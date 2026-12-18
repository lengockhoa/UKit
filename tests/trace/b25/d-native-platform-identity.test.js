// @test-size small
// b25 lane D2 V5-16:168 - the installed native loader (template native.mjs resolveNativeBackend) treats a manifest whose source identity
// differs from the host in OS only, in arch only, or in both as platform-mismatch naming both keys, for macOS, Linux and Windows hosts
// (Windows uses the .exe artifact name); a matching identity is the only one accepted. Real loader on temp artifact dirs, host simulated
// through process.platform/arch (restored). 1 case.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';

const NATIVE = '../../../template_project/.claude/ukit/index/lib/native.mjs';
const real = { platform: Object.getOwnPropertyDescriptor(process, 'platform'), arch: Object.getOwnPropertyDescriptor(process, 'arch') };
const dirs = [];
afterEach(() => {
  Object.defineProperty(process, 'platform', real.platform); Object.defineProperty(process, 'arch', real.arch);
  vi.resetModules();
  while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true });
});

async function loaderAs(platform, arch) {
  Object.defineProperty(process, 'platform', { value: platform, configurable: true });
  Object.defineProperty(process, 'arch', { value: arch, configurable: true });
  vi.resetModules();
  return import(/* @vite-ignore */ `${NATIVE}?host=${platform}-${arch}-${dirs.length}`);
}
function artifact(binName, manifestPlatform, protocol) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'b25-d2-native-')); dirs.push(dir);
  const bytes = Buffer.from(`fake native for ${manifestPlatform}`);
  fs.writeFileSync(path.join(dir, binName), bytes);
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ protocol, platform: manifestPlatform, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), version: '0.0.0' }));
  return dir;
}

describe('b25 lane D2 native source identity', () => {
  it('[b25-168-identity] a manifest differing from the host in OS only, arch only or both is a platform-mismatch naming both keys on macOS, Linux and Windows hosts; only the exact identity is used', async () => {
    const hosts = [['darwin', 'arm64', 'ukit-native'], ['linux', 'x64', 'ukit-native'], ['win32', 'x64', 'ukit-native.exe']];
    const all = ['darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64', 'win32-arm64', 'win32-x64'];
    for (const [platform, arch, bin] of hosts) {
      const n = await loaderAs(platform, arch);
      const host = `${platform}-${arch}`;
      expect(n.NATIVE_BINARY_NAME).toBe(bin); // Windows distinction: the .exe artifact name
      const proto = n.NATIVE_PROTOCOL_VERSION;
      for (const other of all.filter((k) => k !== host)) {
        n.resetNativeBackendCache();
        const dir = artifact(bin, other, proto);
        const [op, oa] = other.split('-');
        expect(n.resolveNativeBackend({ env: {}, nativeDir: dir }), `${host} <- ${other} (${op === platform ? 'arch only' : oa === arch ? 'OS only' : 'OS and arch'})`)
          .toEqual({ ok: false, reason: 'platform-mismatch', detail: `artifact ${other}, host ${host}` });
      }
      n.resetNativeBackendCache();
      const exact = n.resolveNativeBackend({ env: {}, nativeDir: artifact(bin, host, proto) });
      expect(exact).toMatchObject({ ok: true, source: 'installed' });
      // the artifact of another OS family is not found under this host's binary name (a posix artifact on Windows, an .exe on posix)
      n.resetNativeBackendCache();
      const wrongName = artifact(platform === 'win32' ? 'ukit-native' : 'ukit-native.exe', host, proto);
      expect(n.resolveNativeBackend({ env: {}, nativeDir: wrongName })).toEqual({ ok: false, reason: 'not-installed' });
    }
  });
});
