// A finished whole-suite run on GitHub (.github/ci/full-suite/suite.mjs) as the evidence of the core lanes of release:verify --suite.
// Everything is derived again from the stored parts and from GitHub; the verdict in summary.json is not taken for granted.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { readPart, summarize, WORKFLOW_FILE } from '../../.github/ci/full-suite/suite.mjs';

const tell = (root) => (cmd, args) => {
  const r = spawnSync(cmd, args, { cwd: root, encoding: 'utf8', timeout: 60_000, maxBuffer: 16 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`${cmd} ${args.slice(0, 2).join(' ')}: ${String(r.stderr || r.error?.message || '').trim().slice(-300)}`);
  return r.stdout.trim();
};

/** files = the core files that must have run. Returns { ok, run, passed, problems }: any doubt is a problem, never a pass. */
export function checkSuiteEvidence({ root, dir, files, ask = tell(root) }) {
  const problems = [];
  let summary;
  try { summary = JSON.parse(fs.readFileSync(path.join(dir, 'summary.json'), 'utf8')); } catch { return { ok: false, run: null, passed: 0, problems: [`no readable summary.json in ${dir}`] }; }
  const { head, run } = summary;
  const parts = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && /^(?:linux\d+|mac\d+|local)$/.test(d.name)).map((d) => d.name);
  const read = parts.map((name) => readPart(dir, name));
  const again = summarize(parts, read);
  if (again.verdict !== 'PASS') problems.push(`the stored parts say ${again.verdict}: ${[...again.problems, ...again.failed.map((f) => `${f.file} # ${f.title}`)].slice(0, 3).join('; ')}`);
  const ran = new Set(read.flatMap((p) => p.report?.testResults.map((t) => t.name) ?? []));
  const missing = files.filter((f) => !ran.has(f));
  if (!files.length) problems.push('no core files listed');
  if (missing.length) problems.push(`${missing.length} core files have no result there: ${missing.slice(0, 5).join(', ')}`);
  try {
    const now = ask('git', ['rev-parse', 'HEAD']);
    if (head !== now) problems.push(`it tested ${String(head).slice(0, 9)}, this checkout is at ${now.slice(0, 9)}`);
    const changed = ask('git', ['status', '--porcelain', '--', '.', ':!docs/memory']);
    if (changed) problems.push(`this checkout has changes that the run did not see: ${changed.split('\n')[0].trim()}`);
    if (!Number.isInteger(run)) problems.push('it names no GitHub run');
    else {
      const seen = JSON.parse(ask('gh', ['run', 'view', String(run), '--json', 'status,conclusion,headSha,jobs']));
      if (seen.status !== 'completed' || seen.conclusion !== 'success') problems.push(`GitHub run ${run} ended as ${seen.conclusion || seen.status}`);
      const commit = JSON.parse(ask('gh', ['api', `repos/{owner}/{repo}/commits/${seen.headSha}`]));
      const other = (commit.files ?? []).map((f) => f.filename).filter((f) => f !== WORKFLOW_FILE);
      if (commit.parents?.length !== 1 || commit.parents[0].sha !== head || other.length) problems.push(`GitHub run ${run} did not test the files of ${String(head).slice(0, 9)}`);
      const remote = parts.filter((p) => p !== 'local').length;
      if (seen.jobs.length !== remote) problems.push(`GitHub run ${run} had ${seen.jobs.length} parts, ${remote} are stored here`);
    }
  } catch (e) { problems.push(`cannot be checked: ${e.message}`); }
  return { ok: problems.length === 0, run: run ?? null, passed: again.passed, problems };
}
