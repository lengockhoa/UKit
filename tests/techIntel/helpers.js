import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';


export async function tmp(prefix = 'ti-') {
  return fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), prefix));
}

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
