#!/usr/bin/env node
// Keeps the final check of a release readable after its run folder is gone, and says whether such a record is a passed check.
//   node scripts/release/final-candidate.mjs <dir with result.json, receipt-<v>.json, review-<v>.md> <version>
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** What keeps this record from being a passed check of one candidate; empty when nothing does. */
export function checkRecord(c) {
  const out = [];
  if (c.result !== 'passed' || c.exitCode !== 0) out.push('the run did not pass');
  if (c.phases.length !== c.expectedPhases) out.push(`${c.phases.length} of ${c.expectedPhases} phases`);
  for (const p of c.phases) if (p.exit !== 0) out.push(`${p.label}: exit ${p.exit}`); else if (p.before !== c.candidate || p.after !== c.candidate) out.push(`${p.label}: other bytes`);
  if (c.receipt.candidate !== c.candidate) out.push('the review is about other bytes');
  if (c.receipt.verdict !== 'APPROVED') out.push(`review: ${c.receipt.verdict}`);
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [dir, v] = process.argv.slice(2); const n = `docs/release/evidence/v${v.replaceAll('.', '')}`;
  // file names only: a public record holds no home folder of the machine it came from
  const json = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'), (k, x) => (k === 'transcript' ? path.basename(x) : x)); const r = json('result.json'); const i = r.invocation;
  const record = {
    kind: 'ukit-release-final-check', version: v, commit: i.gitHead, candidate: r.candidate, entryPoint: 'scripts/release/verify-release.mjs', argv: i.argv, limits: i.config,
    machine: { platform: i.platform, arch: i.arch, osRelease: i.osRelease, cpus: i.cpus, totalMemMb: i.totalMemMb, node: i.node },
    startedAt: r.startedAt, finishedAt: r.finishedAt, result: r.result, exitCode: r.exitCode, expectedPhases: r.expectedPhases,
    phases: r.phases.map((p) => ({ label: p.label, exit: p.nativeExitCode, seconds: Math.round(p.elapsedMs / 100) / 10, before: p.candidateBefore, after: p.candidateAfter })),
    receipt: json(`receipt-${v}.json`),
  };
  fs.copyFileSync(path.join(dir, `review-${v}.md`), `${n}-review.md`); fs.writeFileSync(`${n}-final-check.json`, `${JSON.stringify(record, null, 1)}\n`);
  const wrong = checkRecord(record); console.log(wrong.length ? wrong.join('\n') : `${n}-final-check.json: passed, ${record.phases.length} phases`); process.exitCode = wrong.length ? 1 : 0;
}
