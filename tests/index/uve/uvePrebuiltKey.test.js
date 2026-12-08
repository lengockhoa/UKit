// repoPrebuiltBin resolved `${platform}-${arch}` (e.g. linux-arm64), a key that does not exist in prebuilds/manifest.json
// (linux keys carry the libc), so on Linux the shadow harness and the gate's native probe never found the shipped prebuild.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { prebuildKey } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { NATIVE_TARGETS } from '../../../src/native/prebuilds.js';

describe('uve prebuildKey', () => {
  it('matches the manifest keys of all 8 native targets', () => {
    const manifest = JSON.parse(fs.readFileSync(path.resolve('prebuilds/manifest.json'), 'utf8'));
    const gnu = { header: { glibcVersionRuntime: '2.36' } };
    const musl = { header: {} };
    for (const t of NATIVE_TARGETS) {
      const key = prebuildKey({ platform: t.platform, arch: t.arch, report: t.libc === 'musl' ? musl : gnu });
      expect(key).toBe(t.key);
      expect(manifest.targets[key], key).toBeTruthy();
    }
  });
});
