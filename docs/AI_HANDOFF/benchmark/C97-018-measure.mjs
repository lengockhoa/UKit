// TASK-C97-018 matched-sample harness: 5 baseline + 5 patched, interleaved,
// against the SAME live checkout. No timeout change, no worktree removal.
import fs from 'node:fs';
import path from 'node:path';

const BASE = '/tmp/c97-018-base/docContracts.mjs'; // pre-fix snapshot (git show HEAD:...)
const PATCHED = '/Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.claude/worktrees/agent-a932cdd7639d4c07f/src/core/docContracts.js';
const ROOT = '/Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit';

const base = await import(BASE);
const patched = await import(PATCHED);

function worktreeCount(root) {
  try { return fs.readdirSync(path.join(root, '.claude/worktrees')).length; } catch { return 0; }
}
const wc = worktreeCount(ROOT);

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const n = s.length;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
};

const samples = [];
for (let i = 0; i < 5; i++) {
  let t = Date.now();
  const rb = await base.runDocContractChecks({ rootDir: ROOT });
  samples.push({ side: 'baseline', i, ms: Date.now() - t, summary: rb.summary, errors: rb.summary.errors, passed: rb.summary.passed });

  t = Date.now();
  const rp = await patched.runDocContractChecks({ rootDir: ROOT });
  samples.push({ side: 'patched', i, ms: Date.now() - t, summary: rp.summary, errors: rp.summary.errors, passed: rp.summary.passed });
}

const baseMs = samples.filter((s) => s.side === 'baseline').map((s) => s.ms);
const patchMs = samples.filter((s) => s.side === 'patched').map((s) => s.ms);
const baseMedian = median(baseMs);
const patchMedian = median(patchMs);

const allPatchedUnder2500 = patchMs.every((m) => m < 2500);
const allShapeOk = samples.every((s) => s.errors === 0 && s.passed === 9);
const patchMedianUnder1500 = patchMedian < 1500;
const speedupOk = baseMedian > 5000 ? patchMedian <= baseMedian / 3 : true;

const result = {
  root: ROOT,
  worktreeCount: wc,
  interleaved: true,
  samples,
  baselineMs: baseMs,
  patchedMs: patchMs,
  baselineMedianMs: baseMedian,
  patchedMedianMs: patchMedian,
  criteria: {
    patchedMedianUnder1500: patchMedianUnder1500,
    allPatchedUnder2500,
    allSamplesErrors0Passed9: allShapeOk,
    baselineMedianGt5000SoSpeedupRequired: baseMedian > 5000,
    patchedMedianAtLeast3xLower: speedupOk,
  },
  pass: patchMedianUnder1500 && allPatchedUnder2500 && allShapeOk && speedupOk,
};
console.log(JSON.stringify(result, null, 2));
fs.writeFileSync(process.argv[2] || '/tmp/c97-018-samples.json', JSON.stringify(result, null, 2));
