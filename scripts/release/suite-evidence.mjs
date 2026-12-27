// A finished whole-suite run on GitHub (.github/ci/full-suite/suite.mjs) as the evidence of every test phase of release:verify --suite.
//   node scripts/release/suite-evidence.mjs <dir> <test file or folder>... | handoff
// Everything is derived again from the stored parts and from GitHub; the verdict in summary.json is not taken for granted.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { NOTES, partNames, readPart, summarize, WORKFLOW_FILE, workflowText } from '../../.github/ci/full-suite/suite.mjs';

const tell = (root) => (cmd, args) => {
  const r = spawnSync(cmd, args, { cwd: root, encoding: 'utf8', timeout: 60_000, maxBuffer: 16 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`${cmd} ${args.slice(0, 2).join(' ')}: ${String(r.stderr || r.error?.message || '').trim().slice(-300)}`);
  return r.stdout.trim();
};

// What the throwaway commit must hold: the suite's own workflow for exactly these parts, as git names its content.
export const workflowBlob = (parts, template = fs.readFileSync(new URL('../../.github/ci/full-suite/workflow.yml', import.meta.url), 'utf8')) => {
  const text = Buffer.from(workflowText(template, parts.filter((p) => p.startsWith('linux')).length, parts.filter((p) => p.startsWith('mac')).length));
  return crypto.createHash('sha1').update(`blob ${text.length}\0`).update(text).digest('hex');
};
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

/** files = the test files that must have run (null: only the run as a whole is asked about). Returns { ok, run, passed, problems }: any doubt is a problem, never a pass. */
export function checkSuiteEvidence({ root, dir, files, ask = tell(root) }) {
  const problems = [];
  let summary;
  try { summary = JSON.parse(fs.readFileSync(path.join(dir, 'summary.json'), 'utf8')); } catch { return { ok: false, run: null, passed: 0, problems: [`no readable summary.json in ${dir}`] }; }
  const { head, run } = summary; const parts = Array.isArray(summary.parts) ? summary.parts.map(String) : [];
  const stored = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && /^(?:linux\d+|mac\d+|tools|handoff)$/.test(d.name)).map((d) => d.name);
  if (summary.verdict !== 'PASS') problems.push(`its own verdict is ${summary.verdict}`);
  if (!parts.length || !same(parts, stored)) problems.push(`the run had the parts ${parts.join(' ') || '(not said)'}, stored are ${stored.join(' ') || 'none'}`);
  const count = (kind) => parts.filter((p) => p.startsWith(kind)).length;
  if (!same(parts, partNames(count('linux'), count('mac')))) problems.push('the run lacks one of its fixed parts');
  const read = parts.map((name) => readPart(dir, name));
  const again = summarize(parts, read);
  if (again.verdict !== 'PASS') problems.push(`the stored parts say ${again.verdict}: ${[...again.problems, ...again.failed.map((f) => `${f.file} # ${f.title}`)].slice(0, 3).join('; ')}`);
  const node = read.find((p) => p.part === 'handoff')?.report?.nodeTest;
  if (!(node?.pass > 0 && node.fail === 0)) problems.push('the handoff part does not say that its tests passed');
  const foreign = read.filter((p) => p.head !== head).map((p) => p.part);
  if (foreign.length) problems.push(`${foreign.join(' ')} tested another commit than ${String(head).slice(0, 9)}`);
  // A file whose cases were all skipped has a result, but nothing was tested.
  const ran = new Set(read.flatMap((p) => p.report?.testResults.filter((t) => t.assertionResults.some((a) => a.status === 'passed')).map((t) => t.name) ?? []));
  const missing = (files ?? []).filter((f) => !ran.has(f));
  if (files && !files.length) problems.push('no test files listed');
  if (missing.length) problems.push(`${missing.length} test files have no passed test there: ${missing.slice(0, 5).join(', ')}`);
  try {
    const now = ask('git', ['rev-parse', 'HEAD']);
    if (head !== now) problems.push(`it tested ${String(head).slice(0, 9)}, this checkout is at ${now.slice(0, 9)}`);
    const changed = ask('git', ['status', '--porcelain', '--untracked-files=normal', '--', '.', NOTES]);
    if (changed) problems.push(`this checkout has changes that the run did not see: ${changed.split('\n')[0].trim()}`);
    if (!Number.isInteger(run)) problems.push('it names no GitHub run');
    else {
      const seen = JSON.parse(ask('gh', ['run', 'view', String(run), '--json', 'status,conclusion,headSha,jobs']));
      if (seen.status !== 'completed' || seen.conclusion !== 'success') problems.push(`GitHub run ${run} ended as ${seen.conclusion || seen.status}`);
      const commit = JSON.parse(ask('gh', ['api', `repos/{owner}/{repo}/commits/${seen.headSha}`]));
      const only = commit.files?.length === 1 && commit.files[0].filename === WORKFLOW_FILE && commit.files[0].sha === workflowBlob(parts);
      if (commit.parents?.length !== 1 || commit.parents[0].sha !== head || !only) problems.push(`GitHub run ${run} did not test the files of ${String(head).slice(0, 9)}`);
      if (!same(seen.jobs.map((j) => j.name), parts)) problems.push(`GitHub run ${run} had the parts ${seen.jobs.map((j) => j.name).join(' ')}, not those stored here`);
    }
  } catch (e) { problems.push(`cannot be checked: ${e.message}`); }
  return { ok: problems.length === 0, run: run ?? null, passed: again.passed, skipped: again.skippedEverywhere.length, handoff: node?.pass ?? 0, problems };
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const [dir, ...asked] = process.argv.slice(2); const root = process.cwd();
  const inventory = readPart(dir ?? '', 'handoff').inventory ?? [];
  // `handoff` is a part of its own, not a list of files; a folder means every suite file in it.
  const files = asked[0] === 'handoff' ? null : asked.flatMap((a) => { const own = inventory.filter((f) => f === a || f.startsWith(`${a}/`)); return own.length ? own : [a]; });
  const seen = checkSuiteEvidence({ root, dir: dir ?? '', files });
  for (const p of seen.problems) console.error(`the suite run does not count: ${p}`);
  if (seen.ok) console.log(files === null ? `handoff: ${seen.handoff} tests passed in GitHub run ${seen.run}` : `${files.length} test files passed in GitHub run ${seen.run} (${seen.skipped} cases of the whole suite were skipped on every machine; summary.json names them)`);
  process.exitCode = seen.ok ? 0 : 1;
}
