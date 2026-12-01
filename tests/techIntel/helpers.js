import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { finalizeProviderDir, providersRoot, readProfile, installDirName, REA_VERSION } from '../../src/core/techIntel/provider.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const FIXTURE_JSON = path.join(HERE, '..', 'fixtures', 'tech-intel', 'rea-js-app.json');

export async function tmp(prefix = 'ti-') {
  return fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), prefix));
}

export const CANNED = async () => fs.readFile(FIXTURE_JSON, 'utf8');

/** Fake provider tree whose rea.mjs is `script` (a JS source string). Returns {home, root}. */
export async function makeFakeProvider(home, script) {
  const { profileId, profileId8 } = await readProfile();
  const dir = path.join(providersRoot(home), installDirName(profileId8));
  const scripts = path.join(dir, 'node_modules', 'rea-agents', 'scripts');
  await fs.mkdir(scripts, { recursive: true });
  await fs.writeFile(path.join(scripts, 'rea.mjs'), script);
  await fs.writeFile(path.join(dir, 'node_modules', 'rea-agents', 'package.json'), JSON.stringify({ name: 'rea-agents', version: REA_VERSION }));
  await finalizeProviderDir(dir, { profileId });
  await fs.writeFile(path.join(providersRoot(home), 'active.json'), JSON.stringify({ dir: path.basename(dir), version: REA_VERSION, profileId, selfTest: { ok: true, at: new Date().toISOString() } }));
  return { home, root: await fs.realpath(dir) };
}

export const cannedScript = (extra = '') => `
import fs from 'node:fs';
${extra}
process.stdout.write(fs.readFileSync(${JSON.stringify(FIXTURE_JSON)}, 'utf8'));
`;

export async function makeApp(dir, files = { 'index.js': 'module.exports = 1;\n', 'package.json': '{"name":"x"}' }) {
  await fs.mkdir(dir, { recursive: true });
  for (const [n, c] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(dir, n)), { recursive: true });
    await fs.writeFile(path.join(dir, n), c);
  }
  return dir;
}

export const rid = () => crypto.randomBytes(3).toString('hex');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function setStop(projectRoot, sessionId) {
  const dir = path.join(projectRoot, '.ukit', 'storage', 'cache', 'route-state');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, `${sessionId}.json`), JSON.stringify({ sessionId, ownerControl: { kind: 'stop', sessionId } }));
}
export const pidGone = (pid) => { try { process.kill(pid, 0); return false; } catch { return true; } };
export async function waitFor(fn, ms = 5000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(50); }
  return null;
}
