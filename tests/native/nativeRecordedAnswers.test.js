// The shipped program of whatever platform this runs on (cross-platform-ci.yml runs tests/native on Windows, macOS and Linux) against the
// answers recorded on darwin-arm64, where JavaScript, the command and an addon agreed. JavaScript on this platform has to give them too.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { prebuildKeyFor } from '../../src/native/prebuilds.js';
import { OPS, make, sample } from '../trace/b48/l1-napi.mjs';

const REPO = path.resolve(import.meta.dirname, '../..'); const json = (f) => JSON.parse(fs.readFileSync(path.join(REPO, f), 'utf8'));
const target = json('prebuilds/manifest.json').targets[prebuildKeyFor()]; const recorded = json('docs/release/evidence/v5-b48-l1-native-measures.json').boundaries;
let dir; beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-recorded-')); make(dir); }); afterAll(() => { vi.unstubAllEnvs(); fs.rmSync(dir, { recursive: true, force: true }); });

describe('native answers on this platform', () => {
  it.skipIf(!target)(`V5-16:379 the prebuilt program and JavaScript on ${process.platform}-${process.arch} give the answers recorded on ${recorded.host ?? 'the reference machine'}`, async () => {
    const bin = path.join(REPO, 'prebuilds', prebuildKeyFor(), process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native');
    expect(fs.existsSync(bin), bin).toBe(true); vi.stubEnv('UKIT_NATIVE_TEST_BIN', bin); // the shipped file, not a local build
    for (const cls of ['short', 'unicode', 'crlf', 'binary', 'oversize']) for (const op of OPS) {
      const { digest } = recorded.samples.find((s) => s.cls === cls && s.op === op);
      for (const arm of ['js', 'cli']) expect((await sample(arm, op, path.join(dir, cls))).digest, `${arm} ${cls} ${op}`).toBe(digest);
    }
  }, 60_000);
});
