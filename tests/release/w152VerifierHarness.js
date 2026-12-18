import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { fakeCoreLaneShell } from '../helpers/fakeCoreLanes.mjs';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const VERIFIER = path.join(REPO, 'scripts/release/verify-release.mjs');
const GUARD = path.join(REPO, 'scripts/release/publish-guard-core.mjs');
const roots = [];
export const cleanup = () => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); };

export function fixture(version = '3.4.72') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w152-ver-'));
  roots.push(root);
  fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ name: 'ukit-fixture', version })}\n`);
  execFileSync('git', ['init', '-q', root]);
  execFileSync('git', ['-C', root, 'add', 'package.json']);
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w152-bin-'));
  roots.push(bin);
  return { root, bin };
}
export function tool(bin, name, body) { fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`); fs.chmodSync(path.join(bin, name), 0o755); }
export function verify(root, bin, env = {}, argv = []) {
  const r = spawnSync(process.execPath, [VERIFIER, ...argv], { cwd: root, encoding: 'utf8', timeout: 60_000, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, UKIT_VERIFY_CONCURRENCY: '4', ...env } });
  const evidence = r.stdout.match(/run evidence ([^\n]+)/)?.[1].trim();
  if (evidence) roots.push(evidence);
  return { r, evidence, run: evidence ? JSON.parse(fs.readFileSync(path.join(evidence, 'result.json'), 'utf8')) : null };
}
export function guard(root, resultPath) {
  const r = spawnSync(process.execPath, [GUARD, '--verify-result', resultPath, '--review-receipt', path.join(root, 'no-receipt.json')], { cwd: root, encoding: 'utf8', timeout: 20_000 });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}
export const passing = (bin) => { tool(bin, 'yarn', `${fakeCoreLaneShell()}\necho "ran yarn $*"\nexit 0`); tool(bin, 'npm', 'echo "ran npm $*"\nexit 0'); };
// Writes a mutated copy of a real result.json and returns its path (the original stays untouched).
export function forge(evidence, mutate) {
  const run = JSON.parse(fs.readFileSync(path.join(evidence, 'result.json'), 'utf8'));
  mutate(run);
  const out = path.join(evidence, `forged-${Math.random().toString(36).slice(2)}.json`);
  fs.writeFileSync(out, JSON.stringify(run));
  return out;
}
export function guardWithReceipt(root, resultPath, receipt) {
  const file = path.join(path.dirname(resultPath), 'receipt.json'); // outside the repo: a file inside would change the candidate
  fs.writeFileSync(file, JSON.stringify(receipt));
  const r = spawnSync(process.execPath, [GUARD, '--verify-result', resultPath, '--review-receipt', file], { cwd: root, encoding: 'utf8', timeout: 20_000 });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}
