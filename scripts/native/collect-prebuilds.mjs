#!/usr/bin/env node
// Maintainer script: place native prebuilt binaries into prebuilds/ and verify checksums.
//   node scripts/native/collect-prebuilds.mjs --from <dir>   # downloaded native-prebuilds artifact(s)
//   node scripts/native/collect-prebuilds.mjs --local        # host binary from native/target/release
//   node scripts/native/collect-prebuilds.mjs --verify       # re-check prebuilds/ only
// <dir> holds `<key>/ukit-native[.exe]` (searched recursively, so unzipped per-target artifacts work)
// and optionally SHA256SUMS lines `<sha256>  <key>/<name>` which MUST match when present.
// Always rewrites prebuilds/manifest.json + prebuilds/SHA256SUMS from what is on disk.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { NATIVE_TARGETS, NATIVE_PROTOCOL, PREBUILDS_DIR, PREBUILDS_MANIFEST, PREBUILDS_SUMS, binaryNameFor, prebuildKeyFor } from '../../src/native/prebuilds.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function findFiles(dir, name, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) findFiles(full, name, out);
    else if (entry.name === name) out.push(full);
  }
  return out;
}

export function collectPrebuilds({ from = null, local = false, root = ROOT } = {}) {
  const dest = path.join(root, PREBUILDS_DIR);
  const problems = [];
  const placed = [];
  fs.mkdirSync(dest, { recursive: true });

  if (from) {
    const sums = new Map();
    for (const file of findFiles(from, PREBUILDS_SUMS)) {
      for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
        const m = /^([0-9a-f]{64})\s+\*?(.+)$/.exec(line.trim());
        if (m) sums.set(m[2].replace(/\\/g, '/').split('/').slice(-2).join('/'), m[1]);
      }
    }
    for (const target of NATIVE_TARGETS) {
      const name = binaryNameFor(target.platform);
      const hit = findFiles(from, name).find((f) => path.basename(path.dirname(f)) === target.key);
      if (!hit) continue;
      const actual = sha(hit);
      const expected = sums.get(`${target.key}/${name}`);
      if (expected && expected !== actual) {
        problems.push(`${target.key}: checksum mismatch (SHA256SUMS ${expected}, file ${actual})`);
        continue;
      }
      fs.mkdirSync(path.join(dest, target.key), { recursive: true });
      fs.copyFileSync(hit, path.join(dest, target.key, name));
      fs.chmodSync(path.join(dest, target.key, name), 0o755);
      placed.push(target.key);
    }
  }
  if (local) {
    const key = prebuildKeyFor();
    const name = binaryNameFor(process.platform);
    const built = path.join(root, 'native', 'target', 'release', name);
    if (!key) problems.push('local: host is not one of the 8 targets');
    else if (!fs.existsSync(built)) problems.push(`local: ${built} not built (cargo build --release -p ukit-native)`);
    else {
      fs.mkdirSync(path.join(dest, key), { recursive: true });
      fs.copyFileSync(built, path.join(dest, key, name));
      fs.chmodSync(path.join(dest, key, name), 0o755);
      placed.push(key);
    }
  }

  const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
  const targets = {};
  const lines = [];
  for (const target of NATIVE_TARGETS) {
    const file = path.join(dest, target.key, binaryNameFor(target.platform));
    if (!fs.existsSync(file)) continue;
    const sha256 = sha(file);
    targets[target.key] = { sha256, size: fs.statSync(file).size, triple: target.triple };
    lines.push(`${sha256}  ${target.key}/${binaryNameFor(target.platform)}`);
  }
  fs.writeFileSync(path.join(dest, PREBUILDS_MANIFEST), `${JSON.stringify({ protocol: NATIVE_PROTOCOL, version, targets }, null, 2)}\n`);
  fs.writeFileSync(path.join(dest, PREBUILDS_SUMS), lines.length ? `${lines.join('\n')}\n` : '');
  const missing = NATIVE_TARGETS.map((t) => t.key).filter((k) => !targets[k]);
  return { placed, present: Object.keys(targets), missing, problems };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const fromIdx = args.indexOf('--from');
  const result = collectPrebuilds({ from: fromIdx >= 0 ? path.resolve(args[fromIdx + 1]) : null, local: args.includes('--local') });
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.problems.length ? 1 : 0);
}
