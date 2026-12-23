#!/usr/bin/env node
// The security phase of release:verify. It answers two questions about the exact files a user would receive:
//  1. does a dependency that ships with UKit (npm production tree, crates built into the native engine) have a known advisory?
//  2. does a packed file contain something that looks like a real credential?
// Exit 0 = both checked, nothing found. Exit 1 = a finding. Exit 3 = a check could not be made: never reported as clean.
// There is no switch to skip it. Only public package names and versions leave the machine.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { scanText } from '../../src/core/sensitiveValueScanner.js';

export const NPM_ADVISORIES = 'https://registry.npmjs.org/-/npm/v1/security/advisories/bulk';
export const CRATE_ADVISORIES = 'https://api.osv.dev/v1/querybatch';
export const BLOCKING = ['high', 'critical'];
const VERSION = 'version = ';

/** Production npm packages of the lock file: { name: [version] }. A dependency the lock does not know is an error, not a gap. */
export function npmTree(pkg, lock) {
  const entries = new Map();
  for (const block of lock.split(/\n(?=\S)/)) {
    const [head, ...rest] = block.split('\n');
    if (!head.endsWith(':') || head.startsWith('#')) continue;
    const version = rest.find((l) => /^ {2}version /.test(l))?.match(/"([^"]+)"/)?.[1];
    const at = rest.findIndex((l) => /^ {2}(?:optionalD|d)ependencies:/.test(l));
    const deps = at < 0 ? [] : rest.slice(at + 1).filter((l) => /^ {4}\S/.test(l)).map((l) => { const [n, r] = l.trim().split(/\s+(.+)/); return `${n.replaceAll('"', '')}@${r.replaceAll('"', '')}`; });
    for (const key of head.slice(0, -1).split(', ')) entries.set(key.replaceAll('"', ''), { version, deps });
  }
  const out = {}; const seen = new Set();
  const visit = (key) => {
    if (seen.has(key)) return; seen.add(key);
    const hit = entries.get(key);
    if (!hit?.version) throw new Error(`yarn.lock has no entry for ${key}`);
    const name = key.slice(0, key.lastIndexOf('@'));
    out[name] = [...new Set([...(out[name] ?? []), hit.version])]; hit.deps.forEach(visit);
  };
  for (const [name, range] of Object.entries({ ...pkg.dependencies, ...pkg.optionalDependencies })) visit(`${name}@${range}`);
  return out;
}

/** Registry crates of a Cargo.lock: [{ name, version }]. */
export const crateTree = (lock) => lock.split('[[package]]').slice(1).filter((b) => /\nsource = "registry/.test(b))
  .map((b) => ({ name: b.match(/\nname = "([^"]+)"/)[1], version: b.split(VERSION)[1].match(/"([^"]+)"/)[1] }));

async function ask(fetchFn, url, body) {
  const res = await fetchFn(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** Every advisory is listed; npm findings below "high" are shown without blocking, crate findings always block (OSV gives no level). */
export async function advisories({ npm, crates, fetchFn = fetch }) {
  const found = []; const unchecked = [];
  try {
    const answer = Object.keys(npm).length ? await ask(fetchFn, NPM_ADVISORIES, npm) : {};
    for (const [name, list] of Object.entries(answer)) for (const a of list) found.push({ from: 'npm', name, versions: npm[name], severity: a.severity, title: a.title, url: a.url, blocking: BLOCKING.includes(a.severity) });
  } catch (e) { unchecked.push(`npm advisories: ${e.message}`); }
  try {
    const answer = crates.length ? await ask(fetchFn, CRATE_ADVISORIES, { queries: crates.map((c) => ({ package: { name: c.name, ecosystem: 'crates.io' }, version: c.version })) }) : { results: [] };
    if (answer.results?.length !== crates.length) throw new Error(`${answer.results?.length ?? 0} answers for ${crates.length} crates`);
    answer.results.forEach((r, i) => (r.vulns ?? []).forEach((v) => found.push({ from: 'crates.io', name: crates[i].name, versions: [crates[i].version], severity: 'unknown', title: v.id, url: `https://osv.dev/vulnerability/${v.id}`, blocking: true })));
  } catch (e) { unchecked.push(`crate advisories: ${e.message}`); }
  return { found, unchecked };
}

/** Packed files that look like they carry a credential: labels only, never the value. A function call (`key = read()`) is code, not a value. */
export function secretsIn(root, files) {
  return files.flatMap((file) => {
    const { labels } = scanText(fs.readFileSync(path.join(root, file), 'latin1').replace(/[\w$.]+\(/g, '('));
    return labels.length ? [{ file, labels }] : [];
  });
}

export function packedFiles(root) {
  const cache = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-security-npm-'));
  try {
    const out = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts', '--cache', cache], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, timeout: 180_000, shell: process.platform === 'win32', stdio: ['ignore', 'pipe', 'ignore'] });
    return JSON.parse(out)[0].files.map((f) => f.path);
  } finally { fs.rmSync(cache, { recursive: true, force: true, maxRetries: 5 }); }
}

export async function securityCheck({ root, fetchFn = fetch, list = packedFiles }) {
  const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
  const npm = npmTree(JSON.parse(read('package.json')), read('yarn.lock'));
  const crates = crateTree(read('native/Cargo.lock'));
  const { found, unchecked } = await advisories({ npm, crates, fetchFn });
  let files = []; let secrets = [];
  try { files = list(root); secrets = secretsIn(root, files); if (!files.length) throw new Error('npm pack lists no file'); } catch (e) { unchecked.push(`packed files: ${e.message}`); }
  const blocking = found.filter((f) => f.blocking);
  const verdict = blocking.length || secrets.length ? 'FAIL' : unchecked.length ? 'NOT-CHECKED' : 'PASS';
  return { verdict, exitCode: { PASS: 0, FAIL: 1, 'NOT-CHECKED': 3 }[verdict], npm: Object.keys(npm).length, crates: crates.length, files: files.length, advisories: found, secrets, unchecked };
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = await securityCheck({ root: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..') });
  for (const a of r.advisories) console.log(`[security] ${a.blocking ? 'BLOCKING' : 'note'} ${a.from} ${a.name}@${a.versions.join(',')} ${a.severity}: ${a.title} ${a.url}`);
  for (const s of r.secrets) console.log(`[security] BLOCKING packed file ${s.file} looks like it holds: ${s.labels.join(', ')}`);
  for (const u of r.unchecked) console.log(`[security] NOT CHECKED ${u}`);
  console.log(`[security] ${r.verdict}: ${r.npm} npm packages and ${r.crates} crates looked up, ${r.files} packed files scanned`);
  process.exitCode = r.exitCode;
}
