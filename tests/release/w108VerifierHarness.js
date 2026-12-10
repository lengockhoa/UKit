import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { fakeCoreLaneShell } from '../helpers/fakeCoreLanes.mjs';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const VERIFIER = path.join(REPO, 'scripts/release/verify-release.mjs');
export const roots = [];
export const cleanup = () => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); };

export function fixture({ commit = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w108-ver-'));
  roots.push(root);
  fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ name: 'ukit-fixture', version: '3.4.72' })}\n`);
  execFileSync('git', ['init', '-q', root]);
  execFileSync('git', ['-C', root, 'add', 'package.json']);
  if (commit) execFileSync('git', ['-C', root, '-c', 'user.email=t@example.invalid', '-c', 'user.name=t', 'commit', '-q', '-m', 'c1']);
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w108-bin-'));
  roots.push(bin);
  return { root, bin };
}
export function tool(bin, name, body) { fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`); fs.chmodSync(path.join(bin, name), 0o755); }
export const passing = (bin) => { tool(bin, 'yarn', `${fakeCoreLaneShell()}\nexit 0`); tool(bin, 'npm', 'exit 0'); };
export function verify(root, bin, env = {}) {
  const r = spawnSync(process.execPath, [VERIFIER], { cwd: root, encoding: 'utf8', timeout: 60_000, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, UKIT_VERIFY_CONCURRENCY: '4', ...env } });
  const evidence = r.stdout.match(/run evidence ([^\n]+)/)?.[1].trim();
  if (evidence) roots.push(evidence);
  return { r, evidence, run: evidence ? JSON.parse(fs.readFileSync(path.join(evidence, 'result.json'), 'utf8')) : null };
}

export const GUARD = path.join(REPO, 'scripts/release/publish-guard-core.mjs');
export const guardRun = (root, resultPath, env = {}) => {
  const r = spawnSync(process.execPath, [GUARD, '--verify-result', resultPath, '--review-receipt', path.join(root, 'no-receipt.json')], { cwd: root, encoding: 'utf8', timeout: 20_000, env: { ...process.env, ...env } });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
};
