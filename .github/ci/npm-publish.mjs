#!/usr/bin/env node
// Publishes the package of a released tag from GitHub Actions through npm trusted publishing: no token, no one-time password.
// The two release gates run where their records are, on the release machine (scripts/release/publish-guard.mjs); this script only
// lets through the bytes that passed there, named by the sha256 of the unpacked archive (compression differs between Node builds).
//   node .github/ci/npm-publish.mjs sum <checkout of the tag>                    prints that sha256
//   node .github/ci/npm-publish.mjs publish <checkout of the tag> <tag> <sha256> [--dry-run]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const tarSum = (file) => crypto.createHash('sha256').update(zlib.gunzipSync(fs.readFileSync(file))).digest('hex');

/** What forbids publishing; empty when nothing does. */
export function refusals({ tag, version, expected, actual, release }) {
  const out = [];
  if (tag !== `v${version}`) out.push(`the tag ${tag} holds version ${version}`);
  if (!/^[0-9a-f]{64}$/.test(expected ?? '')) out.push('no sha256 of the verified package was given');
  else if (expected !== actual) out.push(`the package of the tag is not the verified one: ${actual} instead of ${expected}`);
  if (!release) out.push(`no GitHub Release for ${tag}`);
  else if (release.isDraft) out.push(`the GitHub Release of ${tag} is a draft`);
  return out;
}

/** A provenance statement names the commit the workflow ran on, so it is only made when that is the commit of the tag. */
export const publishArgs = ({ file, dryRun, tagCommit, workflowCommit }) => ['publish', file, '--access', 'public', '--ignore-scripts',
  ...(tagCommit === workflowCommit ? [] : ['--provenance=false']), ...(dryRun ? ['--dry-run'] : [])];

const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', timeout: 300_000, maxBuffer: 64 * 1024 * 1024, ...opts });

function pack(dir) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'npm-publish-'));
  const r = run('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', out], { cwd: dir });
  if (r.status !== 0) throw new Error(`npm pack failed: ${r.stderr}`);
  return path.join(out, JSON.parse(r.stdout)[0].filename);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [mode, dir, tag, expected] = process.argv.slice(2); const file = pack(dir); const actual = tarSum(file);
  if (mode === 'sum') console.log(actual);
  else {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')); const dryRun = process.argv.includes('--dry-run');
    const view = run('gh', ['release', 'view', tag, '--json', 'isDraft']); const tagCommit = run('git', ['rev-parse', 'HEAD'], { cwd: dir }).stdout.trim();
    const wrong = refusals({ tag, version: pkg.version, expected, actual, release: view.status === 0 ? JSON.parse(view.stdout) : null });
    if (wrong.length) { console.error(wrong.join('\n')); process.exit(1); }
    console.log(`${pkg.name}@${pkg.version}: commit ${tagCommit}, package ${actual}`);
    const r = run('npm', publishArgs({ file, dryRun, tagCommit, workflowCommit: process.env.GITHUB_SHA }), { stdio: 'inherit' });
    if (r.status !== 0) { // npm says why it was not trusted only in its own log
      const logs = path.join(os.homedir(), '.npm', '_logs');
      for (const f of fs.existsSync(logs) ? fs.readdirSync(logs) : []) for (const l of fs.readFileSync(path.join(logs, f), 'utf8').split('\n')) if (/\boidc\b/i.test(l)) console.error(l.slice(0, 400));
    }
    process.exit(r.status ?? 1);
  }
}
