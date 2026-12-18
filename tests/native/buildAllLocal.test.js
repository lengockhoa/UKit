// V5-16: the local all-targets build plan matches the CI toolchain choices (3 cases, pure).
import { describe, it, expect } from 'vitest';
import { buildPlan } from '../../scripts/native/build-all-local.mjs';
import { NATIVE_TARGETS } from '../../src/native/prebuilds.js';

const byKey = (k) => NATIVE_TARGETS.find((t) => t.key === k);
describe('build-all-local plan', () => {
  it('linux gnu targets use zigbuild with the glibc 2.17 floor; musl without a floor', () => {
    expect(buildPlan(byKey('linux-x64-gnu')).args).toContain('x86_64-unknown-linux-gnu.2.17');
    expect(buildPlan(byKey('linux-arm64-musl')).args).toContain('aarch64-unknown-linux-musl');
    expect(buildPlan(byKey('linux-arm64-musl')).tool).toBe('zigbuild');
  });
  it('windows targets use cargo-xwin; every plan is --release --locked -p ukit-native', () => {
    for (const t of NATIVE_TARGETS) {
      const p = buildPlan(t, 'darwin');
      expect(p.args).toEqual(expect.arrayContaining(['--release', '--locked', '-p', 'ukit-native']));
      if (t.platform === 'win32') expect(p.tool).toBe('xwin');
    }
  });
  it('darwin targets need a macOS host', () => {
    expect(buildPlan(byKey('darwin-arm64'), 'linux')).toBeNull();
    expect(buildPlan(byKey('darwin-arm64'), 'darwin').tool).toBe('cargo');
  });
});
