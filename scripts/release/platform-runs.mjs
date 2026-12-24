#!/usr/bin/env node
// Reads finished GitHub Actions runs and writes one record of what ran on which machine, test by test.
//
//   node scripts/release/platform-runs.mjs --out <record.json> --work <new empty dir> <run id>...
//
// Every run must have been made for the same commit. A machine whose job did not end in success is listed with its conclusion; the
// record never turns a missing or skipped test into a passed one. Reads GitHub only; starts nothing.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const REPO = 'lengockhoa/UKit';
const gh = (args) => { const r = spawnSync('gh', args, { encoding: 'utf8', timeout: 300_000, maxBuffer: 64e6 }); if (r.status !== 0) throw new Error(`gh ${args.slice(0, 3).join(' ')}: ${String(r.stderr).slice(-300)}`); return r.stdout; };
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

/** A vitest JSON report as { file: { passed: [titles], skipped: [titles], failed: [titles] } }, files relative to the checkout. */
export function testsOf(report) {
  const out = {};
  for (const t of report.testResults) {
    const name = t.name.replace(/\\/g, '/'); const file = name.slice(name.lastIndexOf('/tests/') + 1); const r = { passed: [], skipped: [], failed: [] };
    for (const a of t.assertionResults) (a.status === 'passed' ? r.passed : a.status === 'failed' ? r.failed : r.skipped).push(a.title);
    if (t.status === 'failed' && !r.failed.length) r.failed.push('(the file itself)');
    out[file] = r;
  }
  return out;
}

/** The machine a job ran on: the matrix value in its name, without the layout an artifact name adds. */
export const machineOf = (job) => /\b((?:windows|ubuntu|macos)-[\w.-]+)/.exec(job)?.[1].replace(/-(?:simple|spaced)(?:\.json)?$/, '') ?? null;

/** One record from the runs: [{ id, workflow, sha, url, jobs: [{ name, conclusion }], files: { machine: [parsed documents] } }]. */
export function platformRecord(runs) {
  const commits = [...new Set(runs.map((r) => r.sha))]; if (commits.length !== 1) throw new Error(`the runs were made for ${commits.length} commits: ${commits.join(', ')}`);
  const machines = {};
  for (const run of runs) {
    for (const job of run.jobs) {
      const m = machineOf(job.name)?.replace(/\/.*$/, ''); if (!m || job.conclusion === 'skipped') continue;
      const at = machines[m] ??= { jobs: {}, tests: {} }; if (at.jobs[run.workflow] !== 'failure') at.jobs[run.workflow] = job.conclusion;
      for (const doc of run.files[m] ?? []) {
        if (doc.kind === 'uve-platform-run') Object.assign(at, { platform: doc.platform, os: doc.os, node: doc.node, package: doc.package, steps: Object.keys(doc.steps) });
        // The published package: updated from an older version, or installed for the first time.
        else if (Array.isArray(doc.checks) && doc.layout) (at.registry ??= {})[`${doc.mode ?? 'update'}-${doc.layout}`] = { platform: doc.platform, from: doc.from ?? null, version: doc.latest ?? doc.version ?? null, ...(doc.registry ? { registry: doc.registry.startsWith('http://127.0.0.1:') ? 'local' : doc.registry, integrity: doc.integrity, rustOnPath: doc.rustOnPath } : {}), ok: doc.ok, passed: doc.checks.filter((c) => c.ok).map((c) => c.name), failed: doc.checks.filter((c) => !c.ok).map((c) => c.name) };
        else if (Array.isArray(doc.testResults)) Object.assign(at.tests, testsOf(doc));
      }
    }
  }
  return { schema: 1, kind: 'platform-runs', commit: commits[0], runs: runs.map(({ id, workflow, url, created }) => ({ id, workflow, url, created })), machines };
}

function readRun(id, work) {
  const v = JSON.parse(gh(['run', 'view', id, '--repo', REPO, '--json', 'workflowName,headSha,url,createdAt,status,jobs']));
  if (v.status !== 'completed') throw new Error(`run ${id} is ${v.status}`);
  const dir = path.join(work, id); fs.mkdirSync(dir, { recursive: true }); gh(['run', 'download', id, '--repo', REPO, '--dir', dir]);
  const files = {};
  for (const f of walk(dir)) { const m = machineOf(path.relative(dir, f)); if (m && f.endsWith('.json')) (files[m.replace(/\/.*$/, '')] ??= []).push(JSON.parse(fs.readFileSync(f, 'utf8'))); }
  return { id: Number(id), workflow: v.workflowName, sha: v.headSha, url: v.url, created: v.createdAt, jobs: v.jobs.map(({ name, conclusion }) => ({ name, conclusion })), files };
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const args = process.argv.slice(2); const take = (n) => { const i = args.indexOf(n); return i < 0 ? null : args.splice(i, 2)[1]; };
  const out = take('--out'); const work = take('--work');
  if (!out || !work || !args.length || (fs.existsSync(work) && fs.readdirSync(work).length)) { console.error('usage: platform-runs.mjs --out <record.json> --work <new empty dir> <run id>...'); process.exit(2); }
  const record = platformRecord(args.map((id) => readRun(id, work)));
  // One machine per line keeps the record readable and a change of one machine small.
  const { machines, ...head } = record;
  fs.writeFileSync(out, `${JSON.stringify(head).slice(0, -1)},"machines":{\n${Object.entries(machines).map(([m, v]) => `${JSON.stringify(m)}:${JSON.stringify(v)}`).join(',\n')}\n}}\n`);
  for (const [m, v] of Object.entries(machines)) { const t = Object.values(v.tests); console.log(m, v.platform ?? '-', JSON.stringify(v.jobs), `${t.reduce((n, x) => n + x.passed.length, 0)} passed, ${t.reduce((n, x) => n + x.skipped.length, 0)} skipped, ${t.reduce((n, x) => n + x.failed.length, 0)} failed`); }
}
