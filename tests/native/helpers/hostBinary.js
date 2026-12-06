// The real native binary the parity tests drive: explicit override, else the local dev build,
// else the shipped prebuild for this host (so CI on every OS qualifies the artifact users get).
import fs from 'node:fs';
import path from 'node:path';
import { prebuildKeyFor, binaryNameFor } from '../../../src/native/prebuilds.js';

const repo = path.resolve(import.meta.dirname, '..', '..', '..');

export function resolveHostBinary(env = process.env) {
  const name = binaryNameFor(process.platform);
  const key = prebuildKeyFor();
  const candidates = [
    env.UKIT_NATIVE_TEST_BIN || null,
    path.join(repo, 'native', 'target', 'release', name),
    key ? path.join(repo, 'prebuilds', key, name) : null,
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) ?? null;
}
