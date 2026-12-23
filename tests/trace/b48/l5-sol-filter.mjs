// b48 lane 5: drives the INSTALLED reviewer and advisor commands of one project through their real CLI, with a stand-in
// `codex` that stores exactly what a reviewer host would receive. No model runs. NODE_V8_COVERAGE counts which copy of
// the path filter executed. Works on every UKit that has both commands (5.2.39 with two copies, 5.2.40+ with one).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const REVIEW = '.claude/ukit/runtime/sol-review.mjs';
export const ADVISOR = '.claude/ukit/runtime/sol-advisor.mjs';
const SID = 'l5-session';

// Harmless values: none of them looks like a secret, so only the file NAME can withhold them.
export const TRACKED = { 'src/app.js': 'marker-app', '.env': 'marker-env', 'ci/build.npmrc': 'marker-npmrc', 'certs/site.pem': 'marker-pem', 'docs/guide.md': 'marker-guide' };
export const UNTRACKED = { 'src/fresh.js': 'marker-fresh', 'deploy/id_rsa': 'marker-idrsa', 'ops/team.npmrc': 'marker-team' };
export const seed = () => Object.fromEntries([...Object.keys(TRACKED).map((f) => [f, 'first line\n']), ['package.json', '{"name":"fx","version":"1.0.0"}\n'], ['.gitignore', '.ukit/\n.claude/\n.omp\n.codex/\n.agents/\nCLAUDE.md\nAGENTS.md\nPROJECT_IMPORTANT.md\n']]);
export const touch = (root) => { for (const [f, v] of Object.entries({ ...TRACKED, ...UNTRACKED })) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), `first line\n${v}\n`); } };

const FAKE = `#!/usr/bin/env node
const fs = require('fs'), path = require('path');
const a = process.argv.slice(2);
if (a[0] === '--version') { console.log('codex 9.9'); process.exit(0); }
if (a[0] === 'exec' && a.includes('--help')) { console.log('--output-schema --sandbox'); process.exit(0); }
if (a[0] === 'login') { console.log('Logged in'); process.exit(0); }
if (a[0] !== 'exec') process.exit(1);
const at = (k) => a[a.indexOf(k) + 1];
if (!a.includes('-o')) { console.log('OK'); process.exit(0); }
const stdin = fs.readFileSync(0, 'utf8');
const bundle = path.join(at('-C'), 'bundle.md');
fs.appendFileSync(process.env.L5_SEEN, JSON.stringify({ stdin, bundle: fs.existsSync(bundle) ? fs.readFileSync(bundle, 'utf8') : '' }) + '\\n');
const review = JSON.parse(fs.readFileSync(at('--output-schema'), 'utf8')).required.includes('verdict');
fs.writeFileSync(at('-o'), JSON.stringify(review ? { verdict: '\\u0110\\u1ea0T', grounds: ['fixture'], findings: [] } : { assessment: process.env.L5_ASSESS, summary: 'fixture', items: [] }));
`;

export function reviewerHost(base) {
  const bin = path.join(base, 'fakebin'); const codexHome = path.join(base, 'home/.codex');
  fs.mkdirSync(bin, { recursive: true }); fs.mkdirSync(codexHome, { recursive: true });
  fs.writeFileSync(path.join(bin, 'codex'), FAKE, { mode: 0o755 });
  fs.writeFileSync(path.join(codexHome, 'config.toml'), '[models.unic-sol]\nx = 1\n');
  return { PATH: `${bin}${path.delimiter}${process.env.PATH}`, CODEX_HOME: codexHome };
}

/** How often `sensitivePath` of each script really executed, from V8's own block counts. */
export function filterCalls(dir) {
  const n = { [REVIEW]: 0, [ADVISOR]: 0 };
  for (const f of fs.readdirSync(dir)) {
    for (const s of JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).result) {
      const key = Object.keys(n).find((k) => s.url.endsWith(k)); if (!key) continue;
      for (const fn of s.functions) if (fn.functionName === 'sensitivePath') n[key] += fn.ranges[0].count;
    }
  }
  return n;
}

/** Who owns the filter and who calls it, read from the shipped scripts themselves. */
export function crosswalk(dir) {
  const owners = []; const callers = [];
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.mjs')).sort()) {
    fs.readFileSync(path.join(dir, f), 'utf8').split('\n').forEach((line, i) => {
      if (/^(export )?function sensitivePath\(/.test(line)) owners.push({ script: f, line: i + 1 });
      else if (/^\s*(\/\/|import )/.test(line)) return;
      else if (/\bsensitivePath\b/.test(line)) callers.push({ script: f, line: i + 1 });
    });
  }
  return { owners, callers };
}
/** What is missing when a crosswalk is compared with the scripts whose filter really ran and who asked for it. */
export function crosswalkGaps(cw, runs) {
  const gaps = [];
  for (const [command, r] of Object.entries(runs)) {
    const caller = command === 'review' ? 'sol-review.mjs' : 'sol-advisor.mjs';
    if (!cw.callers.some((c) => c.script === caller)) gaps.push(`no caller recorded for ${command}`);
    for (const [script, n] of Object.entries(r.calls)) if (n > 0 && !cw.owners.some((o) => o.script === path.basename(script))) gaps.push(`${path.basename(script)} ran a filter with no recorded owner`);
  }
  for (const o of cw.owners) if (!Object.values(runs).some((r) => Object.entries(r.calls).some(([s, n]) => path.basename(s) === o.script && n > 0))) gaps.push(`owner ${o.script} never ran`);
  return [...new Set(gaps)];
}
/** Usage counts only when a finished command of an identified package reached the reviewer and ran the filter. */
export function usageProblems(rec) {
  const p = [];
  if (!/^[0-9a-f]{64}$/.test(rec?.package?.sha256 || '')) p.push('no package digest');
  if (!rec?.host?.node || !rec?.host?.platform) p.push('no host');
  if (!rec?.inputs?.length) p.push('no inputs');
  for (const c of ['review', 'advise']) {
    const r = rec?.runs?.[c];
    if (!r || !Number.isInteger(r.exit)) { p.push(`${c}: no terminal result`); continue; }
    if (r.requests !== 1 || !Object.values(r.calls).some((n) => n > 0)) p.push(`${c}: nothing observed running`);
  }
  return p;
}

function hook(root, env, event, payload) {
  const list = JSON.parse(fs.readFileSync(path.join(root, '.claude/settings.json'), 'utf8')).hooks[event] || [];
  const e = list.find((x) => (event === 'UserPromptExpansion' ? /sol-review/.test(x.matcher || '') : true));
  return spawnSync('sh', ['-c', e.hooks[0].command], { cwd: root, env: { ...env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify({ session_id: SID, cwd: root, hook_event_name: event, ...payload }), encoding: 'utf8', timeout: 120_000 });
}

/** Owner prompt through the installed hooks: creates the review task the `final` command needs. */
export function activate(root, env) {
  hook(root, env, 'UserPromptExpansion', { expansion_type: 'slash_command', command_name: 'ukit:sol-review', command_args: 'Check src/app.js' });
  hook(root, env, 'UserPromptSubmit', { prompt: '/ukit:sol-review Check src/app.js' });
}

function command(root, env, out, args) {
  fs.mkdirSync(out, { recursive: true });
  const seen = path.join(out, 'seen.jsonl'); const cov = path.join(out, 'cov');
  const r = spawnSync(process.execPath, [path.join(root, REVIEW), ...args], { cwd: root, encoding: 'utf8', timeout: 120_000,
    env: { ...env, CLAUDE_CODE_SESSION_ID: SID, CLAUDE_PROJECT_DIR: root, NODE_V8_COVERAGE: cov, L5_SEEN: seen, L5_ASSESS: 'on-track' } });
  const got = fs.existsSync(seen) ? fs.readFileSync(seen, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
  const text = got.map((g) => `${g.stdin}\n${g.bundle}`).join('\n');
  let json = null; try { json = JSON.parse(r.stdout); } catch { /* text */ }
  const all = { ...TRACKED, ...UNTRACKED };
  const listed = `${(text.match(/# SKIPPED \(sensitive policy\)\n([\s\S]*?)\n\n?(?=#|$)/) || [])[1] || ''}\n${(text.match(/Withheld by sensitive-file policy: (.*)/) || [])[1] || ''}\n${(r.stdout.match(/Withheld from the reviewer packet[^:]*: (.*)\./) || [])[1] || ''}`.split(/\n|, /);
  return { exit: r.status, named: Object.keys(all).filter((f) => listed.includes(f)), status: json?.status ?? null, reason: json?.reason ?? null, requests: got.length, text, sent: Object.keys(all).filter((f) => text.includes(all[f])), calls: filterCalls(cov) };
}
export const review = (root, env, out) => command(root, env, out, ['final', '--session', SID]);
export const advise = (root, env, out, files = Object.keys({ ...TRACKED, ...UNTRACKED }), question = 'Is the change to src/app.js complete?') => command(root, env, out, ['advise', '--stage', 'review', '--question', question, ...files.flatMap((f) => ['--file', f])]);

// node l5-sol-filter.mjs <installed project> <isolated base> <out dir>: both commands once, printed as JSON.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [root, base, out] = process.argv.slice(2);
  const env = { ...process.env, HOME: path.join(base, 'home'), UKIT_CODEX_PLUGIN: 'off', ...reviewerHost(base) };
  touch(root); activate(root, env);
  const strip = ({ text, ...r }) => r;
  console.log(JSON.stringify({ review: strip(review(root, env, path.join(out, 'review'))), advise: strip(advise(root, env, path.join(out, 'advise'))) }, null, 1));
}
