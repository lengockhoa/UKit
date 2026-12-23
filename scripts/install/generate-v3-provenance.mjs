#!/usr/bin/env node
// Build-time generator (maintainer-run, NOT shipped) for src/core/data/v3-published-hashes.json.
//
// v3 never recorded content hashes in install.json, so prune could not prove an obsolete managed file was
// unmodified. This table lists sha256 of managed skill files and hook wrappers as actually published to npm, only for
// paths that no longer exist in the current template. Hashes only — no content.
//
// Range (bounded, documented): every published 3.x version from 3.4.79 (first canvas-design fonts) to 3.10.4
// (last v3 line), downloaded with `npm pack @ngockhoale/ukit@<v>` into a temp dir.
// Usage: node scripts/install/generate-v3-provenance.mjs [--versions a,b,c]
// Format: { schema:1, versions:[...], files:{ "<project path>": [ ["<sha256>", [versionIndex,...]], ... ] } }

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(REPO, 'src', 'core', 'data', 'v3-published-hashes.json');
const PKG = '@ngockhoale/ukit';
const FIRST = [3, 4, 79];
const LAST = [3, 10, 4];
const TEMPLATE = 'package/template_project/';
const SCOPES = ['.claude/skills/', '.claude/hooks/'];

const parse = (v) => v.split('.').map(Number);
const cmp = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
const sh = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: 600_000, ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed: ${(r.stderr || '').slice(-300)}`);
  return r.stdout;
};

function listVersions() {
  return JSON.parse(sh('npm', ['view', PKG, 'versions', '--json']))
    .filter((v) => /^\d+\.\d+\.\d+$/.test(v))
    .filter((v) => cmp(parse(v), FIRST) >= 0 && cmp(parse(v), LAST) <= 0)
    .sort((a, b) => cmp(parse(a), parse(b)));
}

function walkFiles(dir, base, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walkFiles(full, base, out);
    else if (e.isFile()) out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out;
}

function hashesForVersion(version, tmp, current) {
  const dir = fs.mkdtempSync(path.join(tmp, `v-${version}-`));
  const name = sh('npm', ['pack', `${PKG}@${version}`, '--silent', '--pack-destination', dir]).trim().split('\n').pop();
  const ex = path.join(dir, 'x');
  fs.mkdirSync(ex);
  sh('tar', ['xzf', path.join(dir, name), '-C', ex, ...SCOPES.map((s) => `${TEMPLATE}${s}`)]);
  const base = path.join(ex, TEMPLATE);
  const found = {};
  for (const rel of SCOPES.flatMap((s) => walkFiles(path.join(base, s), base))) {
    if (current.has(rel)) continue;
    found[rel] = crypto.createHash('sha256').update(fs.readFileSync(path.join(base, rel))).digest('hex');
  }
  fs.rmSync(dir, { recursive: true, force: true });
  return found;
}

const argv = process.argv.slice(2);
const vi = argv.indexOf('--versions');
const versions = vi >= 0 ? argv[vi + 1].split(',') : listVersions();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-v3-prov-'));
const templateRoot = path.join(REPO, 'template_project');
const current = new Set(walkFiles(templateRoot, templateRoot));
const files = {};
try {
  versions.forEach((v, idx) => {
    process.stderr.write(`[v3-provenance] ${v}\n`);
    for (const [p, h] of Object.entries(hashesForVersion(v, tmp, current))) {
      const list = (files[p] ??= []);
      const hit = list.find((x) => x[0] === h);
      if (hit) hit[1].push(idx); else list.push([h, [idx]]);
    }
  });
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
const sorted = Object.fromEntries(Object.keys(files).sort().map((k) => [k, files[k]]));
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, `${JSON.stringify({ schema: 1, versions, files: sorted })}\n`);
process.stderr.write(`[v3-provenance] wrote ${Object.keys(sorted).length} paths, ${fs.statSync(OUT).size} bytes\n`);
