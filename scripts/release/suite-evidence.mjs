// A finished whole-suite run on GitHub (.github/ci/full-suite/suite.mjs) as the evidence of every test phase of release:verify --suite.
//   node scripts/release/suite-evidence.mjs <dir> <test file or folder>... | handoff
// Everything is derived again from the stored parts and from GitHub; the verdict in summary.json is not taken for granted.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { NOTES, partNames, readParts, readPart, summarize, WORKFLOW_FILE, workflowText } from '../../.github/ci/full-suite/suite.mjs';

const tell = (root) => (cmd, args) => {
  const r = spawnSync(cmd, args, { cwd: root, encoding: 'utf8', timeout: 60_000, maxBuffer: 16 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`${cmd} ${args.slice(0, 2).join(' ')}: ${String(r.stderr || r.error?.message || '').trim().slice(-300)}`);
  return r.stdout.trim();
};

// What the throwaway commit must hold: the suite's own workflow for exactly these parts, as git names its content.
// `all` = the parts of the whole suite (they fix the machine counts); a rescue run holds only some of them.
export const workflowBlob = (parts, template = fs.readFileSync(new URL('../../.github/ci/full-suite/workflow.yml', import.meta.url), 'utf8'), all = parts) => {
  const text = Buffer.from(workflowText(template, all.filter((p) => p.startsWith('linux')).length, all.filter((p) => p.startsWith('mac')).length, parts));
  return crypto.createHash('sha1').update(`blob ${text.length}\0`).update(text).digest('hex');
};
// A job that is over and provably never had a machine (same rule as suite.mjs).
const unstarted = (j) => j.status === 'completed' && (j.conclusion === 'cancelled' || j.conclusion === 'skipped') && !(j.steps ?? []).length;
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

/** files = the test files that must have run (null: only the run as a whole is asked about). Returns { ok, run, passed, problems }: any doubt is a problem, never a pass. */
export function checkSuiteEvidence({ root, dir, files, ask = tell(root) }) {
  const problems = [];
  let summary;
  try { summary = JSON.parse(fs.readFileSync(path.join(dir, 'summary.json'), 'utf8')); } catch { return { ok: false, run: null, passed: 0, problems: [`no readable summary.json in ${dir}`] }; }
  const { head, run } = summary; const parts = Array.isArray(summary.parts) ? summary.parts.map(String) : [];
  const stored = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && /^(?:linux\d+|mac\d+|tools|handoff)$/.test(d.name)).map((d) => d.name);
  // A rescue run (runs.json, written by suite.mjs) may stand in only for the parts the first run provably never gave a machine.
  let runs = []; try { runs = JSON.parse(fs.readFileSync(path.join(dir, 'runs.json'), 'utf8')); } catch { /* one run */ }
  const never = Array.isArray(runs[0]?.never) ? runs[0].never.map(String) : [];
  const rescued = never.length > 0 && runs.length > 1;
  if (summary.verdict !== 'PASS') problems.push(`its own verdict is ${summary.verdict}`);
  if (rescued) {
    if (!never.every((n) => parts.includes(n))) problems.push(`the rescue names parts that the run did not have: ${never.filter((n) => !parts.includes(n)).join(' ')}`);
    if (runs[0].id !== run || runs[1].id !== summary.rescueRun || runs.length !== 2 || runs[1].dir !== 'rescue') problems.push('runs.json does not match the runs named in summary.json');
    const lacking = parts.filter((p) => !stored.includes(p) && !never.includes(p));
    if (!parts.length || lacking.length || stored.some((p) => !parts.includes(p))) problems.push(`the run had the parts ${parts.join(' ') || '(not said)'}, stored are ${stored.join(' ') || 'none'}`);
    // A part the first run never ran has its result in the rescue folder only: a top-level copy (stale or foreign) must not stand in when that is absent.
    const ownCopy = never.filter((n) => stored.includes(n));
    if (ownCopy.length) problems.push(`${ownCopy.join(' ')} never had a machine in GitHub run ${run}, yet a result of its own is stored`);
    const rescueDir = path.join(dir, String(runs[1]?.dir ?? 'rescue'));
    const unread = never.filter((n) => { const p = readPart(rescueDir, n); return !runs[1]?.done?.includes(n) || !p.report || p.exit !== 0; });
    if (unread.length) problems.push(`the rescue run left no readable passing result for ${unread.join(' ')}`);
  } else if (!parts.length || !same(parts, stored)) problems.push(`the run had the parts ${parts.join(' ') || '(not said)'}, stored are ${stored.join(' ') || 'none'}`);
  const count = (kind) => parts.filter((p) => p.startsWith(kind)).length;
  if (!same(parts, partNames(count('linux'), count('mac')))) problems.push('the run lacks one of its fixed parts');
  const read = readParts(dir, parts);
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
      const view = (id) => JSON.parse(ask('gh', ['run', 'view', String(id), '--json', 'status,conclusion,headSha,jobs']));
      // The throwaway commit of a run: one child of head that changes only the suite's workflow, built for exactly `names`.
      // The matrix order of a rescue run is the job order GitHub gave the first run (not fixed): read the order from the stored workflow itself;
      // the sha check below still demands that it is exactly the suite's own workflow for those parts.
      const built = (r, id, names, listed = false) => {
        const commit = JSON.parse(ask('gh', ['api', `repos/{owner}/{repo}/commits/${r.headSha}`]));
        let orders = [names];
        if (listed && commit.files?.length === 1) {
          const text = Buffer.from(JSON.parse(ask('gh', ['api', `repos/{owner}/{repo}/git/blobs/${commit.files[0].sha}`])).content ?? '', 'base64').toString('utf8');
          const order = text.match(/^\s*part: \[([^\]]*)\]/m)?.[1].split(',').map((x) => x.trim());
          if (order && same(order, names)) orders = [order];
        }
        const only = commit.files?.length === 1 && commit.files[0].filename === WORKFLOW_FILE && orders.some((o) => commit.files[0].sha === workflowBlob(o, undefined, parts));
        if (commit.parents?.length !== 1 || commit.parents[0].sha !== head || !only) problems.push(`GitHub run ${id} did not test the files of ${String(head).slice(0, 9)}`);
      };
      const seen = view(run);
      const lost = seen.jobs.filter((j) => j.conclusion !== 'success');
      // The main run may fail only for jobs that never had a machine and whose parts the rescue run gave a result.
      const excused = rescued && seen.status === 'completed' && lost.every((j) => unstarted(j) && never.includes(j.name));
      if (rescued && !never.every((n) => seen.jobs.some((j) => j.name === n && unstarted(j)))) problems.push(`GitHub run ${run} gave a machine to a part that the rescue run replaced: ${never.join(' ')}`);
      if (seen.status !== 'completed' || (seen.conclusion !== 'success' && !excused)) problems.push(`GitHub run ${run} ended as ${seen.conclusion || seen.status}`);
      built(seen, run, parts);
      if (!same(seen.jobs.map((j) => j.name), parts)) problems.push(`GitHub run ${run} had the parts ${seen.jobs.map((j) => j.name).join(' ')}, not those stored here`);
      if (rescued) {
        const second = view(runs[1].id);
        const names = second.jobs.map((j) => j.name);
        if (second.status !== 'completed') problems.push(`GitHub rescue run ${runs[1].id} ended as ${second.status}`);
        // Its other jobs are the ones the first run served meanwhile: they were cancelled unserved (or ran fine), never failed.
        else if (second.jobs.some((j) => j.conclusion !== 'success' && !unstarted(j))) problems.push(`GitHub rescue run ${runs[1].id} had a failed job: ${second.jobs.filter((j) => j.conclusion !== 'success' && !unstarted(j)).map((j) => j.name).join(' ')}`);
        if (!never.every((n) => second.jobs.some((j) => j.name === n && j.conclusion === 'success'))) problems.push(`GitHub rescue run ${runs[1].id} did not finish ${never.join(' ')}`);
        if (!names.length || !names.every((n) => parts.includes(n)) || new Set(names).size !== names.length) problems.push(`GitHub rescue run ${runs[1].id} had the parts ${names.join(' ')}, not parts of this run`);
        else built(second, runs[1].id, names, true);
      }
    }
  } catch (e) { problems.push(`cannot be checked: ${e.message}`); }
  return { ok: problems.length === 0, run: run ?? null, passed: again.passed, skipped: again.skippedEverywhere.length, handoff: node?.pass ?? 0, problems };
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const [dir, ...asked] = process.argv.slice(2); const root = process.cwd();
  // The handoff part may be one the rescue run served: read it the way the run itself is read.
  const inventory = readParts(dir ?? '', ['handoff'])[0].inventory ?? [];
  // `handoff` is a part of its own, not a list of files; a folder means every suite file in it.
  const files = asked[0] === 'handoff' ? null : asked.flatMap((a) => { const own = inventory.filter((f) => f === a || f.startsWith(`${a}/`)); return own.length ? own : [a]; });
  const seen = checkSuiteEvidence({ root, dir: dir ?? '', files });
  for (const p of seen.problems) console.error(`the suite run does not count: ${p}`);
  if (seen.ok) console.log(files === null ? `handoff: ${seen.handoff} tests passed in GitHub run ${seen.run}` : `${files.length} test files passed in GitHub run ${seen.run} (${seen.skipped} cases of the whole suite were skipped on every machine; summary.json names them)`);
  process.exitCode = seen.ok ? 0 : 1;
}
