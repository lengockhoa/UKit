// @test-size small
// What l2-platform.test.js and a build from source showed on a real Apple Silicon Mac. The record speaks for the commit, the
// machine and the binary it names, and for no other platform; the live file proves the platform it runs on again.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const REC = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/evidence/v5-b48-l2-platform-darwin-arm64.json'), 'utf8'));

it('UVE-P2:L490 on macOS ARM64 the native engine was built from source, tested, and the packed product ran with the shipped one', () => {
  expect(REC).toMatchObject({ kind: 'uve-platform-run', platform: 'darwin-arm64' });
  expect(REC.commit).toMatch(/^[0-9a-f]{40}$/);
  const b = REC.nativeBuild;
  expect(b.file).toBe('Mach-O 64-bit executable arm64');
  expect(b.handshake).toMatchObject({ ok: true, name: 'ukit-native' });
  expect(b.handshake.capabilities).toContain('impact');
  expect(b.testExit).toBe(0);
  const counts = b.tests.map((l) => /ok\. (\d+) passed; (\d+) failed/.exec(l).slice(1).map(Number));
  expect(counts.reduce((s, [p]) => s + p, 0)).toBeGreaterThan(30);
  expect(counts.reduce((s, [, f]) => s + f, 0)).toBe(0);
  const s = REC.steps;
  expect([s.install.status, s.version.status, s.setup.status]).toEqual([0, 0, 0]);
  expect(s.version.out.trim()).toBe(`ukit ${REC.package}`);
  expect(s.handshake).toMatchObject({ ok: true, version: REC.package });
  expect(s.run).toEqual({ verdict: 'PASS', passed: 4 });
  for (const [edited, asked] of Object.entries(s.selection)) expect(asked).toEqual([edited]);
  expect([s.lock, s.cleanup, s.cancel, s.upgrade]).toEqual(['start end start end', 0, 0, 0]);
  expect(s.snapshot).toMatchObject({ errored: 0, misses: 0 });
});
